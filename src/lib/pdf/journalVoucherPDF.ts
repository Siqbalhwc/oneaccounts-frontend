import { getActiveCurrency } from "@/lib/baseCurrency"
import jsPDF from "jspdf"
import { enableUnicodeText } from "./unicodeText"
import autoTable from "jspdf-autotable"
import { fmtMoney } from "../money"

// Journal Voucher - same look as the Receipt PDF (logo + company block, navy table, status badge, footer).
// Portrait A4. "PKR" appears once (column headers); table cells are plain numbers.

const NAVY    = [7, 8, 91]       as [number, number, number]
const DARK    = [17, 24, 39]     as [number, number, number]
const MUTED   = [107, 114, 128]  as [number, number, number]
const BORDER  = [229, 231, 235]  as [number, number, number]
const WHITE   = [255, 255, 255]  as [number, number, number]
const ROW_ALT = [248, 249, 252]  as [number, number, number]
const GREEN   = [5, 150, 105]    as [number, number, number]

async function loadImage(url: string): Promise<string | null> {
  if (url.startsWith("data:")) return url
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const blob = await res.blob()
    return await new Promise<string>((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result as string)
      reader.onerror = () => resolve("")
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

export interface JournalVoucherLine {
  account_code: string
  account_name: string
  narration?: string
  debit: number
  credit: number
  /** e.g. "USD 10.00" for a foreign-currency bank line (printed under the narration) */
  fcNote?: string
}

export interface JournalVoucherPDFData {
  companyName: string
  companyAddress?: string
  companyPhone?: string
  companyEmail?: string
  companyTagline?: string
  logoUrl?: string | null

  entryNo: string
  date: string
  description?: string
  status?: string
  lines: JournalVoucherLine[]
  attachmentNames?: string[]
}

export async function generateJournalVoucherPDF(data: JournalVoucherPDFData): Promise<jsPDF> {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" })
  enableUnicodeText(doc)
  const PW = 210, PH = 297, ML = 14, MR = 14
  const CW = PW - ML - MR

  // ── logo + company ──────────────────────────────────────────────
  const LOGO_SIZE = 18, LOGO_X = ML, LOGO_Y = 6
  let logoData: string | null = null
  if (data.logoUrl) logoData = await loadImage(data.logoUrl)
  if (logoData) doc.addImage(logoData, "PNG", LOGO_X, LOGO_Y, LOGO_SIZE, LOGO_SIZE)
  const textX = logoData ? LOGO_X + LOGO_SIZE + 4 : ML

  doc.setTextColor(...NAVY).setFont("helvetica", "bold").setFontSize(13)
  doc.text(data.companyName || "Your Company", textX, LOGO_Y + 7)
  doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(...MUTED)
  doc.text(data.companyTagline || "", textX, LOGO_Y + 13)
  let infoY = LOGO_Y + 18
  let infoBottom = LOGO_Y + 13
  if (data.companyAddress) { doc.text(data.companyAddress, textX, infoY); infoBottom = infoY; infoY += 4 }
  if (data.companyPhone)   { doc.text("Phone: " + data.companyPhone, textX, infoY); infoBottom = infoY; infoY += 4 }
  if (data.companyEmail)   { doc.text("Email: " + data.companyEmail, textX, infoY); infoBottom = infoY }

  // ── title + number/date ─────────────────────────────────────────
  doc.setFont("helvetica", "bold").setFontSize(20).setTextColor(...NAVY)
  doc.text("JOURNAL VOUCHER", PW - MR, LOGO_Y + 9, { align: "right" })
  const metaY = LOGO_Y + 15
  doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(...MUTED)
  doc.text("Entry No:", PW - MR - 42, metaY)
  doc.text("Date:", PW - MR - 42, metaY + 5)
  doc.setFont("helvetica", "bold").setTextColor(...DARK)
  doc.text(data.entryNo || "", PW - MR, metaY, { align: "right" })
  doc.text(data.date || "", PW - MR, metaY + 5, { align: "right" })

  // grow the header when the contact lines are taller than the logo
  const HEADER_H = Math.max(LOGO_Y + LOGO_SIZE + 4, infoBottom + 4)
  doc.setDrawColor(...BORDER).setLineWidth(0.4)
  doc.line(ML, HEADER_H, PW - MR, HEADER_H)

  // ── description + status badge ──────────────────────────────────
  let Y = HEADER_H + 7
  doc.setFont("helvetica", "bold").setFontSize(7.5).setTextColor(...MUTED)
  doc.text("DESCRIPTION", ML, Y)
  doc.text("STATUS", PW - MR, Y, { align: "right" })

  const badgeW = 22, badgeH = 6
  const badgeX = PW - MR - badgeW, badgeY = Y + 2
  doc.setFillColor(...GREEN)
  doc.rect(badgeX, badgeY, badgeW, badgeH, "F")
  doc.setFont("helvetica", "bold").setFontSize(7.5).setTextColor(...WHITE)
  doc.text((data.status || "Posted").toUpperCase(), badgeX + badgeW / 2, badgeY + 4, { align: "center" })

  doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(...DARK)
  const descLines: string[] = doc.splitTextToSize(data.description || "—", CW - badgeW - 10)
  doc.text(descLines, ML, Y + 6)
  const descBottom = Y + 6 + descLines.length * 4.6
  const divY = Math.max(descBottom, badgeY + badgeH) + 3
  doc.setDrawColor(...BORDER).setLineWidth(0.3)
  doc.line(ML, divY, PW - MR, divY)

  // ── lines table (header repeats on every page) ──────────────────
  const totalDebit = data.lines.reduce((s, l) => s + (l.debit || 0), 0)
  const totalCredit = data.lines.reduce((s, l) => s + (l.credit || 0), 0)

  const NUM_W = 10, DEB_W = 32, CRED_W = 32, ACC_W = 56
  const NAR_W = CW - NUM_W - ACC_W - DEB_W - CRED_W

  autoTable(doc, {
    startY: divY + 6,
    margin: { left: ML, right: MR, bottom: 24 },
    head: [["Sr.", "Account", "Narration", `Debit (${getActiveCurrency()})`, `Credit (${getActiveCurrency()})`]],
    body: data.lines.map((l, i) => [
      String(i + 1),
      `${l.account_code} – ${l.account_name}`,
      (l.narration || "—") + (l.fcNote ? `\n${l.fcNote}` : ""),
      l.debit > 0 ? fmtMoney(l.debit) : "–",
      l.credit > 0 ? fmtMoney(l.credit) : "–",
    ]),
    foot: [["", "Total", "", fmtMoney(totalDebit), fmtMoney(totalCredit)]],
    showFoot: "lastPage",
    theme: "grid",
    styles: { fontSize: 8, cellPadding: { top: 2, bottom: 2, left: 2, right: 2 }, textColor: DARK, lineColor: BORDER, lineWidth: 0.2, valign: "middle" },
    headStyles: { fillColor: NAVY, textColor: WHITE, fontStyle: "bold", fontSize: 7.5, halign: "center" },
    footStyles: { fillColor: NAVY, textColor: WHITE, fontStyle: "bold" },
    alternateRowStyles: { fillColor: ROW_ALT },
    didParseCell: (h) => {
      if (h.section === "foot" && h.column.index >= 3) h.cell.styles.halign = "right"
    },
    columnStyles: {
      0: { cellWidth: NUM_W, halign: "center" },
      1: { cellWidth: ACC_W, halign: "left" },
      2: { cellWidth: NAR_W, halign: "left" },
      3: { cellWidth: DEB_W, halign: "right" },
      4: { cellWidth: CRED_W, halign: "right" },
    },
  })

  let afterY = (doc as any).lastAutoTable.finalY as number

  // ── attachments (names only) ────────────────────────────────────
  const names = (data.attachmentNames || []).filter(Boolean)
  if (names.length > 0) {
    if (afterY + 16 > PH - 40) { doc.addPage(); afterY = 20 }
    doc.setFont("helvetica", "bold").setFontSize(9).setTextColor(...DARK)
    doc.text(`Attachments (${names.length})`, ML, afterY + 8)
    doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(...MUTED)
    const shown = names.slice(0, 8).map((n, i) => `${i + 1}. ${n}`)
    if (names.length > 8) shown.push(`... and ${names.length - 8} more`)
    const wrapped: string[] = doc.splitTextToSize(shown.join("\n"), CW)
    doc.text(wrapped, ML, afterY + 13)
    afterY = afterY + 13 + wrapped.length * 4
  }

  // ── signature boxes ─────────────────────────────────────────────
  let sigY = afterY + 22
  if (sigY > PH - 32) { doc.addPage(); sigY = 40 }
  const sigW = (CW - 20) / 3
  ;["Prepared by", "Checked by", "Approved by"].forEach((label, i) => {
    const x = ML + i * (sigW + 10)
    doc.setDrawColor(...MUTED).setLineWidth(0.3)
    doc.line(x, sigY, x + sigW, sigY)
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(...MUTED)
    doc.text(label, x + sigW / 2, sigY + 4.5, { align: "center" })
  })

  // ── footer + page numbers on every page ─────────────────────────
  const pages = doc.getNumberOfPages()
  const footerParts = ["Computer-generated voucher", data.companyName, data.companyTagline].filter(Boolean)
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p)
    doc.setDrawColor(...BORDER).setLineWidth(0.3)
    doc.line(ML, PH - 16, PW - MR, PH - 16)
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(...MUTED)
    doc.text(footerParts.join(" · "), PW / 2, PH - 10, { align: "center" })
    doc.text(`Page ${p} of ${pages}`, PW - MR, PH - 10, { align: "right" })
  }

  return doc
}
