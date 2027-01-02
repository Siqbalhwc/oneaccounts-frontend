/**
 * salesDocsPDF.ts
 * Sales Order PDF and Credit Note PDF, in the same premium format as the Invoice and Purchase Order PDFs.
 * Both documents share one layout builder so they always look consistent.
 */

import { fetchDocLabels, regText } from "@/lib/docLabels"
import { getActiveCurrency } from "@/lib/baseCurrency"
import jsPDF from "jspdf"
import { enableUnicodeText } from "./unicodeText"
import autoTable from "jspdf-autotable"

type RGB = [number, number, number]
const NAVY: RGB = [7, 8, 91]
const AMBER: RGB = [245, 158, 11]
const GREEN: RGB = [5, 150, 105]
const GREY: RGB = [107, 114, 128]
const RED: RGB = [185, 28, 28]
const DARK: RGB = [17, 24, 39]
const MUTED: RGB = [107, 114, 128]
const BORDER: RGB = [229, 231, 235]
const WHITE: RGB = [255, 255, 255]
const ROW_ALT: RGB = [248, 249, 252]

export interface SalesDocLine {
  description: string
  qty: number
  unit_price: number
  tax_rate?: number
  tax_amount?: number
  total: number            // line total including tax
}

export interface SalesDocCompany {
  companyName: string
  companyAddress?: string
  companyPhone?: string
  companyEmail?: string
  companyTagline?: string
  logoUrl?: string | null
  hideLogo?: boolean        // leave the top free for the company's own letterhead
  showNtnStrn?: boolean
  companyNtn?: string | null
  companyStrn?: string | null
}

export interface SalesDocParty {
  name: string
  code?: string
  address?: string
  phone?: string
  email?: string
  ntn?: string | null
  strn?: string | null
}

export interface SalesOrderPDFData extends SalesDocCompany {
  soNo: string
  date: string
  expectedDelivery?: string | null
  reference?: string | null
  status: string                  // Draft / Confirmed / Partly invoiced / Invoiced / Cancelled
  customer: SalesDocParty
  items: SalesDocLine[]
  subtotal: number
  totalTax: number
  total: number
  whtEstimate?: number
  whtLabel?: string
  notes?: string | null
}

export interface CreditNotePDFData extends SalesDocCompany {
  creditNoteNo: string
  date: string
  originalInvoiceNo?: string | null   // empty = not linked to any invoice
  reference?: string | null
  customer: SalesDocParty
  items: SalesDocLine[]
  subtotal: number
  totalTax: number
  total: number
  reason?: string | null
  // How the credit was used (shown only when known)
  settlement?: { appliedToInvoice: number; movedToAdvance: number; appliedLabel?: string } | null
}

const money = (n: number) =>
  (Number(n) || 0).toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const pkr = (n: number) => getActiveCurrency() + " " + money(n)
const qtyText = (n: number) => String(Math.round((Number(n) || 0) * 1000) / 1000)

async function loadImage(url: string): Promise<string | null> {
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const blob = await res.blob()
    return await new Promise<string>(resolve => {
      const reader = new FileReader()
      reader.onloadend = () => resolve(reader.result as string)
      reader.readAsDataURL(blob)
    })
  } catch { return null }
}

function fillRect(doc: jsPDF, x: number, y: number, w: number, h: number, c: RGB, r = 0) {
  doc.setFillColor(...c)
  r > 0 ? doc.roundedRect(x, y, w, h, r, r, "F") : doc.rect(x, y, w, h, "F")
}

interface BuildConfig {
  company: SalesDocCompany
  title: string
  meta: [string, string][]               // small label / value pairs under the title
  partyLabel: string
  partyCodeLabel?: string                // "Customer code" unless told otherwise
  party: SalesDocParty
  extraParty?: [string, string][]        // lines such as "Against invoice"
  badge?: { text: string; color: RGB }
  items: SalesDocLine[]
  amountColumnLabel: string
  summary: { label: string; value: string; strong?: boolean }[]
  grandLabel: string
  grandValue: number
  boxes?: { title: string; rows: [string, string][] }[]
  notesTitle: string
  notes: string
  footerLeft: string
  noPrices?: boolean                     // quantity-only document (no rate, tax or amounts)
  grandText?: string                     // replaces the money figure shown as the grand value
}

