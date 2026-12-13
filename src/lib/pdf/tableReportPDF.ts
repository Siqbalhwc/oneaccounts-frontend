// Generic table report PDF - same look as General Ledger (logo left, report name right,
// navy header, footer with page numbers). Used by payroll, assets and NGO reports.
import jsPDF from "jspdf"
import { enableUnicodeText } from "./unicodeText"
import autoTable from "jspdf-autotable"
import {
  NAVY, DARK, WHITE, BORDER, ROW_ALT, ML, MR,
  drawReportHeader, addFooterAndPageNumbers, CompanyHeaderInfo,
} from "./reportCommon"

export interface TableReportData extends CompanyHeaderInfo {
  title: string                       // e.g. "PAYROLL REGISTER" (upper-cased automatically)
  subtitleLines?: string[]            // right side, under the title
  head: string[]
  body: any[][]                       // plain strings or autoTable cell objects
  rightAlignCols?: number[]           // numeric columns (header centered, data right)
  centerCols?: number[]
  columnWidths?: Record<number, number>
  lastRowIsTotal?: boolean            // draw last body row as navy grand-total row
  summary?: { label: string; value: string; strong?: boolean }[]   // small box under the table
  orientation?: "landscape" | "portrait"
  fontSize?: number
}

export async function generateTableReportPDF(d: TableReportData): Promise<jsPDF> {
  const doc = new jsPDF({ orientation: d.orientation || "landscape", unit: "mm", format: "a4" })
  enableUnicodeText(doc)
  const PW = doc.internal.pageSize.getWidth()

  const startY = await drawReportHeader(doc, d, d.title.toUpperCase(), d.subtitleLines || [])

  const right = d.rightAlignCols || []
  const center = d.centerCols || []
  const columnStyles: any = {}
  right.forEach(i => { columnStyles[i] = { halign: "right", ...(d.columnWidths?.[i] ? { cellWidth: d.columnWidths[i] } : {}) } })
  center.forEach(i => { columnStyles[i] = { halign: "center", ...(d.columnWidths?.[i] ? { cellWidth: d.columnWidths[i] } : {}) } })
  Object.keys(d.columnWidths || {}).forEach(k => {
    const i = Number(k)
    if (!columnStyles[i]) columnStyles[i] = { cellWidth: d.columnWidths![i] }
  })
  const lastIdx = d.body.length - 1

  autoTable(doc, {
    startY,
    margin: { top: 14, left: ML, right: MR, bottom: 18 },
    head: [d.head],
    body: d.body,
    styles: {
      fontSize: d.fontSize || 8,
      cellPadding: { top: 2, bottom: 2, left: 2, right: 2 },
      textColor: DARK,
      lineColor: BORDER,
      lineWidth: 0.2,
      overflow: "linebreak",
    },
    headStyles: { fillColor: NAVY, textColor: WHITE, fontStyle: "bold", fontSize: (d.fontSize || 8) + 0.5 },
    alternateRowStyles: { fillColor: ROW_ALT },
    columnStyles,
    didParseCell: (h: any) => {
      if (h.section === "head" && right.includes(h.column.index)) h.cell.styles.halign = "center"
      if (h.section === "body" && d.lastRowIsTotal && h.row.index === lastIdx) {
        h.cell.styles.fontStyle = "bold"
        h.cell.styles.fillColor = NAVY
        h.cell.styles.textColor = WHITE
      }
    },
  })

  if (d.summary && d.summary.length) {
    const finalY = (doc as any).lastAutoTable.finalY + 6
    const boxW = 80
    autoTable(doc, {
      startY: finalY,
      margin: { left: PW - MR - boxW, right: MR, bottom: 18 },
      tableWidth: boxW,
      body: d.summary.map(r => [r.label, r.value]),
      theme: "plain",
      styles: { fontSize: 8.5, cellPadding: 1.8, textColor: DARK },
      columnStyles: { 0: { fontStyle: "bold" }, 1: { halign: "right" } },
      didParseCell: (h: any) => {
        const row = d.summary![h.row.index]
        if (row?.strong) {
          h.cell.styles.fontStyle = "bold"
          h.cell.styles.fillColor = NAVY
          h.cell.styles.textColor = WHITE
        }
      },
    })
  }

  addFooterAndPageNumbers(doc, d.companyName, d.companyTagline)
  return doc
}
