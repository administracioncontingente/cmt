import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import {
  getCurrentUser,
  getEventPermissions,
  resolveAuthorizedEventId,
} from '@/lib/auth';
import { apiErrorResponse } from '@/lib/apiUtils';
import {
  BUDGET_CURRENCIES,
  COMMITTED_TRANSACTION_STATUSES,
  DEFAULT_BUDGET_TEMPLATE,
  EXECUTED_TRANSACTION_STATUSES,
} from '@/lib/budget';

export interface BudgetNodeTreeItem {
  id: string;
  versionId: string;
  parentId: string | null;
  level: number;
  kind: string;
  code: string | null;
  name: string;
  description: string | null;
  sortOrder: number;
  plannedAmount: number;
  linksParticipantPayments: boolean;
  executedAmount: number;
  committedAmount: number;
  projectedAmount: number;
  variance: number;
  executionPct: number;
  children: BudgetNodeTreeItem[];
}

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const requestedEventId = searchParams.get('eventId');
  const requestedVersionId = searchParams.get('versionId');

  try {
    const { eventId, forbidden } = await resolveAuthorizedEventId(
      user,
      requestedEventId
    );
    if (forbidden || !eventId) {
      return NextResponse.json(
        { error: 'No tienes acceso a este evento' },
        { status: 403 }
      );
    }

    const permissions = getEventPermissions(user, eventId);
    if (!permissions.canView) {
      return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });
    }

    const event = await prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, code: true, name: true, currency: true },
    });
    if (!event) {
      return NextResponse.json({ error: 'Evento no encontrado' }, { status: 404 });
    }

    const versions = await prisma.budgetVersion.findMany({
      where: { eventId },
      orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
      include: {
        createdBy: { select: { id: true, name: true } },
        _count: { select: { nodes: true } },
      },
    });

    const selectedVersion =
      (requestedVersionId
        ? versions.find((v) => v.id === requestedVersionId)
        : null) ||
      versions.find((v) => v.isActive) ||
      versions[0] ||
      null;

    const [paymentStats, transactions, cashAdvances] = await Promise.all([
      prisma.payment.groupBy({
        by: ['verificationStatus'],
        where: { participant: { eventId } },
        _sum: { amount: true },
        _count: true,
      }),
      prisma.budgetTransaction.findMany({
        where: { eventId },
        select: {
          id: true,
          nodeId: true,
          type: true,
          status: true,
          baseAmount: true,
        },
      }),
      prisma.cashAdvance.findMany({
        where: { eventId },
        select: {
          id: true,
          status: true,
          baseAmount: true,
          items: {
            select: {
              id: true,
              nodeId: true,
              status: true,
              baseAmount: true,
            },
          },
        },
      }),
    ]);

    let verifiedTotal = 0;
    let verifiedCount = 0;
    let pendingTotal = 0;
    let pendingCount = 0;
    for (const row of paymentStats) {
      if (row.verificationStatus === 'APPROVED') {
        verifiedTotal = Number(row._sum.amount || 0);
        verifiedCount = row._count;
      } else if (row.verificationStatus === 'PENDING_REVIEW') {
        pendingTotal = Number(row._sum.amount || 0);
        pendingCount = row._count;
      }
    }

    let tree: BudgetNodeTreeItem[] = [];
    const kpis = {
      totalPlannedIncome: 0,
      totalExecutedIncome: 0,
      totalCommittedIncome: 0,
      totalPendingParticipantIncome: pendingTotal,
      totalPlannedExpense: 0,
      totalExecutedExpense: 0,
      totalCommittedExpense: 0,
      netPlanned: 0,
      netExecuted: 0,
      activeAdvancesCount: 0,
      activeAdvancesDeliveredBase: 0,
    };

    for (const adv of cashAdvances) {
      if (adv.status === 'ENTREGADO') {
        kpis.activeAdvancesCount += 1;
        kpis.activeAdvancesDeliveredBase += Number(adv.baseAmount || 0);
      }
    }

    if (selectedVersion) {
      const rawNodes = await prisma.budgetNode.findMany({
        where: { versionId: selectedVersion.id },
        orderBy: [{ level: 'asc' }, { sortOrder: 'asc' }, { code: 'asc' }, { name: 'asc' }],
      });

      const executedByNode = new Map<string, number>();
      const committedByNode = new Map<string, number>();

      for (const tx of transactions) {
        if (!tx.nodeId) continue;
        const amt = Number(tx.baseAmount || 0);
        if (EXECUTED_TRANSACTION_STATUSES.has(tx.status)) {
          executedByNode.set(tx.nodeId, (executedByNode.get(tx.nodeId) || 0) + amt);
        } else if (COMMITTED_TRANSACTION_STATUSES.has(tx.status)) {
          committedByNode.set(tx.nodeId, (committedByNode.get(tx.nodeId) || 0) + amt);
        }
      }

      for (const adv of cashAdvances) {
        const isSettled = adv.status === 'RENDIDO' || adv.status === 'CERRADO';
        const isDelivered = adv.status === 'ENTREGADO' || adv.status === 'APROBADO';
        for (const item of adv.items) {
          if (!item.nodeId || item.status === 'RECHAZADO') continue;
          const amt = Number(item.baseAmount || 0);
          if (isSettled && item.status === 'APROBADO') {
            executedByNode.set(item.nodeId, (executedByNode.get(item.nodeId) || 0) + amt);
          } else if (isDelivered || (isSettled && item.status === 'PENDIENTE')) {
            committedByNode.set(item.nodeId, (committedByNode.get(item.nodeId) || 0) + amt);
          }
        }
      }

      const nodeMap = new Map<string, BudgetNodeTreeItem>();
      for (const n of rawNodes) {
        const isLeaf = n.level === 3;
        let exec = isLeaf ? executedByNode.get(n.id) || 0 : 0;
        const comm = isLeaf ? committedByNode.get(n.id) || 0 : 0;
        let proj = 0;
        if (isLeaf && n.linksParticipantPayments && n.kind === 'INCOME') {
          exec += verifiedTotal;
          proj += pendingTotal;
        }
        nodeMap.set(n.id, {
          id: n.id,
          versionId: n.versionId,
          parentId: n.parentId,
          level: n.level,
          kind: n.kind,
          code: n.code,
          name: n.name,
          description: n.description,
          sortOrder: n.sortOrder,
          plannedAmount: Number(n.plannedAmount || 0),
          linksParticipantPayments: n.linksParticipantPayments,
          executedAmount: exec,
          committedAmount: comm,
          projectedAmount: proj,
          variance: Number(n.plannedAmount || 0) - exec,
          executionPct:
            n.plannedAmount > 0 ? Math.round((exec / n.plannedAmount) * 1000) / 10 : 0,
          children: [],
        });
      }

      const roots: BudgetNodeTreeItem[] = [];
      for (const node of nodeMap.values()) {
        if (node.parentId && nodeMap.has(node.parentId)) {
          nodeMap.get(node.parentId)!.children.push(node);
        } else if (node.level === 1) {
          roots.push(node);
        }
      }

      const rollup = (node: BudgetNodeTreeItem) => {
        if (node.children.length > 0) {
          for (const child of node.children) rollup(child);
          node.plannedAmount = node.children.reduce((s, c) => s + c.plannedAmount, 0);
          node.executedAmount = node.children.reduce((s, c) => s + c.executedAmount, 0);
          node.committedAmount = node.children.reduce((s, c) => s + c.committedAmount, 0);
          node.projectedAmount = node.children.reduce((s, c) => s + c.projectedAmount, 0);
        }
        node.variance = node.plannedAmount - node.executedAmount;
        node.executionPct =
          node.plannedAmount > 0
            ? Math.round((node.executedAmount / node.plannedAmount) * 1000) / 10
            : 0;
      };

      for (const root of roots) {
        rollup(root);
        if (root.kind === 'INCOME') {
          kpis.totalPlannedIncome += root.plannedAmount;
          kpis.totalExecutedIncome += root.executedAmount;
          kpis.totalCommittedIncome += root.committedAmount;
        } else {
          kpis.totalPlannedExpense += root.plannedAmount;
          kpis.totalExecutedExpense += root.executedAmount;
          kpis.totalCommittedExpense += root.committedAmount;
        }
      }

      kpis.netPlanned = kpis.totalPlannedIncome - kpis.totalPlannedExpense;
      kpis.netExecuted = kpis.totalExecutedIncome - kpis.totalExecutedExpense;
      tree = roots;
    }

    return NextResponse.json({
      event,
      permissions: {
        canView: permissions.canView,
        canManageFinance: permissions.canManageFinance,
        isEventAdmin: permissions.isEventAdmin,
        isSuperAdmin: permissions.isSuperAdmin,
      },
      versions,
      selectedVersion,
      tree,
      participantPaymentsSummary: {
        verifiedTotal,
        verifiedCount,
        pendingTotal,
        pendingCount,
        currency: event.currency,
      },
      kpis,
    });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al cargar el presupuesto');
  }
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    const body = (await req.json()) as {
      eventId?: string;
      name?: string;
      description?: string;
      baseCurrency?: string;
      cloneFromVersionId?: string | null;
      useStarterTemplate?: boolean;
      activateImmediately?: boolean;
    };

    const { eventId, forbidden } = await resolveAuthorizedEventId(user, body.eventId);
    if (forbidden || !eventId) {
      return NextResponse.json({ error: 'Sin acceso al evento' }, { status: 403 });
    }

    const perms = getEventPermissions(user, eventId);
    if (!perms.canManageFinance) {
      return NextResponse.json(
        { error: 'No tienes permisos para crear versiones de presupuesto' },
        { status: 403 }
      );
    }

    const name = body.name?.trim();
    if (!name) {
      return NextResponse.json(
        { error: 'El nombre de la versión es obligatorio' },
        { status: 400 }
      );
    }

    const baseCurrency = (body.baseCurrency || 'USD').toUpperCase();
    if (!BUDGET_CURRENCIES.includes(baseCurrency as 'USD' | 'CLP')) {
      return NextResponse.json(
        { error: 'Moneda base no soportada (usa USD o CLP)' },
        { status: 400 }
      );
    }

    const existingCount = await prisma.budgetVersion.count({ where: { eventId } });
    const shouldActivate =
      Boolean(body.activateImmediately && perms.isEventAdmin) ||
      (existingCount === 0 && perms.isEventAdmin);

    const created = await prisma.$transaction(async (tx) => {
      if (shouldActivate) {
        await tx.budgetVersion.updateMany({
          where: { eventId, isActive: true },
          data: { isActive: false },
        });
      }

      const version = await tx.budgetVersion.create({
        data: {
          eventId,
          name,
          description: body.description?.trim() || null,
          baseCurrency,
          isActive: shouldActivate,
          createdById: user.id,
          activatedAt: shouldActivate ? new Date() : null,
          activatedById: shouldActivate ? user.id : null,
        },
      });

      if (body.cloneFromVersionId) {
        const sourceNodes = await tx.budgetNode.findMany({
          where: { versionId: body.cloneFromVersionId, version: { eventId } },
          orderBy: [{ level: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
        });
        const idMap = new Map<string, string>();
        for (const n of sourceNodes) {
          const newParentId = n.parentId ? idMap.get(n.parentId) || null : null;
          const cloned = await tx.budgetNode.create({
            data: {
              versionId: version.id,
              parentId: newParentId,
              level: n.level,
              kind: n.kind,
              code: n.code,
              name: n.name,
              description: n.description,
              sortOrder: n.sortOrder,
              plannedAmount: n.plannedAmount,
              linksParticipantPayments: n.linksParticipantPayments,
            },
          });
          idMap.set(n.id, cloned.id);
        }
      } else if (body.useStarterTemplate !== false) {
        for (let i = 0; i < DEFAULT_BUDGET_TEMPLATE.length; i++) {
          const l1 = DEFAULT_BUDGET_TEMPLATE[i];
          const n1 = await tx.budgetNode.create({
            data: {
              versionId: version.id,
              level: 1,
              kind: l1.kind,
              code: l1.code,
              name: l1.name,
              sortOrder: i + 1,
            },
          });
          for (let j = 0; j < l1.children.length; j++) {
            const l2 = l1.children[j];
            const n2 = await tx.budgetNode.create({
              data: {
                versionId: version.id,
                parentId: n1.id,
                level: 2,
                kind: l1.kind,
                code: l2.code,
                name: l2.name,
                sortOrder: j + 1,
              },
            });
            for (let k = 0; k < l2.children.length; k++) {
              const l3 = l2.children[k];
              await tx.budgetNode.create({
                data: {
                  versionId: version.id,
                  parentId: n2.id,
                  level: 3,
                  kind: l1.kind,
                  code: l3.code,
                  name: l3.name,
                  plannedAmount: l3.plannedAmount,
                  linksParticipantPayments: Boolean(l3.linksParticipantPayments),
                  sortOrder: k + 1,
                },
              });
            }
          }
        }
      }

      return version;
    });

    return NextResponse.json({ version: created }, { status: 201 });
  } catch (error: unknown) {
    return apiErrorResponse(error, 'Error al crear la versión de presupuesto');
  }
}
