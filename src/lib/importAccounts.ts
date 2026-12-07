// Reads a Chart of Accounts import file (Excel or CSV) into plain text rows. All checking is done by the database.
import * as XLSX from "xlsx"
import * as Papa from "papaparse"

export const ACCOUNT_COLUMNS = ["code", "name", "type", "category"]
export const MAX_ACCOUNT_ROWS = 5000

const headerKey = (h: unknown) => String(h ?? "").replace(/^﻿/, "").replace(/\*/g, "").trim().toLowerCase().replace(/[\s-]+/g, "_")
const cell = (v: unknown) => (typeof v === "number" ? (Number.isInteger(v) ? v.toFixed(0) : String(v)) : String(v ?? "").trim())

export function accountRowsFromTable(table: unknown[][]): { rows: Record<string, any>[]; error?: string } {
  if (table.length < 2) return { rows: [], error: "The file has no data rows below the header row." }
  const headers = table[0].map(headerKey)
  for (const req of ["name", "type"]) if (!headers.includes(req)) return { rows: [], error: `Column "${req}" is missing. Please use the template.` }
  const unknown = headers.filter(h => h && !ACCOUNT_COLUMNS.includes(h))
  if (unknown.length) return { rows: [], error: `Unknown column(s): ${unknown.join(", ")}. Opening balances are not part of this import. Please use the template.` }
  const dup = headers.find((h, i) => h && headers.indexOf(h) !== i)
  if (dup) return { rows: [], error: `Column "${dup}" appears twice.` }
  const rows: Record<string, any>[] = []
  for (let i = 1; i < table.length; i++) {
    const line = table[i] || []
    if (line.every(c => String(c ?? "").trim() === "")) continue
    const r: Record<string, any> = { row: i + 1 }
    headers.forEach((h, c) => { if (h) r[h] = cell(line[c]) })
    rows.push(r)
  }
  if (!rows.length) return { rows: [], error: "The file has no data rows below the header row." }
  if (rows.length > MAX_ACCOUNT_ROWS) return { rows: [], error: `Maximum ${MAX_ACCOUNT_ROWS.toLocaleString()} rows per file. This file has ${rows.length.toLocaleString()}.` }
  return { rows }
}

export async function readAccountFile(file: File) {
  const name = file.name.toLowerCase()
  if (name.endsWith(".xlsx") || name.endsWith(".xls")) {
    const wb = XLSX.read(await file.arrayBuffer(), { type: "array" })
    const sheet = wb.Sheets["Data"] || wb.Sheets[wb.SheetNames[0]]
    if (!sheet) return { rows: [] as Record<string, any>[], error: "The Excel file has no sheets." }
    return accountRowsFromTable(XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: "", blankrows: true }))
  }
  if (name.endsWith(".csv")) return accountRowsFromTable(Papa.parse<string[]>(await file.text(), { header: false, skipEmptyLines: false }).data)
  return { rows: [] as Record<string, any>[], error: "Choose an Excel (.xlsx) or CSV (.csv) file." }
}
