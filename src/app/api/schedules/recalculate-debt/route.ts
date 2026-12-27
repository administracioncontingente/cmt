import { handleSchedule } from '@vercel/schedules';
import { recalculateAllParticipantsFinancialSync } from '@/lib/paymentService';

export const maxDuration = 300;

/**
 * Private Vercel Schedule handler (daily 05:00 America/Santiago) that refreshes
 * cached financial summary fields (dueToDateUSD, debtToDateUSD, debtFinalUSD,
 * overpaymentUSD, totalPaidSheet, financialStatusSheet) for active participants.
 */
export const POST = handleSchedule(async (metadata) => {
  const result = await recalculateAllParticipantsFinancialSync();
  console.log(
    JSON.stringify({
      event: 'schedule.recalculate_debt_daily.completed',
      scheduleName: metadata.name,
      executionId: metadata.executionId,
      scheduledAt: metadata.scheduledAt.toISOString(),
      ...result,
    })
  );
});
