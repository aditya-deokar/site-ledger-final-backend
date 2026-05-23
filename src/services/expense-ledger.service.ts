import { prisma } from '../db/prisma.js'
import {
  derivePaymentStatus,
  getExpensePaidTotal,
  getSiteBalance,
  sumLedgerAmountsForDirection,
  type LedgerReadDb,
} from './ledger-read.service.js'
import { toMoneyNumber } from '../utils/money.js'

export { getExpensePaidTotal } from './ledger-read.service.js'

export function deriveExpensePaymentStatus(
  paidTotal: number,
  expenseAmount: number | string | { toString(): string },
): 'PENDING' | 'PARTIAL' | 'COMPLETED' {
  return derivePaymentStatus(toMoneyNumber(expenseAmount), paidTotal)
}

export async function getExpenseRemaining(
  expenseId: string,
  tx?: LedgerReadDb,
): Promise<number> {
  const db = tx ?? prisma
  const expense = await db.expense.findUnique({
    where: { id: expenseId },
    select: { amount: true },
  })

  if (!expense) {
    throw new Error('EXPENSE_NOT_FOUND')
  }

  const paidTotal = await getExpensePaidTotal(expenseId, db)
  return toMoneyNumber(expense.amount) - paidTotal
}

export function mapExpenseLedgerFields(
  amount: number | string | { toString(): string },
  ledgerEntries: Array<{ amount: number | string | { toString(): string }; postedAt: Date; direction: 'IN' | 'OUT' }>,
) {
  const amountPaid = sumLedgerAmountsForDirection(ledgerEntries, 'OUT')
  const normalizedAmount = toMoneyNumber(amount)
  const remaining = normalizedAmount - amountPaid
  const paymentStatus = deriveExpensePaymentStatus(amountPaid, normalizedAmount)
  const paymentDate = ledgerEntries.length > 0 ? ledgerEntries[0].postedAt.toISOString() : null

  return {
    amountPaid,
    remaining,
    paymentStatus,
    paymentDate,
  }
}

export async function getSiteLedgerNetCash(siteId: string, tx?: LedgerReadDb): Promise<number> {
  return getSiteBalance(siteId, tx)
}
