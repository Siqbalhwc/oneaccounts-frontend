// Shared date helpers for financial reports (Profit & Loss, Balance Sheet).
// All dates are LOCAL calendar dates as YYYY-MM-DD (never UTC, so Pakistan
// users do not see "yesterday" early in the morning).

export function toISODate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

export function todayISO(): string {
  return toISODate(new Date())
}

export function parseISO(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}

export function addDaysISO(iso: string, n: number): string {
  const d = parseISO(iso)
  d.setDate(d.getDate() + n)
  return toISODate(d)
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

// 2026-07-01 -> "01 Jul 2026"
export function formatDisplayDate(iso: string): string {
  if (!iso || iso.length < 10) return iso || ""
  const [y, m, d] = iso.split("-")
  return `${d} ${MONTHS[Number(m) - 1] || m} ${y}`
}

// First day of the fiscal year that contains `ref` (startMonth 1..12).
export function fiscalYearStartISO(startMonth: number, ref: Date = new Date()): string {
  const sm = Math.min(12, Math.max(1, Math.round(startMonth || 1)))
  const month = ref.getMonth() + 1
  const year = month >= sm ? ref.getFullYear() : ref.getFullYear() - 1
  return toISODate(new Date(year, sm - 1, 1))
}

export function fiscalYearStartForDate(startMonth: number, iso: string): string {
  return fiscalYearStartISO(startMonth, parseISO(iso))
}

export interface PeriodPreset {
  key: string
  label: string
  range: () => [string, string]
}

function monthEnd(y: number, m0: number): Date {
  return new Date(y, m0 + 1, 0)
}

// Date-range presets (Profit & Loss)
export function rangePresets(startMonth: number, todayStr?: string): PeriodPreset[] {
  const now = todayStr ? parseISO(todayStr) : new Date()
  const today = toISODate(now)
  const fyStart = parseISO(fiscalYearStartISO(startMonth, now))
  const monthsIntoFY = (now.getFullYear() - fyStart.getFullYear()) * 12 + (now.getMonth() - fyStart.getMonth())
  const qIndex = Math.floor(monthsIntoFY / 3)
  const qStart = new Date(fyStart.getFullYear(), fyStart.getMonth() + qIndex * 3, 1)
  const lastQStart = new Date(qStart.getFullYear(), qStart.getMonth() - 3, 1)
  const lastQEnd = new Date(qStart.getFullYear(), qStart.getMonth(), 0)
  const lastFYStart = new Date(fyStart.getFullYear() - 1, fyStart.getMonth(), 1)
  const lastFYEnd = new Date(fyStart.getFullYear(), fyStart.getMonth(), 0)
  const lm = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  return [
    { key: "this_month", label: "This month", range: () => [toISODate(new Date(now.getFullYear(), now.getMonth(), 1)), today] },
    { key: "last_month", label: "Last month", range: () => [toISODate(lm), toISODate(monthEnd(lm.getFullYear(), lm.getMonth()))] },
    { key: "this_quarter", label: "This quarter", range: () => [toISODate(qStart), today] },
    { key: "last_quarter", label: "Last quarter", range: () => [toISODate(lastQStart), toISODate(lastQEnd)] },
    { key: "this_fy", label: "This fiscal year", range: () => [toISODate(fyStart), today] },
    { key: "last_fy", label: "Last fiscal year", range: () => [toISODate(lastFYStart), toISODate(lastFYEnd)] },
  ]
}

// "As at" presets (Balance Sheet): [start unused, end]
export function asAtPresets(startMonth: number, todayStr?: string): PeriodPreset[] {
  const now = todayStr ? parseISO(todayStr) : new Date()
  const today = toISODate(now)
  const fyStart = parseISO(fiscalYearStartISO(startMonth, now))
  const monthsIntoFY = (now.getFullYear() - fyStart.getFullYear()) * 12 + (now.getMonth() - fyStart.getMonth())
  const qIndex = Math.floor(monthsIntoFY / 3)
  const qStart = new Date(fyStart.getFullYear(), fyStart.getMonth() + qIndex * 3, 1)
  const lastQEnd = new Date(qStart.getFullYear(), qStart.getMonth(), 0)
  const lastFYEnd = new Date(fyStart.getFullYear(), fyStart.getMonth(), 0)
  const lastMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0)
  return [
    { key: "today", label: "Today", range: () => [today, today] },
    { key: "last_month_end", label: "End of last month", range: () => [toISODate(lastMonthEnd), toISODate(lastMonthEnd)] },
    { key: "last_quarter_end", label: "End of last quarter", range: () => [toISODate(lastQEnd), toISODate(lastQEnd)] },
    { key: "last_fy_end", label: "End of last fiscal year", range: () => [toISODate(lastFYEnd), toISODate(lastFYEnd)] },
  ]
}

// Same day-of-month N months away, clamped to the month length (31 Mar - 1 month = 28 Feb).
export function addMonthsISO(iso: string, n: number): string {
  const d = parseISO(iso)
  const day = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + n)
  const dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  d.setDate(Math.min(day, dim))
  return toISODate(d)
}

export type CompareMode = "none" | "prev" | "lastyear"

// The period a report is compared with.
//   lastyear: the same dates one year earlier.
//   prev:     the period right before. A range that starts on the 1st of a month moves back by whole months
//             (1 Dec - 20 Dec -> 1 Nov - 30 Nov); any other range moves back by the same number of days.
export function comparisonRange(start: string, end: string, mode: "prev" | "lastyear"): [string, string] {
  if (mode === "lastyear") return [addMonthsISO(start, -12), addMonthsISO(end, -12)]
  const s = parseISO(start)
  const e = parseISO(end)
  if (s.getDate() === 1) {
    const n = (e.getFullYear() - s.getFullYear()) * 12 + (e.getMonth() - s.getMonth()) + 1
    return [addMonthsISO(start, -n), addDaysISO(start, -1)]
  }
  const days = Math.round((e.getTime() - s.getTime()) / 86400000) + 1
  const pe = addDaysISO(start, -1)
  return [addDaysISO(pe, -(days - 1)), pe]
}
