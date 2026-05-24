import { prisma } from '../db/prisma.js'
import { getCustomerPaidTotal, sumDirectionalLedgerAmounts, sumLedgerAmounts, type LedgerReadDb } from './ledger-read.service.js'
import { addMoneyValues, subtractMoneyValues, toMoneyNumber } from '../utils/money.js'

export { getCustomerPaidTotal, sumDirectionalLedgerAmounts, sumLedgerAmounts } from './ledger-read.service.js'

export async function getCustomerRemaining(
  customerId: string,
  tx?: LedgerReadDb,
): Promise<number> {
  const db = tx ?? prisma
  const customer = await db.customer.findUnique({
    where: { id: customerId },
    select: {
      sellingPrice: true,
      agreementLines: {
        where: { isDeleted: false },
        select: { type: true, amount: true },
      },
    },
  })

  if (!customer) {
    throw new Error('CUSTOMER_NOT_FOUND')
  }

  const agreementTotal = customer.agreementLines.length > 0
    ? toMoneyNumber(addMoneyValues(customer.agreementLines.map((line) => (
        line.type === 'DISCOUNT' || line.type === 'CREDIT'
          ? -toMoneyNumber(line.amount)
          : toMoneyNumber(line.amount)
      ))))
    : toMoneyNumber(customer.sellingPrice)

  const paidTotal = await getCustomerPaidTotal(customerId, db)
  return toMoneyNumber(subtractMoneyValues(agreementTotal, paidTotal))
}
