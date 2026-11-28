// Withholding tax (WHT) helpers shared by Invoice, Bill, Receipt and Payment screens.
//
// Calculation base (set per WHT tax code in Settings > Tax) - only two choices:
//   "gross" : the rate is applied to the full document total (incl. GST)      <- the way it has always worked
//   "net"   : the rate is applied to the total BEFORE GST
//
// Partial settlements stay proportional: tax = amount settled x factor x rate / 100,
// where factor = base amount / document total (1 for gross, net / total for net).
import { round2 } from "@/lib/money"

export type WhtBase = "gross" | "net"

export function normBase(b: any): WhtBase {
  return String(b || "").toLowerCase() === "net" ? "net" : "gross"
}

// share of the document total that the rate applies to
export function baseFactor(base: any, total: any, taxTotal: any): number {
  if (normBase(base) !== "net") return 1
  const t = Number(total || 0)
  if (!(t > 0)) return 1
  const net = t - Number(taxTotal || 0)
  if (!(net > 0)) return 1
  return Math.min(1, net / t)
}

// Can this tax code be PICKED for a new document dated onDate?
// Deleted (locked) codes and codes past their "effective to" date are hidden.
export function whtCodeUsable(tc: any, onDate?: string): boolean {
  if (!tc) return false
  if (tc.is_locked) return false
  const d = String(onDate || new Date().toISOString()).slice(0, 10)
  if (tc.effective_to && String(tc.effective_to).slice(0, 10) < d) return false
  return true
}

// GST / tax amount per document (sum of the lines' tax), used to find the net total of old documents
export async function fetchTaxTotals(supabase: any, ids: number[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  if (!ids || ids.length === 0) return out
  const { data } = await supabase.from("invoice_items").select("invoice_id, tax_amount").in("invoice_id", ids)
  ;(data || []).forEach((r: any) => {
    const k = String(r.invoice_id)
    out[k] = round2((out[k] || 0) + Number(r.tax_amount || 0))
  })
  return out
}
