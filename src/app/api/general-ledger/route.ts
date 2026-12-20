import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextRequest, NextResponse } from 'next/server'
import { resolveParties, partyKey } from '@/lib/partyLookup'
import { makeOpeningDrill } from '@/lib/openingDrill'
import { hideSupersededPostings } from '@/lib/ledgerCleanHistory'  // LEDGER-CLEAN-HISTORY

export async function GET(request: NextRequest) {
  // 1. Authenticate using standard server client
  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll() },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          )
        },
      },
    }
  )

  const { data: { user }, error: userError } = await supabase.auth.getUser()
  if (userError || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const companyId = user.app_metadata?.company_id
  if (!companyId) {
    return NextResponse.json({ error: 'No company linked' }, { status: 400 })
  }

  const { searchParams } = new URL(request.url)
  const accountId  = searchParams.get('accountId')
  const startDate  = searchParams.get('startDate')
  const endDate    = searchParams.get('endDate')

  // Several accounts at once (report section totals): accountIds=1,2,3 -> always the period activity only
  const accountIdsParam = searchParams.get('accountIds')
  let accountIds: number[] | null = null
  if (accountIdsParam) {
    accountIds = accountIdsParam.split(',').map(x => x.trim()).filter(Boolean).map(Number)
    if (accountIds.length === 0 || accountIds.length > 400 || accountIds.some(n => !Number.isInteger(n) || n <= 0)) {
      return NextResponse.json({ error: 'Invalid account list' }, { status: 400 })
    }
  }

  if ((!accountId && !accountIds) || !startDate || !endDate) {
    return NextResponse.json({ error: 'Missing parameters' }, { status: 400 })
  }

  // Optional tag filters (used by report drill-down): a numeric id, or "none" = lines with no tag.
  // periodOnly=1: only the activity inside the dates (no opening balance), so the total equals the report figure.
  const tagParams: Array<[string, string | null]> = [
    ['project_id', searchParams.get('projectId')],
    ['location_id', searchParams.get('locationId')],
    ['activity_id', searchParams.get('activityId')],
  ]
  for (const [, v] of tagParams) {
    if (v && v !== 'none' && !/^\d+$/.test(v)) {
      return NextResponse.json({ error: 'Invalid filter' }, { status: 400 })
    }
  }
  const periodOnly = searchParams.get('periodOnly') === '1' || !!accountIds

  // 2. Build query using the AUTHENTICATED client (RLS enforced)
  const baseQuery = (q: any) => {
    let r = (accountIds ? q.in('account_id', accountIds) : q.eq('account_id', parseInt(accountId as string)))
     .eq('company_id', companyId)             // explicit filter (RLS would also catch)
     .is('journal_entries.deleted_at', null)
    for (const [col, v] of tagParams) {
      if (!v) continue
      r = v === 'none' ? r.is(col, null) : r.eq(col, parseInt(v))
    }
    return r
  }

  try {
    // Supabase returns at most 1000 rows per request, so read every line of
    // this account in pages (fixed order by id) until none are left.
    const allLines: any[] = []
    for (let from = 0; ; from += 1000) {
      const { data: page, error: pageErr } = await baseQuery(
        supabase.from('journal_lines')
          .select(accountIds
            ? 'id, debit, credit, source_type, source_id, account:accounts(code, name), journal_entries!inner(entry_no, date, description, id, created_at)'
            : 'id, debit, credit, source_type, source_id, journal_entries!inner(entry_no, date, description, id, created_at)')
      )
        .order('id', { ascending: true })
        .range(from, from + 999)

      if (pageErr) throw new Error(pageErr.message)
      if (!page || page.length === 0) break
      allLines.push(...page)
      if (page.length < 1000) break
    }

    if (allLines.length === 0 && periodOnly) {
      return NextResponse.json({ openingBalance: 0, lines: [], totals: { debit: 0, credit: 0 } })
    }
    if (allLines.length === 0) {
      return NextResponse.json({
        openingBalance: 0,
        lines: [{
          id: 'opening',
          entry_no: '',
          entry_id: null,
          date: startDate,
          description: 'Opening Balance',
          debit: 0,
          credit: 0,
          running_balance: 0,
          isOpening: true,
        }],
      })
    }

    // 3. Sort and compute balances -- date first, then real creation time as a
    // same-day tiebreaker so entries reflect true chronological order.
    // LEDGER-CLEAN-HISTORY: hide the superseded edit trail of payments / receipts (display only, totals unchanged)
    const visibleLines = hideSupersededPostings(allLines)
    const sorted = [...visibleLines].sort((a: any, b: any) => {
      const dateA = a.journal_entries?.date || ''
      const dateB = b.journal_entries?.date || ''
      const dateCompare = dateA.localeCompare(dateB)
      if (dateCompare !== 0) return dateCompare
      const createdA = a.journal_entries?.created_at || ''
      const createdB = b.journal_entries?.created_at || ''
      return createdA.localeCompare(createdB)
    })

    let openingBalance = 0
    let firstBefore: string | null = null   // earliest entry date before the start date (for the Opening Balance click-through)
    const periodLines: any[] = []

    for (const line of sorted) {
      const date = line.journal_entries?.date
      if (!date) continue
      const net = (line.debit || 0) - (line.credit || 0)

      if (date < startDate) {
        if (periodOnly) continue
        openingBalance += net
        if (firstBefore === null || date < firstBefore) firstBefore = date
      } else if (date >= startDate && date <= endDate) {
        periodLines.push({
          id: line.id,
          entry_no: line.journal_entries?.entry_no || '',
          entry_id: line.journal_entries?.id || null,
          source_type: line.source_type || null,
          source_id: line.source_id ?? null,
          ...(accountIds ? { account_code: line.account?.code || '', account_name: line.account?.name || '' } : {}),
          date,
          description: line.journal_entries?.description || '',
          debit: line.debit || 0,
          credit: line.credit || 0,
        })
      }
    }

    // Attach the customer / vendor behind each line (looked up from its source document).
    // This is optional information: any failure here must never break the ledger.
    try {
      const parties = await resolveParties(supabase, periodLines)
      for (const l of periodLines) {
        const p = parties.get(partyKey(l.source_type, l.source_id))
        if (p) { l.party_name = p.name; l.party_kind = p.kind }
      }
    } catch { /* party is optional */ }

    let running = openingBalance
    const finalLines: any[] = openingBalance !== 0 ? [
      {
        id: 'opening',
        entry_no: '',
        entry_id: null,
        date: startDate,
        description: 'Opening Balance',
        drill: makeOpeningDrill(firstBefore, startDate),
        debit: openingBalance > 0 ? openingBalance : 0,
        credit: openingBalance < 0 ? -openingBalance : 0,
        running_balance: openingBalance,
        isOpening: true,
      },
    ] : []

    for (const line of periodLines) {
      running += (line.debit || 0) - (line.credit || 0)
      line.running_balance = running
      finalLines.push({ ...line, isOpening: false })
    }

    const totals = periodLines.reduce(
      (t: { debit: number; credit: number }, l: any) => ({ debit: t.debit + (l.debit || 0), credit: t.credit + (l.credit || 0) }),
      { debit: 0, credit: 0 }
    )
    return NextResponse.json({ openingBalance, lines: finalLines, totals })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}