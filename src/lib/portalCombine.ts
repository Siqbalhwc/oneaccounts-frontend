// GROUP PORTAL - pure calculation helpers (no database, no browser). Unit tested.
// The numbers themselves come from each company's own get_dashboard_metrics function, so the
// Group figures always agree with what that company sees on its own dashboard.

export interface MonthPoint { month: string; profit: number }
export interface TopCustomer { name: string; revenue: number; outstanding: number }
export interface Metrics {
  revenueTotal: number
  expenseTotal: number
  profit: number
  cashBalance: number
  totalReceivables: number
  totalPayables: number
  overdueInvoicesCount: number
  overdueBillsCount: number
  monthlyProfit: MonthPoint[]
  topCustomers: TopCustomer[]
}

const num = (v: any): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

// Turn the raw JSON of get_dashboard_metrics into a clean, fully-numeric object.
export function normalizeMetrics(raw: any): Metrics {
  const rev = r2(num(raw?.revenueTotal))
  const exp = r2(num(raw?.expenseTotal))
  return {
    revenueTotal: rev,
    expenseTotal: exp,
    profit: r2(rev - exp),
    cashBalance: r2(num(raw?.cashBalance)),
    totalReceivables: r2(num(raw?.totalReceivables)),
    totalPayables: r2(num(raw?.totalPayables)),
    overdueInvoicesCount: Math.round(num(raw?.overdueInvoicesCount)),
    overdueBillsCount: Math.round(num(raw?.overdueBillsCount)),
    monthlyProfit: Array.isArray(raw?.monthlyProfit)
      ? raw.monthlyProfit.map((m: any) => ({ month: String(m?.month ?? ''), profit: r2(num(m?.profit)) }))
      : [],
    topCustomers: Array.isArray(raw?.topCustomers)
      ? raw.topCustomers.map((c: any) => ({
          name: String(c?.name ?? ''),
          revenue: r2(num(c?.revenue)),
          outstanding: r2(num(c?.outstanding)),
        }))
      : [],
  }
}

// Add several companies together. Every company is asked for the same date range, so their
// month lists line up one-to-one; if they ever differ in length we fall back to matching by label.
export function combineMetrics(list: Metrics[]): Metrics {
  const sum = (f: (m: Metrics) => number) => r2(list.reduce((a, m) => a + f(m), 0))

  let monthly: MonthPoint[] = []
  if (list.length > 0) {
    const sameLength = list.every(m => m.monthlyProfit.length === list[0].monthlyProfit.length)
    if (sameLength) {
      monthly = list[0].monthlyProfit.map((p, i) => ({
        month: p.month,
        profit: r2(list.reduce((a, m) => a + m.monthlyProfit[i].profit, 0)),
      }))
    } else {
      const order: string[] = []
      const totals = new Map<string, number>()
      for (const m of list) {
        for (const p of m.monthlyProfit) {
          if (!totals.has(p.month)) { order.push(p.month); totals.set(p.month, 0) }
          totals.set(p.month, (totals.get(p.month) as number) + p.profit)
        }
      }
      monthly = order.map(k => ({ month: k, profit: r2(totals.get(k) as number) }))
    }
  }

  const revenue = sum(m => m.revenueTotal)
  const expense = sum(m => m.expenseTotal)
  return {
    revenueTotal: revenue,
    expenseTotal: expense,
    profit: r2(revenue - expense),
    cashBalance: sum(m => m.cashBalance),
    totalReceivables: sum(m => m.totalReceivables),
    totalPayables: sum(m => m.totalPayables),
    overdueInvoicesCount: sum(m => m.overdueInvoicesCount),
    overdueBillsCount: sum(m => m.overdueBillsCount),
    monthlyProfit: monthly,
    topCustomers: [], // customers are never merged across companies
  }
}

// Date check used by the API route: strict YYYY-MM-DD, real calendar date.
export function isIsoDate(s: string | null): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(s + 'T00:00:00Z')
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}
