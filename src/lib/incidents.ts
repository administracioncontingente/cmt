import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

export const INCIDENT_CATEGORIES = [
  'FINANZAS',
  'CUOTAS_PAGOS',
  'REEMBOLSOS_TESORERIA',
  'FICHA_MEDICA',
  'PASAJES_LOGISTICA',
  'PATRULLAS_UNIDADES',
  'KIT_INDUMENTARIA',
  'SEGURO',
  'TRASPASO_CUPO',
  'CEDULA_LEGAL',
  'SOPORTE_PLATAFORMA',
  'ROSTERFY',
  'CONSULTA_GENERAL',
] as const;

export const INCIDENT_PRIORITIES = ['URGENTE', 'ALTA', 'MEDIA', 'BAJA'] as const;

export const INCIDENT_STATUSES = [
  'ABIERTA',
  'EN_PROCESO',
  'ESPERANDO_RESPUESTA',
  'RESUELTA',
  'CERRADA',
] as const;

export type IncidentCategory = (typeof INCIDENT_CATEGORIES)[number];
export type IncidentPriority = (typeof INCIDENT_PRIORITIES)[number];
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

/** Type guard for valid incident categories. */
export function isValidIncidentCategory(value: string): value is IncidentCategory {
  return (INCIDENT_CATEGORIES as readonly string[]).includes(value);
}

/** Type guard for valid incident priorities. */
export function isValidIncidentPriority(value: string): value is IncidentPriority {
  return (INCIDENT_PRIORITIES as readonly string[]).includes(value);
}

/** Type guard for valid incident statuses. */
export function isValidIncidentStatus(value: string): value is IncidentStatus {
  return (INCIDENT_STATUSES as readonly string[]).includes(value);
}

/**
 * Generates the next sequential ticket number for an event using an atomic event counter.
 * Avoids lexicographic sorting collisions once ticket numbers cross #1000.
 */
export async function generateUniqueTicketNumber(eventId: string): Promise<string> {
  return await prisma.$transaction(async (tx) => {
    const event = await tx.event.findUnique({
      where: { id: eventId },
      select: { code: true, nextTicketSeq: true },
    });

    const prefixKey = event?.code?.trim() || String(new Date().getFullYear());
    const prefix = `INC-${prefixKey}-`;

    let seq: number;
    if (!event || event.nextTicketSeq === 0) {
      const existingTickets = await tx.incident.findMany({
        where: { ticketNumber: { startsWith: prefix } },
        select: { ticketNumber: true },
      });
      let maxNum = 0;
      for (const row of existingTickets) {
        const suffix = row.ticketNumber.slice(prefix.length);
        if (/^\d+$/.test(suffix)) {
          const n = Number.parseInt(suffix, 10);
          if (Number.isFinite(n) && n > maxNum) {
            maxNum = n;
          }
        }
      }
      seq = maxNum + 1;
      if (event) {
        await tx.event.update({
          where: { id: eventId },
          data: { nextTicketSeq: seq },
          select: { id: true },
        });
      }
    } else {
      const updated = await tx.event.update({
        where: { id: eventId },
        data: { nextTicketSeq: { increment: 1 } },
        select: { nextTicketSeq: true },
      });
      seq = updated.nextTicketSeq;
    }

    return `${prefix}${String(seq).padStart(3, '0')}`;
  });
}

/**
 * Executes an incident creation callback with a fresh ticket number, retrying on P2002 unique collisions.
 */
export async function createIncidentWithUniqueTicket<T>(
  eventId: string,
  createFn: (ticketNumber: string) => Promise<T>,
  maxRetries = 5
): Promise<T> {
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    const ticketNumber = await generateUniqueTicketNumber(eventId);
    try {
      return await createFn(ticketNumber);
    } catch (err) {
      const isUniqueCollision =
        err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
      if (!isUniqueCollision || attempt === maxRetries - 1) {
        throw err;
      }
    }
  }

  throw new Error('No se pudo generar un número de ticket único');
}
