// GROUP PORTAL - PDF and Excel export of the combined reports (runs in the browser, uses the data already on screen).
import { sheetDates } from "@/lib/dates"
import { showDateTime } from "@/lib/dates"
import jsPDF from "jspdf"
import { enableUnicodeText } from "./pdf/unicodeText"
import autoTable from "jspdf-autotable"
import * as XLSX from "xlsx"
import { NAVY, DARK, MUTED, BORDER, WHITE, ROW_ALT } from "@/lib/pdf/reportCommon"
import type { Report, ReportRow } from "@/lib/portalReports"

export interface ExportMeta {
  groupName: string
  title: string          // e.g. "Profit & Loss"
  subtitle: string       // e.g. "1 Jul 2026 to 7 Nov 2026"
  fileBase: string       // e.g. "Group-Profit-Loss-2026-11-07"
}

const money = (n: number) =>
  (n < 0 ? "-" : "") + Math.abs(n).toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const pct = (n: number) => `${n.toFixed(1)}%`

function showCombined(r: Report) { return r.columns.length > 1 }

function cellsFor(row: ReportRow, r: Report): string[] {
  if (row.kind === "section") return r.columns.map(() => "").concat(showCombined(r) ? [""] : [])
  const f = row.kind === "percent" ? pct : money
  const vals = row.values.map(f)
  return showCombined(r) ? [...vals, f(row.total)] : vals
}

function labelFor(row: ReportRow): string {
  if (row.kind === "line") return `${row.code ? row.code + "  " : ""}${row.label}`
  return row.label
}

// ───────────── Excel ─────────────
export function exportReportExcel(report: Report, meta: ExportMeta) {
  const header = ["Account", ...report.columns.map(c => c.name), ...(showCombined(report) ? ["Combined"] : [])]
  const aoa: (string | number)[][] = [
    [meta.groupName], [meta.title], [meta.subtitle], ["Amounts in PKR"], [],
    header,
  ]
  for (const row of report.rows) {
    if (row.kind === "section") { aoa.push([row.label.toUpperCase()]); continue }
    const indent = row.kind === "line" ? "    " : ""
    const vals: (string | number)[] = row.values.map(v => v)
    if (showCombined(report)) vals.push(row.total)
    aoa.push([indent + labelFor(row), ...vals])
  }
  if (report.kind === "bs" && report.difference) {
    aoa.push([])
    aoa.push(["Difference (assets - liabilities & equity)", ...report.difference, ...(showCombined(report) ? [report.differenceTotal ?? 0] : [])])
  }
  for (const n of report.notes) { aoa.push([]); aoa.push([n]) }

  const ws = XLSX.utils.aoa_to_sheet(aoa)
  sheetDates(ws)
  ws["!cols"] = [{ wch: 46 }, ...report.columns.map(() => ({ wch: 18 })), ...(showCombined(report) ? [{ wch: 20 }] : [])]
  // number format on all numeric cells
  const range = XLSX.utils.decode_range(ws["!ref"] || "A1")
  for (let R = 0; R <= range.e.r; R++) for (let C = 1; C <= range.e.c; C++) {
    const cell = ws[XLSX.utils.encode_cell({ r: R, c: C })]
    if (cell && typeof cell.v === "number") cell.z = "#,##0.00;-#,##0.00"
  }
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, meta.title.slice(0, 28))
  XLSX.writeFile(wb, `${meta.fileBase}.xlsx`)
}

