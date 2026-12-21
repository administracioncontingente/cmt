import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  getCurrentUser,
  getEventPermissions,
  resolveAuthorizedEventId,
} from '@/lib/auth';
import { apiErrorResponse } from '@/lib/apiUtils';
import { ensureDefaultEventKitItems } from '@/lib/kitCatalog';
import { normalizeRoleKey } from '@/lib/roles';
import type {
  PanelCrmStatusCounts,
  PanelCrmUserRow,
  PanelDashboardDTO,
  PanelDistributionRow,
  PanelUnitRow,
} from '@/types/domain';

const round2 = (n: number) => Math.round(n * 100) / 100;
const round1Pct = (num: number, den: number) =>
  den > 0 ? Math.round((num / den) * 1000) / 10 : 0;

function cleanOrgLabel(val?: string | null): string | null {
  if (!val) return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  if (
    /^(n\/?a|-+|sin asignar|ninguna|none|no aplica|pendiente)$/i.test(trimmed)
  ) {
    return null;
  }
  return trimmed;
}

function isSupportUnit(unitLabel: string): boolean {
  return /^(ist|cmt)$/i.test(unitLabel.trim());
}

function emptyCrmStatusCounts(): PanelCrmStatusCounts {
  return {
    ABIERTA: 0,
    EN_PROCESO: 0,
    ESPERANDO_RESPUESTA: 0,
    RESUELTA: 0,
    CERRADA: 0,
  };
}

function buildEmptyDashboard(currency = 'USD'): PanelDashboardDTO {
  return {
    event: null,
    participants: {
      totalRegistered: 0,
      activeConfirmed: 0,
      activeNonBaja: 0,
      preInscritos: 0,
      listaEspera: 0,
      bajas: 0,
      retentionRatePct: 0,
      byRole: { JOVEN: 0, DIRIGENTE: 0, IST: 0, CMT: 0 },
      byStatus: {
        CONFIRMADO: 0,
        PRE_INSCRITO: 0,
        LISTA_ESPERA: 0,
        RETIRADO: 0,
      },
    },
    organization: {
      totalUnits: 0,
      totalPatrols: 0,
      unitEligibleCount: 0,
      assignedToUnitCount: 0,
      unitCoveragePct: 0,
      unassignedUnitCount: 0,
      youthCount: 0,
      assignedToPatrolCount: 0,
      patrolCoveragePct: 0,
      unassignedPatrolCount: 0,
      avgPerUnit: 0,
      avgPerPatrol: 0,
      units: [],
    },
    finance: {
      currency,
      totalProjected: 0,
      totalCollected: 0,
      bajaCollected: 0,
      totalOutstanding: 0,
      totalOverdue: 0,
      collectionPct: 0,
      counts: { completado: 0, alDia: 0, enMora: 0, baja: 0 },
      pendingReviewCount: 0,
      pendingReviewAmount: 0,
      paymentsLast30DaysCount: 0,
      paymentsLast30DaysAmount: 0,
    },
    kit: {
      totalActiveParticipants: 0,
      completedParticipants: 0,
      partialParticipants: 0,
      pendingParticipants: 0,
      completionPct: 0,
      requiredItemsCount: 0,
      totalActiveItemsCount: 0,
      itemsProgress: [],
      uniformSheet: { informedCount: 0, missingCount: 0, informedPct: 0 },
    },
    medical: {
      totalActive: 0,
      verified: 0,
      completed: 0,
      pending: 0,
      completionPct: 0,
      alerts: {
        severeAllergies: 0,
        epiPen: 0,
        coldChain: 0,
        chronicConditions: 0,
        regularMedication: 0,
        missingConsent: 0,
      },
    },
    bulkEmail: {
      totalCampaigns: 0,
      totalRecipients: 0,
      totalSent: 0,
      totalFailed: 0,
      totalSkipped: 0,
      totalOpened: 0,
      overallSuccessRate: 0,
      overallOpenRate: 0,
      recentCampaigns: [],
    },
    crm: {
      total: 0,
      openTotal: 0,
      unassignedOpen: 0,
      myPending: 0,
      unassociatedEmailsCount: 0,
      byStatus: emptyCrmStatusCounts(),
      byPriority: { URGENTE: 0, ALTA: 0, MEDIA: 0, BAJA: 0 },
      byCategory: {},
      byUser: [],
    },
    strategic: {
      polandRegistration: { registered: 0, notRegistered: 0, pct: 0 },
      portalAdoption: { activeUsersCount: 0, pct: 0 },
      documents: { publishedCount: 0, totalDownloads: 0 },
      byTerritorium: [],
      topScoutZones: [],
    },
  };
}

