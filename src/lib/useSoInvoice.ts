"use client"

// Used by the New Invoice screen when it is opened from a Sales Order (?so=ID).
// It loads the order, fills the invoice from it, and remembers how much of each order line may be invoiced.

import { useEffect, useRef, useState } from "react"
import { round2 } from "@/lib/money"

export interface SoInvoiceOrder {
  id: number
  so_no: string
  customer_id: number
  customer_name: string
  pending: Record<number, number>     // order line id -> quantity still to invoice
  names: Record<number, string>       // order line id -> item name (for messages)
}

interface Prefill {
  customer: any
  items: any[]
  reference: string
  notes: string
  wht: { codeId: string; rate: number } | null
  discountAccountId: number | null
}

interface Args {
  soParam: string | null
  editId: string | null
  companyId: string
  customers: any[]
  supabase: any
  onPrefill: (p: Prefill) => void
}

export function useSoInvoice({ soParam, editId, companyId, customers, supabase, onPrefill }: Args) {
  const [order, setOrder] = useState<SoInvoiceOrder | null>(null)
  const [error, setError] = useState("")
  const [requestId] = useState<string | null>(() =>
    typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : null)
  const doneRef = useRef(false)

  useEffect(() => {
    if (!soParam || editId || !companyId || doneRef.current) return
    if (customers.length === 0) return            // wait until the customer list has loaded
    doneRef.current = true
    ;(async () => {
      const { data, error: e } = await supabase.rpc("get_sales_order", { p_company_id: companyId, p_so_id: Number(soParam) })
      if (e || !data) { setError(e?.message || "Sales order not found."); return }
      const o = data.order
      if (o.status !== "Confirmed") {
        setError(`Order ${o.so_no} is ${String(o.status).toLowerCase()}. Only a confirmed order can be invoiced.`)
        return
      }
      const cust = customers.find((c: any) => c.id === o.customer_id)
      if (!cust) { setError("The customer of this order was not found."); return }

      const pending: Record<number, number> = {}
      const names: Record<number, string> = {}
      const items = (data.items || [])
        .filter((i: any) => Number(i.pending_qty) > 0)
        .map((i: any) => {
          const qty = Number(i.pending_qty)
          const price = Number(i.unit_price)
          const rate = Number(i.tax_rate || 0)
          pending[i.id] = qty
          names[i.id] = i.product_name || i.description || "item"
          // Discount of the order line: a percentage stays the same; a fixed amount is carried in proportion to the quantity invoiced
          const dType = i.discount_type === "percent" || i.discount_type === "amount" ? i.discount_type : null
          const ordered = Number(i.qty)
          const gross = round2(qty * price)
          const dVal = dType === "percent" ? Number(i.discount_value || 0)
            : dType === "amount" && ordered > 0 ? round2(Number(i.discount_amount || 0) * qty / ordered) : 0
          const dAmt = dType === "percent" ? round2(gross * Math.min(dVal, 100) / 100) : round2(Math.min(dVal, gross))
          return {
            so_item_id: i.id,
            product_id: i.product_id || null,
            description: i.description || i.product_name || "",
            product_name: i.product_name || "",
            product_image: null,
            product_alt_name: null,
            qty,
            unit_price: price,
            cost_price: Number(i.cost_price || 0),
            total: round2(qty * price),
            location_id: null, activity_id: null, project_id: null, donor_id: null,
            tax_code_id: i.tax_code_id ? String(i.tax_code_id) : null,
            tax_rate: rate,
            tax_amount: round2(round2(gross - dAmt) * rate / 100),
            discount_type: dAmt > 0 ? dType : null,
            discount_value: dAmt > 0 ? dVal : 0,
            // a fixed amount keeps following the quantity if it is reduced on the invoice
            disc_per_unit: dAmt > 0 && dType === "amount" && ordered > 0 ? Number(i.discount_amount || 0) / ordered : null,
          }
        })
      if (items.length === 0) { setError("Nothing is left to invoice on this order."); return }

      setOrder({ id: o.id, so_no: o.so_no, customer_id: o.customer_id, customer_name: cust.name, pending, names })
      onPrefill({
        customer: cust,
        items,
        reference: o.reference ? `${o.reference} / ${o.so_no}` : o.so_no,
        notes: o.notes || "",
        wht: o.wht_tax_code_id ? { codeId: String(o.wht_tax_code_id), rate: Number(o.wht_rate || 0) } : null,
        discountAccountId: o.discount_account_id ? Number(o.discount_account_id) : null,
      })
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [soParam, editId, companyId, customers.length])

  return { order, error, requestId }
}

// Returns a message when the invoice lines do not fit the order, otherwise null.
export function soValidateItems(items: any[], order: SoInvoiceOrder | null): string | null {
  if (!order) return null
  for (let n = 0; n < items.length; n++) {
    const it = items[n]
    if (!it.so_item_id) return `Line ${n + 1} is not from the sales order. Remove it.`
    const max = order.pending[it.so_item_id]
    if (max === undefined) return `Line ${n + 1} is not a line of sales order ${order.so_no}.`
    if (Number(it.qty) > max + 0.0005) {
      return `Line ${n + 1} (${order.names[it.so_item_id]}): only ${round2(max)} is left to invoice on the order.`
    }
  }
  return null
}
