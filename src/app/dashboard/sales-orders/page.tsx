"use client"

import { useEffect, useMemo, useState } from "react"
import { createBrowserClient } from "@supabase/ssr"
import { useRouter } from "next/navigation"
import { Plus, Search, Settings2 } from "lucide-react"
import { useRole } from "@/contexts/RoleContext"
import { usePlan } from "@/contexts/PlanContext"
import { useCompany } from "@/contexts/CompanyContext"
import CurrencyTag from "@/components/CurrencyTag"
import { fmtMoney } from "@/lib/money"
import { searchMatches } from "@/lib/searchMatch"
import { SO_CSS, SoStatusPill, soDisplayStatus } from "@/lib/salesOrder"

const STATUS_FILTERS = ["All", "Draft", "Confirmed", "Partly invoiced", "Invoiced", "Cancelled"]

export default function SalesOrdersPage() {
  const supabase = useMemo(() => createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  ), [])
  const router = useRouter()
  const { role } = useRole()
  const { hasFeature, loading: planLoading } = usePlan()
  const { companyId } = useCompany()
  const canEdit = role === "admin" || role === "accountant"
  const isAdmin = role === "admin"

  const [businessType, setBusinessType] = useState<string | null>(null)
  const [orders, setOrders] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState("All")

  // settings panel
  const [showSettings, setShowSettings] = useState(false)
  const [allowDirect, setAllowDirect] = useState(true)
  const [scrapId, setScrapId] = useState<string>("")
  const [expenseAccounts, setExpenseAccounts] = useState<any[]>([])
  const [savingSettings, setSavingSettings] = useState(false)
  const [settingsMsg, setSettingsMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const featureOn = hasFeature("sales_orders")

  useEffect(() => {
    if (!companyId) return
    supabase.from("companies").select("business_type").eq("id", companyId).single()
      .then(({ data }) => setBusinessType((data as any)?.business_type || ""))
  }, [companyId, supabase])

  const load = async () => {
    if (!companyId) return
    setLoading(true); setError("")
    const { data, error: e } = await supabase.rpc("list_sales_orders", { p_company_id: companyId })
    if (e) setError(e.message)
    else setOrders(data || [])
    setLoading(false)
  }

  useEffect(() => {
    if (!companyId || !featureOn) return
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, featureOn])

  const openSettings = async () => {
    setShowSettings(s => !s)
    setSettingsMsg(null)
    if (showSettings) return
    const [{ data: s }, { data: acc }] = await Promise.all([
      supabase.rpc("get_sales_order_settings", { p_company_id: companyId }),
      supabase.from("accounts").select("id, code, name, type").eq("company_id", companyId).eq("type", "Expense").order("code"),
    ])
    if (s) { setAllowDirect(!!(s as any).allow_direct_invoice); setScrapId((s as any).scrap_account_id ? String((s as any).scrap_account_id) : "") }
    setExpenseAccounts(acc || [])
  }

  const saveSettings = async () => {
    setSavingSettings(true); setSettingsMsg(null)
    const { error: e } = await supabase.rpc("set_sales_order_settings", {
      p_company_id: companyId,
      p_allow_direct_invoice: allowDirect,
      p_scrap_account_id: scrapId ? Number(scrapId) : null,
    })
    setSavingSettings(false)
    setSettingsMsg(e ? { ok: false, text: e.message } : { ok: true, text: "Settings saved." })
  }

  const rows = useMemo(() => {
    return orders
      .map(o => ({ ...o, shown: soDisplayStatus(o.status, o.progress) }))
      .filter(o => statusFilter === "All" || o.shown === statusFilter)
      .filter(o => !search.trim() || searchMatches(search, o.so_no, o.customer_name, o.reference))
  }, [orders, search, statusFilter])

  const fmtDate = (d: string | null) => (d ? new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "-")

  if (planLoading || businessType === null) {
    return <div className="so-page"><style>{SO_CSS}</style><div className="so-muted" style={{ padding: 24, textAlign: "center" }}>Loading...</div></div>
  }
  if (!featureOn) {
    return <div className="so-page"><style>{SO_CSS}</style><div className="so-card" style={{ textAlign: "center" }}><h3>Sales Orders are not enabled</h3><p className="so-muted" style={{ fontSize: 13 }}>Ask your administrator to switch on the Sales Orders feature.</p></div></div>
  }
  if (businessType !== "trading") {
    return <div className="so-page"><style>{SO_CSS}</style><div className="so-card" style={{ textAlign: "center" }}><h3>Sales Orders are available for Trading companies</h3></div></div>
  }

  return (
    <div className="so-page">
      <style>{SO_CSS}</style>
      <div className="so-shell">
        <div className="so-head">
          <div>
            <h1 className="so-title">Sales Orders</h1>
            <p className="so-sub">Order, invoice and return in one connected flow</p>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {isAdmin && <button className="so-btn" onClick={openSettings}><Settings2 size={15} /> Settings</button>}
            {canEdit && <button className="so-btn so-btn-primary" onClick={() => router.push("/dashboard/sales-orders/new")}><Plus size={15} /> New Sales Order</button>}
          </div>
        </div>

        {showSettings && isAdmin && (
          <div className="so-card">
            <h3>Sales order settings</h3>
            <div className="so-grid2">
              <div>
                <label className="so-label">Direct invoices</label>
                <select className="so-select" value={allowDirect ? "yes" : "no"} onChange={e => setAllowDirect(e.target.value === "yes")}>
                  <option value="yes">Allowed - an invoice can be made without a sales order</option>
                  <option value="no">Not allowed - every invoice must come from a sales order</option>
                </select>
              </div>
              <div>
                <label className="so-label">Scrap account (for returned goods that are scrapped)</label>
                <select className="so-select" value={scrapId} onChange={e => setScrapId(e.target.value)}>
                  <option value="">Not set</option>
                  {expenseAccounts.map(a => <option key={a.id} value={String(a.id)}>{a.code} - {a.name}</option>)}
                </select>
              </div>
            </div>
            {settingsMsg && <div className={`so-alert ${settingsMsg.ok ? "so-alert-ok" : "so-alert-err"}`} style={{ marginTop: 12, marginBottom: 0 }}>{settingsMsg.text}</div>}
            <div style={{ marginTop: 12 }}>
              <button className="so-btn so-btn-primary" disabled={savingSettings} onClick={saveSettings}>{savingSettings ? "Saving..." : "Save settings"}</button>
            </div>
          </div>
        )}

        <div className="so-card" style={{ padding: 12 }}>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <div style={{ position: "relative", flex: "1 1 260px", minWidth: 0 }}>
              <Search size={15} style={{ position: "absolute", left: 11, top: 12, color: "var(--text-muted)" }} />
              <input className="so-input" style={{ paddingLeft: 34 }} placeholder="Search order no, customer or reference" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <select className="so-select" style={{ flex: "0 0 190px" }} value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Status filter">
              {STATUS_FILTERS.map(s => <option key={s} value={s}>{s === "All" ? "All statuses" : s}</option>)}
            </select>
          </div>
        </div>

        {error && <div className="so-alert so-alert-err">{error}</div>}

        <div className="so-card" style={{ padding: 0 }}>
          {loading ? (
            <div className="so-muted" style={{ padding: 24, textAlign: "center" }}>Loading orders...</div>
          ) : rows.length === 0 ? (
            <div className="so-muted" style={{ padding: 32, textAlign: "center", fontSize: 13 }}>
              {orders.length === 0 ? "No sales orders yet. Create the first one." : "No orders match your search."}
            </div>
          ) : (
            <>
              <div className="so-tablewrap" style={{ overflowX: "auto" }}>
                <table className="so-table">
                  <thead><tr>
                    <th>Order no</th><th>Date</th><th>Customer</th><th>Delivery</th>
                    <th style={{ textAlign: "right" }}>Total <CurrencyTag /></th><th>Status</th>
                  </tr></thead>
                  <tbody>
                    {rows.map(o => (
                      <tr key={o.id} style={{ cursor: "pointer" }} onClick={() => router.push(`/dashboard/sales-orders/${o.id}`)}>
                        <td><span className="so-link">{o.so_no}</span></td>
                        <td>{fmtDate(o.order_date)}</td>
                        <td>{o.customer_name || "-"}</td>
                        <td>{fmtDate(o.delivery_date)}</td>
                        <td className="r">{fmtMoney(o.total)}</td>
                        <td><SoStatusPill label={o.shown} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="so-cards">
                {rows.map(o => (
                  <div key={o.id} onClick={() => router.push(`/dashboard/sales-orders/${o.id}`)}
                       style={{ padding: "12px 14px", borderBottom: "1px solid var(--border)", cursor: "pointer" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                      <span className="so-link">{o.so_no}</span><SoStatusPill label={o.shown} />
                    </div>
                    <div style={{ fontSize: 13, marginTop: 4, fontWeight: 600 }}>{o.customer_name || "-"}</div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginTop: 4 }} className="so-muted">
                      <span>{fmtDate(o.order_date)}</span>
                      <span style={{ fontVariantNumeric: "tabular-nums", color: "var(--text)", fontWeight: 700 }}>{fmtMoney(o.total)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
