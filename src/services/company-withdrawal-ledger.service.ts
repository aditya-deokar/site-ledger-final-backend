import { prisma } from '../db/prisma.js'
import {
  derivePaymentStatus,
  getCompanyWithdrawalPaidTotal,
  sumLedgerAmountsForDirection,
  type LedgerReadDb,
} from './ledger-read.service.js'
import { toMoneyNumber } from '../utils/money.js'

export { getCompanyWithdrawalPaidTotal } from './ledger-read.service.js'

export function deriveCompanyWithdrawalPaymentStatus(
  amount: number | string | { toString(): string },
  paidTotal: number,
): 'PENDING' | 'PARTIAL' | 'COMPLETED' {
  return derivePaymentStatus(toMoneyNumber(amount), paidTotal)
}

export async function getCompanyWithdrawalRemaining(
  withdrawalId: string,
  tx?: LedgerReadDb,
): Promise<number> {
  const db = tx ?? prisma
  const withdrawal = await db.companyWithdrawal.findUnique({
    where: { id: withdrawalId },
    select: { amount: true },
  })

  if (!withdrawal) {
    throw new Error('COMPANY_WITHDRAWAL_NOT_FOUND')
  }

  const paidTotal = await getCompanyWithdrawalPaidTotal(withdrawalId, db)
  return toMoneyNumber(withdrawal.amount) - paidTotal
}

export function mapCompanyWithdrawalLedgerFields(
  amount: number | string | { toString(): string },
  ledgerEntries: Array<{ amount: number | string | { toString(): string }; postedAt: Date; direction: 'IN' | 'OUT' }>,
) {
  const amountPaid = sumLedgerAmountsForDirection(ledgerEntries, 'OUT')
  const normalizedAmount = toMoneyNumber(amount)
  const remaining = normalizedAmount - amountPaid
  const paymentStatus = deriveCompanyWithdrawalPaymentStatus(normalizedAmount, amountPaid)
  const paymentDate = ledgerEntries.length > 0 ? ledgerEntries[0].postedAt.toISOString() : null

  return {
    amountPaid,
    remaining,
    paymentStatus,
    paymentDate,
  }
}