async function build(cfg: BuildConfig): Promise<jsPDF> {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" })
  enableUnicodeText(doc)
  const PW = 210, PH = 297, ML = 14, MR = 14, CW = PW - ML - MR
  const c = cfg.company
  const L = await fetchDocLabels() // STAGE-B

  // ---- Header ----
  const LOGO = 18, LOGO_Y = 6
  let logo: string | null = null
  if (!c.hideLogo && c.logoUrl) logo = await loadImage(c.logoUrl)
  let compBottom = LOGO_Y + LOGO
  if (!c.hideLogo) {
    if (logo) doc.addImage(logo, "PNG", ML, LOGO_Y, LOGO, LOGO)
    const tx = logo ? ML + LOGO + 4 : ML
    doc.setTextColor(...NAVY).setFont("helvetica", "bold").setFontSize(13)
    doc.text(c.companyName || "Your Company", tx, LOGO_Y + 7)
    doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(...MUTED)
    let iy = LOGO_Y + 13
    if (c.companyTagline) { doc.text(c.companyTagline, tx, iy); iy += 4.5 }
    if (c.companyAddress) { doc.text(c.companyAddress, tx, iy); iy += 4 }
    if (c.companyPhone) { doc.text("Phone: " + c.companyPhone, tx, iy); iy += 4 }
    if (c.companyEmail) { doc.text("Email: " + c.companyEmail, tx, iy); iy += 4 }
    if (c.showNtnStrn) {
      const t = regText(L, c.companyNtn, c.companyStrn)
      if (t) { doc.text(t, tx, iy); iy += 4 }
    }
    compBottom = Math.max(compBottom, iy - 2)
  }

  doc.setFont("helvetica", "bold").setFontSize(24).setTextColor(...NAVY)
  doc.text(cfg.title, PW - MR, LOGO_Y + 9, { align: "right" })
  doc.setFontSize(8)
  let my = LOGO_Y + 15
  cfg.meta.forEach(([k, v]) => {
    doc.setFont("helvetica", "normal").setTextColor(...MUTED)
    doc.text(k + ":", PW - MR - 44, my)
    doc.setFont("helvetica", "bold").setTextColor(...DARK)
    doc.text(v, PW - MR, my, { align: "right" })
    my += 4.6
  })

  const HEADER_H = Math.max(compBottom + 6, my + 1)
  doc.setDrawColor(...BORDER).setLineWidth(0.4).line(ML, HEADER_H, PW - MR, HEADER_H)

  // ---- Party block ----
  let Y = HEADER_H + 7
  doc.setFont("helvetica", "bold").setFontSize(7.5).setTextColor(...MUTED)
  doc.text(cfg.partyLabel, ML, Y)
  doc.text(cfg.grandLabel.toUpperCase(), PW - MR, Y, { align: "right" })
  Y += 5
  doc.setFont("helvetica", "bold").setFontSize(13).setTextColor(...DARK)
  doc.text(cfg.party.name || "", ML, Y)
  doc.setFontSize(18).setTextColor(...AMBER)
  doc.text(cfg.grandText ?? pkr(cfg.grandValue), PW - MR, Y, { align: "right" })
  Y += 5
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(...MUTED)
  const pl = (t?: string) => { const s = (t ?? "").trim(); if (s) { doc.text(s, ML, Y); Y += 4.5 } }
  if (cfg.party.code) pl((cfg.partyCodeLabel || "Customer code") + ": " + cfg.party.code)
  pl(cfg.party.phone ? "Phone: " + cfg.party.phone : "")
  if ((cfg.party.address ?? "").trim()) {
    const lines = doc.splitTextToSize((cfg.party.address as string).trim(), CW * 0.55)
    doc.text(lines, ML, Y); Y += lines.length * 4.5
  }
  pl(cfg.party.email ? "Email: " + cfg.party.email : "")
  if (c.showNtnStrn) {
    const t = regText(L, cfg.party.ntn, cfg.party.strn)
    pl(t)
  }
  (cfg.extraParty || []).forEach(([k, v]) => {
    Y += 1
    doc.setFont("helvetica", "bold").setFontSize(9).setTextColor(...MUTED)
    doc.text(k + ":", ML, Y)
    doc.setFont("helvetica", "normal").setTextColor(...DARK)
    doc.text(v, ML + 34, Y)
    Y += 4.5
  })

  let badgeBottom = Y
  if (cfg.badge) {
    const labelY = HEADER_H + 7 + 5 + 5
    doc.setFont("helvetica", "bold").setFontSize(7.5).setTextColor(...MUTED)
    doc.text("STATUS", PW - MR, labelY, { align: "right" })
    const bw = Math.max(24, doc.getTextWidth(cfg.badge.text) + 8), bh = 6, bx = PW - MR - bw, by = labelY + 2
    fillRect(doc, bx, by, bw, bh, cfg.badge.color, 2)
    doc.setTextColor(...WHITE)
    doc.text(cfg.badge.text.toUpperCase(), bx + bw / 2, by + 4.1, { align: "center" })
    badgeBottom = Math.max(badgeBottom, by + bh)
  }

  const divY = badgeBottom + 4
  doc.setDrawColor(...BORDER).setLineWidth(0.3).line(ML, divY, PW - MR, divY)

  // ---- Items table (header repeats on every page) ----
  const hasTax = !cfg.noPrices && cfg.items.some(i => Number(i.tax_amount) > 0)
  const head = cfg.noPrices
    ? [["#", "Description", "Qty"]]
    : hasTax
    ? [["#", "Description", "Qty", "Rate", "Tax", cfg.amountColumnLabel]]
    : [["#", "Description", "Qty", "Rate", cfg.amountColumnLabel]]
  const body = cfg.items.map((i, idx) => {
    if (cfg.noPrices) return [String(idx + 1), i.description || "", qtyText(i.qty)]
    const base = [String(idx + 1), i.description || "", qtyText(i.qty), money(i.unit_price)]
    return hasTax
      ? [...base, Number(i.tax_amount) > 0 ? money(i.tax_amount as number) + (i.tax_rate ? ` (${i.tax_rate}%)` : "") : "-", money(i.total)]
      : [...base, money(i.total)]
  })
  const colStyles: any = cfg.noPrices
    ? { 0: { cellWidth: 12, halign: "center", cellPadding: { top: 3, bottom: 3, left: 1, right: 1 } }, 2: { cellWidth: 34, halign: "center", fontStyle: "bold" } }
    : hasTax
    ? { 0: { cellWidth: 12, halign: "center", cellPadding: { top: 3, bottom: 3, left: 1, right: 1 } }, 2: { cellWidth: 16, halign: "center" }, 3: { cellWidth: 26, halign: "right" }, 4: { cellWidth: 30, halign: "right" }, 5: { cellWidth: 32, halign: "right", fontStyle: "bold" } }
    : { 0: { cellWidth: 12, halign: "center", cellPadding: { top: 3, bottom: 3, left: 1, right: 1 } }, 2: { cellWidth: 18, halign: "center" }, 3: { cellWidth: 32, halign: "right" }, 4: { cellWidth: 36, halign: "right", fontStyle: "bold" } }

  autoTable(doc, {
    startY: divY + 4,
    margin: { left: ML, right: MR, bottom: 22 },
    head, body,
    showHead: "everyPage",
    rowPageBreak: "avoid",
    theme: "grid",
    styles: { fontSize: 9, cellPadding: { top: 3, bottom: 3, left: 3, right: 3 }, textColor: DARK, lineColor: BORDER, lineWidth: 0.2 },
    headStyles: { fillColor: NAVY, textColor: WHITE, fontStyle: "bold", halign: "center" },
    alternateRowStyles: { fillColor: ROW_ALT },
    columnStyles: colStyles,
  })

  let SY = ((doc as any).lastAutoTable.finalY as number) + 7
  const sumW = 74, sumX = PW - MR - sumW, valX = PW - MR
  const boxesH = (cfg.boxes || []).reduce((s, b) => s + 8 + b.rows.length * 5.2, 0)
  const need = cfg.summary.length * 5.6 + 14 + boxesH + 30
  if (SY + need > PH - 20) { doc.addPage(); SY = 20 }

  cfg.summary.forEach(r => {
    doc.setFont("helvetica", r.strong ? "bold" : "normal").setFontSize(9).setTextColor(...MUTED)
    doc.text(r.label, sumX, SY)
    doc.setTextColor(...DARK)
    doc.text(r.value, valX, SY, { align: "right" })
    SY += 5.6
  })
  fillRect(doc, sumX - 2, SY - 3.5, sumW + 4, 9, NAVY, 3)
  doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(...WHITE)
  doc.text(cfg.grandLabel, sumX + 2, SY + 2)
  doc.text(cfg.grandText ?? pkr(cfg.grandValue), valX - 2, SY + 2, { align: "right" })
  SY += 14

  // optional boxes (for example how a credit was used)
  ;(cfg.boxes || []).forEach(b => {
    const h = 8 + b.rows.length * 5.2
    doc.setDrawColor(...BORDER).setLineWidth(0.4).roundedRect(ML, SY, CW, h, 3, 3, "S")
    doc.setFont("helvetica", "bold").setFontSize(7.5).setTextColor(...MUTED)
    doc.text(b.title.toUpperCase(), ML + 4, SY + 5)
    let ry = SY + 10.2
    b.rows.forEach(([k, v]) => {
      doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(...MUTED)
      doc.text(k, ML + 4, ry)
      doc.setFont("helvetica", "bold").setTextColor(...DARK)
      doc.text(v, PW - MR - 4, ry, { align: "right" })
      ry += 5.2
    })
    SY += h + 5
  })

  // notes
  doc.setFont("helvetica", "bold").setFontSize(7.5).setTextColor(...MUTED)
  doc.text(cfg.notesTitle, ML, SY); SY += 4
  doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(...DARK)
  const noteLines = doc.splitTextToSize(cfg.notes, CW)
  doc.text(noteLines, ML, SY)

  // ---- Footer and page numbers on every page ----
  const pages = doc.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p)
    doc.setDrawColor(...BORDER).setLineWidth(0.3).line(ML, PH - 16, PW - MR, PH - 16)
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(...MUTED)
    doc.text(cfg.footerLeft, ML, PH - 10)
    doc.text(`Page ${p} of ${pages}`, PW - MR, PH - 10, { align: "right" })
  }
  return doc
}

