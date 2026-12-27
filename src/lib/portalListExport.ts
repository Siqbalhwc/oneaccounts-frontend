// GROUP PORTAL - PDF and Excel export of the list reports (Stock, Customer balances, Vendor balances).
// Runs in the browser and uses the data already on screen (all rows, not only the searched ones).
import { sheetDates } from "@/lib/dates"
import { showDateTime } from "@/lib/dates"
import jsPDF from "jspdf"
import { enableUnicodeText } from "./pdf/unicodeText"
import autoTable from "jspdf-autotable"
import * as XLSX from "xlsx"
import { NAVY, DARK, MUTED, BORDER, WHITE, ROW_ALT } from "@/lib/pdf/reportCommon"

export type ColFmt = "text" | "money" | "qty"

export interface ListExportData {
  groupName: string
  title: string
  subtitle: string
  fileBase: string
  summaryHead: string[]
  summaryRows: (string | number)[][]   // first column text, others numbers
  summaryFmt: ColFmt[]
  detailHead: string[]
  detailRows: (string | number)[][]
  detailFmt: ColFmt[]
  notes: string[]
}

const money = (n: number) =>
  (n < 0 ? "-" : "") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const qty = (n: number) => String(Math.round(n * 1000) / 1000 || 0)
const show = (v: string | number, f: ColFmt) =>
  typeof v === "number" ? (f === "qty" ? qty(v) : f === "money" ? money(v) : String(v)) : v

export function exportListExcel(d: ListExportData) {
  const sheet = (head: string[], rows: (string | number)[][], fmt: ColFmt[], pre: (string | number)[][]) => {
    const aoa: (string | number)[][] = [...pre, [], head, ...rows]
    const ws = XLSX.utils.aoa_to_sheet(aoa)
    sheetDates(ws)
    ws["!cols"] = head.map((_, i) => ({ wch: i === 0 ? 30 : fmt[i] === "text" ? 26 : 18 }))
    const range = XLSX.utils.decode_range(ws["!ref"] || "A1")
    for (let R = pre.length + 2; R <= range.e.r; R++) for (let C = 0; C <= range.e.c; C++) {
      const cell = ws[XLSX.utils.encode_cell({ r: R, c: C })]
      if (cell && typeof cell.v === "number" && fmt[C] === "money") cell.z = "#,##0.00;-#,##0.00"
      if (cell && typeof cell.v === "number" && fmt[C] === "qty") cell.z = "#,##0.###;-#,##0.###"
    }
    return ws
  }
  const pre = [[d.groupName], [d.title], [d.subtitle], ["Amounts in PKR"]]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, sheet(d.summaryHead, d.summaryRows, d.summaryFmt, pre), "Summary")
  XLSX.utils.book_append_sheet(wb, sheet(d.detailHead, d.detailRows, d.detailFmt, pre), "Detail")
  if (d.notes.length) {
    const ws = XLSX.utils.aoa_to_sheet(d.notes.map(n => [n]))
    sheetDates(ws)
    ws["!cols"] = [{ wch: 120 }]
    XLSX.utils.book_append_sheet(wb, ws, "Notes")
  }
  XLSX.writeFile(wb, `${d.fileBase}.xlsx`)
}

export function exportListPdf(d: ListExportData) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" })
  enableUnicodeText(doc)
  const PW = 297, ML = 14, MR = 14

  const headerBlock = () => {
    doc.setFillColor(...NAVY); doc.rect(0, 0, PW, 3, "F")
    doc.setTextColor(...NAVY); doc.setFont("helvetica", "bold"); doc.setFontSize(15)
    doc.text(d.groupName, ML, 14)
    doc.setFontSize(13); doc.text(d.title, PW - MR, 14, { align: "right" })
    doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(...MUTED)
    doc.text("Group Portal - combined report", ML, 19.5)
    doc.text(d.subtitle, PW - MR, 19.5, { align: "right" })
    doc.text("Amounts in PKR", PW - MR, 24, { align: "right" })
    doc.setDrawColor(...BORDER); doc.line(ML, 27, PW - MR, 27)
  }

  const table = (head: string[], rows: (string | number)[][], fmt: ColFmt[], startY: number, boldLast: boolean) => {
    autoTable(doc, {
      head: [head], body: rows.map(r => r.map((v, i) => show(v, fmt[i]))),
      startY, margin: { left: ML, right: MR, top: 31, bottom: 16 }, theme: "plain",
      styles: { font: "helvetica", fontSize: 8.5, textColor: DARK, cellPadding: { top: 1.6, bottom: 1.6, left: 2, right: 2 }, lineColor: BORDER, lineWidth: 0 },
      headStyles: { fillColor: NAVY, textColor: WHITE, fontStyle: "bold" },
      alternateRowStyles: { fillColor: ROW_ALT },
      didParseCell: (c) => {
        if (fmt[c.column.index] !== "text") c.cell.styles.halign = "right"
        if (c.section === "body") {
          if (boldLast && c.row.index === rows.length - 1) c.cell.styles.fontStyle = "bold"
          const v = rows[c.row.index]?.[c.column.index]
          if (typeof v === "number" && v < 0) c.cell.styles.textColor = [185, 28, 28]
        }
      },
      didDrawPage: () => headerBlock(),
    })
    return (doc as any).lastAutoTable.finalY as number
  }

  let y = table(d.summaryHead, d.summaryRows, d.summaryFmt, 31, d.summaryRows.length > 1)
  doc.setFontSize(10); doc.setFont("helvetica", "bold"); doc.setTextColor(...NAVY)
  y += 9
  if (y > 175) { doc.addPage(); y = 31 }
  doc.text("Detail", ML, y)
  y = table(d.detailHead, d.detailRows, d.detailFmt, y + 3, false)

  y += 6
  doc.setFontSize(8.5); doc.setTextColor(...MUTED); doc.setFont("helvetica", "normal")
  for (const n of d.notes) {
    if (y > 190) { doc.addPage(); y = 31 }
    doc.text(n, ML, y, { maxWidth: PW - ML - MR }); y += 5
  }
  const pages = doc.getNumberOfPages()
  const when = showDateTime(new Date())
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    doc.setDrawColor(...BORDER); doc.line(ML, 197, PW - MR, 197)
    doc.setFontSize(8); doc.setTextColor(...MUTED)
    doc.text(`Generated by OneAccounts Group Portal on ${when}`, ML, 202)
    doc.text(`Page ${i} of ${pages}`, PW - MR, 202, { align: "right" })
  }
  doc.save(`${d.fileBase}.pdf`)
}
