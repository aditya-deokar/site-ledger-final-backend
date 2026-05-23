export function requireIdempotencyKey(
  value: string | null | undefined,
  operationLabel = 'This operation',
): string {
  const normalized = value?.trim()
  if (!normalized) {
    throw new Error(`${operationLabel} requires an idempotency key.`)
  }

  return normalized
}
