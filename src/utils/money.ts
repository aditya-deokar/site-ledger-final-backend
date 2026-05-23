import { Prisma } from '@prisma/client'

export type MoneyInput =
  | Prisma.Decimal
  | number
  | string
  | { toString(): string }
  | null
  | undefined

const MONEY_SCALE = 2

export function toDecimal(value: MoneyInput): Prisma.Decimal {
  if (value instanceof Prisma.Decimal) {
    return value.toDecimalPlaces(MONEY_SCALE)
  }

  if (value === null || value === undefined || value === '') {
    return new Prisma.Decimal(0).toDecimalPlaces(MONEY_SCALE)
  }

  return new Prisma.Decimal(value.toString()).toDecimalPlaces(MONEY_SCALE)
}

export function toMoneyNumber(value: MoneyInput): number {
  return Number(toDecimal(value).toFixed(MONEY_SCALE))
}

export function addMoneyValues(values: MoneyInput[]): Prisma.Decimal {
  let total = new Prisma.Decimal(0)
  for (const value of values) {
    total = total.add(toDecimal(value))
  }

  return total.toDecimalPlaces(MONEY_SCALE)
}

export function subtractMoneyValues(base: MoneyInput, deduction: MoneyInput): Prisma.Decimal {
  return toDecimal(base).sub(toDecimal(deduction)).toDecimalPlaces(MONEY_SCALE)
}

export function absoluteMoney(value: MoneyInput): Prisma.Decimal {
  return toDecimal(value).abs().toDecimalPlaces(MONEY_SCALE)
}
