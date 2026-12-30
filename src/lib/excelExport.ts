// EXCEL-EXPORT: one shared way to turn any list or report into an .xlsx file.
// Runs in the browser. Numbers stay real numbers (so the user can add / filter / pivot in Excel),
// dates become real Excel dates, money gets 2 decimals with thousands separators.
import { textDates, sheetDates, showDateTime } from "@/lib/dates"
import { activeCompanyToday } from "@/lib/companyTime"
import { getActiveCurrency } from "@/lib/baseCurrency"
import * as XLSX from "xlsx"

export type XKind = "text" | "money" | "qty" | "date" | "number"
export type XCol = { key: string; label: string; kind?: XKind; total?: boolean }
export type XValue = string | number | null | undefined

const MONEY_FMT = "#,##0.00;-#,##0.00"
const QTY_FMT = "#,##0.###;-#,##0.###"
const DATE_FMT = "dd-mmm-yyyy"

// "2026-12-10" or "2026-12-10T..." -> exact Excel date number (no time-zone shift); anything else stays text
function toDate(v: XValue): number | string {
  const s = String(v ?? "").trim()
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  if (!m) return s
  return (Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - Date.UTC(1899, 11, 30)) / 86400000
}

function toNum(v: XValue): number | string {
  if (v === null || v === undefined || v === "") return ""
  if (typeof v === "number") return Number.isFinite(v) ? v : ""
  const n = Number(String(v).replace(/,/g, ""))
  return Number.isFinite(n) ? n : String(v)
}

export interface ExcelSheet {
  name: string                         // sheet tab name (max 31 chars)
  cols: XCol[]
  rows: any[]
  value: (row: any, key: string) => XValue
  totalsLabel?: string                 // adds a totals row for columns with total: true (default label "Total")
  countInTotal?: (row: any) => boolean // e.g. leave reversed documents out of the totals row
  pre?: XValue[][]                     // extra lines printed above the table (after the title lines)
  level?: (row: any) => number         // FOLD-EXPORT: 1 or 2 = detail line, gets Excel +/- grouping
  hidden?: (row: any) => boolean       // FOLD-EXPORT: true = that section is folded on screen
  totalAbove?: boolean                 // FOLD-EXPORT: the line with the total sits above its details
}

export interface ExcelBook {
  fileBase: string                     // file name without .xlsx
  title: string                        // first line in every sheet
  subtitle?: string                    // second line (period, filters ...)
  sheets: ExcelSheet[]
}

function buildSheet(book: ExcelBook, s: ExcelSheet): XLSX.WorkSheet {
  const head: XValue[][] = [[textDates(book.title)]]
  if (book.subtitle) head.push([textDates(book.subtitle)])
  head.push(["Exported on " + showDateTime(new Date())])
  if (s.pre && s.pre.length) head.push([], ...s.pre)
  head.push([])
  const headerRow = head.length
  const aoa: any[][] = [...head, s.cols.map(c => c.label)]

  const sums: number[] = s.cols.map(() => 0)
  for (const r of s.rows) {
    aoa.push(s.cols.map((c, i) => {
      const v = s.value(r, c.key)
      if (c.kind === "date") return toDate(v)
      if (c.kind === "money" || c.kind === "qty" || c.kind === "number") {
        const n = toNum(v)
        if (typeof n === "number" && c.total && (!s.countInTotal || s.countInTotal(r))) sums[i] += n
        return n
      }
      return v === null || v === undefined ? "" : v
    }))
  }
  const hasTotals = s.cols.some(c => c.total) && s.rows.length > 0
  if (hasTotals) {
    aoa.push(s.cols.map((c, i) => (c.total ? Math.round(sums[i] * 100) / 100 : i === 0 ? (s.totalsLabel || "Total") : "")))
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa)
  sheetDates(ws)   // dates in columns or extra lines that were not marked as date
  const range = XLSX.utils.decode_range(ws["!ref"] || "A1")
  for (let R = headerRow + 1; R <= range.e.r; R++) {
    s.cols.forEach((c, C) => {
      const cell = ws[XLSX.utils.encode_cell({ r: R, c: C })]
      if (!cell) return
      if (cell.t === "n" && c.kind === "money") cell.z = MONEY_FMT
      if (cell.t === "n" && c.kind === "qty") cell.z = QTY_FMT
      if (c.kind === "date" && cell.t === "n") cell.z = DATE_FMT
    })
  }
  ws["!cols"] = s.cols.map((c, i) => {
    if (c.kind === "date") return { wch: 13 }
    if (c.kind === "money") return { wch: 16 }
    if (c.kind === "qty" || c.kind === "number") return { wch: 12 }
    let w = String(c.label).length
    for (let k = 0; k < Math.min(s.rows.length, 300); k++) {
      const v = aoa[headerRow + 1 + k]?.[i]
      if (v !== undefined && v !== null) w = Math.max(w, String(v).length)
    }
    return { wch: Math.min(Math.max(w + 2, 10), 50) }
  })
  // FOLD-EXPORT: same folded / unfolded state as the screen, and the user can still press + / - in Excel
  if (s.level) {
    const rowInfo: XLSX.RowInfo[] = []
    s.rows.forEach((r, i) => {
      const level = s.level!(r)
      if (level > 0) rowInfo[headerRow + 1 + i] = { level, hidden: !!s.hidden?.(r) } as XLSX.RowInfo
    })
    ws["!rows"] = rowInfo
    ws["!outline"] = { above: !!s.totalAbove } as any
  }
  // filter arrows on the header row (Excel: Data > Filter); not on grouped sheets, filtering would undo the folding
  if (!s.level && s.rows.length > 0 && s.cols.length > 0) {
    ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: headerRow, c: 0 }, e: { r: headerRow + s.rows.length, c: s.cols.length - 1 } }) }
  }
  return ws
}

