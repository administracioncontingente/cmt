import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { cleanRut } from '@/lib/rut';

export interface SyncedMessageData {
  googleMessageId: string;
  googleThreadId: string;
  senderEmail: string;
  senderName?: string;
  recipientEmail?: string;
  subject: string;
  snippet?: string;
  bodyText?: string;
  bodyHtml?: string;
  date: Date;
  hasAttachments?: boolean;
  labels?: string[];
}

/**
 * Extrae posibles RUTs chilenos de un texto
 */
export function extractRutsFromText(text: string): string[] {
  if (!text) return [];
  const rutRegex = /\b(\d{1,2}\.?\d{3}\.?\d{3}-?[\dkK])\b/g;
  const matches = text.match(rutRegex) || [];
  return Array.from(new Set(matches.map((m) => cleanRut(m)).filter(Boolean)));
}

/**
 * Algoritmo de Asociación Inteligente:
 * 1. Coincidencia exacta de correo del participante (EXACT_EMAIL)
 * 2. Coincidencia de correo del apoderado/tutor legal (GUARDIAN_EMAIL)
 * 3. Coincidencia de RUT extraído del asunto o cuerpo (RUT_MATCH)
 */
export async function matchParticipantForMessage(
  eventId: string,
  senderEmail: string,
  subject: string,
  bodyText: string
): Promise<{ participantId: string | null; method: string | null }> {
  const cleanSender = senderEmail.toLowerCase().trim();

  // 1. Buscar por email directo del participante en este evento
  const byParticipantEmail = await prisma.participant.findFirst({
    where: {
      eventId,
      email: { equals: cleanSender, mode: 'insensitive' },
    },
    select: { id: true },
  });

  if (byParticipantEmail) {
    return { participantId: byParticipantEmail.id, method: 'EXACT_EMAIL' };
  }

  // 2. Buscar por email del apoderado
  const byGuardianEmail = await prisma.participant.findFirst({
    where: {
      eventId,
      guardianEmail: { equals: cleanSender, mode: 'insensitive' },
    },
    select: { id: true },
  });

  if (byGuardianEmail) {
    return { participantId: byGuardianEmail.id, method: 'GUARDIAN_EMAIL' };
  }

  // 3. Buscar por RUT presente en asunto o cuerpo
  const combinedText = `${subject} ${bodyText}`;
  const foundRuts = extractRutsFromText(combinedText);

  for (const rut of foundRuts) {
    const byRut = await prisma.participant.findFirst({
      where: {
        eventId,
        OR: [
          { rutClean: { equals: rut, mode: 'insensitive' } },
          { rut: { contains: rut, mode: 'insensitive' } },
        ],
      },
      select: { id: true },
    });

    if (byRut) {
      return { participantId: byRut.id, method: 'RUT_MATCH' };
    }
  }

  return { participantId: null, method: null };
}

/**
 * Guarda o actualiza un mensaje en la base de datos y lo auto-asocia
 */
export async function ingestEmailMessage(
  eventId: string,
  accountId: string | null,
  data: SyncedMessageData
) {
  // Intentar match inteligente con remitente, asunto y cuerpo
  const directMatch = await matchParticipantForMessage(
    eventId,
    data.senderEmail,
    data.subject,
    data.bodyText || ''
  );

  // Heredar participante o ticket si el hilo (googleThreadId) ya está asociado
  let threadParticipantId: string | null = null;
  let threadTicketId: string | null = null;
  if (data.googleThreadId) {
    const existingInThread = await prisma.emailMessage.findMany({
      where: {
        eventId,
        googleThreadId: data.googleThreadId,
        deletedAt: null,
        OR: [{ participantId: { not: null } }, { ticketId: { not: null } }],
      },
      select: { participantId: true, ticketId: true },
      take: 10,
    });
    for (const row of existingInThread) {
      if (!threadParticipantId && row.participantId) threadParticipantId = row.participantId;
      if (!threadTicketId && row.ticketId) threadTicketId = row.ticketId;
    }
  }

  const participantId = directMatch.participantId || threadParticipantId;
  const method = directMatch.participantId
    ? directMatch.method
    : threadParticipantId
      ? 'THREAD_INHERIT'
      : null;

  const message = await prisma.emailMessage.upsert({
    where: {
      eventId_googleMessageId: {
        eventId,
        googleMessageId: data.googleMessageId,
      },
    },
    update: {
      googleThreadId: data.googleThreadId,
      senderEmail: data.senderEmail,
      senderName: data.senderName,
      recipientEmail: data.recipientEmail,
      subject: data.subject,
      snippet: data.snippet ?? null,
      bodyText: data.bodyText ?? null,
      bodyHtml: data.bodyHtml ?? null,
      date: data.date,
      hasAttachments: Boolean(data.hasAttachments),
      labels: data.labels ? JSON.stringify(data.labels) : null,
      ...(participantId ? { participantId, matchMethod: method } : {}),
      ...(threadTicketId ? { ticketId: threadTicketId } : {}),
    },
    create: {
      eventId,
      accountId,
      googleMessageId: data.googleMessageId,
      googleThreadId: data.googleThreadId,
      senderEmail: data.senderEmail,
      senderName: data.senderName,
      recipientEmail: data.recipientEmail,
      subject: data.subject,
      snippet: data.snippet ?? null,
      bodyText: data.bodyText ?? null,
      bodyHtml: data.bodyHtml ?? null,
      date: data.date,
      hasAttachments: Boolean(data.hasAttachments),
      labels: data.labels ? JSON.stringify(data.labels) : null,
      participantId,
      matchMethod: method,
      ticketId: threadTicketId,
    },
    include: {
      participant: {
        select: {
          id: true,
          rut: true,
          firstName: true,
          lastName: true,
          contingentRole: true,
          unitName: true,
        },
      },
    },
  });

  // Si este mensaje resolvió participante para un hilo previo sin participante, propagarlo al hilo
  if (participantId && !threadParticipantId && data.googleThreadId) {
    await prisma.emailMessage.updateMany({
      where: {
        eventId,
        googleThreadId: data.googleThreadId,
        participantId: null,
      },
      data: {
        participantId,
        matchMethod: 'THREAD_INHERIT',
      },
    });
  }

  return message;
}

