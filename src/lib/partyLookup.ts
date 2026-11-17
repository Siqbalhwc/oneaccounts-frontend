// Finds the customer / vendor behind a ledger line.
//
// A ledger line (journal line or stock move) stores only a source document
// type and id. The party is looked up from that document:
//   - sale / purchase invoices and returns -> invoices.party_id
//   - receipts                              -> receipts.party_id (customer)
//   - payments                              -> payments.party_id (+ party_type)
//   - cash sales and their returns          -> cash_sales.party_id (customer, may be empty = walk-in)
//   - cash sale balance payments            -> cash_sale_payments -> cash_sales.party_id
//   - advance refunds                       -> advance_refunds.party_id (+ party_type)
//   - customer / supplier opening balances  -> the source id IS the customer / supplier id
// Anything else (manual journal, bank transfer, payroll ...) has no party.
//
// This is read-only and never throws: if a lookup fails the line simply
// shows no party, the ledger itself is not affected.

export interface PartyInfo {
  name: string
  kind: "customer" | "supplier"
}

export interface PartySource {
  source_type?: string | null
  source_id?: number | string | null
}

type PartyRef = { kind: "customer" | "supplier"; id: number }

const INVOICE_DOCS = ["sale_invoice", "purchase_bill", "sale_return", "purchase_return", "invoice", "return"]
const RECEIPT_DOCS = ["receipt", "receipt_reversal"]
const PAYMENT_DOCS = ["payment", "payment_reversal"]
const CASH_SALE_DOCS = ["cash_sale", "cash_sale_reversal", "cash_sale_return", "cash_sale_item_return"]
const CASH_BALANCE_DOCS = ["cash_sale_balance", "cash_sale_balance_reversal"]
const CASH_PURCHASE_DOCS = ["cash_purchase", "cash_purchase_reversal", "cash_purchase_item_return"]
const CASH_PURCHASE_BALANCE_DOCS = ["cash_purchase_balance", "cash_purchase_balance_reversal"]
const REFUND_DOCS = ["customer_refund", "customer_refund_reversal", "supplier_refund", "supplier_refund_reversal"]

export function partyKey(sourceType?: string | null, sourceId?: number | string | null): string {
  return `${sourceType ?? ""}:${sourceId ?? ""}`
}

// Reads rows by id in small batches so the request address never gets too long.
async function fetchByIds(supabase: any, table: string, select: string, ids: number[]): Promise<any[]> {
  const unique = Array.from(new Set(ids.filter(n => Number.isFinite(n))))
  const out: any[] = []
  for (let i = 0; i < unique.length; i += 150) {
    try {
      const { data } = await supabase.from(table).select(select).in("id", unique.slice(i, i + 150))
      if (data) out.push(...data)
    } catch {
      /* party is optional - ignore */
    }
  }
  return out
}

