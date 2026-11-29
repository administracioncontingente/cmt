import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  calculateFinancialSummary,
  resolveParticipantTargetAmount,
} from '@/lib/finance';
import { sendEmailViaGoogleWorkspace } from '@/lib/googleWorkspace';
import {
  BULK_EMAIL_SEND_DELAY_MS,
  buildBulkEmailContent,
  isDeliverableEmail,
  type BulkTemplateContext,
} from '@/lib/bulkEmail';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function buildAppBaseUrl(req: NextRequest): string {
  const originFallback =
    req.nextUrl.origin && req.nextUrl.origin !== 'null'
      ? req.nextUrl.origin
      : 'http://localhost:3000';
  return (process.env.NEXT_PUBLIC_APP_URL?.trim() || originFallback).replace(
    /\/+$/,
    ''
  );
}

export async function sendViaResendFallback(params: {
  toEmail: string;
  ccEmail?: string | null;
  subject: string;
  html: string;
  text: string;
}): Promise<{ delivered: boolean; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) return { delivered: false, error: 'RESEND_NOT_CONFIGURED' };
  const from =
    process.env.MAIL_FROM?.trim() || 'AGSCH Eventos <onboarding@resend.dev>';

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [params.toEmail],
        ...(params.ccEmail &&
        params.ccEmail.toLowerCase() !== params.toEmail.toLowerCase()
          ? { cc: [params.ccEmail] }
          : {}),
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
    });

    if (res.ok) return { delivered: true };
    const errText = await res.text().catch(() => '');
    return {
      delivered: false,
      error: `Resend HTTP ${res.status}: ${errText.slice(0, 120)}`,
    };
  } catch (err: unknown) {
    return {
      delivered: false,
      error: err instanceof Error ? err.message : 'Error de red Resend',
    };
  }
}

export const BULK_PARTICIPANT_SELECT = {
  id: true,
  rut: true,
  firstName: true,
  lastName: true,
  secondLastName: true,
  email: true,
  guardianEmail: true,
  contingentRole: true,
  targetFeeUSD: true,
  totalPaidSheet: true,
  debtFinalUSD: true,
  plan: {
    select: {
      totalAmount: true,
      installments: {
        select: {
          id: true,
          installmentNumber: true,
          title: true,
          dueDate: true,
          amount: true,
        },
      },
    },
  },
  payments: {
    select: {
      id: true,
      amount: true,
      paymentDate: true,
      paymentMethod: true,
      verificationStatus: true,
    },
  },
} as const;

export interface BulkParticipantRecord {
  id: string;
  rut: string;
  firstName: string;
  lastName: string;
  secondLastName: string | null;
  email: string;
  guardianEmail: string | null;
  contingentRole: string;
  targetFeeUSD: number | null;
  totalPaidSheet: number | null;
  debtFinalUSD: number | null;
  plan: {
    totalAmount: number;
    installments: Array<{
      id: string;
      installmentNumber: number;
      title: string;
      dueDate: Date;
      amount: number;
    }>;
  } | null;
  payments: Array<{
    id: string;
    amount: number;
    paymentDate: Date;
    paymentMethod: string;
    verificationStatus: string;
  }>;
}

export async function refreshBulkCampaignCounters(campaignId: string) {
  const [campaign, grouped, openedCount] = await Promise.all([
    prisma.bulkEmailCampaign.findUnique({
      where: { id: campaignId },
      select: { totalRecipients: true },
    }),
    prisma.bulkEmailDelivery.groupBy({
      by: ['status'],
      where: { campaignId },
      _count: true,
    }),
    prisma.bulkEmailDelivery.count({
      where: { campaignId, openedAt: { not: null } },
    }),
  ]);

  if (!campaign) return null;

  let sentCount = 0;
  let failedCount = 0;
  let skippedCount = 0;
  for (const g of grouped) {
    if (g.status === 'SENT') sentCount = g._count;
    else if (g.status === 'FAILED') failedCount = g._count;
    else if (g.status === 'SKIPPED') skippedCount = g._count;
  }

  const processed = sentCount + failedCount + skippedCount;
  const isFinished = processed >= campaign.totalRecipients;
  const status = !isFinished
    ? 'IN_PROGRESS'
    : failedCount > 0
      ? 'COMPLETED_WITH_ERRORS'
      : 'COMPLETED';

  return prisma.bulkEmailCampaign.update({
    where: { id: campaignId },
    data: {
      sentCount,
      failedCount,
      skippedCount,
      openedCount,
      status,
      completedAt: isFinished ? new Date() : null,
    },
  });
}

