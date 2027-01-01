import { NextResponse } from 'next/server'
import { admin, signedInUser } from '@/lib/billingServer'

export const dynamic = 'force-dynamic'

// The signed-in user's own payment notices only
export async function GET() {
  const user = await signedInUser()
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
  const { data, error } = await admin.from('payment_notifications')
    .select('id, created_at, amount, currency, reference, status, review_note, access_until_set')
    .eq('user_id', user.id).order('created_at', { ascending: false }).limit(5)
  if (error) return NextResponse.json({ error: 'Could not load' }, { status: 500 })
  return NextResponse.json({ rows: data })
}