/**
 * Generador de Correos e Hilos de Muestra (Scout Contingent Simulator)
 * Permite probar de inmediato la bandeja de entrada, asociación y tickets
 */
export async function seedSampleInboxMessages(eventId: string) {
  // Obtener algunos participantes reales para vincular con precisión
  const sampleParticipants = await prisma.participant.findMany({
    where: { eventId },
    take: 5,
  });

  const p1 = sampleParticipants[0];
  const p2 = sampleParticipants[1];
  const p3 = sampleParticipants[2];

  const now = new Date();

  const sampleMessages: SyncedMessageData[] = [
    {
      googleMessageId: `gmail_msg_001_${crypto.randomUUID().slice(0, 8)}`,
      googleThreadId: 'thread_finanzas_001',
      senderEmail: p1 ? p1.email : 'apoderado.sepulveda@gmail.com',
      senderName: p1 ? `${p1.firstName} ${p1.lastName}` : 'Carlos Sepúlveda (Apoderado)',
      recipientEmail: 'administracioncontingente@guiasyscoutschile.cl',
      subject: `Comprobante Transferencia Cuota 3 - ${p1 ? p1.rut : '21.345.678-4'}`,
      date: new Date(now.getTime() - 1000 * 60 * 30),
      hasAttachments: true,
      labels: ['INBOX', 'FINANZAS', 'IMPORTANTE'],
    },
    {
      googleMessageId: `gmail_msg_002_${crypto.randomUUID().slice(0, 8)}`,
      googleThreadId: 'thread_medica_002',
      senderEmail: p2?.guardianEmail || (p2 ? p2.email : 'carlos.morales@empresa.cl'),
      senderName: p2?.guardianName || 'Carlos Morales Pinto',
      recipientEmail: 'administracioncontingente@guiasyscoutschile.cl',
      subject: `Consulta Médica Urgente: Cadena de Frío e Insulina (RUT: ${p2 ? p2.rut : '20.890.123-0'})`,
      date: new Date(now.getTime() - 1000 * 60 * 120),
      hasAttachments: false,
      labels: ['INBOX', 'SALUD', 'URGENTE'],
    },
    {
      googleMessageId: `gmail_msg_003_${crypto.randomUUID().slice(0, 8)}`,
      googleThreadId: 'thread_legal_003',
      senderEmail: 'contacto.familiar@scout.cl',
      senderName: 'Patricia Donoso',
      recipientEmail: 'administracioncontingente@guiasyscoutschile.cl',
      subject: `Renovación de Pasaporte y Cédula - Participante RUT ${p3 ? p3.rut : '16.543.210-K'}`,
      date: new Date(now.getTime() - 1000 * 60 * 360),
      hasAttachments: true,
      labels: ['INBOX', 'DOCUMENTACION'],
    },
    {
      googleMessageId: `gmail_msg_004_${crypto.randomUUID().slice(0, 8)}`,
      googleThreadId: 'thread_general_004',
      senderEmail: 'consulta.general@gmail.com',
      senderName: 'Familia Scout',
      recipientEmail: 'administracioncontingente@guiasyscoutschile.cl',
      subject: 'Consulta sobre fechas y vuelos de salida desde Santiago',
      date: new Date(now.getTime() - 1000 * 60 * 600),
      hasAttachments: false,
      labels: ['INBOX', 'CONSULTA'],
    },
  ];

  const ingested = [];
  for (const msg of sampleMessages) {
    const res = await ingestEmailMessage(eventId, null, msg);
    ingested.push(res);
  }

  return ingested;
}
