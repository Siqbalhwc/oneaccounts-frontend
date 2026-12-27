// The one place that decides how dates look in OneAccounts.
//   date: 26 Dec 2026   month: Dec 2026   date and time: 26 Dec 2026, 02:05 PM (company time)
// Stored values, date boxes' values, imports and file names stay YYYY-MM-DD.
import { activeTimeZoneName } from "@/lib/companyTime"

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
type Value = string | number | Date | null | undefined

// Year, month, day, hour, minute as seen in the company's time zone
function parts(v: Value): { y: string; m: number; d: string; hh: number; mm: string } | null {
  if (typeof v === "string") {
    // A plain date (or month) has no time zone: never shift it
    const plain = v.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/)
    if (plain) return { y: plain[1], m: Number(plain[2]), d: plain[3] || "01", hh: 0, mm: "00" }
  }
  const date = v instanceof Date ? v : new Date(v as string | number)
  if (isNaN(date.getTime())) return null
  const p: Record<string, string> = {}
  new Intl.DateTimeFormat("en-GB", {
    timeZone: activeTimeZoneName(), year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date).forEach(x => { p[x.type] = x.value })
  return { y: p.year, m: Number(p.month), d: p.day, hh: Number(p.hour), mm: p.minute }
}

const empty = (v: Value) => v === null || v === undefined || v === ""

export function showDate(v: Value): string {
  if (empty(v)) return ""
  const p = parts(v)
  return p && MONTHS[p.m - 1] ? `${p.d} ${MONTHS[p.m - 1]} ${p.y}` : String(v)
}

export function showMonth(v: Value): string {
  if (empty(v)) return ""
  const p = parts(v)
  return p && MONTHS[p.m - 1] ? `${MONTHS[p.m - 1]} ${p.y}` : String(v)
}

export function showDateTime(v: Value): string {
  if (empty(v)) return ""
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return showDate(v)
  const p = parts(v)
  if (!p) return String(v)
  const h = p.hh % 12 || 12
  return `${p.d} ${MONTHS[p.m - 1]} ${p.y}, ${String(h).padStart(2, "0")}:${p.mm} ${p.hh < 12 ? "AM" : "PM"}`
}

// Dates written as 2026-12-26 (or a time stamp) inside a longer text, e.g. a report heading.
// Numbers that only look similar, such as a document number INV-2026-12-26, are left alone.
const IN_TEXT = /(?<![\w\-\/.])(?:19|20)\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?(?![\w\-\/])/g

export function textDates(text: string): string {
  return text.replace(IN_TEXT, m => showDate(m))
}

// Excel sheets built directly: a cell holding only a date becomes a real Excel date shown as 26-Dec-2026
export function sheetDates(ws: any): void {
  for (const key of Object.keys(ws)) {
    const cell = key.startsWith("!") ? null : ws[key]
    if (!cell || cell.t !== "s" || typeof cell.v !== "string") continue
    const m = cell.v.match(/^((?:19|20)\d{2})-(\d{2})-(\d{2})$/)
    if (m) {
      cell.t = "n"
      cell.v = (Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - Date.UTC(1899, 11, 30)) / 86400000
      cell.z = "dd-mmm-yyyy"
      delete cell.w
    } else {
      const t = textDates(cell.v)
      if (t !== cell.v) { cell.v = t; delete cell.w }
    }
  }
}
