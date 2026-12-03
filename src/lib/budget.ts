export type BudgetCurrency = 'USD' | 'CLP';
export type BudgetKind = 'INCOME' | 'EXPENSE';

export const BUDGET_CURRENCIES: BudgetCurrency[] = ['USD', 'CLP'];

export const TRANSACTION_STATUSES = [
  'BORRADOR',
  'SOLICITADO',
  'APROBADO',
  'CERRADO',
  'RECHAZADO',
] as const;

export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

export const EXECUTED_TRANSACTION_STATUSES = new Set<string>(['APROBADO', 'CERRADO']);
export const COMMITTED_TRANSACTION_STATUSES = new Set<string>(['BORRADOR', 'SOLICITADO']);

export const CASH_ADVANCE_STATUSES = [
  'BORRADOR',
  'SOLICITADO',
  'APROBADO',
  'ENTREGADO',
  'RENDIDO',
  'CERRADO',
  'RECHAZADO',
] as const;

export type CashAdvanceStatus = (typeof CASH_ADVANCE_STATUSES)[number];

export const DOCUMENT_TYPES = [
  'BOLETA',
  'FACTURA',
  'TRANSFERENCIA',
  'COMPROBANTE',
  'RECIBO',
  'OTRO',
] as const;

/**
 * Converts an amount in `currency` to the budget's `baseCurrency`.
 * `exchangeRate` always represents CLP per 1 USD (e.g. 950) when currencies differ.
 */
export function computeBaseAmount(
  originalAmount: number,
  currency: string,
  baseCurrency: string,
  exchangeRate?: number | null
): { baseAmount: number; effectiveRate: number } {
  const cleanAmount = Number(originalAmount) || 0;
  const src = currency.toUpperCase();
  const dst = baseCurrency.toUpperCase();

  if (src === dst) {
    return {
      baseAmount: Math.round(cleanAmount * 100) / 100,
      effectiveRate: 1,
    };
  }

  const rate = Number(exchangeRate);
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new Error(
      `Se requiere un tipo de cambio válido (> 0) para convertir de ${src} a ${dst}.`
    );
  }

  if (src === 'CLP' && dst === 'USD') {
    return {
      baseAmount: Math.round((cleanAmount / rate) * 100) / 100,
      effectiveRate: rate,
    };
  }

  if (src === 'USD' && dst === 'CLP') {
    return {
      baseAmount: Math.round(cleanAmount * rate * 100) / 100,
      effectiveRate: rate,
    };
  }

  return {
    baseAmount: Math.round(cleanAmount * 100) / 100,
    effectiveRate: rate,
  };
}

export function formatBudgetMoney(amount: number, currency: string = 'USD'): string {
  const cur = currency.toUpperCase() === 'CLP' ? 'CLP' : 'USD';
  if (cur === 'CLP') {
    return new Intl.NumberFormat('es-CL', {
      style: 'currency',
      currency: 'CLP',
      maximumFractionDigits: 0,
    }).format(Math.round(amount || 0));
  }
  return new Intl.NumberFormat('es-CL', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount || 0);
}

export interface StarterNodeSeed {
  code: string;
  name: string;
  kind: BudgetKind;
  children: Array<{
    code: string;
    name: string;
    children: Array<{
      code: string;
      name: string;
      plannedAmount: number;
      linksParticipantPayments?: boolean;
    }>;
  }>;
}

export const DEFAULT_BUDGET_TEMPLATE: StarterNodeSeed[] = [
  {
    code: '1',
    name: 'Ingresos',
    kind: 'INCOME',
    children: [
      {
        code: '1.1',
        name: 'Cuotas y Aportes de Participantes',
        children: [
          {
            code: '1.1.1',
            name: 'Cuotas de Participantes (Pagos Verificados)',
            plannedAmount: 0,
            linksParticipantPayments: true,
          },
          {
            code: '1.1.2',
            name: 'Otros Ingresos / Aportes Extraordinarios',
            plannedAmount: 0,
          },
        ],
      },
      {
        code: '1.2',
        name: 'Auspicios y Subvenciones',
        children: [
          {
            code: '1.2.1',
            name: 'Aportes Institucionales / Auspicios',
            plannedAmount: 0,
          },
        ],
      },
    ],
  },
  {
    code: '2',
    name: 'Egresos',
    kind: 'EXPENSE',
    children: [
      {
        code: '2.1',
        name: 'Inscripción Internacional y Cuota Evento',
        children: [
          {
            code: '2.1.1',
            name: 'Cuota Oficial Organización Mundial',
            plannedAmount: 0,
          },
        ],
      },
      {
        code: '2.2',
        name: 'Transporte y Logística',
        children: [
          {
            code: '2.2.1',
            name: 'Pasajes Aéreos y Traslados',
            plannedAmount: 0,
          },
          {
            code: '2.2.2',
            name: 'Seguros de Viaje y Asistencia',
            plannedAmount: 0,
          },
        ],
      },
      {
        code: '2.3',
        name: 'Equipamiento y Operación',
        children: [
          {
            code: '2.3.1',
            name: 'Kit Delegación, Uniformes e Insignias',
            plannedAmount: 0,
          },
          {
            code: '2.3.2',
            name: 'Gastos Operacionales y Administración',
            plannedAmount: 0,
          },
        ],
      },
    ],
  },
];
