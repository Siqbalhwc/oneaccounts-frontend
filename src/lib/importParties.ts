// Reads a customer / vendor import file (Excel or CSV) into plain text rows. All checking is done by the database.
import * as XLSX from "xlsx"
import * as Papa from "papaparse"

export type PartyKind = "customer" | "vendor"
export type ImportRow = Record<string, string> & { row: any }
export const MAX_ROWS = 10000

export const partyColumns = (kind: PartyKind) => [
  "code", "name", "country_code", "phone", "email", "address", "payment_terms", "ntn", "strn",
  "opening_balance", "opening_date", "currency", "exchange_rate",
  ...(kind === "vendor" ? ["project"] : []), "location", "activity",
  ...(kind === "customer" ? ["old_customer_id"] : []),
]

const pad = (n: number) => String(n).padStart(2, "0")

// YYYY-MM-DD, DD-MM-YYYY or DD/MM/YYYY (day first). Anything else is passed through so the check reports it.
export function normalizeDate(v: unknown): string {
  if (typeof v === "number") {
    const d = XLSX.SSF.parse_date_code(v)
    return d ? `${d.y}-${pad(d.m)}-${pad(d.d)}` : String(v)
  }
  const s = String(v ?? "").trim()
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/)
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/)
  if (m) return `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`
  return s
}

function cellText(key: string, v: unknown): string {
  if (key === "opening_date") return normalizeDate(v)
  if (typeof v === "number") {
    // remove Excel's binary noise (1234.5600000000001) but keep real extra decimals so they are reported
    if (key === "opening_balance" || key === "exchange_rate") return String(Number(v.toPrecision(15)))
    return Number.isInteger(v) ? v.toFixed(0) : String(v)
  }
  return String(v ?? "").trim()
}

const headerKey = (h: unknown) =>
  String(h ?? "").replace(/^﻿/, "").replace(/\*/g, "").trim().toLowerCase().replace(/[\s-]+/g, "_")

export function rowsFromTable(table: unknown[][], kind: PartyKind): { rows: ImportRow[]; error?: string } {
  if (table.length < 2) return { rows: [], error: "The file has no data rows below the header row." }
  const known = partyColumns(kind)
  let headers = table[0].map(headerKey)
  // the customer Export file also carries "balance" (current balance, for information): skip it when opening_balance is there
  if (kind === "customer" && headers.includes("opening_balance")) headers = headers.map(h => (h === "balance" ? "" : h))
  for (const req of ["name", "phone"]) {
    if (!headers.includes(req)) return { rows: [], error: `Column "${req}" is missing. Please use the template.` }
  }
  const unknown = headers.filter(h => h && !known.includes(h))
  if (unknown.length) {
    const hint = unknown.includes("balance") ? ' Use "opening_balance" for the opening amount.' : ""
    return { rows: [], error: `Unknown column(s): ${unknown.join(", ")}.${hint} Please use the template.` }
  }
  const dup = headers.find((h, i) => h && headers.indexOf(h) !== i)
  if (dup) return { rows: [], error: `Column "${dup}" appears twice.` }

  const rows: ImportRow[] = []
  for (let i = 1; i < table.length; i++) {
    const line = table[i] || []
    if (line.every(c => String(c ?? "").trim() === "")) continue
    const r: any = { row: i + 1 }   // same number the user sees in Excel
    headers.forEach((h, c) => { if (h) r[h] = cellText(h, line[c]) })
    rows.push(r)
  }
  if (!rows.length) return { rows: [], error: "The file has no data rows below the header row." }
  if (rows.length > MAX_ROWS) return { rows: [], error: `Maximum ${MAX_ROWS.toLocaleString()} rows per file. This file has ${rows.length.toLocaleString()}.` }
  return { rows }
}

export async function readPartyFile(file: File, kind: PartyKind) {
  const name = file.name.toLowerCase()
  if (name.endsWith(".xlsx") || name.endsWith(".xls")) {
    const wb = XLSX.read(await file.arrayBuffer(), { type: "array" })
    const sheet = wb.Sheets["Data"] || wb.Sheets[wb.SheetNames[0]]
    if (!sheet) return { rows: [] as ImportRow[], error: "The Excel file has no sheets." }
    return rowsFromTable(XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: "", blankrows: true }), kind)
  }
  if (name.endsWith(".csv")) {
    const parsed = Papa.parse<string[]>(await file.text(), { header: false, skipEmptyLines: false })
    return rowsFromTable(parsed.data, kind)
  }
  return { rows: [] as ImportRow[], error: "Choose an Excel (.xlsx) or CSV (.csv) file." }
}
