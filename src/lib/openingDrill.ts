// Helpers for the "click the Opening Balance row to see what it is made of" link on the ledgers.
// The ledger screens open the SAME ledger, in a new tab, for the period before the start date.

export type OpeningDrill = { from: string; to: string }

const ISO = /^\d{4}-\d{2}-\d{2}$/

// The calendar day before an ISO date (YYYY-MM-DD). Returns '' for anything that is not a real date.
export function dayBefore(iso: string): string {
  if (!ISO.test(iso)) return ''
  const d = new Date(iso + 'T00:00:00Z')
  if (Number.isNaN(d.getTime())) return ''
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

// first = the earliest entry date found before the start date. Null when there is nothing to show.
export function makeOpeningDrill(first: string | null | undefined, startDate: string): OpeningDrill | null {
  if (!first || !ISO.test(first)) return null
  const to = dayBefore(startDate)
  if (!to || first > to) return null
  return { from: first, to }
}

export function openingDrillHref(path: string, params: Record<string, string>, drill?: OpeningDrill | null): string | undefined {
  if (!drill || !drill.from || !drill.to) return undefined
  const qs = new URLSearchParams({ ...params, startDate: drill.from, endDate: drill.to })
  return path + '?' + qs.toString()
}