export async function generateSalesOrderPDF(d: SalesOrderPDFData): Promise<jsPDF> {
  // The Sales Order document carries quantities only: no rate, tax, amount or total is printed on it.
  const s = (d.status || "Draft")
  const badgeColor: RGB = s === "Cancelled" ? RED : s === "Invoiced" ? GREEN : s === "Draft" ? GREY : s === "Partly invoiced" ? AMBER : NAVY
  const meta: [string, string][] = [["Order No", d.soNo], ["Date", d.date]]
  if (d.expectedDelivery) meta.push(["Delivery", d.expectedDelivery])
  if (d.reference) meta.push(["Customer PO", d.reference])
  const totalQty = d.items.reduce((t, i) => t + (Number(i.qty) || 0), 0)
  const summary: BuildConfig["summary"] = [{ label: "Items", value: String(d.items.length) }]
  return build({
    company: d, title: "SALES ORDER", meta,
    partyLabel: "CUSTOMER", party: d.customer,
    badge: { text: s, color: badgeColor },
    items: d.items, amountColumnLabel: "", noPrices: true,
    summary, grandLabel: "Total Quantity", grandValue: totalQty, grandText: qtyText(totalQty),
    boxes: [], notesTitle: "NOTES", notes: (d.notes || "").trim() || "Thank you for your order.",
    footerLeft: [d.companyName, d.companyTagline].filter(Boolean).join(" - "),
  })
}

