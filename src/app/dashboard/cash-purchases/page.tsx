"use client"

import DateField from "@/components/DateField"
import { showDate } from "@/lib/dates"
import { useState, useEffect } from "react"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
import Cur from "@/components/Cur"
import { searchMatches } from "@/lib/searchMatch"
import { useRouter } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { Plus, Eye, Edit, Search, ArrowUpDown, ArrowUp, ArrowDown, FileText, Undo2 } from "lucide-react"
import { useRole } from "@/contexts/RoleContext"
import { generateBillPDF } from "@/lib/pdf/billPDF"
import { useCompany } from "@/contexts/CompanyContext"
import ActionSlots from "@/components/ActionSlots"
import CashPurchaseReturnModal from "@/components/CashPurchaseReturnModal"
import { round2, fmtMoney } from "@/lib/money"
import CurrencyTag from "@/components/CurrencyTag"

type SortField = "purchase_no" | "date" | "supplier" | "total"
type SortDir = "asc" | "desc"
type StatusFilter = "all" | "paid" | "partial" | "returned"
type DatePreset = "all" | "today" | "this_month" | "last_month" | "custom"

const PAGE_SIZE = 50
const WALK_IN = "Walk‑in Supplier"

const pad2 = (n: number) => String(n).padStart(2, "0")
const isoDate = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`

// Money figures for one cash purchase. `total` is the gross (before discount received).
// `apReturned` = part of the payable already wiped out by returns to the supplier.
function purchaseFigures(p: any, apReturned: number) {
  const net = round2((p.total || 0) - (p.discount_amount || 0))
  const paid = round2(p.amount_paid ?? p.total ?? 0)
  const due = Math.max(0, round2(net - paid - apReturned))
  const returned = p.status === "returned"
  const key: "paid" | "partial" | "returned" = returned ? "returned" : (due > 0 ? "partial" : "paid")
  return { net, paid, due, key }
}

const STATUS_STYLE: Record<string, { label: string; color: string }> = {
  paid:     { label: "Paid",     color: "#10B981" },
  partial:  { label: "Partial",  color: "#F59E0B" },
  returned: { label: "Returned", color: "#3B82F6" },
}

function SkeletonRow() {
  return (
    <tr>
      {[60, 50, 999, 80, 80].map((w, i) => (
        <td key={i} style={{ padding: "12px 16px" }}>
          <div style={{ width: w === 999 ? "70%" : w, height: 12, background: "var(--bg-soft)", borderRadius: 4, animation: "shimmer 1.5s ease-in-out infinite" }} />
        </td>
      ))}
    </tr>
  )
}

export default function CashPurchasesListPage() {
  const { currency: baseCur } = useBaseCurrency()
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  const router = useRouter()
  const { role } = useRole()
  const canView = role === "admin" || role === "accountant"
  const canEdit = role === "admin" || role === "accountant"

  const [purchases, setPurchases] = useState<any[]>([])
  const [returnPurchase, setReturnPurchase] = useState<any | null>(null)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState("")
  const [sortField, setSortField] = useState<SortField>("date")
  const [sortDir, setSortDir] = useState<SortDir>("desc")
  const [companyId, setCompanyId] = useState("")
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all")
  const [datePreset, setDatePreset] = useState<DatePreset>("all")
  const [dateFrom, setDateFrom] = useState("")
  const [dateTo, setDateTo] = useState("")
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const [todayStats, setTodayStats] = useState<{ count: number; amount: number }>({ count: 0, amount: 0 })
  const [supplierMap, setSupplierMap] = useState<Record<number, { name: string; phone: string }>>({})
  // payable already cleared by returns, per purchase (and which purchases have any return at all)
  const [apReturned, setApReturned] = useState<Record<number, number>>({})
  const [hasReturnsMap, setHasReturnsMap] = useState<Record<number, boolean>>({})

  const { companyId: ctxCompanyId, companyName, companyTagline, logoUrl } = useCompany()

  useEffect(() => {
    if (ctxCompanyId) { setCompanyId(ctxCompanyId); return }
    supabase.auth.getUser().then(({ data: { user } }) => {
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) setCompanyId(cid)
    })
  }, [ctxCompanyId])

  useEffect(() => {
    if (!companyId) return
    supabase
      .from("suppliers")
      .select("id, name, phone")
      .eq("company_id", companyId)
      .is("deleted_at", null)
      .then(({ data }) => {
        if (data) {
          const map: Record<number, { name: string; phone: string }> = {}
          data.forEach((s: any) => { map[s.id] = { name: s.name || "", phone: s.phone || "" } })
          setSupplierMap(map)
        }
      })
  }, [companyId])

  const todayISO = isoDate(new Date())
  const getRange = (): { from: string; to: string } => {
    const now = new Date()
    if (datePreset === "today") return { from: todayISO, to: todayISO }
    if (datePreset === "this_month") {
      return { from: isoDate(new Date(now.getFullYear(), now.getMonth(), 1)), to: isoDate(new Date(now.getFullYear(), now.getMonth() + 1, 0)) }
    }
    if (datePreset === "last_month") {
      return { from: isoDate(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: isoDate(new Date(now.getFullYear(), now.getMonth(), 0)) }
    }
    if (datePreset === "custom") return { from: dateFrom, to: dateTo }
    return { from: "", to: "" }
  }
  const range = getRange()

  useEffect(() => {
    if (!role) return
    if (!canView) { setLoading(false); return }
    if (!companyId) return

    setLoading(true)
    let q = supabase
      .from("cash_purchases")
      .select("*")
      .eq("company_id", companyId)
    if (range.from) q = q.gte("date", range.from)
    if (range.to) q = q.lte("date", range.to)
    q
      .order(sortField === "supplier" ? "party_id" : sortField === "purchase_no" ? "purchase_no" : sortField, { ascending: sortDir === "asc" })
      .then(({ data }) => {
        setPurchases(data || [])
        setLoading(false)
      })
  }, [role, canView, companyId, sortField, sortDir, datePreset, dateFrom, dateTo])

  // Returns: how much payable each purchase has already cleared, and which purchases have returns
  useEffect(() => {
    if (!role || !canView || !companyId) return
    supabase
      .from("cash_purchase_returns")
      .select("cash_purchase_id, ap_debit")
      .eq("company_id", companyId)
      .eq("status", "posted")
      .then(({ data }) => {
        const ap: Record<number, number> = {}
        const has: Record<number, boolean> = {}
        ;(data || []).forEach((r: any) => {
          ap[r.cash_purchase_id] = round2((ap[r.cash_purchase_id] || 0) + Number(r.ap_debit || 0))
          has[r.cash_purchase_id] = true
        })
        setApReturned(ap)
        setHasReturnsMap(has)
      })
  }, [role, canView, companyId, purchases])

  // "Today" card is independent of the filters above
  useEffect(() => {
    if (!role || !canView || !companyId) return
    supabase
      .from("cash_purchases")
      .select("total, discount_amount, status")
      .eq("company_id", companyId)
      .eq("date", todayISO)
      .then(({ data }) => {
        const active = (data || []).filter((s: any) => s.status !== "returned")
        setTodayStats({
          count: active.length,
          amount: active.reduce((sum: number, s: any) => sum + ((s.total || 0) - (s.discount_amount || 0)), 0),
        })
      })
  }, [role, canView, companyId, purchases])

  useEffect(() => { setVisibleCount(PAGE_SIZE) }, [search, statusFilter, datePreset, dateFrom, dateTo, sortField, sortDir])

  const fig = (p: any) => purchaseFigures(p, apReturned[p.id] || 0)

  const searched = purchases.filter((p) => {
    if (!search.trim()) return true
    const sup = supplierMap[p.party_id]
    return searchMatches(search, p.purchase_no, sup?.name, sup?.phone, (sup as any)?.code, !p.party_id ? WALK_IN : "")
  })

  const counts = { all: searched.length, paid: 0, partial: 0, returned: 0 }
  searched.forEach(p => { counts[fig(p).key]++ })

  const filtered = statusFilter === "all" ? searched : searched.filter(p => fig(p).key === statusFilter)

  const sortedFiltered = [...filtered].sort((a, b) => {
    let valA: any, valB: any
    if (sortField === "supplier") {
      valA = (supplierMap[a.party_id]?.name || "").toLowerCase()
      valB = (supplierMap[b.party_id]?.name || "").toLowerCase()
    } else if (sortField === "total") {
      valA = fig(a).net
      valB = fig(b).net
    } else {
      valA = (a[sortField] || "").toString().toLowerCase()
      valB = (b[sortField] || "").toString().toLowerCase()
    }
    return sortDir === "asc" ? (valA < valB ? -1 : 1) : (valA > valB ? -1 : 1)
  })

  const visibleRows = sortedFiltered.slice(0, visibleCount)
  const remaining = sortedFiltered.length - visibleRows.length

  // Cards: returned purchases are not counted. Amounts are net of discount received.
  const activePurchases = sortedFiltered.filter(p => p.status !== "returned")
  const totalCount = activePurchases.length
  const netAmount = activePurchases.reduce((sum, p) => sum + fig(p).net, 0)
  const totalDue = activePurchases.reduce((sum, p) => sum + fig(p).due, 0)

  const handleSort = (field: SortField) => {
    if (sortField === field) setSortDir(prev => prev === "asc" ? "desc" : "asc")
    else { setSortField(field); setSortDir("asc") }
  }

  const getSortIcon = (field: SortField) => {
    if (sortField !== field) return <ArrowUpDown size={12} style={{ opacity: 0.5 }} />
    return sortDir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />
  }

  const handlePrintPDF = async (p: any) => {
    try {
      const sup = supplierMap[p.party_id]
      const { data: items } = await supabase
        .from("cash_purchase_items")
        .select("*")
        .eq("cash_purchase_id", p.id)
        .eq("company_id", companyId)

      let enriched: any[] = items || []
      const productIds = enriched.map((i: any) => i.product_id).filter((id: any) => id != null)
      if (productIds.length > 0) {
        const { data: products } = await supabase.from("products").select("id, code, name, image_path").in("id", productIds)
        const pm: Record<number, any> = {}
        ;(products || []).forEach((x: any) => { pm[x.id] = x })
        enriched = enriched.map((item: any) => ({
          ...item,
          product_code: pm[item.product_id]?.code || "",
          product_name: pm[item.product_id]?.name || "",
          product_image: pm[item.product_id]?.image_path || null,
        }))
      }
      const f = fig(p)
      const disc = round2(p.discount_amount || 0)
      const doc = await generateBillPDF({
        companyName: companyName || "",
        companyAddress: "",
        companyPhone: "",
        companyEmail: "",
        companyTagline: companyTagline || "",
        logoUrl,
        billNo: p.purchase_no,
        date: p.date,
        dueDate: p.date,
        supplierName: sup?.name || WALK_IN,
        supplierAddress: "",
        supplierPhone: sup?.phone || "",
        paymentTerms: null,
        notes: [p.notes, disc > 0 ? `Discount received: ${baseCur} ${fmtMoney(disc)}` : ""].filter(Boolean).join("  |  ") || null,
        status: f.key === "returned" ? "Returned" : (f.due > 0 ? "Partial" : "Paid"),
        items: enriched.map((item: any) => ({
          description: item.description || "",
          qty: item.qty || 0,
          unit_price: item.unit_price || 0,
          total: item.total || 0,
          image_path: item.product_image || null,
          product_id: item.product_code || null,
          product_name: item.product_name || "",
          tax_rate: 0,
          tax_amount: 0,
        })),
        subtotal: round2(p.total || 0),
        total: f.net,
        totalTax: 0,
        paid: f.paid,
        balanceDue: f.due,
      })
      doc.save(`CashPurchase_${p.purchase_no.replace(/\//g, "-")}.pdf`)
    } catch (err) {
      alert("Failed to generate PDF. Please try again.")
      console.error(err)
    }
  }

  if (!role) return <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)" }}>Loading…</div>
  if (!canView) return <div style={{ padding: 24, textAlign: "center", color: "var(--text)" }}><h2>Access Denied</h2></div>

  const thStyle: React.CSSProperties = {
    padding: "12px 16px", background: "var(--card-hover)", borderBottom: "1px solid var(--border)",
    fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em",
    color: "var(--text-muted)", whiteSpace: "nowrap", userSelect: "none",
  }
  const tdStyle: React.CSSProperties = { padding: "12px 16px", borderBottom: "1px solid var(--border)", fontSize: 13, verticalAlign: "middle" }

  const SortTh = ({ field, children, style }: { field: SortField; children: React.ReactNode; style?: React.CSSProperties }) => (
    <th style={{ ...thStyle, ...style }}>
      <button
        onClick={() => handleSort(field)}
        style={{
          background: "none", border: "none", cursor: "pointer", font: "inherit", fontSize: 12, fontWeight: 700,
          textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--text-muted)",
          display: "inline-flex", alignItems: "center", gap: 4, padding: 0, whiteSpace: "nowrap",
        }}
      >
        {children} {getSortIcon(field)}
      </button>
    </th>
  )

  const StatusBadge = ({ k }: { k: string }) => {
    if (k === "paid") return null
    const st = STATUS_STYLE[k]
    return (
      <span style={{ fontSize: 10, fontWeight: 700, color: st.color, border: `1px solid ${st.color}`, borderRadius: 4, padding: "1px 6px", whiteSpace: "nowrap" }}>
        {st.label.toUpperCase()}
      </span>
    )
  }

  const renderActions = (p: any) => (
    <ActionSlots
      slot1={{ icon: <Eye size={13} />, title: "View", onClick: () => router.push(`/dashboard/cash-purchases/${p.id}`) }}
      slot2={(p.status === "returned" || hasReturnsMap[p.id]) ? null : {
        icon: <Edit size={13} />, title: "Edit", onClick: () => router.push(`/dashboard/cash-purchases/new?id=${p.id}`),
      }}
      overflow={[
        {
          key: "return", label: "Return to supplier", color: "#EF4444",
          hidden: !(canEdit && p.status !== "returned"),
          icon: <Undo2 size={14} />, onClick: () => setReturnPurchase(p),
        },
        { key: "pdf", label: "PDF", icon: <FileText size={14} />, onClick: () => handlePrintPDF(p) },
      ]}
    />
  )

  const chips: { key: StatusFilter; label: string }[] = [
    { key: "all", label: "All" },
    { key: "paid", label: "Paid" },
    { key: "partial", label: "Partial" },
    { key: "returned", label: "Returned" },
  ]

  return (
    <div className="page-wrap" style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        @keyframes shimmer { 0% { opacity: 0.4; } 50% { opacity: 0.8; } 100% { opacity: 0.4; } }
        .cp-table { width: 100%; border-collapse: collapse; }
        .cp-table tbody tr:last-child td { border-bottom: none; }
        .cp-table tbody tr:hover td { background: var(--card-hover); }
        .cp-table tbody tr.cp-row { cursor: pointer; }
        .input {
          width: 100%; height: 38px; border: 1.5px solid var(--border);
          border-radius: 8px; padding: 0 12px 0 36px; font-size: 13px;
          background: var(--card); color: var(--text); outline: none; box-sizing: border-box;
        }
        .input:focus { border-color: var(--primary); }
        .cp-select, .cp-date {
          height: 38px; border: 1.5px solid var(--border); border-radius: 8px;
          padding: 0 10px; font-size: 13px; background: var(--card); color: var(--text);
          outline: none; box-sizing: border-box;
        }
        .cp-select:focus, .cp-date:focus { border-color: var(--primary); }
        .summary-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 20px; }
        .summary-item { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 16px; }
        .summary-label { font-size: 10px; font-weight: 700; text-transform: uppercase; color: var(--text-muted); margin-bottom: 4px; }
        .summary-value { font-size: 22px; font-weight: 800; color: var(--text); }
        .summary-sub { font-size: 11px; color: var(--text-muted); margin-top: 2px; }
        .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; overflow: hidden; box-shadow: var(--shadow-sm); }
        .table-scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; scrollbar-width: thin; scrollbar-color: var(--border) transparent; }
        .table-scroll::-webkit-scrollbar { height: 4px; }
        .table-scroll::-webkit-scrollbar-thumb { background: var(--border); border-radius: 2px; }
        .cp-table { min-width: 650px; }
        .cp-filters { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
        .cp-search { position: relative; flex: 1; min-width: 200px; max-width: 320px; }
        .cp-clear { background: none; border: none; color: var(--primary); font-size: 13px; font-weight: 600; cursor: pointer; padding: 8px 4px; white-space: nowrap; }
        .cp-clear:hover { text-decoration: underline; }

        .cp-cards { display: none; flex-direction: column; gap: 10px; }
        .cp-card-row { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; box-shadow: var(--shadow-sm); cursor: pointer; }
        .cp-card-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
        .cp-card-no { font-size: 15px; font-weight: 700; color: var(--primary); line-height: 1.3; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
        .cp-card-sup { font-size: 13px; color: var(--text); margin-top: 4px; }
        .cp-card-date { font-size: 12px; color: var(--text-muted); margin-top: 2px; }
        .cp-card-amount { font-size: 15px; font-weight: 800; white-space: nowrap; text-align: right; color: var(--text); }
        .cp-card-sub { font-size: 11px; font-weight: 600; text-align: right; margin-top: 2px; }
        .cp-card-actions { display: flex; justify-content: flex-end; gap: 4px; margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--border); }
        .cp-card-empty { text-align: center; color: var(--text-muted); padding: 32px 16px; background: var(--card); border: 1px solid var(--border); border-radius: 12px; }
        .cp-more { display: flex; justify-content: center; margin-top: 14px; }

        @media (max-width: 640px) {
          .page-wrap { padding: 12px !important; }
          .summary-grid { grid-template-columns: 1fr 1fr !important; }
          .summary-value { font-size: 18px; }
          .cp-search { max-width: 100%; min-width: 100%; }
          .cp-filters .cp-select, .cp-filters .cp-date { flex: 1; min-width: 120px; }
          .desktop-table { display: none; }
          .cp-cards { display: flex; }
        }
      `}</style>

      <div className="oa-list-header">
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>Cash Purchases</h1>
          <p style={{ fontSize: 13, color: "var(--text-muted)", margin: 0 }}>Record of direct cash purchases from suppliers</p>
        </div>
        {canEdit && (
          <button className="oa-btn oa-btn-primary" onClick={() => router.push("/dashboard/cash-purchases/new")}><Plus size={16} /> New Cash Purchase</button>
        )}
      </div>

      <div className="summary-grid">
        <div className="summary-item">
          <div className="summary-label">Purchases</div>
          <div className="summary-value">{totalCount}</div>
        </div>
        <div className="summary-item">
          <div className="summary-label">Net Purchases</div>
          <div className="summary-value" style={{ color: "#10B981", fontVariantNumeric: "tabular-nums" }}><CurrencyTag size={12} />{fmtMoney(netAmount)}</div>
          <div className="summary-sub">after discount</div>
        </div>
        <div className="summary-item">
          <div className="summary-label">Outstanding Payable</div>
          <div className="summary-value" style={{ color: totalDue > 0 ? "#F59E0B" : "var(--text)", fontVariantNumeric: "tabular-nums" }}><CurrencyTag size={12} />{fmtMoney(totalDue)}</div>
          <div className="summary-sub">part-paid purchases</div>
        </div>
        <div className="summary-item">
          <div className="summary-label">Today</div>
          <div className="summary-value" style={{ color: "#10B981", fontVariantNumeric: "tabular-nums" }}><CurrencyTag size={12} />{fmtMoney(todayStats.amount)}</div>
          <div className="summary-sub">{todayStats.count} {todayStats.count === 1 ? "purchase" : "purchases"}</div>
        </div>
      </div>

      <div className="cp-filters">
        <div className="cp-search">
          <Search size={16} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
          <input className="input" placeholder="Search purchase no, supplier, phone…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className="cp-select" value={datePreset} onChange={(e) => setDatePreset(e.target.value as DatePreset)} aria-label="Date range">
          <option value="all">All time</option>
          <option value="today">Today</option>
          <option value="this_month">This month</option>
          <option value="last_month">Last month</option>
          <option value="custom">Custom range</option>
        </select>
        {datePreset === "custom" && (
          <>
            <DateField compact className="cp-date" value={dateFrom} max={dateTo || undefined} onChange={(e) => setDateFrom(e.target.value)} aria-label="From date" />
            <DateField compact className="cp-date" value={dateTo} min={dateFrom || undefined} onChange={(e) => setDateTo(e.target.value)} aria-label="To date" />
          </>
        )}
        <select className="cp-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)} aria-label="Status">
          {chips.map(c => (
            <option key={c.key} value={c.key}>{c.key === "all" ? "All statuses" : c.label} ({counts[c.key]})</option>
          ))}
        </select>
        {(search || datePreset !== "all" || statusFilter !== "all") && (
          <button type="button" className="cp-clear" onClick={() => { setSearch(""); setStatusFilter("all"); setDatePreset("all"); setDateFrom(""); setDateTo("") }}>
            Clear filters
          </button>
        )}
      </div>

      {/* Table (desktop / tablet) */}
      <div className="card desktop-table">
        <div className="table-scroll">
          <table className="cp-table">
            <colgroup>
              <col style={{ width: 190 }} />
              <col style={{ width: 110 }} />
              <col />
              <col style={{ width: 140 }} />
              <col style={{ width: 160 }} />
            </colgroup>
            <thead>
              <tr>
                <SortTh field="purchase_no">Purchase No</SortTh>
                <SortTh field="date">Date</SortTh>
                <SortTh field="supplier" style={{ textAlign: "left" }}>Supplier</SortTh>
                <SortTh field="total" style={{ textAlign: "right" }}>Amount (<Cur />)</SortTh>
                <th style={{ ...thStyle, textAlign: "center" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                [1, 2, 3, 4, 5].map(i => <SkeletonRow key={i} />)
              ) : visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ ...tdStyle, textAlign: "center", color: "var(--text-muted)", padding: 40 }}>No cash purchases found.</td>
                </tr>
              ) : (
                visibleRows.map((p) => {
                  const sup = supplierMap[p.party_id]
                  const f = fig(p)
                  return (
                    <tr key={p.id} className="cp-row" onClick={() => router.push(`/dashboard/cash-purchases/${p.id}`)}>
                      <td style={tdStyle}>
                        <span style={{ fontWeight: 600, color: "var(--primary)", marginRight: 8 }}>{p.purchase_no}</span>
                        <StatusBadge k={f.key} />
                      </td>
                      <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>{showDate(p.date)}</td>
                      <td style={{ ...tdStyle, maxWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {sup?.name || WALK_IN}
                      </td>
                      <td style={{ ...tdStyle, textAlign: "right", fontWeight: 600, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                        {fmtMoney(f.net)}
                        {f.key === "partial" && <div style={{ fontSize: 11, fontWeight: 600, color: "#F59E0B" }}>Due {fmtMoney(f.due)}</div>}
                        {(p.discount_amount || 0) > 0 && f.key !== "partial" && (
                          <div style={{ fontSize: 11, fontWeight: 500, color: "var(--text-muted)" }}>Disc {fmtMoney(p.discount_amount || 0)}</div>
                        )}
                      </td>
                      <td style={{ ...tdStyle, textAlign: "center" }} onClick={(e) => e.stopPropagation()}>
                        {renderActions(p)}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile: card list, shown instead of the table below 640px */}
      <div className="cp-cards">
        {loading ? (
          [1, 2, 3, 4].map(i => (
            <div className="cp-card-row" key={i}>
              <div style={{ width: "55%", height: 14, background: "var(--bg-soft)", borderRadius: 4, animation: "shimmer 1.5s ease-in-out infinite", marginBottom: 8 }} />
              <div style={{ width: "35%", height: 12, background: "var(--bg-soft)", borderRadius: 4, animation: "shimmer 1.5s ease-in-out infinite" }} />
            </div>
          ))
        ) : visibleRows.length === 0 ? (
          <div className="cp-card-empty">No cash purchases found.</div>
        ) : (
          visibleRows.map((p) => {
            const sup = supplierMap[p.party_id]
            const f = fig(p)
            return (
              <div key={p.id} className="cp-card-row" onClick={() => router.push(`/dashboard/cash-purchases/${p.id}`)}>
                <div className="cp-card-top">
                  <div style={{ minWidth: 0 }}>
                    <div className="cp-card-no">{p.purchase_no} <StatusBadge k={f.key} /></div>
                    <div className="cp-card-sup">{sup?.name || WALK_IN}</div>
                    <div className="cp-card-date">{showDate(p.date)}</div>
                  </div>
                  <div>
                    <div className="cp-card-amount" style={{ fontVariantNumeric: "tabular-nums" }}><CurrencyTag />{fmtMoney(f.net)}</div>
                    {f.key === "partial" && <div className="cp-card-sub" style={{ color: "#F59E0B" }}>Due {fmtMoney(f.due)}</div>}
                    {(p.discount_amount || 0) > 0 && f.key !== "partial" && (
                      <div className="cp-card-sub" style={{ color: "var(--text-muted)", fontWeight: 500 }}>Disc {fmtMoney(p.discount_amount || 0)}</div>
                    )}
                  </div>
                </div>
                <div className="cp-card-actions" onClick={(e) => e.stopPropagation()}>
                  {renderActions(p)}
                </div>
              </div>
            )
          })
        )}
      </div>

      {!loading && remaining > 0 && (
        <div className="cp-more">
          <button className="oa-btn oa-btn-outline" onClick={() => setVisibleCount(c => c + PAGE_SIZE)}>
            Show more ({remaining} remaining)
          </button>
        </div>
      )}

      {returnPurchase && (
        <CashPurchaseReturnModal
          purchase={{ id: returnPurchase.id, purchase_no: returnPurchase.purchase_no, date: returnPurchase.date, company_id: returnPurchase.company_id, bank_account_id: returnPurchase.bank_account_id ?? null }}
          onClose={() => setReturnPurchase(null)}
          onDone={(result) => router.push(`/dashboard/cash-purchases/${result?.cash_purchase_id ?? returnPurchase.id}`)}
        />
      )}
    </div>
  )
}
