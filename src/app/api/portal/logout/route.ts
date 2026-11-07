import { NextRequest, NextResponse } from 'next/server'
import { clearSessionCookie, sameOriginOk } from '@/lib/portalAuth'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  if (!sameOriginOk(req)) return NextResponse.json({ error: 'Not allowed' }, { status: 403 })
  const res = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
  clearSessionCookie(res)
  return res
}
