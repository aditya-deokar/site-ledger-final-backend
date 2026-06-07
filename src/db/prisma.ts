import 'dotenv/config'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'

function normalizeConnectionString(connectionString: string) {
  if (/([?&])uselibpqcompat=/i.test(connectionString)) {
    return connectionString
  }

  // pg currently treats these aliases as verify-full anyway, so normalize now
  // to preserve the same TLS behavior and avoid the deprecation warning.
  return connectionString.replace(/([?&]sslmode=)(prefer|require|verify-ca)(?=(&|$))/i, '$1verify-full')
}

const rawConnectionString = process.env.DATABASE_URL?.trim().replace(/^['"]|['"]$/g, '')

if (!rawConnectionString) {
  throw new Error('DATABASE_URL is required to initialize Prisma Client')
}

const connectionString = normalizeConnectionString(rawConnectionString)

// Report/activity-feed endpoints fan out 8-15 parallel queries per request, so the
// pg default pool of 10 serializes them under concurrency. Size the pool explicitly
// (override with DATABASE_POOL_MAX; keep it small if behind a pgbouncer/serverless pooler).
const poolMax = Number.parseInt(process.env.DATABASE_POOL_MAX ?? '', 10)
const adapter = new PrismaPg({
  connectionString,
  max: Number.isFinite(poolMax) && poolMax > 0 ? poolMax : 20,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
})

export const prisma = new PrismaClient({
  adapter,
  log: ['warn', 'error'],
})

export async function disconnectPrisma(): Promise<void> {
  await prisma.$disconnect()
}
