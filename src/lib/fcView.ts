// Multi-Currency: show a foreign-currency invoice / bill in ITS OWN currency.
// The database keeps the PKR figures (for the books) and the foreign figures (total_fc, unit_price_fc ...).
// fcDocView() swaps the foreign figures into the normal fields, so every existing screen, PDF and
// message that reads total / paid / unit_price shows the foreign amounts without further changes.
// For PKR documents it returns the document untouched.
import { docCurrency } from "@/lib/baseCurrency"
import { round2, fmtMoney } from "@/lib/money"

export function isForeignDoc(doc: any): boolean {
  return !!doc?.currency_code && doc.currency_code !== "PKR"
}

export function fcDocView<T extends Record<string, any>>(doc: T): T {
  if (!isForeignDoc(doc)) return doc
  const items = (doc.items || []).map((it: any) => {
    const qty = Number(it.qty ?? 0)
    const ufc = Number(it.unit_price_fc ?? it.unit_price ?? 0)
    const tfc = Number(it.total_fc ?? it.total ?? 0)
    return { ...it, unit_price: ufc, total: tfc, tax_amount: round2(tfc - round2(qty * ufc)) }
  })
  const totalTax = round2(items.reduce((s: number, i: any) => s + Number(i.tax_amount || 0), 0))
  return {
    ...doc,
    items,
    pkr_total: doc.total,        // what is posted in the books
    total: Number(doc.total_fc ?? doc.total),
    total_tax: totalTax,
    paid: Number(doc.paid_fc ?? 0),
  }
}

// "USD 395.33" or "PKR 1,000.00" - for WhatsApp texts. Works on a document after fcDocView().
export function docAmountText(doc: any): string {
  return docCurrency(doc?.currency_code) + " " + fmtMoney(Number(doc?.total || 0))
}
