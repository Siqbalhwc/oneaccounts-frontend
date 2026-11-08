// GROUP PORTAL - period presets shared by the dashboard and the reports.
// Local-date safe (no toISOString: in Pakistan time it can move a date back by one day).
const pad = (n: number) => String(n).padStart(2, '0')
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export type PresetKey = 'last12' | 'thisMonth' | 'lastMonth' | 'fiscal' | 'lastFiscal' | 'thisYear' | 'custom'
export const PERIOD_PRESETS: { key: PresetKey; label: string }[] = [
  { key: 'last12', label: 'Last 12 months' },
  { key: 'thisMonth', label: 'This month' },
  { key: 'lastMonth', label: 'Last month' },
  { key: 'fiscal', label: 'This fiscal year (Jul-Jun)' },
  { key: 'lastFiscal', label: 'Last fiscal year' },
  { key: 'thisYear', label: 'This calendar year' },
  { key: 'custom', label: 'Custom' },
]

export function rangeFor(key: PresetKey, today: Date = new Date()): { from: string; to: string } {
  const t = today
  const todayStr = ymd(t)
  const fyStart = t.getMonth() >= 6 ? t.getFullYear() : t.getFullYear() - 1
  switch (key) {
    case 'thisMonth': return { from: ymd(new Date(t.getFullYear(), t.getMonth(), 1)), to: todayStr }
    case 'lastMonth': return {
      from: ymd(new Date(t.getFullYear(), t.getMonth() - 1, 1)),
      to: ymd(new Date(t.getFullYear(), t.getMonth(), 0)),
    }
    case 'fiscal': return { from: `${fyStart}-07-01`, to: todayStr }
    case 'lastFiscal': return { from: `${fyStart - 1}-07-01`, to: `${fyStart}-06-30` }
    case 'thisYear': return { from: `${t.getFullYear()}-01-01`, to: todayStr }
    default: return { from: ymd(new Date(t.getFullYear(), t.getMonth() - 11, 1)), to: todayStr }
  }
}

// "As of" dates for the balance sheet
export type AsOfKey = 'today' | 'lastMonthEnd' | 'fyEnd' | 'custom'
export const ASOF_PRESETS: { key: AsOfKey; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'lastMonthEnd', label: 'End of last month' },
  { key: 'fyEnd', label: 'End of last fiscal year (30 Jun)' },
  { key: 'custom', label: 'Custom date' },
]
export function asOfFor(key: AsOfKey, today: Date = new Date()): string {
  const t = today
  if (key === 'lastMonthEnd') return ymd(new Date(t.getFullYear(), t.getMonth(), 0))
  if (key === 'fyEnd') return `${t.getMonth() >= 6 ? t.getFullYear() : t.getFullYear() - 1}-06-30`
  return ymd(t)
}