export async function resolveParties(supabase: any, items: PartySource[]): Promise<Map<string, PartyInfo>> {
  const result = new Map<string, PartyInfo>()
  const refByKey = new Map<string, PartyRef>()

  const idsFor = (types: string[]): number[] =>
    items
      .filter(i => i.source_type && types.includes(i.source_type) && i.source_id !== null && i.source_id !== undefined && i.source_id !== "")
      .map(i => Number(i.source_id))
      .filter(n => Number.isFinite(n))

  const keysFor = (types: string[]) =>
    items.filter(i => i.source_type && types.includes(i.source_type) && i.source_id !== null && i.source_id !== undefined && i.source_id !== "")

  try {
    // Invoices, bills and their returns
    const invoiceItems = keysFor(INVOICE_DOCS)
    if (invoiceItems.length) {
      const rows = await fetchByIds(supabase, "invoices", "id, party_id, type", idsFor(INVOICE_DOCS))
      const byId = new Map(rows.map(r => [Number(r.id), r]))
      for (const it of invoiceItems) {
        const r = byId.get(Number(it.source_id))
        if (r && r.party_id != null) {
          const kind = String(r.type || "").startsWith("purchase") ? "supplier" : "customer"
          refByKey.set(partyKey(it.source_type, it.source_id), { kind, id: Number(r.party_id) })
        }
      }
    }

    // Receipts (always a customer)
    const receiptItems = keysFor(RECEIPT_DOCS)
    if (receiptItems.length) {
      const rows = await fetchByIds(supabase, "receipts", "id, party_id", idsFor(RECEIPT_DOCS))
      const byId = new Map(rows.map(r => [Number(r.id), r]))
      for (const it of receiptItems) {
        const r = byId.get(Number(it.source_id))
        if (r && r.party_id != null) refByKey.set(partyKey(it.source_type, it.source_id), { kind: "customer", id: Number(r.party_id) })
      }
    }

    // Payments (normally a supplier; party_type says if not)
    const paymentItems = keysFor(PAYMENT_DOCS)
    if (paymentItems.length) {
      const rows = await fetchByIds(supabase, "payments", "id, party_id, party_type", idsFor(PAYMENT_DOCS))
      const byId = new Map(rows.map(r => [Number(r.id), r]))
      for (const it of paymentItems) {
        const r = byId.get(Number(it.source_id))
        if (r && r.party_id != null) {
          const kind = String(r.party_type || "").toLowerCase() === "customer" ? "customer" : "supplier"
          refByKey.set(partyKey(it.source_type, it.source_id), { kind, id: Number(r.party_id) })
        }
      }
    }

    // Cash sales and cash sale balance payments
    const cashItems = keysFor(CASH_SALE_DOCS)
    const cashBalanceItems = keysFor(CASH_BALANCE_DOCS)
    let balanceRows: any[] = []
    if (cashBalanceItems.length) {
      balanceRows = await fetchByIds(supabase, "cash_sale_payments", "id, cash_sale_id", idsFor(CASH_BALANCE_DOCS))
    }
    if (cashItems.length || balanceRows.length) {
      const cashIds = [...idsFor(CASH_SALE_DOCS), ...balanceRows.map(r => Number(r.cash_sale_id))]
      const rows = await fetchByIds(supabase, "cash_sales", "id, party_id", cashIds)
      const byId = new Map(rows.map(r => [Number(r.id), r]))
      for (const it of cashItems) {
        const r = byId.get(Number(it.source_id))
        if (r && r.party_id != null) refByKey.set(partyKey(it.source_type, it.source_id), { kind: "customer", id: Number(r.party_id) })
      }
      const balById = new Map(balanceRows.map(r => [Number(r.id), r]))
      for (const it of cashBalanceItems) {
        const bal = balById.get(Number(it.source_id))
        const cs = bal ? byId.get(Number(bal.cash_sale_id)) : undefined
        if (cs && cs.party_id != null) refByKey.set(partyKey(it.source_type, it.source_id), { kind: "customer", id: Number(cs.party_id) })
      }
    }

    // Cash purchases and cash purchase balance payments (supplier may be empty = walk-in)
    const cpItems = keysFor(CASH_PURCHASE_DOCS)
    const cpBalanceItems = keysFor(CASH_PURCHASE_BALANCE_DOCS)
    let cpBalanceRows: any[] = []
    if (cpBalanceItems.length) {
      cpBalanceRows = await fetchByIds(supabase, "cash_purchase_payments", "id, cash_purchase_id", idsFor(CASH_PURCHASE_BALANCE_DOCS))
    }
    if (cpItems.length || cpBalanceRows.length) {
      const cpIds = [...idsFor(CASH_PURCHASE_DOCS), ...cpBalanceRows.map(r => Number(r.cash_purchase_id))]
      const rows = await fetchByIds(supabase, "cash_purchases", "id, party_id", cpIds)
      const byId = new Map(rows.map(r => [Number(r.id), r]))
      for (const it of cpItems) {
        const r = byId.get(Number(it.source_id))
        if (r && r.party_id != null) refByKey.set(partyKey(it.source_type, it.source_id), { kind: "supplier", id: Number(r.party_id) })
      }
      const balById = new Map(cpBalanceRows.map(r => [Number(r.id), r]))
      for (const it of cpBalanceItems) {
        const bal = balById.get(Number(it.source_id))
        const cp = bal ? byId.get(Number(bal.cash_purchase_id)) : undefined
        if (cp && cp.party_id != null) refByKey.set(partyKey(it.source_type, it.source_id), { kind: "supplier", id: Number(cp.party_id) })
      }
    }

    // Advance refunds
    const refundItems = keysFor(REFUND_DOCS)
    if (refundItems.length) {
      const rows = await fetchByIds(supabase, "advance_refunds", "id, party_id, party_type", idsFor(REFUND_DOCS))
      const byId = new Map(rows.map(r => [Number(r.id), r]))
      for (const it of refundItems) {
        const r = byId.get(Number(it.source_id))
        if (r && r.party_id != null) {
          const kind = String(r.party_type || "").toLowerCase() === "customer" ? "customer" : "supplier"
          refByKey.set(partyKey(it.source_type, it.source_id), { kind, id: Number(r.party_id) })
        }
      }
    }

    // Opening balances: the source id is the customer / supplier itself
    for (const it of keysFor(["customer_opening"])) {
      refByKey.set(partyKey(it.source_type, it.source_id), { kind: "customer", id: Number(it.source_id) })
    }
    for (const it of keysFor(["supplier_opening"])) {
      refByKey.set(partyKey(it.source_type, it.source_id), { kind: "supplier", id: Number(it.source_id) })
    }

    // Names
    const customerIds = Array.from(refByKey.values()).filter(r => r.kind === "customer").map(r => r.id)
    const supplierIds = Array.from(refByKey.values()).filter(r => r.kind === "supplier").map(r => r.id)
    const customers = customerIds.length ? await fetchByIds(supabase, "customers", "id, name", customerIds) : []
    const suppliers = supplierIds.length ? await fetchByIds(supabase, "suppliers", "id, name", supplierIds) : []
    const customerName = new Map(customers.map(r => [Number(r.id), String(r.name || "")]))
    const supplierName = new Map(suppliers.map(r => [Number(r.id), String(r.name || "")]))

    refByKey.forEach((ref, key) => {
      const name = ref.kind === "customer" ? customerName.get(ref.id) : supplierName.get(ref.id)
      if (name) result.set(key, { name, kind: ref.kind })
    })
  } catch {
    /* party is optional - return whatever was resolved */
  }

  return result
}
