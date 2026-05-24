import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { loadEnv } from '../config/env.js'

const env = loadEnv()

export const ACCESS_COOKIE_NAME = 'sl_access_token'
export const REFRESH_COOKIE_NAME = 'sl_refresh_token'
export const PASSWORD_RESET_COOKIE_NAME = 'sl_password_reset_token'

const isProduction = env.NODE_ENV === 'production'
const sameSiteMap = {
  strict: 'Strict',
  lax: 'Lax',
  none: 'None',
} as const

const secureCookie = env.SESSION_COOKIE_SECURE ?? isProduction
const cookieDomain = env.SESSION_COOKIE_DOMAIN?.trim() || undefined

function buildCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: sameSiteMap[env.SESSION_COOKIE_SAME_SITE],
    secure: secureCookie,
    path: '/',
    maxAge,
    domain: cookieDomain,
  }
}

export function setSessionCookies(c: Context, accessToken: string, refreshToken: string) {
  setCookie(c, ACCESS_COOKIE_NAME, accessToken, buildCookieOptions(15 * 60))
  setCookie(c, REFRESH_COOKIE_NAME, refreshToken, buildCookieOptions(7 * 24 * 60 * 60))
}

export function clearSessionCookies(c: Context) {
  deleteCookie(c, ACCESS_COOKIE_NAME, { path: '/', domain: cookieDomain })
  deleteCookie(c, REFRESH_COOKIE_NAME, { path: '/', domain: cookieDomain })
}

export function setPasswordResetCookie(c: Context, token: string, maxAgeSeconds: number) {
  setCookie(c, PASSWORD_RESET_COOKIE_NAME, token, buildCookieOptions(maxAgeSeconds))
}

export function clearPasswordResetCookie(c: Context) {
  deleteCookie(c, PASSWORD_RESET_COOKIE_NAME, { path: '/', domain: cookieDomain })
}

export function getAccessTokenCookie(c: Context) {
  return getCookie(c, ACCESS_COOKIE_NAME) ?? null
}

export function getRefreshTokenCookie(c: Context) {
  return getCookie(c, REFRESH_COOKIE_NAME) ?? null
}

export function getPasswordResetCookie(c: Context) {
  return getCookie(c, PASSWORD_RESET_COOKIE_NAME) ?? null
}
