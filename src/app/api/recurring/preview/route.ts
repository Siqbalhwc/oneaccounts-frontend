import { NextRequest, NextResponse } from 'next/server'
import { admin, fail, recurringGuard } from '@/lib/recurring'
import { FREQUENCIES, type Frequency, isIsoDate, isMonthBased } from '@/lib/recurringShared'

// "Next invoice dates" shown while a plan is being created.
// Uses the same database date functions the daily job uses, so what you see is what will happen.
//   GET ?start=YYYY-MM-DD&frequency=monthly&day=1&end=YYYY-MM-DD(optional)&count=3

export async function GET(request: NextRequest) {
  const { ctx, response } = await recurringGuard()
  if (!ctx) return response!

  const sp = new URL(request.url).searchParams
  const start = sp.get('start')
  const frequency = sp.get('frequency') as Frequency
  const end = sp.get('end')
  if (!isIsoDate(start)) return fail('Enter a valid start date.')
  if (!FREQUENCIES.includes(frequency)) return fail('Select how often to invoice.')
  if (end && !isIsoDate(end)) return fail('Enter a valid end date.')

  let dom: number | null = null
  if (isMonthBased(frequency)) {
    dom = sp.get('day') === null || sp.get('day') === '' ? 1 : Number(sp.get('day'))
    if (!Number.isInteger(dom) || dom < 0 || dom > 28) return fail('The invoice day must be 1 to 28, or last day of the month.')
  }
  const count = Math.min(Math.max(Number(sp.get('count')) || 3, 1), 6)

  const { data: first, error } = await admin.rpc('recurring_first_date', { p_start: start, p_freq: frequency, p_dom: dom })
  if (error || !first) return fail('Could not work out the dates.', 500)

  const dates: string[] = []
  let d = String(first).slice(0, 10)
  for (let i = 0; i < count; i++) {
    if (end && d > end) break
    dates.push(d)
    const { data: nx, error: e2 } = await admin.rpc('recurring_next_date', { p_prev: d, p_freq: frequency, p_dom: dom })
    if (e2 || !nx) break
    d = String(nx).slice(0, 10)
  }
  return NextResponse.json({ dates })
}
