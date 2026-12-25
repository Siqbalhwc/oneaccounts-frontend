// Multi-Currency (Stage 3C): show a foreign-currency RECEIPT / PAYMENT in its own currency.
// The books keep PKR (amount = PKR cash); the foreign figures sit beside it (amount_fc, exchange_rate, fx_gain_loss).
// Every helper returns the normal PKR behaviour for a PKR document.
import { getActiveCurrency } from "@/lib/baseCurrency"
import { fmtMoney } from "@/lib/money"

export function isForeignCash(doc: any): boolean {
  return !!doc?.currency_code && doc.currency_code !== "PKR"
}

// 285 -> "285.00", 285.123456 -> "285.123456" (2 to 6 decimals, same as the stored rate)
const rateFmt = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 })
export function fmtFxRate(n: any): string {
  const v = Number(n)
  return Number.isFinite(v) ? rateFmt.format(v) : "0.00"
}

// "USD 1,000.00" for a foreign document, "PKR 1,000.00" otherwise (WhatsApp texts, confirmations)
export function cashAmountText(doc: any): string {
  return isForeignCash(doc)
    ? doc.currency_code + " " + fmtMoney(Number(doc.amount_fc ?? 0))
    : getActiveCurrency() + " " + fmtMoney(Number(doc?.amount ?? 0))
}

// gain = +, loss = - (as stored for both receipts and payments)
export function fxResult(doc: any): { label: string; amount: number; tone: "gain" | "loss" | "none" } {
  const g = Number(doc?.fx_gain_loss ?? 0)
  if (Math.abs(g) < 0.005) return { label: "Exchange difference", amount: 0, tone: "none" }
  return g > 0 ? { label: "Exchange gain", amount: g, tone: "gain" } : { label: "Exchange loss", amount: Math.abs(g), tone: "loss" }
}

// The figure of an allocation row in the document's own currency
export function allocValue(doc: any, row: any, pkrKey: string, fcKey: string): number {
  return isForeignCash(doc) ? Number(row?.[fcKey] ?? 0) : Number(row?.[pkrKey] ?? 0)
}
