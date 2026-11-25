import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextRequest, NextResponse } from 'next/server'

// P&L Analysis - all heavy lifting is done in the database (get_pl_analysis),
// so the result size does not depend on how many sales lines exist.

function round2(n: number) {
  return Math.round(n * 100) / 100
}

function parseIds(raw: string | null): number[] {
  if (!raw) return []
  return raw.split(',').map(s => Number(s.trim())).filter(n => Number.isFinite(n))
}

export async function GET(request: NextRequest) {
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
  if (userError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { searchParams } = new URL(request.url)
  const startDate = searchParams.get('startDate')
  const endDate = searchParams.get('endDate')
  const groupBy = searchParams.get('groupBy') || 'day'
  const productIds = parseIds(searchParams.get('productIds'))
  const customerIds = parseIds(searchParams.get('customerIds'))
  const isFiltered = productIds.length > 0 || customerIds.length > 0

  if (!startDate || !endDate) {
    return NextResponse.json({ error: 'Missing startDate or endDate' }, { status: 400 })
  }
  if (!['day', 'product', 'customer'].includes(groupBy)) {
    return NextResponse.json({ error: 'Invalid groupBy - must be day, product or customer' }, { status: 400 })
  }

  const { data, error } = await supabase.rpc('get_pl_analysis', {
    p_start: startDate,
    p_end: endDate,
    p_group_by: groupBy,
    p_product_ids: productIds.length ? productIds : null,
    p_customer_ids: customerIds.length ? customerIds : null,
  })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  const res: any = data || {}
  const totalExpense = Number(res.total_expense) || 0
  const totalDiscount = Number(res.total_discount) || 0

  if (groupBy === 'day') {
    // Build the full list of days in the range (UTC, so no daylight-saving drift)
    const days: string[] = []
    const cursor = new Date(startDate + 'T00:00:00Z')
    const end = new Date(endDate + 'T00:00:00Z')
    while (cursor <= end) {
      days.push(cursor.toISOString().slice(0, 10))
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    }

    const incomeByDay: Record<string, number> = {}
    const cogsByDay: Record<string, number> = {}
    ;(res.days || []).forEach((x: any) => {
      incomeByDay[x.d] = Number(x.income) || 0
      cogsByDay[x.d] = Number(x.cogs) || 0
    })
    const expenseByDay: Record<string, number> = {}
    ;(res.expenses_by_day || []).forEach((x: any) => { expenseByDay[x.d] = Number(x.amount) || 0 })
    const discountByDay: Record<string, number> = {}
    ;(res.discounts_by_day || []).forEach((x: any) => { discountByDay[x.d] = Number(x.amount) || 0 })

    const income = days.map(d => round2(incomeByDay[d] || 0))
    const cogs = days.map(d => round2(cogsByDay[d] || 0))
    const grossProfit = income.map((v, i) => round2(v - cogs[i]))
    const sum = (arr: number[]) => round2(arr.reduce((a, b) => a + b, 0))

    const rows: any[] = [
      { label: 'Sales', values: income, total: sum(income) },
      { label: 'Less: Cost of Sales', values: cogs, total: sum(cogs) },
      { label: 'Gross Profit', values: grossProfit, total: sum(grossProfit), bold: true },
    ]

    if (!isFiltered) {
      const discounts = days.map(d => round2(discountByDay[d] || 0))
      const expenses = days.map(d => round2(expenseByDay[d] || 0))
      const netProfit = grossProfit.map((v, i) => round2(v - discounts[i] - expenses[i]))
      if (totalDiscount !== 0) {
        rows.push({ label: 'Less: Cash Sale Discounts', values: discounts, total: sum(discounts) })
      }
      rows.push({ label: 'Less: Administrative & Selling Expenses', values: expenses, total: sum(expenses) })
      rows.push({ label: 'Net Profit', values: netProfit, total: sum(netProfit), bold: true })
    }

    return NextResponse.json({
      groupBy: 'day',
      filtered: isFiltered,
      columns: days.map(d => Number(d.slice(8, 10))),
      dates: days,
      rows,
    })
  }

  const fallbackLabel = groupBy === 'product' ? 'Non-Product / Service Items' : 'Walk-in / No Customer'
  const rows = (res.groups || [])
    .map((g: any) => {
      const income = round2(Number(g.income) || 0)
      const cogs = round2(Number(g.cogs) || 0)
      return {
        id: g.id == null ? null : Number(g.id),
        name: g.id == null ? fallbackLabel : (g.name || `#${g.id}`),
        income,
        cogs,
        grossProfit: round2(income - cogs),
      }
    })
    .sort((a: any, b: any) => b.grossProfit - a.grossProfit)

  const totalIncome = round2(rows.reduce((a: number, r: any) => a + r.income, 0))
  const totalCogs = round2(rows.reduce((a: number, r: any) => a + r.cogs, 0))
  const totalGrossProfit = round2(totalIncome - totalCogs)

  return NextResponse.json({
    groupBy,
    filtered: isFiltered,
    rows,
    unallocatedExpenses: isFiltered ? null : round2(totalExpense),
    unallocatedDiscounts: isFiltered ? null : round2(totalDiscount),
    totals: {
      income: totalIncome,
      cogs: totalCogs,
      grossProfit: totalGrossProfit,
      netProfit: isFiltered ? null : round2(totalGrossProfit - totalDiscount - totalExpense),
    },
  })
}