const safeSheetName = (n: string) => (n.replace(/[\\/?*[\]:]/g, " ").trim() || "Sheet").slice(0, 31)
const safeFileName = (n: string) => n.replace(/[^A-Za-z0-9 _.-]/g, "_").replace(/\s+/g, "_")

export function downloadExcel(book: ExcelBook) {
  const wb = XLSX.utils.book_new()
  const used = new Set<string>()
  for (const s of book.sheets) {
    let name = safeSheetName(s.name)
    let k = 2
    while (used.has(name)) name = safeSheetName(s.name).slice(0, 28) + " " + k++
    used.add(name)
    XLSX.utils.book_append_sheet(wb, buildSheet(book, s), name)
  }
  XLSX.writeFile(wb, safeFileName(book.fileBase) + ".xlsx")
}

// Today as YYYY-MM-DD (local) for file names
export const xToday = () => activeCompanyToday()

// Columns ticked in the "Columns" button, in screen order, with their Excel kind
export function pickedCols(defs: { key: string; label: string }[], isOn: (k: string) => boolean,
  kinds: Record<string, XKind> = {}, totals: string[] = [], labels: Record<string, string> = {}): XCol[] {
  return defs.filter(d => isOn(d.key)).map(d => ({ key: d.key, label: labels[d.key] || d.label, kind: kinds[d.key] || "text", total: totals.includes(d.key) }))
}

// ── Ledgers (customer / vendor / general / account) ─────────────────────────────
// Same lines the screen and the PDF use; the opening line stays first and is left out of the debit / credit totals.
export function exportLedgerExcel(o: {
  fileBase: string; title: string; who: string; startDate: string; endDate: string
  lines: any[]; withParty?: boolean; fcCurrency?: string; notes?: string[]
}) {
  const fc = !!o.fcCurrency && o.fcCurrency !== "PKR"
  const cols: XCol[] = [
    { key: "date", label: "Date", kind: "date" },
    { key: "entry_no", label: "Entry #" },
    { key: "description", label: "Description" },
    ...(o.withParty ? [{ key: "party_name", label: "Party" } as XCol] : []),
    { key: "debit", label: `Debit (${getActiveCurrency()})`, kind: "money", total: true },
    { key: "credit", label: `Credit (${getActiveCurrency()})`, kind: "money", total: true },
    { key: "running_balance", label: `Balance (${getActiveCurrency()})`, kind: "money" },
    ...(fc ? [
      { key: "debitFc", label: `Debit (${o.fcCurrency})`, kind: "money", total: true },
      { key: "creditFc", label: `Credit (${o.fcCurrency})`, kind: "money", total: true },
      { key: "runningFc", label: `Balance (${o.fcCurrency})`, kind: "money" },
    ] as XCol[] : []),
  ]
  downloadExcel({
    fileBase: o.fileBase, title: o.title, subtitle: o.who + "   |   Period: " + o.startDate + " to " + o.endDate,
    sheets: [{
      name: "Ledger", cols, rows: o.lines, totalsLabel: "Total (period)", countInTotal: (l) => !l.isOpening,
      pre: (o.notes || []).map(n => [n]),
      value: (l, k) => {
        if (k === "description" && l.isOpening) return l.description || "Opening balance"
        if (k === "debit" || k === "credit" || k === "running_balance") return Number(l[k] || 0)
        if (k === "debitFc" || k === "creditFc" || k === "runningFc") return l[k] === null || l[k] === undefined ? "" : Number(l[k])
        return l[k] ?? ""
      },
    }],
  })
}

