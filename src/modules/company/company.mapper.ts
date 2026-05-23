import { Prisma } from '@prisma/client'
import { mapCompanyWithdrawalLedgerFields } from '../../services/company-withdrawal-ledger.service.js'
import { sumDirectionalLedgerAmounts } from '../../services/ledger-read.service.js'
import { toMoneyNumber } from '../../utils/money.js'

export function mapCompanyResponse(company: {
  id: string
  name: string
  tradeName: string | null
  address: string | null
  phone: string | null
  gstin: string | null
  pan: string | null
  tan: string | null
  cin: string | null
  reraNumber: string | null
  msmeUdyamNumber: string | null
  epfNumber: string | null
  esicNumber: string | null
  bocwNumber: string | null
  logo: string | null
  receiptSettings: Prisma.JsonValue | null
  createdAt: Date
}) {
  return {
    id: company.id,
    name: company.name,
    tradeName: company.tradeName,
    address: company.address,
    phone: company.phone,
    gstin: company.gstin,
    pan: company.pan,
    tan: company.tan,
    cin: company.cin,
    reraNumber: company.reraNumber,
    msmeUdyamNumber: company.msmeUdyamNumber,
    epfNumber: company.epfNumber,
    esicNumber: company.esicNumber,
    bocwNumber: company.bocwNumber,
    logo: company.logo,
    receiptSettings: company.receiptSettings ?? null,
    createdAt: company.createdAt.toISOString(),
  }
}

export function mapPartnerResponse(
  partner: {
    id: string
    name: string
    email: string | null
    phone: string | null
    stakePercentage: number
    ledgerEntries: Array<{ amount: Prisma.Decimal | number | string; direction: 'IN' | 'OUT' }>
  },
) {
  return {
    id: partner.id,
    name: partner.name,
    email: partner.email,
    phone: partner.phone,
    investmentAmount: sumDirectionalLedgerAmounts(partner.ledgerEntries),
    stakePercentage: partner.stakePercentage,
  }
}

export function mapCompanyWithdrawalResponse(
  withdrawal: {
    id: string
    amount: Prisma.Decimal | number | string
    note: string | null
    createdAt: Date
    ledgerEntries: Array<{ amount: number | string | { toString(): string }; direction: 'IN' | 'OUT'; postedAt: Date }>
  },
) {
  const derived = mapCompanyWithdrawalLedgerFields(withdrawal.amount, withdrawal.ledgerEntries)

  return {
    id: withdrawal.id,
    amount: toMoneyNumber(withdrawal.amount),
    note: withdrawal.note,
    amountPaid: derived.amountPaid,
    remaining: derived.remaining,
    paymentDate: derived.paymentDate,
    paymentStatus: derived.paymentStatus,
    createdAt: withdrawal.createdAt.toISOString(),
  }
}

export function mapCompanyActivity(payment: {
  id: string
  amount: Prisma.Decimal | number | string
  note: string | null
  postedAt: Date
  direction: 'IN' | 'OUT'
  companyWithdrawalId: string | null
  walletType: string
  movementType: string
  site: { name: string } | null
  companyWithdrawal: { note: string | null } | null
  partnerId: string | null
  partner: { name: string } | null
  investorTransactionId: string | null
  investorTransaction:
    | {
        note: string | null
        kind: string
        investor: { name: string } | null
      }
    | null
  expense:
    | {
        description: string | null
        site: { name: string } | null
      }
    | null
  reversalOfPaymentId?: string | null
}) {
  const signedAmount = payment.direction === 'IN' ? toMoneyNumber(payment.amount) : -toMoneyNumber(payment.amount)

  if (payment.companyWithdrawalId) {
    return {
      id: payment.id,
      type: 'withdrawal' as const,
      amount: signedAmount,
      description: payment.note || payment.companyWithdrawal?.note || 'Company withdrawal',
      date: payment.postedAt.toISOString(),
    }
  }

  if (payment.walletType === 'COMPANY' && payment.movementType === 'COMPANY_TO_SITE_TRANSFER') {
    return {
      id: payment.id,
      type: 'site_fund' as const,
      amount: toMoneyNumber(payment.amount),
      description: `Fund allocated to ${payment.site?.name ?? 'site'}`,
      date: payment.postedAt.toISOString(),
    }
  }

  if (payment.walletType === 'COMPANY' && payment.movementType === 'SITE_TO_COMPANY_TRANSFER') {
    return {
      id: payment.id,
      type: 'site_fund' as const,
      amount: -toMoneyNumber(payment.amount),
      description: `Fund pulled from ${payment.site?.name ?? 'site'}`,
      date: payment.postedAt.toISOString(),
    }
  }

  if (payment.investorTransactionId) {
    const investorName = payment.investorTransaction?.investor?.name ?? 'Investor'

    return {
      id: payment.id,
      type: 'investor_tx' as const,
      amount: signedAmount,
      description:
        payment.movementType === 'REVERSAL'
          ? `Investor payment reversed for ${investorName}`
          : payment.movementType === 'INVESTOR_PRINCIPAL_IN'
            ? `${investorName} invested`
            : payment.movementType === 'INVESTOR_INTEREST'
              ? `Interest paid to ${investorName}`
              : `Returned to ${investorName}`,
      date: payment.postedAt.toISOString(),
    }
  }

  if (payment.partnerId) {
    return {
      id: payment.id,
      type: 'investor_tx' as const,
      amount: signedAmount,
      description: payment.direction === 'IN'
        ? `Capital added by ${payment.partner?.name ?? 'Partner'}`
        : `Capital adjustment for ${payment.partner?.name ?? 'Partner'}`,
      date: payment.postedAt.toISOString(),
    }
  }

  return {
    id: payment.id,
    type: 'expense' as const,
    amount: signedAmount,
    description: `${payment.expense?.description ?? 'Expense'} - ${payment.expense?.site?.name ?? 'site'}`,
    date: payment.postedAt.toISOString(),
  }
}

export function mapCompanyExpenseResponse(expense: {
  id: string
  type: string
  reason: string | null
  description: string | null
  amount: Prisma.Decimal | number | string
  createdAt: Date
  site: { name: string }
  vendor: { name: string } | null
}) {
  return {
    id: expense.id,
    type: expense.type,
    reason: expense.reason,
    description: expense.description,
    amount: toMoneyNumber(expense.amount),
    siteName: expense.site.name,
    vendorName: expense.vendor?.name ?? null,
    createdAt: expense.createdAt.toISOString(),
  }
}
