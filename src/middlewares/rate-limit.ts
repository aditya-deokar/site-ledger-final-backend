import type { MiddlewareHandler } from 'hono'
import { createLogger } from '../config/logger.js'
import { getRedisClient, isRedisReady } from '../db/redis.js'
import { jsonError } from '../utils/response.js'

const log = createLogger('rate-limit')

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

function getClientIp(forwardedFor?: string | null, realIp?: string | null) {
  if (forwardedFor) {
    return forwardedFor.split(',')[0]?.trim() || 'unknown'
  }

  return realIp?.trim() || 'unknown'
}

function getClientIdentity(headers: {
  forwardedFor?: string | null
  realIp?: string | null
  cfConnectingIp?: string | null
  xClientIp?: string | null
  userAgent?: string | null
}) {
  const ip = getClientIp(
    headers.forwardedFor ?? headers.cfConnectingIp ?? headers.xClientIp,
    headers.realIp,
  )

  if (ip !== 'unknown') {
    return ip
  }

  const userAgent = headers.userAgent?.trim()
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
    const clientIdentity = getClientIdentity({
      forwardedFor: c.req.header('x-forwarded-for'),
      realIp: c.req.header('x-real-ip'),
      cfConnectingIp: c.req.header('cf-connecting-ip'),
      xClientIp: c.req.header('x-client-ip'),
      userAgent: c.req.header('user-agent'),
    })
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
