// Company time: "today", the hour of the day and displayed times follow the COMPANY's time zone
// (Settings > Company > Regional settings), wherever the user is sitting and whatever the device clock says.
// Dates are plain YYYY-MM-DD strings. Nothing here touches stored data.

export const FALLBACK_TIME_ZONE = "Asia/Karachi"

export function isValidTimeZone(tz?: string | null): boolean {
  if (!tz) return false
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz })
    return true
  } catch {
    return false
  }
}

function zoneOrFallback(tz?: string | null): string {
  return tz && isValidTimeZone(tz) ? tz : FALLBACK_TIME_ZONE
}

function partsIn(tz: string, now: Date, opts: Intl.DateTimeFormatOptions) {
  const out: Record<string, string> = {}
  for (const p of new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", ...opts }).formatToParts(now)) {
    if (p.type !== "literal") out[p.type] = p.value
  }
  return out
}

// Today's date in the company's time zone, e.g. "2026-12-21"
export function todayInTimeZone(tz?: string | null, now: Date = new Date()): string {
  const p = partsIn(zoneOrFallback(tz), now, { year: "numeric", month: "2-digit", day: "2-digit" })
  return `${p.year}-${p.month}-${p.day}`
}

// Hour of the day (0-23) in the company's time zone, for greetings
export function hourInTimeZone(tz?: string | null, now: Date = new Date()): number {
  return Number(partsIn(zoneOrFallback(tz), now, { hour: "2-digit" }).hour) % 24
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

// A saved moment (UTC timestamp) shown as a company-time date: "21 Dec 2026"
export function formatDateInTimeZone(value: string | Date | null | undefined, tz?: string | null): string {
  if (!value) return ""
  const d = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(d.getTime())) return ""
  const p = partsIn(zoneOrFallback(tz), d, { year: "numeric", month: "2-digit", day: "2-digit" })
  return `${p.day} ${MONTHS[Number(p.month) - 1]} ${p.year}`
}

// A saved moment shown with its time in the company's time zone: "21 Dec 2026, 02:15"
export function formatDateTimeInTimeZone(value: string | Date | null | undefined, tz?: string | null): string {
  if (!value) return ""
  const d = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(d.getTime())) return ""
  const p = partsIn(zoneOrFallback(tz), d, { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
  return `${p.day} ${MONTHS[Number(p.month) - 1]} ${p.year}, ${p.hour}:${p.minute}`
}

// The open company's time zone, for screen code that is not a React hook (set by CompanyProvider in the browser).
let activeTimeZone: string | null = null
export function setActiveTimeZone(tz?: string | null) { activeTimeZone = tz || null }
export function activeCompanyToday(): string { return todayInTimeZone(activeTimeZone) }

// A calendar date built from year / month / day, as YYYY-MM-DD. (toISOString() would move it
// to the previous day in any time zone ahead of UTC.)
export function ymdLocal(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

export function activeTimeZoneName(): string { return zoneOrFallback(activeTimeZone) }
