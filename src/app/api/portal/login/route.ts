import { NextRequest, NextResponse } from 'next/server'
import {
  LOGIN_FAIL_MESSAGE, clientIp, portalConfigured, portalDb, sameOriginOk, setSessionCookie, verifyPassword,
} from '@/lib/portalAuth'

export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store' }

// One answer for every kind of failure, so nobody can find out which part was wrong.
function fail(status = 401) {
  return NextResponse.json({ error: LOGIN_FAIL_MESSAGE }, { status, headers: noStore })
}

export async function POST(req: NextRequest) {
  if (!sameOriginOk(req)) return fail(403)
  if (!portalConfigured()) {
    console.error('portal login refused: PORTAL_SECRET is missing or shorter than 32 characters')
    return NextResponse.json({ error: 'The portal is not available right now.' }, { status: 503, headers: noStore })
  }

  let body: any
  try { body = await req.json() } catch { return fail(400) }
  const portalCode = String(body?.portalCode ?? '').trim().slice(0, 40)
  const customerCode = String(body?.customerCode ?? '').trim().slice(0, 60)
  const password = String(body?.password ?? '').slice(0, 200)
  if (!portalCode || !customerCode || !password) return fail(400)

  const ip = clientIp(req)

  // too many wrong attempts from one address in 15 minutes
  const { data: ipFails } = await portalDb.rpc('portal_ip_fail_count', { p_ip: ip, p_minutes: 15 })
  if (typeof ipFails === 'number' && ipFails >= 20) return fail(429)

  const { data: rows } = await portalDb.rpc('portal_login_lookup', {
    p_portal_code: portalCode, p_customer_code: customerCode,
  })
  const acc = Array.isArray(rows) && rows.length === 1 ? rows[0] : null
  const locked = !!acc?.locked_until && new Date(acc.locked_until).getTime() > Date.now()
  const allowed = !!acc && acc.usable === true && !locked

  // always check a password (against a dummy when there is no usable account) so timing looks the same
  const ok = await verifyPassword(password, allowed ? acc.password_hash : null)

  if (!allowed || !ok) {
    if (acc && acc.usable === true && !locked) {
      await portalDb.rpc('portal_register_fail', { p_account: acc.account_id })
    }
    await portalDb.rpc('portal_log', {
      p_company: acc?.company_id ?? null, p_customer: acc?.customer_id ?? null,
      p_kind: 'login_fail', p_ip: ip, p_detail: locked ? 'locked' : (acc ? 'rejected' : 'unknown'),
    })
    return fail()
  }

  await portalDb.rpc('portal_register_success', { p_account: acc.account_id })
  await portalDb.rpc('portal_log', {
    p_company: acc.company_id, p_customer: acc.customer_id, p_kind: 'login_ok', p_ip: ip, p_detail: '',
  })
  const res = NextResponse.json({ ok: true, mustChange: acc.must_change === true }, { headers: noStore })
  if (!setSessionCookie(res, Number(acc.account_id), Number(acc.token_version))) return fail(503)
  return res
}
