import { DocLabels, fetchDocLabels, regText } from "@/lib/docLabels" // STAGE-B
import { getActiveCurrency, docCurrency } from "@/lib/baseCurrency"
import { fmtQty } from "../format-number"
import { fmtMoney, fmtRate } from "../money"
import jsPDF from "jspdf"
import { enableUnicodeText } from "./unicodeText"
import autoTable from "jspdf-autotable"

// ─── Brand colours ────────────────────────────────────────────────
const NAVY     = [7,   8,  91]  as [number,number,number]
const RED      = [220, 38,  38]  as [number,number,number]
const AMBER    = [245,158,  11]  as [number,number,number]
const DARK     = [17,  24,  39]  as [number,number,number]
const MUTED    = [107,114, 128]  as [number,number,number]
const BORDER   = [229,231, 235]  as [number,number,number]
const WHITE    = [255,255, 255]  as [number,number,number]
const ROW_ALT  = [248,249, 252]  as [number,number,number]

async function loadImage(url: string): Promise<string | null> {
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const blob = await res.blob()
    return await new Promise<string>(resolve => {
      const reader = new FileReader()
      reader.onload  = () => resolve(reader.result as string)
      reader.onerror = () => resolve("")
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

// "PKR" is used once, on headline totals. Table cells and minor lines use plain numbers.
const pkr = (n: number) => getActiveCurrency() + " " + fmtMoney(n)
const num = (n: number) => fmtMoney(n)

function filledRect(
  doc: jsPDF,
  x: number, y: number, w: number, h: number,
  fillRgb: [number,number,number],
) {
  doc.setFillColor(...fillRgb)
  doc.rect(x, y, w, h, "F")
}

export interface InvoiceItem {
  description:   string
  qty:           number
  unit_price:    number
  total:         number
  image_path?:   string | null
  product_id?:   string | null
  product_name?: string
  alt_name?:     string | null
  tax_rate?:     number
  tax_amount?:   number
  discount_amount?: number   // line discount (amount); printed in a Disc. column only when any line has one
  discount_pct?:    number   // line discount entered as a percentage (shown under the amount)
  net_amount?:      number   // line value after discount and before tax; falls back to total
}

export interface InvoicePDFData {
  currency?: string   // Multi-Currency: label for the amounts (default PKR)
  companyName:    string
  companyAddress: string
  companyPhone:   string
  companyEmail:   string
  companyTagline: string
  logoUrl?:       string | null
  businessType?:  string
  // Optional invoice options (all off unless the company has them switched on)
  hideLogo?:      boolean          // true = our logo, company name and address are not printed; top space is left for the company letterhead
  showNtnStrn?:   boolean          // true = NTN / STRN lines are printed
  companyNtn?:    string | null
  companyStrn?:   string | null
  customerNtn?:   string | null
  customerStrn?:  string | null

  // STAGE-B: company wording; read from the company settings when not given
  labels?:        DocLabels
  title?:         string

  invoiceNo:  string
  date:       string
  dueDate:    string

  customerName:    string
  customerAddress: string
  customerPhone:   string
  customerEmail?:  string

  paymentTerms?: string | null
  notes?:       string | null
  createdBy?:   string | null

  status:     string
  items:      InvoiceItem[]
  subtotal:   number
  total:      number
  totalTax?:  number
  totalDiscount?: number   // sum of line discounts; when > 0 the summary shows Gross, Discount and Net
  paid:       number
  balanceDue: number

  reference?: string

  // Account balance summary (as at issue) - printed on PDF / shared link only
  balanceSummary?: {
    partyType: "customer" | "supplier"
    opening:   number
    current:   number
    total:     number
  } | null

  // bank accounts to show at the bottom of the invoice
  bankAccounts?: {
    bankName:       string
    accountTitle:   string
    accountNumber:  string
    showOnInvoice?: boolean
  }[]

  hideTerms?: boolean   // ← new: set true to suppress payment terms section
}

export async function generateInvoicePDF(data: InvoicePDFData): Promise<jsPDF> {
  const cur = docCurrency(data.currency)
  const pkr = (n: number) => cur + " " + fmtMoney(n)
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" })
  const L = data.labels || (await fetchDocLabels())
  const taxText = (one?: string | null, two?: string | null) => regText(L, one, two)

  enableUnicodeText(doc)

  const PW = 210
  const PH = 297
  const ML = 14
  const MR = 14
  const CW = PW - ML - MR   // 182 mm

  // ── LOGO & COMPANY INFO ─────────────────────────────────────────
  const LOGO_SIZE = 18
  const LOGO_X = ML
  // When our logo is hidden, everything in the header moves down 38 mm so the company letterhead has room
  // and the NTN / STRN line does not sit tight against it.
  const LOGO_Y = data.hideLogo ? 6 + 38 : 6
  let logoData: string | null = null
  if (data.logoUrl && !data.hideLogo) logoData = await loadImage(data.logoUrl)
  if (logoData) doc.addImage(logoData, "PNG", LOGO_X, LOGO_Y, LOGO_SIZE, LOGO_SIZE)

  const textX = logoData ? LOGO_X + LOGO_SIZE + 4 : ML
  doc.setTextColor(...NAVY)
  doc.setFont("helvetica", "bold")
  doc.setFontSize(13)
  if (!data.hideLogo) doc.text(data.companyName || "Your Company", textX, LOGO_Y + 7)

  doc.setFont("helvetica", "normal")
  doc.setFontSize(8.5)
  doc.setTextColor(...MUTED)
  if (!data.hideLogo) doc.text(data.companyTagline || "", textX, LOGO_Y + 13)

  // When our logo is hidden the company text (name, tagline, address, phone, email) is hidden too: the letterhead carries it.
  let infoY = data.hideLogo ? LOGO_Y + 7 : LOGO_Y + 18
  if (data.companyAddress && !data.hideLogo) { doc.text(data.companyAddress, textX, infoY); infoY += 4 }
  if (data.companyPhone && !data.hideLogo)   { doc.text("Phone: " + data.companyPhone, textX, infoY); infoY += 4 }
  if (data.companyEmail && !data.hideLogo)   { doc.text("Email: " + data.companyEmail, textX, infoY); infoY += 4 }
  const coTaxLine = data.showNtnStrn ? taxText(data.companyNtn, data.companyStrn) : ""
  if (coTaxLine) {
    // BILLTO-CLEAN: when our own letterhead is used, the company NTN / STRN is the only line printed here, so make it clear and readable
    if (data.hideLogo) { doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.setTextColor(...DARK) }
    doc.text(coTaxLine, textX, infoY); infoY += 4
  }

  // ── REPORT TITLE ─────────────────────────────────────────────────
  doc.setFont("helvetica", "bold")
  doc.setFontSize(26)
  doc.setTextColor(...NAVY)
  doc.text(data.title || ((data.totalTax || 0) > 0 ? L.title : L.titleNoTax) /* STAGE-B2 */, PW - MR, LOGO_Y + 9, { align: "right" })

  const metaY = LOGO_Y + 15
  doc.setFont("helvetica", "normal")
  doc.setFontSize(8)
  doc.setTextColor(...MUTED)
  doc.text("Invoice No:", PW - MR - 36, metaY)
  doc.text("Date:",       PW - MR - 36, metaY + 5)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(...DARK)
  doc.text(data.invoiceNo, PW - MR, metaY,     { align: "right" })
  doc.text(data.date,      PW - MR, metaY + 5, { align: "right" })

  // PO-NOTES-FIX: PO / Reference (customer PO number) printed under the date when entered
  let metaBottom = metaY + 5
  const refText = (data.reference ?? "").trim()
  if (refText) {
    doc.setFont("helvetica", "normal")
    doc.setFontSize(8)
    doc.setTextColor(...MUTED)
    doc.text("PO / Ref:", PW - MR - 36, metaY + 10)
    doc.setFont("helvetica", "bold")
    doc.setTextColor(...DARK)
    let refFs = 8
    doc.setFontSize(refFs)
    while (doc.getTextWidth(refText) > 36 && refFs > 6) { refFs -= 0.5; doc.setFontSize(refFs) }
    let refShown = refText
    if (doc.getTextWidth(refShown) > 36) {
      while (doc.getTextWidth(refShown + "...") > 36 && refShown.length > 3) refShown = refShown.slice(0, -1)
      refShown = refShown + "..."
    }
    // short value: same row as the label; long value: on its own row below
    const refRowY = doc.getTextWidth(refShown) <= 22 ? metaY + 10 : metaY + 14
    doc.text(refShown, PW - MR, refRowY, { align: "right" })
    metaBottom = refRowY
  }

  const HEADER_H = Math.max(LOGO_Y + LOGO_SIZE + 4, coTaxLine ? infoY - 2 : 0, metaBottom + 4)
  doc.setDrawColor(...BORDER)
  doc.setLineWidth(0.4)
  doc.line(ML, HEADER_H, PW - MR, HEADER_H)

  // ── BILL TO / AMOUNT DUE ────────────────────────────────────────
  let Y = HEADER_H + 7

  doc.setFont("helvetica", "bold")
  doc.setFontSize(7.5)
  doc.setTextColor(...MUTED)
  doc.text("BILL TO",    ML,        Y)
  doc.text("AMOUNT DUE", PW - MR,   Y, { align: "right" })

  Y += 5

  doc.setFont("helvetica", "bold")
  doc.setFontSize(13)
  doc.setTextColor(...DARK)
  // BILLTO-CLEAN: a long customer name wraps instead of running into AMOUNT DUE
  const custNameLines: string[] = doc.splitTextToSize((data.customerName || "").trim(), CW * 0.58)
  doc.text(custNameLines, ML, Y)

  doc.setFont("helvetica", "bold")
  doc.setFontSize(18)
  doc.setTextColor(...AMBER)
  doc.text(pkr(data.balanceDue), PW - MR, Y, { align: "right" })

  Y += 5 + (custNameLines.length - 1) * 5.3

  // BILLTO-CLEAN: stacked customer block - address, then phone / email, then NTN / STRN (no dash bullets)
  const BT_GREY: [number, number, number] = [71, 85, 105]
  const address = (data.customerAddress ?? "").replace(/\s*[\r\n]+\s*/g, ", ").replace(/\s{2,}/g, " ").replace(/,(\s*,)+/g, ",").trim()
  if (address) {
    doc.setFont("helvetica", "normal")
    doc.setFontSize(9)
    doc.setTextColor(...BT_GREY)
    const addrLines = doc.splitTextToSize(address, CW * 0.55)
    doc.text(addrLines, ML, Y)
    Y += addrLines.length * 4.4
  }

  const phone = (data.customerPhone ?? "").trim()
  if (phone) {
    doc.setFont("helvetica", "normal")
    doc.setFontSize(9)
    doc.setTextColor(...BT_GREY)
    doc.text("Phone: " + phone, ML, Y)
    Y += 4.4
  }

  const email = (data.customerEmail ?? "").trim()
  if (email) {
    doc.setFont("helvetica", "normal")
    doc.setFontSize(9)
    doc.setTextColor(...BT_GREY)
    doc.text("Email: " + email, ML, Y)
    Y += 4.4
  }

  const partyTaxLine = data.showNtnStrn ? taxText(data.customerNtn, data.customerStrn) : ""
  if (partyTaxLine) {
    doc.setFont("helvetica", "bold")
    doc.setFontSize(9)
    doc.setTextColor(...DARK)
    doc.text(partyTaxLine, ML, Y)
    Y += 4.8
  }

  const statusText = (data.status || "Unpaid").toUpperCase()
  const isUnpaid   = ["UNPAID", "OVERDUE"].includes(statusText)
  const isPaid     = statusText === "PAID"
  const badgeColor: [number,number,number] = isPaid
    ? [5, 150, 105] : isUnpaid ? RED : AMBER

  const statusLabelY = HEADER_H + 7 + 5 + 5
  doc.setFont("helvetica", "bold")
  doc.setFontSize(7.5)
  doc.setTextColor(...MUTED)
  doc.text("STATUS", PW - MR, statusLabelY, { align: "right" })

  const badgeW = 22
  const badgeH = 6
  const badgeX = PW - MR - badgeW
  const badgeY = statusLabelY + 2
  filledRect(doc, badgeX, badgeY, badgeW, badgeH, badgeColor)
  doc.setFont("helvetica", "bold")
  doc.setFontSize(7.5)
  doc.setTextColor(...WHITE)
  doc.text(statusText, badgeX + badgeW / 2, badgeY + 4, { align: "center" })

  const divY = Math.max(Y, badgeY + badgeH) + 5
  doc.setDrawColor(...BORDER)
  doc.setLineWidth(0.3)
  doc.line(ML, divY, PW - MR, divY)

  // ── TABLE HEADER ─────────────────────────────────────────────────
  const tableY = divY + 4
  const ROW_H = 9
  const HEADER_ROW_H = ROW_H

  const hasTax = !!(data.totalTax && data.totalTax > 0)
  // Net of tax per line = qty x rate less any line discount. Worked out here (not read from item.total)
  // because an edited invoice stores item.total WITH tax while a new one stores it without.
  const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
  const netOf = (i: InvoiceItem) =>
    i.net_amount != null ? Number(i.net_amount) : Math.max(0, r2(Number(i.qty || 0) * Number(i.unit_price || 0)) - Number(i.discount_amount || 0))
  const netSum = r2(data.items.reduce((sum, i) => sum + netOf(i), 0))
  const hasDisc = data.items.some(i => Number(i.discount_amount || 0) > 0)
  // Optional "Alt Name / SKU" column: only when at least one line has a value.
  const hasAlt = data.items.some(i => !!(i.alt_name && String(i.alt_name).trim()))

  // Column widths: Img | # | Description | [Alt] | Qty | Rate | [Disc.] | [Tax %] | Net Amount
  const COL_IMG_W  = 18
  const COL_NUM_W  = 8
  const COL_AMT_W  = 36            // width of the totals block below (kept)
  const COL_ALT_W   = hasAlt ? 28 : 0
  const COL_AMTC_W  = hasAlt ? 30 : COL_AMT_W   // Net Amount column width inside the table
  const COL_PRICE_W = hasAlt ? 22 : 26
  const COL_DISC_W  = hasDisc ? (hasAlt ? 18 : 22) : 0
  const COL_TAX_W   = hasTax ? 16 : 0
  const COL_QTY_W   = hasAlt ? 14 : 16
  const COL_DESC_W  = CW - COL_IMG_W - COL_NUM_W - COL_ALT_W - COL_QTY_W - COL_PRICE_W - COL_DISC_W - COL_TAX_W - COL_AMTC_W

  // Column layout in one list so separators and header text always line up
  const cols: { key: string; w: number; label: string; align: "center" | "left" }[] = [
    { key: "img",   w: COL_IMG_W,   label: "Img",         align: "center" },
    { key: "num",   w: COL_NUM_W,   label: "#",           align: "center" },
    { key: "desc",  w: COL_DESC_W,  label: "Description", align: "left"   },
  ]
  if (hasAlt)  cols.push({ key: "alt",  w: COL_ALT_W,  label: "Alt Name / SKU", align: "center" })
  cols.push({ key: "qty",  w: COL_QTY_W,   label: "Qty",              align: "center" })
  cols.push({ key: "rate", w: COL_PRICE_W, label: `Rate (${cur})`,    align: "center" })
  if (hasDisc) cols.push({ key: "disc", w: COL_DISC_W, label: "Disc.", align: "center" })
  if (hasTax)  cols.push({ key: "tax",  w: COL_TAX_W,  label: "Tax %", align: "center" })
  cols.push({ key: "net",  w: COL_AMTC_W,  label: `Net Amount (${cur})`, align: "center" })

  // Navy background
  filledRect(doc, ML, tableY, CW, HEADER_ROW_H, NAVY)

  // White vertical separators + header text
  doc.setDrawColor(...WHITE).setLineWidth(0.2)
  const headerTextY = tableY + HEADER_ROW_H / 2 + 1.5
  let cx = ML
  cols.forEach((c, idx) => {
    if (idx < cols.length - 1) {
      doc.setDrawColor(...WHITE).setLineWidth(0.2)
      doc.line(cx + c.w, tableY, cx + c.w, tableY + HEADER_ROW_H)
    }
    doc.setFont("helvetica", "bold").setFontSize(c.key === "net" || c.key === "rate" ? 7 : 7.5).setTextColor(...WHITE)
    if (c.align === "left") doc.text(c.label, cx + 2, headerTextY, { align: "left" })
    else doc.text(c.label, cx + c.w / 2, headerTextY, { align: "center" })
    cx += c.w
  })

  // ── TABLE BODY ───────────────────────────────────────────────────
  const bodyStartY = tableY + HEADER_ROW_H

  // Preload all product images
  const imageCache: Record<number, string> = {}
  await Promise.all(data.items.map(async (item, i) => {
    if (item.image_path) {
      try {
        const img = await loadImage(item.image_path)
        if (img) imageCache[i] = img
      } catch {}
    }
  }))

  // Build rows with or without tax column
  const tableRows = data.items.map((item, i) => {
    const productIdStr = String(item.product_id ?? "")
    let namepart = ""
    if (item.product_name) namepart = ` - ${item.product_name}`
    let desc = ""
    if (productIdStr) {
      desc = `${productIdStr}${namepart}`
      const extra = (item.description ?? "").trim()
      const isDuplicate =
        extra === "" ||
        extra === (item.product_name?.trim() || "") ||
        extra === productIdStr.trim() ||
        extra === `${productIdStr}${namepart}`.trim()
      if (!isDuplicate) desc += "\n" + extra
    } else {
      desc = (item.description ?? "").trim()
    }

    const row = [
      "",              // image cell (the picture is drawn manually below)
      i + 1,
      desc,
      ...(hasAlt ? [String(item.alt_name ?? "").trim()] : []),
      fmtQty(item.qty),
      fmtRate(item.unit_price),
    ]
    if (hasDisc) {
      const da = Number(item.discount_amount || 0)
      const dp = Number(item.discount_pct || 0)
      row.push(da > 0 ? (dp > 0 ? `${num(da)}\n(${dp}%)` : num(da)) : "—")
    }
    if (hasTax) {
      row.push(item.tax_rate && item.tax_rate > 0 ? `${item.tax_rate}%` : "—")
    }
    row.push(num(netOf(item)))
    return row
  })

  // Adjust column styles
  const columnStyles: any = {
    0: { cellWidth: COL_IMG_W, halign: "center", cellPadding: { top: 0.5, bottom: 0.5, left: 0.5, right: 0.5 } },
    1: { cellWidth: COL_NUM_W, halign: "center" },
    2: { cellWidth: COL_DESC_W, halign: "left" },
  }
  let ci = 3
  if (hasAlt) columnStyles[ci++] = { cellWidth: COL_ALT_W, halign: "left", fontSize: 7.5 }
  columnStyles[ci++] = { cellWidth: COL_QTY_W, halign: "center" }
  columnStyles[ci++] = { cellWidth: COL_PRICE_W, halign: "right" }
  if (hasDisc) columnStyles[ci++] = { cellWidth: COL_DISC_W, halign: "right" }
  if (hasTax) columnStyles[ci++] = { cellWidth: COL_TAX_W, halign: "center" }
  columnStyles[ci++] = { cellWidth: COL_AMTC_W, halign: "right", fontStyle: "bold" }

  autoTable(doc, {
    startY: bodyStartY,
    margin: { left: ML, right: MR },
    body: tableRows,
    showHead: false,
    styles: {
      fontSize: 8,
      cellPadding: { top: 1.5, bottom: 1.5, left: 2, right: 2 },
      textColor: DARK,
      lineColor: BORDER,
      lineWidth: 0.2,
      minCellHeight: ROW_H,
    },
    alternateRowStyles: { fillColor: ROW_ALT },
    columnStyles,
    didDrawCell(hookData) {
      if (hookData.section === "body" && hookData.column.index === 0) {
        const imgData = imageCache[hookData.row.index]
        if (imgData) {
          const { x, y, width, height } = hookData.cell
          const size = Math.min(width - 1, height - 1)
          const offsetX = x + (width - size) / 2
          const offsetY = y + (height - size) / 2
          doc.addImage(imgData, "JPEG", offsetX, offsetY, size, size)
        }
      }
    },
  })

  const afterTable = (doc as any).lastAutoTable.finalY as number

  // ── Square border around table body ─────────────────────────────
  doc.setDrawColor(...BORDER)
  doc.setLineWidth(0.3)
  doc.rect(ML, bodyStartY, CW, afterTable - bodyStartY, "S")

  // ── SUBTOTAL / TAX / TOTAL – aligned with amount column, labels near amount ──
  const amtRightX = PW - MR                       // right edge of the table
  const amtLeftX  = amtRightX - COL_AMT_W         // left edge of amount column
  // Position labels just to the left of the amount column (similar to original sumX)
  const labelX = amtLeftX - 25                     // labels 25mm left of amount column

  let SY = afterTable + 6

  // Gross / Discount (only when the invoice has a discount), then Net Amount
  const totDisc = Number(data.totalDiscount || 0)
  if (totDisc > 0) {
    doc.setFont("helvetica", "normal")
    doc.setFontSize(9)
    doc.setTextColor(...MUTED)
    doc.text("Gross Amount", labelX, SY)
    doc.setTextColor(...DARK)
    doc.text(num(netSum + totDisc), amtRightX, SY, { align: "right" })
    SY += 5.5
    doc.setTextColor(...MUTED)
    doc.text("Discount", labelX, SY)
    doc.setTextColor(...DARK)
    doc.text("- " + num(totDisc), amtRightX, SY, { align: "right" })
    SY += 5.5
  }
  doc.setFont("helvetica", "normal")
  doc.setFontSize(9)
  doc.setTextColor(...MUTED)
  doc.text("Net Amount", labelX, SY)
  doc.setTextColor(...DARK)
  doc.text(num(netSum), amtRightX, SY, { align: "right" })
  SY += 5.5

  // Sales Tax label with the rate when every taxed line has the same rate
  let effectiveRate: number | null = null
  if (hasTax && data.items.length > 0) {
    const rates = new Set<number>()
    data.items.forEach(i => {
      if (i.tax_rate && i.tax_rate > 0) rates.add(i.tax_rate)
    })
    if (rates.size === 1) {
      const val = rates.values().next().value
      effectiveRate = val !== undefined ? val : null
    }
  }
  const taxLabel = hasTax
    ? (effectiveRate ? `${L.taxName} (${effectiveRate}%)` : L.taxName)
    : `${L.taxName} (0%)`

  doc.setFont("helvetica", "normal")
  doc.setTextColor(...MUTED)
  doc.text(taxLabel, labelX, SY)
  doc.setTextColor(...DARK)
  doc.text(num(data.totalTax || 0), amtRightX, SY, { align: "right" })
  SY += 5.5

  // Total box
  const TOTAL_H = ROW_H
  const boxX = labelX - 3   // starts left of the label so "Total Invoice" sits inside the navy box
  filledRect(doc, boxX, SY - 3, amtRightX - boxX, TOTAL_H, NAVY)
  doc.setFont("helvetica", "bold")
  doc.setFontSize(9)
  doc.setTextColor(...WHITE)
  doc.text("Total Invoice", labelX, SY + TOTAL_H / 2 - 0.5)
  doc.text(pkr(data.total), amtRightX, SY + TOTAL_H / 2 - 0.5, { align: "right" })
  SY += TOTAL_H + 2

  if (data.paid > 0) {
    SY += 2
    doc.setFont("helvetica", "normal")
    doc.setFontSize(9)
    doc.setTextColor(...MUTED)
    doc.text("Amount Paid", labelX, SY)
    doc.setTextColor(16, 185, 129)
    doc.text("- " + num(data.paid), amtRightX, SY, { align: "right" })
    SY += 5.5

    doc.setFont("helvetica", "bold")
    doc.setTextColor(...RED)
    doc.text("Balance Due", labelX, SY)
    doc.text(pkr(data.balanceDue), amtRightX, SY, { align: "right" })
    SY += 5
  }

  // ---- ACCOUNT BALANCE SUMMARY (as at issue) - PDF / shared link only ----
  if (data.balanceSummary) {
    const bs = data.balanceSummary
    const isCust = bs.partyType === "customer"
    const money = (n: number) => (n < 0 ? "(" + num(Math.abs(n)) + ")" : num(n))
    const boxH = 24
    SY += 6
    if (SY + boxH > PH - 20) { doc.addPage(); SY = 20 }
    const bx = amtRightX - 80
    const bw = 80
    const tx = bx + 3
    const vx = amtRightX - 3
    filledRect(doc, bx, SY - 4, bw, boxH, ROW_ALT)
    doc.setDrawColor(...BORDER)
    doc.setLineWidth(0.3)
    doc.rect(bx, SY - 4, bw, boxH, "S")
    doc.setFont("helvetica", "normal")
    doc.setFontSize(9)
    doc.setTextColor(...MUTED)
    doc.text("Opening Balance", tx, SY + 1)
    doc.text(isCust ? "Current Invoice" : "Current Bill", tx, SY + 7)
    doc.setTextColor(...DARK)
    doc.text(money(bs.opening), vx, SY + 1, { align: "right" })
    doc.text(money(bs.current), vx, SY + 7, { align: "right" })
    doc.setDrawColor(...BORDER)
    doc.line(bx + 3, SY + 10, amtRightX - 3, SY + 10)
    doc.setFont("helvetica", "bold")
    doc.setTextColor(...NAVY)
    doc.text(isCust ? "Total Receivable" : "Total Payable", tx, SY + 16)
    doc.text(bs.total < 0 ? "(" + pkr(Math.abs(bs.total)) + ")" : pkr(bs.total), vx, SY + 16, { align: "right" })
    SY += boxH - 4
  }

  // ── NOTES & TERMS ───────────────────────────────────────────────
  //  Only show if hideTerms is not explicitly true
  if (!data.hideTerms) {
    SY += 6

    const terms = data.paymentTerms || "Payment is due within 30 days of invoice date."
    const termsLines: string[] = [terms]
    if (data.notes && String(data.notes).trim()) termsLines.push("Notes: " + String(data.notes).trim())

    doc.setFont("helvetica", "bold")
    doc.setFontSize(7.5)
    doc.setTextColor(...MUTED)
    doc.text("NOTES & TERMS", ML, SY)
    SY += 4

    doc.setFont("helvetica", "normal")
    doc.setFontSize(8.5)
    doc.setTextColor(...DARK)
    const noteLines = doc.splitTextToSize(termsLines.join("\n"), CW)
    doc.text(noteLines, ML, SY)
  }

  // ── BANK ACCOUNTS ───────────────────────────────────────────────
  if (data.bankAccounts && data.bankAccounts.length > 0) {
    const visibleBanks = data.bankAccounts.filter(b => b.showOnInvoice !== false)
    if (visibleBanks.length > 0) {
      // If we skipped terms, we need to ensure Y is current.
      // We don't need to recalc SY, just use the next available space.
      // Add a gap after the previous section.
      if (!data.hideTerms) {
        // Already added gap above, just continue
      } else {
        SY += 8 // extra gap when terms are hidden
      }
      doc.setFont("helvetica", "bold")
      doc.setFontSize(7.5)
      doc.setTextColor(...MUTED)
      doc.text("BANK ACCOUNTS", ML, SY)
      SY += 4
      doc.setFont("helvetica", "normal")
      doc.setFontSize(8.5)
      doc.setTextColor(...DARK)
      visibleBanks.forEach((bank, idx) => {
        if (idx > 0) SY += 1
        const line = `${bank.bankName} | ${bank.accountTitle} | ${bank.accountNumber}`
        doc.text(line, ML, SY, { maxWidth: CW })
        SY += 4
      })
    }
  }

  // ── FOOTER ───────────────────────────────────────────────────────
  doc.setDrawColor(...BORDER)
  doc.setLineWidth(0.3)
  doc.line(ML, PH - 16, PW - MR, PH - 16)

  doc.setFont("helvetica", "normal")
  doc.setFontSize(8)
  doc.setTextColor(...MUTED)
  const footerParts = ["Thank you for your business!", data.companyName, data.companyTagline].filter(Boolean)
  doc.text(footerParts.join(" · "), PW / 2, PH - 10, { align: "center" })

  return doc
}