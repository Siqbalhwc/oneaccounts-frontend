import { NextRequest, NextResponse } from 'next/server'
import {
  clientIp, hashPassword, passwordProblem, portalDb, requirePortalSession, sameOriginOk, setSessionCookie, verifyPassword,
} from '@/lib/portalAuth'

export const dynamic = 'force-dynamic'
const noStore = { 'Cache-Control': 'no-store' }

export async function POST(req: NextRequest) {
  if (!sameOriginOk(req)) return NextResponse.json({ error: 'Not allowed' }, { status: 403 })
  const { session, response } = await requirePortalSession(req, { allowMustChange: true })
  if (response || !session) return response!

  let body: any
  try { body = await req.json() } catch { return NextResponse.json({ error: 'Invalid request' }, { status: 400 }) }
  const current = String(body?.current ?? '')
  const next = String(body?.next ?? '')

  const problem = passwordProblem(next)
  if (problem) return NextResponse.json({ error: problem }, { status: 400, headers: noStore })
  if (next === current) return NextResponse.json({ error: 'The new password must be different.' }, { status: 400, headers: noStore })

  const { data: acc } = await portalDb.from('portal_accounts')
    .select('password_hash, token_version, failed_attempts')
    .eq('id', session.accountId).eq('company_id', session.companyId).eq('customer_id', session.customerId).maybeSingle()
  if (!acc) return NextResponse.json({ error: 'Please sign in again.', code: 'signin' }, { status: 401, headers: noStore })

  if (!(await verifyPassword(current, acc.password_hash))) {
    await portalDb.rpc('portal_register_fail', { p_account: session.accountId })
    return NextResponse.json({ error: 'Your current password is not correct.' }, { status: 400, headers: noStore })
  }

  const hash = await hashPassword(next)
  const version = Number(acc.token_version) + 1
  const { error } = await portalDb.from('portal_accounts').update({
    password_hash: hash, must_change: false, token_version: version, failed_attempts: 0, locked_until: null,
    password_set_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  }).eq('id', session.accountId)
  if (error) return NextResponse.json({ error: 'Could not change the password. Please try again.' }, { status: 500, headers: noStore })

  await portalDb.rpc('portal_log', {
    p_company: session.companyId, p_customer: session.customerId, p_kind: 'password_changed', p_ip: clientIp(req), p_detail: '',
  })
  // other open sessions of this customer end (version changed); this one continues with the new version
  const res = NextResponse.json({ ok: true }, { headers: noStore })
  setSessionCookie(res, session.accountId, version)
  return res
}
