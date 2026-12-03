"use client"

// Two small pieces used by the New Invoice screen:
//   SoInvoiceBanner - shows which sales order the invoice comes from (or why it cannot be made)
//   SoInvoiceGate   - when a company has switched OFF direct invoices, asks the user to choose a sales order first
// Colours come only from the theme variables.

import { useEffect, useMemo, useState } from "react"
import { createBrowserClient } from "@supabase/ssr"
import { useRouter, useSearchParams } from "next/navigation"
import { usePlan } from "@/contexts/PlanContext"
import { useCompany } from "@/contexts/CompanyContext"
import CurrencyTag from "@/components/CurrencyTag"
import { fmtMoney } from "@/lib/money"
import { searchMatches } from "@/lib/searchMatch"
import type { SoInvoiceOrder } from "@/lib/useSoInvoice"

export function SoInvoiceBanner({ order, error }: { order: SoInvoiceOrder | null; error: string }) {
  if (!order && !error) return null
  const bad = !!error
  return (
    <div style={{
      border: `1px solid ${bad ? "var(--danger)" : "var(--primary)"}`, borderLeftWidth: 4, borderRadius: 10,
      padding: "10px 14px", marginBottom: 12, background: "var(--bg-soft)", color: "var(--text)", fontSize: 13,
    }}>
      {bad ? error : (
        <>
          <strong>Invoice from Sales Order {order!.so_no}</strong> for {order!.customer_name}.
          <span style={{ color: "var(--text-muted)" }}>
            {" "}The items come from the order. To invoice only part of it, reduce a quantity or remove a line; the rest stays on the order.
          </span>
        </>
      )}
    </div>
  )
}

export function SoInvoiceGate({ children }: { children: React.ReactNode }) {
  const supabase = useMemo(() => createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  ), [])
  const router = useRouter()
  const params = useSearchParams()
  const { hasFeature, loading: planLoading } = usePlan()
  const { companyId } = useCompany()
  const fromOrder = !!params.get("so")
  const editing = !!params.get("id")
  const featureOn = hasFeature("sales_orders")

  const [state, setState] = useState<"loading" | "allowed" | "orders_only">("loading")
  const [orders, setOrders] = useState<any[]>([])
  const [search, setSearch] = useState("")

  useEffect(() => {
    if (planLoading) return
    if (!featureOn || fromOrder || editing) { setState("allowed"); return }
    if (!companyId) return
    let alive = true
    ;(async () => {
      const { data: s } = await supabase.rpc("get_sales_order_settings", { p_company_id: companyId })
      if (!alive) return
      if (!s || (s as any).allow_direct_invoice !== false) { setState("allowed"); return }
      const { data: list } = await supabase.rpc("list_sales_orders", { p_company_id: companyId })
      if (!alive) return
      setOrders((list || []).filter((o: any) => o.status === "Confirmed" && o.progress !== "Fully invoiced"))
      setState("orders_only")
    })()
    return () => { alive = false }
  }, [planLoading, featureOn, fromOrder, editing, companyId, supabase])

  if (planLoading || (featureOn && !fromOrder && !editing && state === "loading")) {
    return <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)" }}>Loading...</div>
  }
  if (state !== "orders_only") return <>{children}</>

  const rows = orders.filter(o => !search.trim() || searchMatches(search, o.so_no, o.customer_name, o.reference))
  return (
    <div style={{ padding: 16, background: "var(--bg)", minHeight: "100%" }}>
      <div style={{ maxWidth: 760, margin: "0 auto" }}>
        <h1 style={{ fontSize: 20, fontWeight: 800, margin: "0 0 4px", color: "var(--text)" }}>Choose a sales order to invoice</h1>
        <p style={{ fontSize: 13, color: "var(--text-muted)", margin: "0 0 14px" }}>
          Direct invoices are switched off for this company, so every invoice is made from a confirmed sales order.
          An administrator can change this in Sales Orders, Settings.
        </p>
        <input
          placeholder="Search order no, customer or reference" value={search} onChange={e => setSearch(e.target.value)}
          style={{ width: "100%", boxSizing: "border-box", height: 38, border: "1.5px solid var(--border)", borderRadius: 8, padding: "0 12px", fontSize: 13, background: "var(--bg)", color: "var(--text)", marginBottom: 12 }}
        />
        <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, overflow: "hidden" }}>
          {rows.length === 0 ? (
            <div style={{ padding: 28, textAlign: "center", color: "var(--text-muted)", fontSize: 13 }}>
              {orders.length === 0 ? "There are no confirmed orders waiting to be invoiced." : "No order matches your search."}
              <div style={{ marginTop: 12 }}>
                <button onClick={() => router.push("/dashboard/sales-orders/new")}
                  style={{ padding: "8px 14px", borderRadius: 8, border: "1.5px solid var(--border)", background: "transparent", color: "var(--text)", cursor: "pointer", fontWeight: 600, fontSize: 13 }}>
                  New Sales Order
                </button>
              </div>
            </div>
          ) : rows.map(o => (
            <div key={o.id} onClick={() => router.push(`/dashboard/invoices/new?so=${o.id}`)}
              style={{ padding: "12px 16px", borderBottom: "1px solid var(--border)", cursor: "pointer", display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center" }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ color: "var(--primary)", fontWeight: 700, fontSize: 13 }}>{o.so_no}</div>
                <div style={{ fontSize: 13, color: "var(--text)" }}>{o.customer_name}</div>
                <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{o.progress}</div>
              </div>
              <div style={{ textAlign: "right", fontSize: 13, fontWeight: 700, color: "var(--text)", fontVariantNumeric: "tabular-nums" }}>
                {fmtMoney(o.total)} <span style={{ color: "var(--text-muted)", fontWeight: 600 }}><CurrencyTag /></span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
