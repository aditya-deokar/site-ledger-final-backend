import { Prisma, type Direction } from '@prisma/client'
import { prisma } from '../db/prisma.js'
import { addMoneyValues, subtractMoneyValues, toDecimal, toMoneyNumber } from '../utils/money.js'

export type LedgerReadDb = Prisma.TransactionClient | typeof prisma

type LedgerAmountEntry = {
  amount: Prisma.Decimal | number | string | { toString(): string }
}

export type DirectionalLedgerAmountEntry = LedgerAmountEntry & {
  direction: Direction
}

export function sumLedgerAmounts(entries: LedgerAmountEntry[]): number {
  return toMoneyNumber(addMoneyValues(entries.map((entry) => entry.amount)))
}

export function sumDirectionalLedgerAmounts(entries: DirectionalLedgerAmountEntry[]): number {
  const incoming = addMoneyValues(entries.filter((entry) => entry.direction === 'IN').map((entry) => entry.amount))
  const outgoing = addMoneyValues(entries.filter((entry) => entry.direction === 'OUT').map((entry) => entry.amount))
  return toMoneyNumber(subtractMoneyValues(incoming, outgoing))
}

export function sumLedgerAmountsForDirection(
  entries: DirectionalLedgerAmountEntry[],
  primaryDirection: Direction,
): number {
  const directionalTotal = sumDirectionalLedgerAmounts(entries)
  return primaryDirection === 'IN' ? directionalTotal : -directionalTotal
}

export function derivePaymentStatus(
  amount: number,
  paidTotal: number,
): 'PENDING' | 'PARTIAL' | 'COMPLETED' {
  const normalizedAmount = toMoneyNumber(toDecimal(amount).abs())

  if (paidTotal <= 0) return 'PENDING'
  if (paidTotal >= normalizedAmount) return 'COMPLETED'
  return 'PARTIAL'
}

async function getPaymentTotal(
  where: Prisma.PaymentWhereInput,
  db: LedgerReadDb,
): Promise<number> {
  const result = await db.payment.aggregate({
    where,
    _sum: { amount: true },
  })

  return toMoneyNumber(result._sum.amount ?? 0)
}

async function getDirectionalPaymentTotal(
  where: Prisma.PaymentWhereInput,
  db: LedgerReadDb,
): Promise<number> {
  const [incoming, outgoing] = await Promise.all([
    getPaymentTotal({ ...where, direction: 'IN' }, db),
    getPaymentTotal({ ...where, direction: 'OUT' }, db),
  ])

  return incoming - outgoing
}

async function getNetPaymentTotalByDirection(
  where: Prisma.PaymentWhereInput,
  primaryDirection: Direction,
  db: LedgerReadDb,
): Promise<number> {
  const directionalTotal = await getDirectionalPaymentTotal(where, db)
  return primaryDirection === 'IN' ? directionalTotal : -directionalTotal
}

async function getWalletBalance(
  where: Prisma.PaymentWhereInput,
  db: LedgerReadDb,
): Promise<number> {
  const [incoming, outgoing] = await Promise.all([
    getPaymentTotal({ ...where, direction: 'IN' }, db),
    getPaymentTotal({ ...where, direction: 'OUT' }, db),
  ])

  return incoming - outgoing
}

export async function getCompanyBalance(
  companyId: string,
  tx?: LedgerReadDb,
): Promise<number> {
  const db = tx ?? prisma
  return getWalletBalance({ companyId, walletType: 'COMPANY' }, db)
}

export async function getSiteBalance(
  siteId: string,
  tx?: LedgerReadDb,
): Promise<number> {
  const db = tx ?? prisma
  return getWalletBalance({ siteId, walletType: 'SITE' }, db)
}

export async function getCustomerPaidTotal(
  customerId: string,
  tx?: LedgerReadDb,
): Promise<number> {
  const db = tx ?? prisma
  return getDirectionalPaymentTotal({ customerId }, db)
}

export async function getExpensePaidTotal(
  expenseId: string,
  tx?: LedgerReadDb,
): Promise<number> {
  const db = tx ?? prisma
  return getNetPaymentTotalByDirection({ expenseId }, 'OUT', db)
}

export async function getInvestorTransactionPaidTotal(
  transactionId: string,
  tx?: LedgerReadDb,
): Promise<number> {
  const db = tx ?? prisma
  const transaction = await db.investorTransaction.findUnique({
    where: { id: transactionId },
    select: { kind: true },
  })

  if (!transaction) return 0

  const primaryDirection: Direction = transaction.kind === 'PRINCIPAL_IN' ? 'IN' : 'OUT'
  return getNetPaymentTotalByDirection({ investorTransactionId: transactionId }, primaryDirection, db)
}

export async function getCompanyWithdrawalPaidTotal(
  withdrawalId: string,
  tx?: LedgerReadDb,
): Promise<number> {
  const db = tx ?? prisma
  return getNetPaymentTotalByDirection({ companyWithdrawalId: withdrawalId }, 'OUT', db)
}

export async function getPartnerPaidTotal(
  partnerId: string,
  tx?: LedgerReadDb,
): Promise<number> {
  const db = tx ?? prisma
  return getWalletBalance({ partnerId, walletType: 'COMPANY' }, db)
}