export async function executeBulkDeliveryBatch(params: {
  eventId: string;
  eventName: string;
  eventCode: string;
  currency: string;
  baseUrl: string;
  campaignId?: string | null;
  participants: BulkParticipantRecord[];
  subjectTemplate: string;
  bodyTemplate: string;
  includeGuardian: boolean;
  includePortalCta: boolean;
  hasGoogleAccount: boolean;
  resendConfigured: boolean;
}) {
  const portalUrl = `${params.baseUrl}/portal`;
  const eventPageUrl = params.eventCode
    ? `${params.baseUrl}/eventos/${encodeURIComponent(params.eventCode)}`
    : `${params.baseUrl}/eventos`;

  const existingTokens = new Map<string, string>();
  if (params.campaignId && params.participants.length > 0) {
    const existingRows = await prisma.bulkEmailDelivery.findMany({
      where: {
        campaignId: params.campaignId,
        participantId: { in: params.participants.map((p) => p.id) },
      },
      select: { participantId: true, openToken: true },
    });
    for (const row of existingRows) {
      if (row.openToken) {
        existingTokens.set(row.participantId, row.openToken);
      }
    }
  }

  let sentCount = 0;
  let failedCount = 0;
  let skippedCount = 0;
  const results: Array<{
    participantId: string;
    email: string;
    ok: boolean;
    error?: string;
  }> = [];

  for (let i = 0; i < params.participants.length; i++) {
    const p = params.participants[i];
    const now = new Date();

    if (!isDeliverableEmail(p.email)) {
      skippedCount++;
      results.push({
        participantId: p.id,
        email: p.email,
        ok: false,
        error: 'Correo inválido o genérico',
      });
      if (params.campaignId) {
        await prisma.bulkEmailDelivery.upsert({
          where: {
            campaignId_participantId: {
              campaignId: params.campaignId,
              participantId: p.id,
            },
          },
          update: {
            status: 'SKIPPED',
            errorMessage: 'Correo inválido o genérico',
            attempts: { increment: 1 },
            lastAttemptAt: now,
          },
          create: {
            campaignId: params.campaignId,
            participantId: p.id,
            recipientEmail: p.email || '',
            renderedSubject: params.subjectTemplate.slice(0, 200),
            status: 'SKIPPED',
            errorMessage: 'Correo inválido o genérico',
            attempts: 1,
            lastAttemptAt: now,
          },
        });
      }
      continue;
    }

    const targetAmount = resolveParticipantTargetAmount(
      p.targetFeeUSD,
      p.plan?.totalAmount
    );
    const financial = calculateFinancialSummary(
      p.plan?.installments || [],
      p.payments,
      targetAmount
    );

    const paidAmount =
      p.totalPaidSheet !== null && p.totalPaidSheet !== undefined
        ? p.totalPaidSheet
        : financial.totalPaid;
    const remainingAmount =
      p.debtFinalUSD !== null && p.debtFinalUSD !== undefined
        ? p.debtFinalUSD
        : financial.balanceRemaining;

    const ctx: BulkTemplateContext = {
      firstName: p.firstName.trim(),
      fullName: [p.firstName, p.lastName, p.secondLastName]
        .filter(Boolean)
        .join(' '),
      rut: p.rut,
      contingentRole: p.contingentRole,
      eventName: params.eventName,
      remainingAmount,
      paidAmount,
      currency: params.currency,
      portalUrl,
      eventPageUrl,
    };

    const openToken = params.campaignId
      ? existingTokens.get(p.id) || crypto.randomBytes(18).toString('base64url')
      : null;
    const trackingPixelUrl = openToken
      ? `${params.baseUrl}/api/public/email-open/${encodeURIComponent(openToken)}.gif`
      : undefined;

    const rendered = buildBulkEmailContent({
      subjectTemplate: params.subjectTemplate,
      bodyTemplate: params.bodyTemplate,
      ctx,
      includePortalCta: params.includePortalCta,
      trackingPixelUrl,
    });

    const ccEmail =
      params.includeGuardian && isDeliverableEmail(p.guardianEmail)
        ? p.guardianEmail!.trim()
        : null;

    let delivered = false;
    let errMessage: string | undefined;
    let rateLimited = false;
    let provider: string | null = null;

    if (params.hasGoogleAccount) {
      const gRes = await sendEmailViaGoogleWorkspace({
        eventId: params.eventId,
        toEmail: p.email.trim(),
        ccEmail,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
      delivered = gRes.delivered;
      errMessage = gRes.error;
      rateLimited = Boolean(gRes.rateLimited);
      if (delivered) provider = 'google';
    }

    if (!delivered && params.resendConfigured && !rateLimited) {
      const rRes = await sendViaResendFallback({
        toEmail: p.email.trim(),
        ccEmail,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
      delivered = rRes.delivered;
      errMessage = rRes.error;
      if (delivered) provider = 'resend';
    }

    if (delivered) {
      sentCount++;
      results.push({ participantId: p.id, email: p.email.trim(), ok: true });
    } else {
      failedCount++;
      results.push({
        participantId: p.id,
        email: p.email.trim(),
        ok: false,
        error: errMessage || 'No entregado',
      });
    }

    if (params.campaignId) {
      await prisma.bulkEmailDelivery.upsert({
        where: {
          campaignId_participantId: {
            campaignId: params.campaignId,
            participantId: p.id,
          },
        },
        update: {
          recipientEmail: p.email.trim(),
          ccEmail,
          renderedSubject: rendered.subject.slice(0, 240),
          status: delivered ? 'SENT' : 'FAILED',
          provider,
          errorMessage: delivered ? null : errMessage || 'No entregado',
          attempts: { increment: 1 },
          lastAttemptAt: now,
          ...(openToken ? { openToken } : {}),
          ...(delivered ? { sentAt: now } : {}),
        },
        create: {
          campaignId: params.campaignId,
          participantId: p.id,
          recipientEmail: p.email.trim(),
          ccEmail,
          renderedSubject: rendered.subject.slice(0, 240),
          status: delivered ? 'SENT' : 'FAILED',
          provider,
          errorMessage: delivered ? null : errMessage || 'No entregado',
          attempts: 1,
          lastAttemptAt: now,
          openToken,
          sentAt: delivered ? now : null,
        },
      });
    }

    if (i < params.participants.length - 1) {
      await sleep(rateLimited ? 1500 : BULK_EMAIL_SEND_DELAY_MS);
    }
  }

  let updatedCampaign = null;
  if (params.campaignId) {
    updatedCampaign = await refreshBulkCampaignCounters(params.campaignId);
  }

  return {
    sentCount,
    failedCount,
    skippedCount,
    results,
    campaign: updatedCampaign,
  };
}