/**
 * GET /api/panel
 * Returns aggregated executive KPIs across participants, units/patrols,
 * finance, kit sizing, medical records, bulk emails, CRM tickets (by status & user),
 * and strategic event readiness metrics.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const paramEventId = searchParams.get('eventId');

    const { eventId: activeEventId, forbidden } = await resolveAuthorizedEventId(
      user,
      paramEventId
    );

    if (forbidden) {
      return NextResponse.json(
        { error: 'No tienes acceso al evento solicitado' },
        { status: 403 }
      );
    }

    if (!activeEventId) {
      return NextResponse.json(buildEmptyDashboard());
    }

    if (!getEventPermissions(user, activeEventId).canView) {
      return NextResponse.json(
        { error: 'No tienes permisos para visualizar este panel' },
        { status: 403 }
      );
    }

    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const [
      event,
      participants,
      activeKitItems,
      pendingReviewAgg,
      last30dPaymentsAgg,
      bulkCampaigns,
      incidents,
      unassociatedEmailsCount,
      portalUsedLinks,
      docsAgg,
    ] = await Promise.all([
      prisma.event.findUnique({
        where: { id: activeEventId },
        select: {
          id: true,
          code: true,
          name: true,
          shortName: true,
          currency: true,
          country: true,
          city: true,
          flagEmoji: true,
          startDate: true,
          endDate: true,
        },
      }),
      prisma.participant.findMany({
        where: { eventId: activeEventId },
        select: {
          id: true,
          status: true,
          contingentRole: true,
          unit: true,
          unitName: true,
          patrol: true,
          patrolName: true,
          patrolCode: true,
          territorium: true,
          scoutZone: true,
          polandRegistered: true,
          uniformSize: true,
          targetFeeUSD: true,
          totalPaidSheet: true,
          debtFinalUSD: true,
          debtToDateUSD: true,
          financialStatusSheet: true,
          plan: { select: { totalAmount: true } },
          payments: {
            where: { verificationStatus: 'APPROVED' },
            select: { amount: true },
          },
          medicalRecord: {
            select: {
              completionStatus: true,
              hasSevereAllergies: true,
              carriesEpiPen: true,
              requiresColdChainMedication: true,
              hasChronicConditions: true,
              takesRegularMedication: true,
              emergencyTreatmentConsent: true,
            },
          },
          kitSizes: {
            select: { kitItemId: true, size: true },
          },
        },
      }),
      ensureDefaultEventKitItems(activeEventId),
      prisma.payment.aggregate({
        where: {
          participant: { eventId: activeEventId },
          verificationStatus: 'PENDING_REVIEW',
        },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      prisma.payment.aggregate({
        where: {
          participant: { eventId: activeEventId },
          verificationStatus: 'APPROVED',
          paymentDate: { gte: thirtyDaysAgo },
          amount: { gt: 0 },
        },
        _count: { _all: true },
        _sum: { amount: true },
      }),
      prisma.bulkEmailCampaign.findMany({
        where: { eventId: activeEventId },
        orderBy: { createdAt: 'desc' },
        include: {
          createdBy: { select: { name: true } },
        },
      }),
      prisma.incident.findMany({
        where: { eventId: activeEventId },
        select: {
          status: true,
          priority: true,
          category: true,
          assignedToId: true,
          assignedTo: { select: { id: true, name: true, email: true } },
        },
      }),
      prisma.emailMessage.count({
        where: { eventId: activeEventId, participantId: null, deletedAt: null },
      }),
      prisma.participantMagicLink.findMany({
        where: {
          usedAt: { not: null },
          participant: { eventId: activeEventId, status: { not: 'RETIRADO' } },
        },
        distinct: ['participantId'],
        select: { participantId: true },
      }),
      prisma.eventDocument.aggregate({
        where: { eventId: activeEventId, isPublished: true },
        _count: { _all: true },
        _sum: { downloadCount: true },
      }),
    ]);

    if (!event) {
      return NextResponse.json(buildEmptyDashboard());
    }

    const daysToStart = event.startDate
      ? Math.ceil((event.startDate.getTime() - Date.now()) / 86400000)
      : null;

    // 1. Participant, Finance, Org, Kit, Medical & Strategic aggregations
    const roleCounts = { JOVEN: 0, DIRIGENTE: 0, IST: 0, CMT: 0 };
    const statusCounts = {
      CONFIRMADO: 0,
      PRE_INSCRITO: 0,
      LISTA_ESPERA: 0,
      RETIRADO: 0,
    };

    let activeConfirmed = 0;
    let activeNonBaja = 0;
    let bajas = 0;

    let totalProjected = 0;
    let totalCollected = 0;
    let bajaCollected = 0;
    let totalOutstanding = 0;
    let totalOverdue = 0;
    let countCompletado = 0;
    let countAlDia = 0;
    let countEnMora = 0;

    let unitEligibleCount = 0;
    let assignedToUnitCount = 0;
    let youthCount = 0;
    let assignedToPatrolCount = 0;
    const allDistinctPatrols = new Set<string>();
    const unitMap = new Map<
      string,
      {
        name: string;
        total: number;
        jovenes: number;
        dirigentes: number;
        otros: number;
        patrols: Set<string>;
      }
    >();

    const activeItemIds = new Set(activeKitItems.map((item) => item.id));
    const requiredItemIds = activeKitItems
      .filter((item) => item.isRequired)
      .map((item) => item.id);
    const kitItemCounts = new Map<string, number>();
    let kitCompleted = 0;
    let kitPartial = 0;
    let kitPending = 0;
    let uniformInformedCount = 0;

    let medVerified = 0;
    let medCompleted = 0;
    let medPending = 0;
    let severeAllergies = 0;
    let epiPen = 0;
    let coldChain = 0;
    let chronicConditions = 0;
    let regularMedication = 0;
    let missingConsent = 0;

    let polandRegisteredCount = 0;
    const territoriumMap = new Map<string, number>();
    const scoutZoneMap = new Map<string, number>();

    for (const p of participants) {
      const fStatus = (p.financialStatusSheet || '').toUpperCase();
      const pStatusUpper = (p.status || '').toUpperCase();
      const isBaja =
        p.status === 'RETIRADO' ||
        pStatusUpper.includes('BAJA') ||
        pStatusUpper.includes('RETIRAD') ||
        fStatus.includes('BAJA');

      const realPaid =
        p.totalPaidSheet !== null && p.totalPaidSheet !== undefined
          ? p.totalPaidSheet
          : p.payments.reduce((acc, pay) => acc + pay.amount, 0);

      if (isBaja) {
        bajas += 1;
        statusCounts.RETIRADO += 1;
        bajaCollected += realPaid;
        totalCollected += realPaid;
        if (p.targetFeeUSD !== null && p.targetFeeUSD !== undefined) {
          totalProjected += p.targetFeeUSD;
        }
        continue;
      }

      activeNonBaja += 1;
      if (p.status in statusCounts) {
        statusCounts[p.status as keyof typeof statusCounts] += 1;
      }
      if (p.status === 'CONFIRMADO') {
        activeConfirmed += 1;
      }

      const roleKey = normalizeRoleKey(p.contingentRole);
      roleCounts[roleKey] = (roleCounts[roleKey] || 0) + 1;

      // Finance on non-baja
      if (fStatus.includes('TOTAL') || fStatus.includes('COMPLETO') || fStatus.includes('SOBREPAGO')) {
        countCompletado += 1;
      } else if (fStatus.includes('MOROS')) {
        countEnMora += 1;
      } else if (fStatus.includes('DÍA') || fStatus.includes('DIA') || fStatus.includes('ADEUDA')) {
        countAlDia += 1;
      } else {
        countEnMora += 1;
      }

      const target =
        p.targetFeeUSD !== null && p.targetFeeUSD !== undefined
          ? p.targetFeeUSD
          : p.plan?.totalAmount ?? 0;
      const debt =
        p.debtFinalUSD !== null && p.debtFinalUSD !== undefined
          ? p.debtFinalUSD
          : Math.max(0, target - realPaid);
      const overdue = p.debtToDateUSD ?? 0;

      totalProjected += target;
      totalCollected += realPaid;
      totalOutstanding += debt;
      totalOverdue += overdue;

      // Organization: units & patrols
      const unitLabel = cleanOrgLabel(p.unitName) || cleanOrgLabel(p.unit);
      const patrolLabel =
        cleanOrgLabel(p.patrolName) ||
        cleanOrgLabel(p.patrol) ||
        cleanOrgLabel(p.patrolCode);

      if (roleKey === 'JOVEN' || roleKey === 'DIRIGENTE') {
        unitEligibleCount += 1;
        if (unitLabel && !isSupportUnit(unitLabel)) {
          assignedToUnitCount += 1;
        }
      }

      if (roleKey === 'JOVEN') {
        youthCount += 1;
        if (patrolLabel) {
          assignedToPatrolCount += 1;
        }
      }

      if (patrolLabel) {
        allDistinctPatrols.add(patrolLabel);
      }

      if (unitLabel && !isSupportUnit(unitLabel)) {
        let entry = unitMap.get(unitLabel);
        if (!entry) {
          entry = {
            name: unitLabel,
            total: 0,
            jovenes: 0,
            dirigentes: 0,
            otros: 0,
            patrols: new Set<string>(),
          };
          unitMap.set(unitLabel, entry);
        }
        entry.total += 1;
        if (roleKey === 'JOVEN') entry.jovenes += 1;
        else if (roleKey === 'DIRIGENTE') entry.dirigentes += 1;
        else entry.otros += 1;

        if (patrolLabel) {
          entry.patrols.add(patrolLabel);
        }
      }

      // Kit sizing
      const activeSelections = p.kitSizes.filter(
        (sel) => activeItemIds.has(sel.kitItemId) && sel.size.trim().length > 0
      );
      const selectedActiveIds = new Set(
        activeSelections.map((sel) => sel.kitItemId)
      );
      for (const itemId of selectedActiveIds) {
        kitItemCounts.set(itemId, (kitItemCounts.get(itemId) || 0) + 1);
      }

      if (activeSelections.length === 0) {
        kitPending += 1;
      } else if (
        requiredItemIds.length === 0 ||
        requiredItemIds.every((reqId) => selectedActiveIds.has(reqId))
      ) {
        kitCompleted += 1;
      } else {
        kitPartial += 1;
      }

      if (
        p.uniformSize &&
        p.uniformSize.trim() &&
        !/^(sin talla|n\/?a|-+|pendiente)$/i.test(p.uniformSize.trim())
      ) {
        uniformInformedCount += 1;
      }

      // Medical records
      const med = p.medicalRecord;
      if (med?.completionStatus === 'VERIFIED') {
        medVerified += 1;
      } else if (med?.completionStatus === 'COMPLETED') {
        medCompleted += 1;
      } else {
        medPending += 1;
      }

      if (med?.hasSevereAllergies) severeAllergies += 1;
      if (med?.carriesEpiPen) epiPen += 1;
      if (med?.requiresColdChainMedication) coldChain += 1;
      if (med?.hasChronicConditions) chronicConditions += 1;
      if (med?.takesRegularMedication) regularMedication += 1;
      if (!med?.emergencyTreatmentConsent) missingConsent += 1;

      // Strategic indicators
      if (
        p.polandRegistered &&
        /^s[ií]/i.test(p.polandRegistered.trim())
      ) {
        polandRegisteredCount += 1;
      }

      const terrLabel = cleanOrgLabel(p.territorium) || 'Sin especificar';
      territoriumMap.set(terrLabel, (territoriumMap.get(terrLabel) || 0) + 1);

      const zoneLabel = cleanOrgLabel(p.scoutZone);
      if (zoneLabel) {
        scoutZoneMap.set(zoneLabel, (scoutZoneMap.get(zoneLabel) || 0) + 1);
      }
    }

    totalProjected = round2(totalProjected);
    totalCollected = round2(totalCollected);
    bajaCollected = round2(bajaCollected);
    totalOutstanding = round2(totalOutstanding);
    totalOverdue = round2(totalOverdue);

    const unitsList: PanelUnitRow[] = Array.from(unitMap.values())
      .map((u) => ({
        name: u.name,
        total: u.total,
        jovenes: u.jovenes,
        dirigentes: u.dirigentes,
        otros: u.otros,
        patrolsCount: u.patrols.size,
        targetSize: 40,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));

    // Bulk email totals
    let bulkRecipients = 0;
    let bulkSent = 0;
    let bulkFailed = 0;
    let bulkSkipped = 0;
    let bulkOpened = 0;

    const recentCampaigns = bulkCampaigns.slice(0, 5).map((c) => {
      bulkRecipients += c.totalRecipients;
      bulkSent += c.sentCount;
      bulkFailed += c.failedCount;
      bulkSkipped += c.skippedCount;
      bulkOpened += c.openedCount;
      return {
        id: c.id,
        subjectTemplate: c.subjectTemplate,
        createdAt: c.createdAt.toISOString(),
        status: c.status,
        sentCount: c.sentCount,
        failedCount: c.failedCount,
        openedCount: c.openedCount,
        openRate: round1Pct(c.openedCount, c.sentCount),
        createdByName: c.createdBy?.name || null,
      };
    });

    for (let i = 5; i < bulkCampaigns.length; i++) {
      const c = bulkCampaigns[i];
      bulkRecipients += c.totalRecipients;
      bulkSent += c.sentCount;
      bulkFailed += c.failedCount;
      bulkSkipped += c.skippedCount;
      bulkOpened += c.openedCount;
    }

    // CRM tickets by status & user
    const byStatus = emptyCrmStatusCounts();
    const byPriority = { URGENTE: 0, ALTA: 0, MEDIA: 0, BAJA: 0 };
    const byCategory: Record<string, number> = {};
    const pendingStatuses = new Set([
      'ABIERTA',
      'EN_PROCESO',
      'ESPERANDO_RESPUESTA',
    ]);
    let openTotal = 0;
    let unassignedOpen = 0;
    let myPending = 0;

    const crmUserMap = new Map<string, PanelCrmUserRow>();

    for (const inc of incidents) {
      const statusKey = (
        inc.status in byStatus ? inc.status : 'ABIERTA'
      ) as keyof PanelCrmStatusCounts;
      byStatus[statusKey] += 1;

      if (inc.priority in byPriority) {
        byPriority[inc.priority as keyof typeof byPriority] += 1;
      }

      byCategory[inc.category] = (byCategory[inc.category] || 0) + 1;

      const isOpen = pendingStatuses.has(inc.status);
      if (isOpen) {
        openTotal += 1;
        if (!inc.assignedToId) unassignedOpen += 1;
        if (inc.assignedToId === user.id) myPending += 1;
      }

      const mapKey = inc.assignedToId || '__UNASSIGNED__';
      let uRow = crmUserMap.get(mapKey);
      if (!uRow) {
        uRow = {
          userId: inc.assignedToId || null,
          userName: inc.assignedTo?.name || 'Sin asignar',
          userEmail: inc.assignedTo?.email || null,
          isUnassigned: !inc.assignedToId,
          total: 0,
          openCount: 0,
          counts: emptyCrmStatusCounts(),
        };
        crmUserMap.set(mapKey, uRow);
      }

      uRow.total += 1;
      if (isOpen) uRow.openCount += 1;
      uRow.counts[statusKey] += 1;
    }

    const byUser = Array.from(crmUserMap.values()).sort((a, b) => {
      if (b.total !== a.total) return b.total - a.total;
      if (a.isUnassigned !== b.isUnassigned) return a.isUnassigned ? 1 : -1;
      return a.userName.localeCompare(b.userName, 'es');
    });

    const toDistribution = (
      map: Map<string, number>,
      limit?: number
    ): PanelDistributionRow[] => {
      const sorted = Array.from(map.entries())
        .map(([name, count]) => ({
          name,
          count,
          pct: round1Pct(count, activeNonBaja),
        }))
        .sort((a, b) => b.count - a.count);
      return limit ? sorted.slice(0, limit) : sorted;
    };

    const payload: PanelDashboardDTO = {
      event: {
        id: event.id,
        code: event.code,
        name: event.name,
        shortName: event.shortName,
        currency: event.currency,
        country: event.country,
        city: event.city,
        flagEmoji: event.flagEmoji,
        startDate: event.startDate ? event.startDate.toISOString() : null,
        endDate: event.endDate ? event.endDate.toISOString() : null,
        daysToStart,
      },
      participants: {
        totalRegistered: participants.length,
        activeConfirmed,
        activeNonBaja,
        preInscritos: statusCounts.PRE_INSCRITO,
        listaEspera: statusCounts.LISTA_ESPERA,
        bajas,
        retentionRatePct: round1Pct(activeNonBaja, participants.length),
        byRole: roleCounts,
        byStatus: statusCounts,
      },
      organization: {
        totalUnits: unitsList.length,
        totalPatrols: allDistinctPatrols.size,
        unitEligibleCount,
        assignedToUnitCount,
        unitCoveragePct: round1Pct(assignedToUnitCount, unitEligibleCount),
        unassignedUnitCount: Math.max(
          0,
          unitEligibleCount - assignedToUnitCount
        ),
        youthCount,
        assignedToPatrolCount,
        patrolCoveragePct: round1Pct(assignedToPatrolCount, youthCount),
        unassignedPatrolCount: Math.max(0, youthCount - assignedToPatrolCount),
        avgPerUnit:
          unitsList.length > 0
            ? Math.round((assignedToUnitCount / unitsList.length) * 10) / 10
            : 0,
        avgPerPatrol:
          allDistinctPatrols.size > 0
            ? Math.round(
                (assignedToPatrolCount / allDistinctPatrols.size) * 10
              ) / 10
            : 0,
        units: unitsList,
      },
      finance: {
        currency: event.currency,
        totalProjected,
        totalCollected,
        bajaCollected,
        totalOutstanding,
        totalOverdue,
        collectionPct: round1Pct(totalCollected, totalProjected),
        counts: {
          completado: countCompletado,
          alDia: countAlDia,
          enMora: countEnMora,
          baja: bajas,
        },
        pendingReviewCount: pendingReviewAgg._count._all,
        pendingReviewAmount: round2(pendingReviewAgg._sum.amount || 0),
        paymentsLast30DaysCount: last30dPaymentsAgg._count._all,
        paymentsLast30DaysAmount: round2(last30dPaymentsAgg._sum.amount || 0),
      },
      kit: {
        totalActiveParticipants: activeNonBaja,
        completedParticipants: kitCompleted,
        partialParticipants: kitPartial,
        pendingParticipants: kitPending,
        completionPct: round1Pct(kitCompleted, activeNonBaja),
        requiredItemsCount: requiredItemIds.length,
        totalActiveItemsCount: activeKitItems.length,
        itemsProgress: activeKitItems.map((item) => {
          const confirmedCount = kitItemCounts.get(item.id) || 0;
          return {
            id: item.id,
            code: item.code,
            name: item.name,
            category: item.category,
            isRequired: item.isRequired,
            confirmedCount,
            completionPct: round1Pct(confirmedCount, activeNonBaja),
          };
        }),
        uniformSheet: {
          informedCount: uniformInformedCount,
          missingCount: Math.max(0, activeNonBaja - uniformInformedCount),
          informedPct: round1Pct(uniformInformedCount, activeNonBaja),
        },
      },
      medical: {
        totalActive: activeNonBaja,
        verified: medVerified,
        completed: medCompleted,
        pending: medPending,
        completionPct: round1Pct(medVerified + medCompleted, activeNonBaja),
        alerts: {
          severeAllergies,
          epiPen,
          coldChain,
          chronicConditions,
          regularMedication,
          missingConsent,
        },
      },
      bulkEmail: {
        totalCampaigns: bulkCampaigns.length,
        totalRecipients: bulkRecipients,
        totalSent: bulkSent,
        totalFailed: bulkFailed,
        totalSkipped: bulkSkipped,
        totalOpened: bulkOpened,
        overallSuccessRate: round1Pct(bulkSent, bulkSent + bulkFailed),
        overallOpenRate: round1Pct(bulkOpened, bulkSent),
        recentCampaigns,
      },
      crm: {
        total: incidents.length,
        openTotal,
        unassignedOpen,
        myPending,
        unassociatedEmailsCount,
        byStatus,
        byPriority,
        byCategory,
        byUser,
      },
      strategic: {
        polandRegistration: {
          registered: polandRegisteredCount,
          notRegistered: Math.max(0, activeNonBaja - polandRegisteredCount),
          pct: round1Pct(polandRegisteredCount, activeNonBaja),
        },
        portalAdoption: {
          activeUsersCount: portalUsedLinks.length,
          pct: round1Pct(portalUsedLinks.length, activeNonBaja),
        },
        documents: {
          publishedCount: docsAgg._count._all,
          totalDownloads: docsAgg._sum.downloadCount || 0,
        },
        byTerritorium: toDistribution(territoriumMap),
        topScoutZones: toDistribution(scoutZoneMap, 8),
      },
    };

    return NextResponse.json(payload);
  } catch (error: unknown) {
    return apiErrorResponse(
      error,
      'Error al calcular los indicadores del panel ejecutivo'
    );
  }
}