// ───────────── PDF ─────────────
export function exportReportPdf(report: Report, meta: ExportMeta) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" })
  enableUnicodeText(doc)
  const PW = 297, ML = 14, MR = 14
  const combined = showCombined(report)
  const nCols = report.columns.length + (combined ? 1 : 0)

  const head = [["Account", ...report.columns.map(c => c.name), ...(combined ? ["Combined"] : [])]]
  const body = report.rows.map(row => [labelFor(row), ...cellsFor(row, report)])

  const labelW = nCols >= 5 ? 80 : 100
  const numW = (PW - ML - MR - labelW) / nCols
  const fontSize = nCols >= 6 ? 7.5 : 9

  const headerBlock = () => {
    doc.setFillColor(...NAVY); doc.rect(0, 0, PW, 3, "F")
    doc.setTextColor(...NAVY); doc.setFont("helvetica", "bold"); doc.setFontSize(15)
    doc.text(meta.groupName, ML, 14)
    doc.setFontSize(13); doc.text(meta.title, PW - MR, 14, { align: "right" })
    doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(...MUTED)
    doc.text("Group Portal - combined report", ML, 19.5)
    doc.text(meta.subtitle, PW - MR, 19.5, { align: "right" })
    doc.text("Amounts in PKR", PW - MR, 24, { align: "right" })
    doc.setDrawColor(...BORDER); doc.line(ML, 27, PW - MR, 27)
  }

  autoTable(doc, {
    head, body,
    startY: 31,
    margin: { left: ML, right: MR, top: 31, bottom: 16 },
    theme: "plain",
    styles: { font: "helvetica", fontSize, textColor: DARK, cellPadding: { top: 1.8, bottom: 1.8, left: 2, right: 2 }, lineColor: BORDER, lineWidth: 0 },
    headStyles: { fillColor: NAVY, textColor: WHITE, fontStyle: "bold" },
    columnStyles: Object.fromEntries([
      [0, { cellWidth: labelW }],
      ...Array.from({ length: nCols }, (_, i) => [i + 1, { cellWidth: numW, halign: "right" as const }]),
    ]),
    didParseCell: (d) => {
      // header + numeric columns right-aligned (headStyles would otherwise override columnStyles)
      if (d.column.index > 0) d.cell.styles.halign = "right"
      if (d.section !== "body") return
      const row = report.rows[d.row.index]
      if (!row) return
      const s = d.cell.styles
      switch (row.kind) {
        case "section": s.fillColor = [226, 232, 244]; s.textColor = NAVY; s.fontStyle = "bold"; break
        case "group": s.fontStyle = "bold"; s.fillColor = ROW_ALT; break
        case "line": if (d.column.index === 0) s.cellPadding = { top: 1.6, bottom: 1.6, left: 8, right: 2 }; break
        case "subtotal": s.fontStyle = "bold"; s.fillColor = [238, 241, 248]; break
        case "total": s.fontStyle = "bold"; break
        case "grand": s.fontStyle = "bold"; s.fillColor = NAVY; s.textColor = WHITE; break
        case "percent": s.fontStyle = "italic"; s.textColor = MUTED; break
      }
      if (d.column.index > 0 && row.kind !== "grand" && row.kind !== "section" && row.kind !== "percent") {
        const v = d.column.index - 1 < row.values.length ? row.values[d.column.index - 1] : row.total
        if (v < 0) s.textColor = [185, 28, 28]
      }
    },
    didDrawPage: () => headerBlock(),
  })

  let y = (doc as any).lastAutoTable.finalY + 6
  doc.setFontSize(8.5); doc.setTextColor(...MUTED); doc.setFont("helvetica", "normal")
  if (report.kind === "bs" && report.difference) {
    const bad = report.difference.some(d => Math.abs(d) >= 0.005)
    doc.text(bad ? "Note: at least one company's balance sheet does not balance (assets differ from liabilities + equity)." : "All balance sheets balance (assets = liabilities + equity).", ML, y)
    y += 5
  }
  for (const n of report.notes) { doc.text(n, ML, y, { maxWidth: PW - ML - MR }); y += 5 }

  const pages = doc.getNumberOfPages()
  const when = showDateTime(new Date())
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    doc.setDrawColor(...BORDER); doc.line(ML, 197, PW - MR, 197)
    doc.setFontSize(8); doc.setTextColor(...MUTED)
    doc.text(`Generated by OneAccounts Group Portal on ${when}`, ML, 202)
    doc.text(`Page ${i} of ${pages}`, PW - MR, 202, { align: "right" })
  }
  doc.save(`${meta.fileBase}.pdf`)
}
