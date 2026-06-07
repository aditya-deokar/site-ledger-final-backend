import type { Context, MiddlewareHandler } from 'hono'
import { getConnInfo } from '@hono/node-server/conninfo'
import { createLogger } from '../config/logger.js'
import { loadEnv } from '../config/env.js'
import { getRedisClient, isRedisReady } from '../db/redis.js'
import { jsonError } from '../utils/response.js'

const log = createLogger('rate-limit')
const { TRUST_PROXY } = loadEnv()

type RateLimitOptions = {
  keyPrefix: string
  limit: number
  windowMs: number
}

type RateLimitEntry = {
  count: number
  resetAt: number
}

const buckets = new Map<string, RateLimitEntry>()

function getForwardedIp(forwardedFor?: string | null, realIp?: string | null) {
  if (forwardedFor) {
    return forwardedFor.split(',')[0]?.trim() || 'unknown'
  }

  return realIp?.trim() || 'unknown'
}

function getClientIdentity(c: Context) {
  // Only trust client-supplied forwarding headers when explicitly running behind a
  // trusted proxy. Otherwise these headers are attacker-controlled and would let a
  // direct caller rotate X-Forwarded-For to defeat the limiter entirely.
  if (TRUST_PROXY) {
    const ip = getForwardedIp(
      c.req.header('x-forwarded-for')
        ?? c.req.header('cf-connecting-ip')
        ?? c.req.header('x-client-ip'),
      c.req.header('x-real-ip'),
    )
    if (ip !== 'unknown') {
      return ip
    }
  }

  // Authoritative source: the actual TCP peer address, which cannot be spoofed.
  try {
    const remoteAddress = getConnInfo(c).remote.address?.trim()
    if (remoteAddress) {
      return remoteAddress
    }
  } catch {
    // getConnInfo may be unavailable in some runtimes; fall through to UA bucketing.
  }

  const userAgent = c.req.header('user-agent')?.trim()
  return userAgent ? `ua:${userAgent}` : 'unknown'
}

async function incrementRedisBucket(key: string, windowMs: number) {
  if (!isRedisReady()) return null

  const client = getRedisClient()
  if (!client) return null

  const count = await client.incr(key)
  if (count === 1) {
    await client.pExpire(key, windowMs)
  }

  const ttlMs = await client.pTTL(key)
  return {
    count,
    retryAfterSeconds: Math.max(1, Math.ceil(Math.max(ttlMs, 0) / 1000)),
  }
}

export function createRateLimitMiddleware(options: RateLimitOptions): MiddlewareHandler {
  const { keyPrefix, limit, windowMs } = options

  return async (c, next) => {
    const clientIdentity = getClientIdentity(c)
    const key = `${keyPrefix}:${clientIdentity}:${c.req.path}`

    try {
      const redisBucket = await incrementRedisBucket(key, windowMs)
      if (redisBucket) {
        if (redisBucket.count > limit) {
          c.header('Retry-After', String(redisBucket.retryAfterSeconds))
          log.warn({ clientIdentity, path: c.req.path, keyPrefix, backend: 'redis' }, 'Rate limit exceeded')
          return jsonError(c, 'Too many requests. Please try again in a few minutes.', 429)
        }

        return next()
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      log.error({ err: message, keyPrefix, path: c.req.path }, 'Redis rate limit failed, falling back to memory')
    }

    const now = Date.now()
    const current = buckets.get(key)

    if (!current || current.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs })
      return next()
    }

    if (current.count >= limit) {
      const retryAfterSeconds = Math.max(1, Math.ceil((current.resetAt - now) / 1000))
      c.header('Retry-After', String(retryAfterSeconds))
      log.warn({ clientIdentity, path: c.req.path, keyPrefix, backend: 'memory' }, 'Rate limit exceeded')
      return jsonError(c, 'Too many requests. Please try again in a few minutes.', 429)
    }

    current.count += 1
    buckets.set(key, current)
    return next()
  }
}