export interface DebitNotePDFData extends SalesDocCompany {
  debitNoteNo: string
  date: string
  originalBillNo?: string | null
  supplier: SalesDocParty
  items: SalesDocLine[]
  subtotal: number
  totalTax: number
  total: number
  reason?: string | null
}

export async function generateDebitNotePDF(d: DebitNotePDFData): Promise<jsPDF> {
  const summary: BuildConfig["summary"] = [{ label: "Subtotal", value: pkr(d.subtotal) }]
  if (Number(d.totalTax) > 0) summary.push({ label: "Tax reversed", value: pkr(d.totalTax) })
  return build({
    company: d, title: "DEBIT NOTE",
    meta: [["Debit Note No", d.debitNoteNo], ["Date", d.date]],
    partyLabel: "SUPPLIER", partyCodeLabel: "Supplier code", party: d.supplier,
    extraParty: [["Against bill", d.originalBillNo || "-"]],
    badge: { text: "Debit issued", color: GREEN },
    items: d.items, amountColumnLabel: `Debit (${getActiveCurrency()})`,
    summary, grandLabel: "Total Debit", grandValue: d.total,
    notesTitle: "REASON / NOTES",
    notes: (d.reason || "").trim() || "Goods returned to the supplier.",
    footerLeft: [d.companyName, d.companyTagline].filter(Boolean).join(" - "),
  })
}

export async function generateCreditNotePDF(d: CreditNotePDFData): Promise<jsPDF> {
  const linked = !!(d.originalInvoiceNo && String(d.originalInvoiceNo).trim())
  const meta: [string, string][] = [["Credit Note No", d.creditNoteNo], ["Date", d.date]]
  if (d.reference) meta.push(["Reference", d.reference])
  const summary: BuildConfig["summary"] = [{ label: "Subtotal", value: pkr(d.subtotal) }]
  if (Number(d.totalTax) > 0) summary.push({ label: "Tax reversed", value: pkr(d.totalTax) })
  const boxes: BuildConfig["boxes"] = []
  if (d.settlement) {
    boxes.push({
      title: "How this credit is applied",
      rows: [
        [d.settlement.appliedLabel || "Reduces the amount due on the invoice", pkr(d.settlement.appliedToInvoice)],
        ["Held as customer advance", pkr(d.settlement.movedToAdvance)],
      ],
    })
  }
  return build({
    company: d, title: "CREDIT NOTE", meta,
    partyLabel: "CUSTOMER", party: d.customer,
    extraParty: [["Against invoice", linked ? (d.originalInvoiceNo as string) : "Not linked to any invoice"]],
    badge: { text: "Credit issued", color: GREEN },
    items: d.items, amountColumnLabel: `Credit (${getActiveCurrency()})`,
    summary, grandLabel: "Total Credit", grandValue: d.total,
    boxes, notesTitle: "REASON / NOTES",
    notes: (d.reason || "").trim() || "Goods returned by the customer.",
    footerLeft: [d.companyName, d.companyTagline].filter(Boolean).join(" - "),
  })
}
