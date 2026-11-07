// Customer Portal - server-side helpers (passwords, signed session cookie, scope checks).
//
// SERVER-ONLY: uses the service-role key and a secret. Never import this from a client component.
//
// Rules this file enforces:
//  - Portal customers are NOT Supabase users. They have their own account rows (portal_accounts).
//  - The session cookie is signed with PORTAL_SECRET. If that setting is missing or too short,
//    nothing works (fails closed) - nobody can sign in and no cookie is accepted.
//  - The cookie only says "account N, version V". On EVERY request the database re-checks that the
//    account is still allowed (not disabled, password not changed, customer not archived/deleted,
//    company portal on, company not suspended). Company and customer come from that check, never
//    from the browser.

import { createClient } from '@supabase/supabase-js'
import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'crypto'
import { NextRequest, NextResponse } from 'next/server'

export const portalDb = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

export const PORTAL_FEATURE = 'portal'
export const PORTAL_COOKIE = 'oa_portal'
export const PORTAL_SESSION_HOURS = 8
export const LOGIN_FAIL_MESSAGE =
  'Sign-in details are not correct, or sign-in is not available right now. Please check them and try again.'

// ---------------------------------------------------------------- secret
function secret(): string | null {
  const s = process.env.PORTAL_SECRET
  return s && s.length >= 32 ? s : null
}
export function portalConfigured(): boolean {
  return secret() !== null
}

// ---------------------------------------------------------------- passwords (scrypt)
const SCRYPT_N = 16384, SCRYPT_R = 8, SCRYPT_P = 1, KEYLEN = 64

function scryptAsync(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCb(password, salt, KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P }, (err, key) =>
      err ? reject(err) : resolve(key as Buffer))
  })
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await scryptAsync(password, salt)
  return `scrypt$${SCRYPT_N}$${salt.toString('base64')}$${key.toString('base64')}`
}

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  // Always do the same amount of work, even when there is no account (so timing does not reveal it).
  const parts = (stored || '').split('$')
  const ok = parts.length === 4 && parts[0] === 'scrypt' && parts[1] === String(SCRYPT_N)
  const salt = ok ? Buffer.from(parts[2], 'base64') : Buffer.alloc(16)
  const expected = ok ? Buffer.from(parts[3], 'base64') : Buffer.alloc(KEYLEN)
  const key = await scryptAsync(password, salt)
  return ok && expected.length === key.length && timingSafeEqual(key, expected)
}

// Temporary password staff give to a customer: 10 characters, no look-alikes (no 0/O, 1/l/I).
export function makeTempPassword(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = randomBytes(10)
  let out = ''
  for (let i = 0; i < 10; i++) out += alphabet[bytes[i] % alphabet.length]
  return out
}

// A password a customer chooses: at least 8 characters with a letter and a number.
export function passwordProblem(p: string): string | null {
  if (typeof p !== 'string' || p.length < 8) return 'Use at least 8 characters.'
  if (p.length > 100) return 'Password is too long.'
  if (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) return 'Use both letters and numbers.'
  return null
}

// ---------------------------------------------------------------- signed cookie
function sign(body: string, key: string): string {
  return createHmac('sha256', key).update(body).digest('base64url')
}

export function makeCookieValue(accountId: number, version: number): string | null {
  const key = secret()
  if (!key) return null
  const body = Buffer.from(JSON.stringify({
    a: accountId, v: version, exp: Date.now() + PORTAL_SESSION_HOURS * 3600 * 1000,
  })).toString('base64url')
  return `${body}.${sign(body, key)}`
}

function readCookieValue(value: string | undefined): { a: number; v: number } | null {
  const key = secret()
  if (!key || !value) return null
  const [body, sig] = value.split('.')
  if (!body || !sig) return null
  const expected = sign(body, key)
  const a = Buffer.from(sig), b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    if (!Number.isInteger(p.a) || !Number.isInteger(p.v) || typeof p.exp !== 'number' || p.exp < Date.now()) return null
    return { a: p.a, v: p.v }
  } catch { return null }
}

export function setSessionCookie(res: NextResponse, accountId: number, version: number): boolean {
  const v = makeCookieValue(accountId, version)
  if (!v) return false
  res.cookies.set(PORTAL_COOKIE, v, {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production',
    path: '/', maxAge: PORTAL_SESSION_HOURS * 3600,
  })
  return true
}
export function clearSessionCookie(res: NextResponse) {
  res.cookies.set(PORTAL_COOKIE, '', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 0 })
}

// ---------------------------------------------------------------- who is calling
export type PortalSession = {
  accountId: number
  version: number
  companyId: string
  customerId: number
  customerCode: string
  customerName: string
  mustChange: boolean
  company: { name: string; logo: string | null; tagline: string; address: string; phone: string; email: string }
}

export async function getPortalSession(req: NextRequest): Promise<PortalSession | null> {
  const c = readCookieValue(req.cookies.get(PORTAL_COOKIE)?.value)
  if (!c) return null
  const { data, error } = await portalDb.rpc('portal_session', { p_account: c.a, p_version: c.v })
  if (error || !Array.isArray(data) || data.length !== 1) return null
  const r = data[0]
  return {
    accountId: c.a, version: c.v,
    companyId: r.company_id, customerId: r.customer_id,
    customerCode: r.customer_code || '', customerName: r.customer_name || '',
    mustChange: r.must_change === true,
    company: {
      name: r.business_name || 'OneAccounts', logo: r.logo_url || null, tagline: r.tagline || '',
      address: r.address || '', phone: r.phone || '', email: r.email || '',
    },
  }
}

// For every portal API except login / logout: signed in AND (unless allowed) password already changed.
export async function requirePortalSession(
  req: NextRequest, opts?: { allowMustChange?: boolean }
): Promise<{ session?: PortalSession; response?: NextResponse }> {
  const session = await getPortalSession(req)
  if (!session) {
    const res = NextResponse.json({ error: 'Please sign in again.', code: 'signin' }, { status: 401 })
    if (req.cookies.get(PORTAL_COOKIE)) clearSessionCookie(res)
    return { response: res }
  }
  if (session.mustChange && !opts?.allowMustChange) {
    return { response: NextResponse.json({ error: 'Please set a new password first.', code: 'must_change' }, { status: 403 }) }
  }
  return { session }
}

// ---------------------------------------------------------------- small helpers
export function clientIp(req: NextRequest): string {
  const xf = req.headers.get('x-forwarded-for')
  return (xf ? xf.split(',')[0] : req.headers.get('x-real-ip') || 'unknown').trim().slice(0, 64)
}

// Blocks form posts coming from another website (extra protection on top of SameSite cookies).
export function sameOriginOk(req: NextRequest): boolean {
  const origin = req.headers.get('origin')
  if (!origin) return true
  try { return new URL(origin).host === (req.headers.get('x-forwarded-host') || req.headers.get('host')) } catch { return false }
}

export async function portalFeatureOn(companyId: string): Promise<'on' | 'off' | 'error'> {
  const { data: f, error: e1 } = await portalDb.from('features').select('id').eq('code', PORTAL_FEATURE).maybeSingle()
  if (e1) return 'error'
  if (!f) return 'off'
  const { data: cf, error: e2 } = await portalDb.from('company_features')
    .select('enabled').eq('company_id', companyId).eq('feature_id', f.id).maybeSingle()
  if (e2) return 'error'
  return cf?.enabled === true ? 'on' : 'off'
}
