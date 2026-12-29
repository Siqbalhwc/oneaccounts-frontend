// STAGE-B: the words a company uses for tax on screens and documents. No country rules here.
export interface DocLabels {
  taxName: string
  reg1: string
  reg2: string
  title: string        // STAGE-B2: title of an invoice that carries tax
  titleNoTax: string   // title of an invoice without tax
}

// used only when the settings cannot be read: exactly the wording the app had before
export const LEGACY_LABELS: DocLabels = { taxName: "Sales Tax", reg1: "NTN", reg2: "STRN", title: "INVOICE", titleNoTax: "INVOICE" }
// a company that has not chosen any wording yet
export const NEUTRAL_LABELS: DocLabels = { taxName: "Tax", reg1: "Tax Registration No.", reg2: "", title: "INVOICE", titleNoTax: "INVOICE" }

export function labelsFromRow(row: any): DocLabels {
  if (!row) return NEUTRAL_LABELS
  return {
    taxName: String(row.tax_name || "").trim() || NEUTRAL_LABELS.taxName,
    reg1: String(row.reg_label_1 ?? "").trim(),
    reg2: String(row.reg_label_2 ?? "").trim(),
    title: String(row.invoice_title || "").trim() || NEUTRAL_LABELS.title,
    titleNoTax: String(row.invoice_title_no_tax ?? row.invoice_title ?? "").trim() || NEUTRAL_LABELS.titleNoTax,
  }
}

export async function fetchDocLabels(): Promise<DocLabels> {
  try {
    const r = await fetch("/api/company/doc-labels", { cache: "no-store" })
    const j = r.ok ? await r.json() : null
    return j?.labels || LEGACY_LABELS
  } catch {
    return LEGACY_LABELS
  }
}

// "NTN: 1234567   STRN: 1234567890123" (empty when nothing to print)
export function regText(l: DocLabels, one?: string | null, two?: string | null): string {
  return [
    l.reg1 && String(one || "").trim() ? l.reg1 + ": " + String(one).trim() : "",
    l.reg2 && String(two || "").trim() ? l.reg2 + ": " + String(two).trim() : "",
  ].filter(Boolean).join("   ")
}
