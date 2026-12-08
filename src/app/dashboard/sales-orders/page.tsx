"use client"

import { useEffect, useMemo, useState } from "react"
import { createBrowserClient } from "@supabase/ssr"
import { useRouter } from "next/navigation"
import { Plus, Search, Settings2, Eye, ArrowUp, ArrowDown } from "lucide-react"
import { useRole } from "@/contexts/RoleContext"
import { usePlan } from "@/contexts/PlanContext"
import { useCompany } from "@/contexts/CompanyContext"
import CurrencyTag from "@/components/CurrencyTag"
import ListPager from "@/components/ListPager"
import { fmtMoney } from "@/lib/money"
import { searchMatches } from "@/lib/searchMatch"
import { SoStatusPill, soDisplayStatus } from "@/lib/salesOrder"

type SortField = "so_no" | "order_date" | "customer_name" | "total" | "shown"
type SortDir = "asc" | "desc"
type DatePreset = "all" | "this_month" | "last_month" | "this_year"
const STATUS_FILTERS = ["All", "Draft", "Confirmed", "Partly invoiced", "Invoiced", "Cancelled"]
const isoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

function SkeletonRow() {
  return (
    <tr>
      {[80, 70, 999, 70, 80, 70, 40].map((w, i) => (
        <td key={i} style={{ padding: "12px 16px" }}>
          <div style={{ width: w === 999 ? "70%" : w, height: 12, background: "var(--bg-soft)", borderRadius: 4, animation: "shimmer 1.5s ease-in-out infinite" }} />
        </td>
      ))}
    </tr>
  )
}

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
  const featureOn = hasFeature("sales_orders")

  const [businessType, setBusinessType] = useState<string | null>(null)
  const [orders, setOrders] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [search, setSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState("All")
  const [datePreset, setDatePreset] = useState<DatePreset>("all")
  const [sortField, setSortField] = useState<SortField>("order_date")
  const [sortDir, setSortDir] = useState<SortDir>("desc")
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(25)

  // settings panel (admin)
  const [showSettings, setShowSettings] = useState(false)
  const [allowDirect, setAllowDirect] = useState(true)
  const [scrapId, setScrapId] = useState("")
  const [expenseAccounts, setExpenseAccounts] = useState<any[]>([])
  const [savingSettings, setSavingSettings] = useState(false)
  const [settingsMsg, setSettingsMsg] = useState<{ ok: boolean; text: string } | null>(null)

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
    // refresh when the user comes back to this tab or page, so returns and invoices made elsewhere show up
    const onShow = () => { if (document.visibilityState === "visible") load() }
    document.addEventListener("visibilitychange", onShow)
    window.addEventListener("pageshow", onShow)
    return () => { document.removeEventListener("visibilitychange", onShow); window.removeEventListener("pageshow", onShow) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, featureOn])

  const toggleSettings = async () => {
    const opening = !showSettings
    setShowSettings(opening); setSettingsMsg(null)
    if (!opening) return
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
      p_company_id: companyId, p_allow_direct_invoice: allowDirect, p_scrap_account_id: scrapId ? Number(scrapId) : null,
    })
    setSavingSettings(false)
    setSettingsMsg(e ? { ok: false, text: e.message } : { ok: true, text: "Settings saved." })
  }

  const all = useMemo(() => orders.map(o => ({ ...o, shown: soDisplayStatus(o.status, o.progress) })), [orders])

  // summary cards (over all orders, like the Invoices list)
  const totalOrders = all.length
  const draftCount = all.filter(o => o.status === "Draft").length
  const openOrders = all.filter(o => o.status === "Confirmed" && o.progress !== "Fully invoiced")
  const toInvoice = openOrders.reduce((s, o) => s + Math.max(Number(o.total) - Number(o.invoiced_total || 0), 0), 0)

  const dateRange = useMemo(() => {
    const now = new Date()
    if (datePreset === "this_month") return [isoDate(new Date(now.getFullYear(), now.getMonth(), 1)), isoDate(new Date(now.getFullYear(), now.getMonth() + 1, 0))]
    if (datePreset === "last_month") return [isoDate(new Date(now.getFullYear(), now.getMonth() - 1, 1)), isoDate(new Date(now.getFullYear(), now.getMonth(), 0))]
    if (datePreset === "this_year") return [`${now.getFullYear()}-01-01`, `${now.getFullYear()}-12-31`]
    return null
  }, [datePreset])

  const rows = useMemo(() => {
    const f = all
      .filter(o => statusFilter === "All" || o.shown === statusFilter)
      .filter(o => !dateRange || (o.order_date >= dateRange[0] && o.order_date <= dateRange[1]))
      .filter(o => !search.trim() || searchMatches(search, o.so_no, o.customer_name, o.reference))
    const dir = sortDir === "asc" ? 1 : -1
    return [...f].sort((a, b) => {
      const x = a[sortField], y = b[sortField]
      if (sortField === "total") return (Number(x) - Number(y)) * dir
      return String(x ?? "").localeCompare(String(y ?? ""), undefined, { numeric: true }) * dir
    })
  }, [all, statusFilter, dateRange, search, sortField, sortDir])

  useEffect(() => { setPage(0) }, [search, statusFilter, datePreset, sortField, sortDir, pageSize])
  const pageRows = rows.slice(page * pageSize, (page + 1) * pageSize)
  const filtersActive = !!search.trim() || statusFilter !== "All" || datePreset !== "all"

  const toggleSort = (f: SortField) => {
    if (sortField === f) setSortDir(d => (d === "asc" ? "desc" : "asc"))
    else { setSortField(f); setSortDir(f === "total" || f === "order_date" ? "desc" : "asc") }
  }
  const fmtDate = (d: string | null) => (d ? new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "-")

  const thStyle: React.CSSProperties = { padding: "12px 16px", background: "var(--card-hover)", borderBottom: "1px solid var(--border)", fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--text-muted)", whiteSpace: "nowrap", userSelect: "none" }
  const tdStyle: React.CSSProperties = { padding: "12px 16px", borderBottom: "1px solid var(--border)", fontSize: 13, verticalAlign: "middle" }
  const SortTh = ({ f, label, align = "left" }: { f: SortField; label: React.ReactNode; align?: "left" | "right" }) => (
    <th style={{ ...thStyle, textAlign: align, cursor: "pointer" }} onClick={() => toggleSort(f)} aria-sort={sortField === f ? (sortDir === "asc" ? "ascending" : "descending") : "none"}>
      {label}{sortField === f && (sortDir === "asc" ? <ArrowUp size={11} style={{ marginLeft: 4, verticalAlign: "middle" }} /> : <ArrowDown size={11} style={{ marginLeft: 4, verticalAlign: "middle" }} />)}
    </th>
  )

  const shell = (children: React.ReactNode) => (
    <div className="page-wrap" style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "inherit", color: "var(--text)" }}>{children}</div>
  )
  if (planLoading || businessType === null) return shell(<div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)" }}>Loading...</div>)
  if (!featureOn) return shell(<div className="list-card-empty"><h3 style={{ margin: "0 0 6px" }}>Sales Orders are not enabled</h3><div style={{ fontSize: 13 }}>Ask your administrator to switch on the Sales Orders feature.</div></div>)
  if (businessType !== "trading") return shell(<div className="list-card-empty"><h3 style={{ margin: 0 }}>Sales Orders are available for Trading companies</h3></div>)

  return (
    <div className="page-wrap" style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "inherit", color: "var(--text)" }}>
      <style>{`
        @keyframes shimmer { 0%,100% { opacity: .5 } 50% { opacity: 1 } }
        .summary-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 20px; }
        .summary-item { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 16px; min-width: 0; }
        .summary-label { font-size: 10px; font-weight: 700; text-transform: uppercase; color: var(--text-muted); margin-bottom: 4px; }
        .summary-value { font-size: 22px; font-weight: 800; color: var(--text); overflow-wrap: anywhere; }
        .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; overflow: hidden; box-shadow: var(--shadow-sm); }
        .table-scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; scrollbar-width: thin; scrollbar-color: var(--border) transparent; }
        .table-scroll::-webkit-scrollbar { height: 4px; }
        .table-scroll::-webkit-scrollbar-thumb { background: var(--border); border-radius: 2px; }
        .inv-table { width: 100%; min-width: 760px; border-collapse: collapse; }
        .inv-table tbody tr:last-child td { border-bottom: none; }
        .inv-table tbody tr:hover td { background: var(--card-hover); }
        .btn-icon { background: transparent; border: 1.5px solid var(--border); color: var(--text-muted); padding: 5px; border-radius: 6px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; line-height: 1; }
        .btn-icon:hover { background: var(--card-hover); }
        .input { width: 100%; height: 38px; border: 1.5px solid var(--border); border-radius: 8px; padding: 0 12px 0 36px; font-size: 13px; background: var(--card); color: var(--text); outline: none; box-sizing: border-box; }
        .input:focus { border-color: var(--primary); }
        .inv-filters { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 12px; margin-bottom: 16px; }
        .inv-select { height: 38px; min-width: 150px; border: 1.5px solid var(--border); border-radius: 8px; padding: 0 10px; font-size: 13px; background: var(--card); color: var(--text); outline: none; box-sizing: border-box; cursor: pointer; }
        .inv-select:focus { border-color: var(--primary); }
        .inv-clear { background: none; border: none; color: var(--primary); font-size: 13px; font-weight: 600; cursor: pointer; padding: 8px 4px; white-space: nowrap; }
        .inv-clear:hover { text-decoration: underline; }
        .list-cards { display: none; flex-direction: column; gap: 10px; }
        .list-card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; box-shadow: var(--shadow-sm); cursor: pointer; }
        .list-card-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
        .list-card-no { font-size: 13px; font-weight: 700; color: var(--primary); overflow-wrap: anywhere; }
        .list-card-date { font-size: 12px; color: var(--text-muted); margin-top: 2px; }
        .list-card-amt { font-size: 15px; font-weight: 800; white-space: nowrap; text-align: right; color: var(--text); }
        .list-card-name { font-size: 14px; color: var(--text); margin-top: 6px; overflow-wrap: anywhere; }
        .list-card-meta { display: flex; justify-content: space-between; align-items: center; margin-top: 6px; font-size: 12px; font-weight: 600; gap: 8px; flex-wrap: wrap; }
        .list-card-empty { text-align: center; color: var(--text-muted); padding: 32px 16px; background: var(--card); border: 1px solid var(--border); border-radius: 12px; }
        .so-settings-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
        .so-settings-grid .inv-select { width: 100%; }
        @media (max-width: 900px) { .so-settings-grid { grid-template-columns: minmax(0, 1fr); } }
        @media (max-width: 640px) {
          .desktop-table { display: none; }
          .list-cards { display: flex; }
          .summary-grid { grid-template-columns: 1fr 1fr !important; }
          .summary-item { padding: 12px; }
          .summary-value { font-size: 18px; }
          .inv-select { flex: 1 1 140px; }
          .inv-search { max-width: none !important; }
        }
        @media (max-width: 480px) { .page-wrap { padding: 12px !important; } }
        @media (min-width: 1800px) { .summary-value { font-size: 26px; } }
      `}</style>

      <div className="oa-list-header">
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>📝 Sales Orders</h1>
          <p style={{ fontSize: 13, color: "var(--text-muted)", margin: 0 }}>{canEdit ? "Order, invoice and return in one connected flow" : "View sales orders"}</p>
        </div>
        <div className="oa-list-actions">
          {isAdmin && <button className="oa-btn" onClick={toggleSettings}><Settings2 size={16} /> Settings</button>}
          {canEdit && <button className="oa-btn oa-btn-primary" onClick={() => router.push("/dashboard/sales-orders/new")}><Plus size={16} /> New Sales Order</button>}
        </div>
      </div>

      {showSettings && isAdmin && (
        <div className="card" style={{ padding: 16, marginBottom: 16 }}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 12 }}>Sales order settings</div>
          <div className="so-settings-grid">
            <div>
              <div className="summary-label">Direct invoices</div>
              <select className="inv-select" value={allowDirect ? "yes" : "no"} onChange={e => setAllowDirect(e.target.value === "yes")}>
                <option value="yes">Allowed - an invoice can be made without an order</option>
                <option value="no">Not allowed - every invoice comes from a sales order</option>
              </select>
            </div>
            <div>
              <div className="summary-label">Scrap account (returned goods that are scrapped)</div>
              <select className="inv-select" value={scrapId} onChange={e => setScrapId(e.target.value)}>
                <option value="">Not set</option>
                {expenseAccounts.map(a => <option key={a.id} value={String(a.id)}>{a.code} - {a.name}</option>)}
              </select>
            </div>
          </div>
          {settingsMsg && <div style={{ marginTop: 12, fontSize: 13, color: "var(--text)", border: `1px solid ${settingsMsg.ok ? "var(--success)" : "var(--danger)"}`, background: settingsMsg.ok ? "var(--success-bg)" : "var(--danger-bg)", borderRadius: 8, padding: "8px 12px" }}>{settingsMsg.text}</div>}
          <div style={{ marginTop: 12 }}><button className="oa-btn oa-btn-primary" disabled={savingSettings} onClick={saveSettings}>{savingSettings ? "Saving..." : "Save settings"}</button></div>
        </div>
      )}

      <div className="summary-grid">
        <div className="summary-item"><div className="summary-label">Total Orders</div><div className="summary-value">{totalOrders}</div></div>
        <div className="summary-item"><div className="summary-label">Open Orders</div><div className="summary-value" style={{ color: "var(--kpi-info)" }}>{openOrders.length}</div></div>
        <div className="summary-item"><div className="summary-label">Draft</div><div className="summary-value">{draftCount}</div></div>
        <div className="summary-item"><div className="summary-label">To Invoice</div><div className="summary-value" style={{ color: "var(--kpi-warn)", fontVariantNumeric: "tabular-nums" }}><CurrencyTag size={12} /> {fmtMoney(toInvoice)}</div></div>
      </div>

      <div className="inv-filters">
        <div className="inv-search" style={{ position: "relative", flex: "1 1 260px", maxWidth: 320 }}>
          <Search size={16} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
          <input className="input" placeholder="Search order, customer or reference…" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <select className="inv-select" value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Status">
          {STATUS_FILTERS.map(s => <option key={s} value={s}>{s === "All" ? "All statuses" : s}</option>)}
        </select>
        <select className="inv-select" value={datePreset} onChange={e => setDatePreset(e.target.value as DatePreset)} aria-label="Date range">
          <option value="all">All time</option>
          <option value="this_month">This month</option>
          <option value="last_month">Last month</option>
          <option value="this_year">This year</option>
        </select>
        {filtersActive && <button className="inv-clear" onClick={() => { setSearch(""); setStatusFilter("All"); setDatePreset("all") }}>Clear filters</button>}
      </div>

      <div className="card desktop-table">
        <div className="table-scroll">
          <table className="inv-table">
            <colgroup>
              <col style={{ width: 150 }} /><col style={{ width: 125 }} /><col /><col style={{ width: 125 }} /><col style={{ width: 130 }} /><col style={{ width: 130 }} /><col style={{ width: 70 }} />
            </colgroup>
            <thead>
              <tr>
                <SortTh f="so_no" label="Order #" />
                <SortTh f="order_date" label="Date" />
                <SortTh f="customer_name" label="Customer" />
                <th style={{ ...thStyle, textAlign: "left" }}>Delivery</th>
                <SortTh f="total" label={<>Total <CurrencyTag size={9} /></>} align="right" />
                <SortTh f="shown" label="Status" />
                <th style={{ ...thStyle, textAlign: "center" }}></th>
              </tr>
            </thead>
            <tbody>
              {loading ? Array.from({ length: 6 }).map((_, i) => <SkeletonRow key={i} />)
                : pageRows.length === 0 ? (
                  <tr><td colSpan={7} style={{ ...tdStyle, textAlign: "center", color: "var(--text-muted)", padding: 32 }}>
                    {orders.length === 0 ? "No sales orders yet. Create the first one." : "No orders match your filters."}
                  </td></tr>
                ) : pageRows.map(o => (
                  <tr key={o.id} style={{ cursor: "pointer" }} onClick={() => router.push(`/dashboard/sales-orders/${o.id}`)}>
                    <td style={{ ...tdStyle, fontWeight: 700, color: "var(--primary)" }}>{o.so_no}</td>
                    <td style={{ ...tdStyle, color: "var(--text-muted)", whiteSpace: "nowrap" }}>{fmtDate(o.order_date)}</td>
                    <td style={{ ...tdStyle, overflowWrap: "anywhere" }}>{o.customer_name || "-"}{o.reference ? <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{o.reference}</div> : null}</td>
                    <td style={{ ...tdStyle, color: "var(--text-muted)", whiteSpace: "nowrap" }}>{fmtDate(o.delivery_date)}</td>
                    <td style={{ ...tdStyle, textAlign: "right", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(o.total)}</td>
                    <td style={tdStyle}><SoStatusPill label={o.shown} /></td>
                    <td style={{ ...tdStyle, textAlign: "center" }}>
                      <button className="btn-icon" title="View" aria-label="View order" onClick={e => { e.stopPropagation(); router.push(`/dashboard/sales-orders/${o.id}`) }}><Eye size={13} /></button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="list-cards">
        {loading ? <div className="list-card-empty">Loading…</div>
          : pageRows.length === 0 ? <div className="list-card-empty">{orders.length === 0 ? "No sales orders yet. Create the first one." : "No orders match your filters."}</div>
          : pageRows.map(o => (
            <div key={o.id} className="list-card" onClick={() => router.push(`/dashboard/sales-orders/${o.id}`)}>
              <div className="list-card-top">
                <div style={{ minWidth: 0 }}><div className="list-card-no">{o.so_no}</div><div className="list-card-date">{fmtDate(o.order_date)}</div></div>
                <div className="list-card-amt">{fmtMoney(o.total)}</div>
              </div>
              <div className="list-card-name">{o.customer_name || "-"}</div>
              <div className="list-card-meta"><SoStatusPill label={o.shown} />{o.delivery_date ? <span style={{ color: "var(--text-muted)" }}>Delivery {fmtDate(o.delivery_date)}</span> : null}</div>
            </div>
          ))}
      </div>

      <ListPager page={page} pageSize={pageSize} total={rows.length} fetching={loading} onPage={setPage} onPageSize={setPageSize} />
      {error && <div style={{ marginTop: 10, color: "var(--danger)", fontSize: 13 }}>{error}</div>}
    </div>
  )
}
