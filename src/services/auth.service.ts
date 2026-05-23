import bcrypt from 'bcryptjs'
import { createHash } from 'crypto'
import jwt from 'jsonwebtoken'
import { loadEnv } from '../config/env.js'
import { createLogger } from '../config/logger.js'

const env = loadEnv()
const log = createLogger('auth-service')

export async function hashPassword(password: string) {
  const salt = await bcrypt.genSalt(12)
  return bcrypt.hash(password, salt)
}

export async function verifyPassword(password: string, hash: string) {
  return bcrypt.compare(password, hash)
}

export function signAccessToken(payload: { sub: string; email: string }) {
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: '15m' })
}

export function signRefreshToken(payload: { sub: string }) {
  return jwt.sign(payload, env.REFRESH_TOKEN_SECRET, { expiresIn: '7d' })
}

export function verifyToken(token: string) {
  return jwt.verify(token, env.JWT_SECRET)
}

export function verifyRefreshToken(token: string) {
  return jwt.verify(token, env.REFRESH_TOKEN_SECRET)
}

export function hashOpaqueToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export async function verifyRecaptcha(token?: string): Promise<boolean> {
  if (!env.RECAPTCHA_ENABLED) {
    return true
  }

  const secretKey = env.RECAPTCHA_SECRET_KEY
  if (!secretKey) {
    log.warn('reCAPTCHA is enabled but RECAPTCHA_SECRET_KEY is missing.')
    return false
  }

  if (!token) return false

  try {
    const res = await fetch(`https://www.google.com/recaptcha/api/siteverify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: `secret=${secretKey}&response=${token}`,
    });
    const data = await res.json()

    if (data.success) {
      if (data.score !== undefined && data.score < 0.5) {
        log.warn({ score: data.score }, 'reCAPTCHA v3 score too low')
        return false
      }
      return true
    }

    const errorCodes = data['error-codes'] || []
    if (errorCodes.length > 0) {
      log.warn({ errorCodes }, 'reCAPTCHA verification failed')
    }

    return false
  } catch (error) {
    log.error({ error }, 'reCAPTCHA verification network error')
    return false
  }
}