// ── Report sheets with sections (P&L, Balance Sheet ...) ───────────────────────
// Each line is { c: [first column, second column ...], level?, hidden? }
export type OutlineLine = { c: XValue[]; level?: number; hidden?: boolean }
export function outlineSheet(o: { name: string; heads: string[]; lines: OutlineLine[]; totalAbove?: boolean; textCols?: number }): ExcelSheet {
  const textCols = o.textCols ?? 1
  return {
    name: o.name,
    cols: o.heads.map((label, i) => ({ key: String(i), label, kind: (i < textCols ? "text" : "money") as XKind })),
    rows: o.lines,
    value: (line: OutlineLine, key) => line.c[Number(key)] ?? "",
    level: (line: OutlineLine) => line.level || 0,
    hidden: (line: OutlineLine) => !!line.hidden,
    totalAbove: o.totalAbove,
  }
}

// ── AR / AP aging: sheet 1 = as on screen (party rows, documents grouped under them), sheet 2 = every open document ─────
export function exportAgingExcel(o: {
  kind: "AR" | "AP"; asOfDate: string; filterLabel: string
  groups: { open?: boolean; name: string; current: number; days1to30: number; days31to60: number; days61to90: number; over90: number; total: number; fcLabel?: string; rows: { docNo: string; docDate: string; current: number; days1to30: number; days31to60: number; days61to90: number; over90: number; total: number; fcLabel?: string }[] }[]
}) {
  const party = o.kind === "AR" ? "Customer" : "Supplier"
  const buckets: XCol[] = [
    { key: "current", label: "Current", kind: "money", total: true },
    { key: "days1to30", label: "1-30 days", kind: "money", total: true },
    { key: "days31to60", label: "31-60 days", kind: "money", total: true },
    { key: "days61to90", label: "61-90 days", kind: "money", total: true },
    { key: "over90", label: "Over 90 days", kind: "money", total: true },
    { key: "total", label: `Total (${getActiveCurrency()})`, kind: "money", total: true },
  ]
  const anyFc = o.groups.some(g => !!g.fcLabel || g.rows.some(r => !!r.fcLabel))
  const fcCol: XCol[] = anyFc ? [{ key: "fcLabel", label: "Foreign balance" }] : []
  const detail = o.groups.flatMap(g => g.rows.map(r => ({ ...r, party: g.name })))
  const num = (row: any, k: string) => (row.isHead && k !== "name") ? "" : (k === "name" || k === "party" || k === "docNo" || k === "docDate" || k === "fcLabel") ? (row[k] ?? "") : Number(row[k] || 0)
  downloadExcel({
    fileBase: (o.kind === "AR" ? "AR_Aging_" : "AP_Aging_") + o.asOfDate,
    title: o.kind === "AR" ? "Accounts Receivable Aging" : "Accounts Payable Aging",
    subtitle: "As of " + o.asOfDate + "   |   " + o.filterLabel,
    sheets: [
      // FOLD-EXPORT: customers / vendors unfolded on screen show their documents here too; folded ones open with +
      { name: "Aging", value: num, cols: [{ key: "name", label: party + " / Document" }, { key: "docDate", label: "Date", kind: "date" }, ...buckets, ...fcCol],
        // name line, its documents, then its total underneath. A folded party shows only the total line.
        rows: o.groups.flatMap((g): any[] => [
          { name: g.name, isHead: true, isDoc: true, open: g.open },
          ...g.rows.map(r => ({ ...r, name: "    " + r.docNo, isDoc: true, open: g.open })),
          { ...g, name: "Total " + g.name, docDate: "" },
        ]),
        level: (r) => (r.isDoc ? 1 : 0), hidden: (r) => !!r.isDoc && !r.open, totalAbove: false,
        totalsLabel: "Grand Total", countInTotal: (r) => !r.isDoc },
      { name: "Documents", rows: detail, value: num,
        cols: [{ key: "party", label: party }, { key: "docNo", label: "Document #" }, { key: "docDate", label: "Date", kind: "date" }, ...buckets, ...fcCol] },
    ],
  })
}
