"use client"

import { showDate } from "@/lib/dates"
import { useState, useEffect, useRef, useMemo } from "react"
import { useCompanyTime } from "@/hooks/useCompanyTime"
import { netOffsets } from "@/lib/agingNet"
import { partyPick } from "@/lib/partyPick"
import { useAgingTagFilter, AgingTagFilters } from "@/components/AgingTagFilters"
import { usePersistedState } from "@/hooks/useReportFilters"
import BackButton from "@/components/BackButton"
import { createBrowserClient } from "@supabase/ssr"
import { Download, Search, X, Check, ChevronRight, AlertTriangle } from "lucide-react"
import { useRouter } from "next/navigation"
import { generateAgingPDF } from "@/lib/pdf/agingPDF"
import ExcelButton from "@/components/ExcelButton"
import { exportAgingExcel } from "@/lib/excelExport"
import { fetchCompanyContact } from "@/lib/pdf/reportCommon"
import { useCompany } from "@/contexts/CompanyContext"
import { fmtMoney } from "@/lib/money"
import DrillLink from "@/components/DrillLink"
import { agingDocHref } from "@/lib/drilldown"

// ── Types ──
interface InvoiceRow {
  invoiceId: number
  invoiceNo: string
  invoiceDate: string
  dueDate: string
  current: number
  days1to30: number
  days31to60: number
  days61to90: number
  over90: number
  total: number
  fcBal?: number
  ccy?: string | null
}

interface SupplierGroup {
  supplierId: number
  supplierName: string
  current: number
  days1to30: number
  days31to60: number
  days61to90: number
  over90: number
  total: number
  fcBal: number
  ccy: string | null
  invoices: InvoiceRow[]
}

interface APInvoice {
  invoice_id: number
  invoice_no: string
  date: string
  due_date: string
  total: number
  paid: number
  party_id: number
  supplier_name: string
  supplier_id: number
  currency_code?: string | null
  total_fc?: number | null
  paid_fc?: number | null
}

const fmt = (n: number) => (n ? fmtMoney(n) : "–")

// ── Components ──
function SummaryCard({
  label,
  value,
  warn,
  danger,
  emphasize,
}: {
  label: string
  value: string
  warn?: boolean
  danger?: boolean
  emphasize?: boolean
}) {
  return (
    <div
      style={{
        borderRadius: 10,
        padding: "12px 16px",
        background: danger
          ? "#FEF2F2"
          : warn
          ? "#FFFBEB"
          : emphasize
          ? "var(--card)"
          : "var(--card-hover)",
        border: emphasize ? "1px solid var(--border)" : "1px solid transparent",
        boxShadow: "var(--shadow-sm)",
      }}
    >
      <div
        style={{
          fontSize: 10,
          fontWeight: 700,
          textTransform: "uppercase",
          color: danger ? "var(--danger)" : warn ? "var(--warning)" : "var(--text-muted)",
          marginBottom: 2,
        }}
      >
        {label}
      </div>
      <div style={{ fontSize: 18, fontWeight: 700, color: "var(--text)" }}>{value}</div>
    </div>
  )
}

function Cell({ value, muted, danger }: { value: number; muted?: boolean; danger?: boolean }) {
  const color = !value
    ? "var(--text-muted)"
    : danger
    ? "#B91C1C"
    : muted
    ? "var(--text-soft)"
    : "var(--text)"
  return (
    <div style={{ textAlign: "right", color, fontWeight: danger ? 600 : undefined }}>
      {fmt(value)}
    </div>
  )
}

// ── Main Page ──
export default function APAgingPage() {
  const router = useRouter()
  const { companyId, companyName, companyTagline, logoUrl } = useCompany()
  const supabase = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)

  const [allGroups, setGroups] = useState<SupplierGroup[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState("")
  const [offsetNet, setOffsetNet] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [expanded, setExpanded] = useState<Set<number>>(new Set())

  // Local calendar date (toISOString gives the UTC date, which is "yesterday" in the early morning in Pakistan)
  const { today: companyToday } = useCompanyTime()
  const today = companyToday()
  const [asOfDate, setAsOfDate] = usePersistedState("asOfDate", today)
  // Age from: invoice date (default) or due date
  const [ageBasis, setAgeBasis] = usePersistedState<"invoice" | "due">("ageBasis", "invoice")
  const [suppliers, setSuppliers] = useState<any[]>([])
  const [selectedSupplierIds, setSelectedSupplierIds] = usePersistedState<number[]>("selectedSupplierIds", [])
  const [excludedSupplierIds, setExcludedSupplierIds] = usePersistedState<number[]>("excludedSupplierIds", [])
  const pick = partyPick(selectedSupplierIds, excludedSupplierIds, suppliers.map((p) => Number(p.id)))
  const [supplierSearch, setSupplierSearch] = useState("")
  const [showSupplierDropdown, setShowSupplierDropdown] = useState(false)
  const supplierDropdownRef = useRef<HTMLDivElement>(null)

  // Suppliers list
  useEffect(() => {
    if (!companyId) return
    supabase
      .from("suppliers")
      .select("id, name")
      .eq("company_id", companyId)
      .is("deleted_at", null)
      .order("name")
      .then(({ data }) => data && setSuppliers(data))
  }, [companyId])

  // Outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (supplierDropdownRef.current && !supplierDropdownRef.current.contains(e.target as Node)) {
        setShowSupplierDropdown(false)
      }
    }
    document.addEventListener("mousedown", handler)
    return () => document.removeEventListener("mousedown", handler)
  }, [])

  // Fetch & group data
  useEffect(() => {
    if (!companyId) {
      setLoading(false)
      return
    }
    setLoading(true)
    setLoadError("")
    setOffsetNet(false)

    let stale = false // a newer choice was made while this one was loading

    supabase
      // Multi-Currency: the _fc version adds foreign (USD...) columns; if it is not installed yet the PKR function is used
      .rpc("get_ap_aging_asof_fc", { p_company_id: companyId, p_as_of_date: asOfDate })
      .then(async (first: any) => {
        let invoices = first.data
        let error = first.error
        if (error) {
          const again: any = await supabase.rpc("get_ap_aging", { p_company_id: companyId, p_as_of_date: asOfDate })
          invoices = again.data
          error = again.error
        }
        if (stale) return
        if (error) {
          console.error("AP Aging RPC error:", error)
          setGroups([])
          setLoadError(/timeout/i.test(error.message || "") ? "The report took too long to load and was stopped. Please try again, or choose fewer customers." : (error.message || "The report could not be loaded."))
          setLoading(false)
          return
        }

        if (!invoices || invoices.length === 0) {
          setGroups([])
          setLoading(false)
          return
        }

        let filteredInvoices: APInvoice[] = invoices
        if (selectedSupplierIds.length > 0 || excludedSupplierIds.length > 0) {
          filteredInvoices = invoices.filter((inv: APInvoice) => pick.isOn(inv.supplier_id))
        }

        // Customer/Vendor Offset: apply to the oldest documents first, show only what is still open
        const netted = netOffsets(filteredInvoices, (r: APInvoice) => r.supplier_id)
        filteredInvoices = netted.rows
        setOffsetNet(netted.applied)

        const refDate = new Date(asOfDate)
        const bySupplier = new Map<number, SupplierGroup>()

        filteredInvoices.forEach((inv: APInvoice) => {
          const bal = (inv.total || 0) - (inv.paid || 0)
          if (bal === 0) return
          const fcCcy = inv.currency_code && inv.currency_code !== "PKR" ? inv.currency_code : null
          const fcBal = fcCcy ? Number(inv.total_fc || 0) - Number(inv.paid_fc || 0) : 0

          // Age from invoice date (default) or from due date, as chosen on the screen
          const basisDate = new Date(ageBasis === "invoice" ? (inv.date || inv.due_date) : inv.due_date)
          const days = Math.floor((refDate.getTime() - basisDate.getTime()) / 86400000)

          let current = 0,
            d1to30 = 0,
            d31to60 = 0,
            d61to90 = 0,
            over90 = 0
          if (days <= 0) current = bal
          else if (days <= 30) d1to30 = bal
          else if (days <= 60) d31to60 = bal
          else if (days <= 90) d61to90 = bal
          else over90 = bal

          const supId = inv.supplier_id || inv.party_id
          const supName = inv.supplier_name || "Unknown"

          if (!bySupplier.has(supId)) {
            bySupplier.set(supId, {
              supplierId: supId,
              supplierName: supName,
              current: 0,
              days1to30: 0,
              days31to60: 0,
              days61to90: 0,
              over90: 0,
              total: 0,
              fcBal: 0,
              ccy: null,
              invoices: [],
            })
          }

          const group = bySupplier.get(supId)!
          group.current += current
          group.days1to30 += d1to30
          group.days31to60 += d31to60
          group.days61to90 += d61to90
          group.over90 += over90
          group.total += bal
          group.fcBal += fcBal
          if (fcCcy) group.ccy = fcCcy
          group.invoices.push({
            invoiceId: inv.invoice_id,
            invoiceNo: inv.invoice_no,
            invoiceDate: inv.date,
            dueDate: inv.due_date,
            current,
            days1to30: d1to30,
            days31to60: d31to60,
            days61to90: d61to90,
            over90,
            total: bal,
            fcBal,
            ccy: fcCcy,
          })
        })

        const groupList = Array.from(bySupplier.values())
        groupList.sort((a, b) => a.supplierId - b.supplierId)

        setGroups(groupList)
        setLoading(false)
      })
    return () => { stale = true }
  }, [companyId, asOfDate, ageBasis, selectedSupplierIds, excludedSupplierIds, reloadKey])

  // Location / Activity filter (from the default saved on each record). Screen, totals, PDF and Excel all use this list.
  const tags = useAgingTagFilter("suppliers")
  const groups = useMemo(() => allGroups.filter((g) => tags.matches(g.supplierId)), [allGroups, tags.matches])

  // Totals
  const totals = useMemo(() => {
    return groups.reduce(
      (acc, g) => {
        acc.current += g.current
        acc.days1to30 += g.days1to30
        acc.days31to60 += g.days31to60
        acc.days61to90 += g.days61to90
        acc.over90 += g.over90
        acc.total += g.total
        return acc
      },
      { current: 0, days1to30: 0, days31to60: 0, days61to90: 0, over90: 0, total: 0 }
    )
  }, [groups])

  // Expand / collapse
  function toggleExpand(supplierId: number) {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(supplierId)) next.delete(supplierId)
      else next.add(supplierId)
      return next
    })
  }
  function expandAll() { setExpanded(new Set(groups.map((g) => g.supplierId))) }
  function collapseAll() { setExpanded(new Set()) }
  const allExpanded = groups.length > 0 && groups.every((g) => expanded.has(g.supplierId))

  // Supplier filter
  function toggleSupplierSelection(id: number) {
    const next = pick.toggle(id)
    setSelectedSupplierIds(next.selected)
    setExcludedSupplierIds(next.excluded)
  }
  function clearSupplierFilter() { setSelectedSupplierIds([]); setExcludedSupplierIds([]) } // = select all
  function deselectAllSuppliers() { setSelectedSupplierIds(pick.noneIds); setExcludedSupplierIds([]) }
  const filteredSupplierOptions = suppliers.filter((s) =>
    s.name.toLowerCase().includes(supplierSearch.toLowerCase())
  )

  // PDF export (shared aging generator - same layout as General Ledger)
  // EXCEL-EXPORT: sheet 1 one row per party, sheet 2 every open document (same figures as the screen and PDF)
  const exportExcel = () => {
    if (groups.length === 0) return alert("No data to export")
    const filterLabel = pick.label("Supplier", "Suppliers", (id) => suppliers.find((x: any) => Number(x.id) === id)?.name)
      + " | Age from: " + (ageBasis === "invoice" ? "Invoice date" : "Due date") + tags.label
    exportAgingExcel({
      kind: "AP", asOfDate, filterLabel,
      groups: groups.map((g) => ({
        open: expanded.has(g.supplierId), // FOLD-EXPORT
        name: g.supplierName,
        current: g.current, days1to30: g.days1to30, days31to60: g.days31to60,
        days61to90: g.days61to90, over90: g.over90, total: g.total,
        fcLabel: g.ccy ? g.ccy + " " + fmtMoney(g.fcBal || 0) : undefined,
        rows: g.invoices.map((inv) => ({
          docNo: inv.invoiceNo, docDate: inv.invoiceDate,
          current: inv.current, days1to30: inv.days1to30, days31to60: inv.days31to60,
          days61to90: inv.days61to90, over90: inv.over90, total: inv.total,
          fcLabel: inv.ccy ? inv.ccy + " " + fmtMoney(inv.fcBal || 0) : undefined,
        })),
      })),
    })
  }

  const exportPDF = async () => {
    if (groups.length === 0) return alert("No data to export")
    const contact = await fetchCompanyContact(supabase, companyId)
    const filterLabel = pick.label("Supplier", "Suppliers", (id) => suppliers.find((x: any) => Number(x.id) === id)?.name)
    const doc = await generateAgingPDF({
      kind: "AP",
      companyName: companyName || "OneAccounts",
      companyTagline: companyTagline || "",
      logoUrl: logoUrl || null,
      ...contact,
      asOfDate,
      filterLabel: filterLabel + " | Age from: " + (ageBasis === "invoice" ? "Invoice date" : "Due date") + tags.label,
      groups: groups.map((g) => ({
        name: g.supplierName,
        current: g.current, days1to30: g.days1to30, days31to60: g.days31to60,
        days61to90: g.days61to90, over90: g.over90, total: g.total,
        fcLabel: g.ccy ? g.ccy + " " + fmtMoney(g.fcBal || 0) : undefined,
        rows: g.invoices.map((inv) => ({
          docNo: inv.invoiceNo, docDate: inv.invoiceDate,
          current: inv.current, days1to30: inv.days1to30, days31to60: inv.days31to60,
          days61to90: inv.days61to90, over90: inv.over90, total: inv.total,
          fcLabel: inv.ccy ? inv.ccy + " " + fmtMoney(inv.fcBal || 0) : undefined,
        })),
      })),
      totals,
    })
    doc.save("ap-aging-report.pdf")
  }

  // ── Render ──
  return (
    <div style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .ap-btn {
          display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px;
          border-radius: 8px; font-size: 12px; font-weight: 600; cursor: pointer;
          border: 1.5px solid var(--border); background: transparent; color: var(--text-muted);
          font-family: inherit; transition: background 0.15s;
        }
        .ap-btn:hover { background: var(--card-hover); }
        .ap-input, .ap-select {
          height: 38px; border: 1.5px solid var(--border); border-radius: 8px; padding: 0 12px;
          font-size: 13px; background: var(--card); color: var(--text); font-family: inherit; outline: none;
        }
        .ap-card {
          background: var(--card); border: 1px solid var(--border); border-radius: 12px; overflow: hidden;
          box-shadow: var(--shadow-sm);
        }
        .ap-header-row {
          display: grid; grid-template-columns: 2fr 1fr 1fr 1fr 1fr 1fr 1fr;
          align-items: center; padding: 10px 16px; background: var(--card-hover);
          border-bottom: 2px solid var(--border); font-size: 10px; font-weight: 700;
          text-transform: uppercase; color: var(--text-muted); letter-spacing: 0.05em;
        }
        .ap-group-row {
          display: grid; grid-template-columns: 2fr 1fr 1fr 1fr 1fr 1fr 1fr;
          align-items: center; padding: 10px 16px; border-bottom: 1px solid var(--border);
          cursor: pointer; transition: background 0.15s; font-size: 13px; color: var(--text);
        }
        .ap-group-row:hover { background: var(--card-hover); }
        .ap-invoice-row {
          display: grid; grid-template-columns: 2fr 1fr 1fr 1fr 1fr 1fr 1fr;
          align-items: center; padding: 8px 16px 8px 40px; border-bottom: 1px solid var(--border);
          font-size: 12px; color: var(--text-soft); background: var(--bg-soft);
        }
        .ap-subtotal-row {
          display: grid; grid-template-columns: 2fr 1fr 1fr 1fr 1fr 1fr 1fr;
          align-items: center; padding: 10px 16px; border-top: 2px solid var(--border);
          font-weight: 700; font-size: 13px; background: var(--card-hover);
        }
        .ap-grand-row {
          display: grid; grid-template-columns: 2fr 1fr 1fr 1fr 1fr 1fr 1fr;
          align-items: center; padding: 12px 16px; background: var(--primary);
          color: var(--primary-text); font-weight: 800; border-top: 2px solid var(--border);
          font-size: 14px;
        }
        .summary-grid {
          display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
          gap: 10px; margin-bottom: 20px;
        }
        .summary-card {
          background: var(--card); border: 1px solid var(--border); border-radius: 10px;
          padding: 12px 14px; text-align: center; box-shadow: var(--shadow-sm);
        }
        .summary-label {
          font-size: 10px; font-weight: 700; text-transform: uppercase; color: var(--text-muted);
          margin-bottom: 2px;
        }
        .summary-value { font-size: 18px; font-weight: 800; color: var(--text); }

        @media (max-width: 768px) {
          .ap-header-row, .ap-group-row, .ap-invoice-row, .ap-subtotal-row, .ap-grand-row {
            grid-template-columns: 1.5fr 1fr 1fr 1fr 1fr 1fr 1fr;
            font-size: 10px;
          }
          .ap-invoice-row { padding-left: 24px; }
          .summary-grid { grid-template-columns: repeat(2, 1fr); }
        }
      `}</style>

      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20, flexWrap: "wrap" }}>
        <BackButton fallbackHref="/dashboard/reports" className="ap-btn" />
        <div style={{ flex: 1 }}>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>📅 AP Aging Report</h1>
          <p style={{ fontSize: 13, color: "var(--text-muted)", margin: 0 }}>Accounts Payable aging analysis as of {showDate(asOfDate)} &middot; age from {ageBasis === "invoice" ? "invoice date" : "due date"}</p>
        </div>
        <button className="oa-btn oa-btn-outline" onClick={exportPDF}><Download size={14} /> PDF</button>
        <ExcelButton onExport={exportExcel} disabled={groups.length === 0} />
      </div>

      {/* Filters */}
      <div style={{ display: "flex", gap: 12, marginBottom: 16, flexWrap: "wrap", alignItems: "center" }}>
        <label style={{ fontSize: 13, color: "var(--text-muted)" }}>As of:</label>
        <input type="date" className="ap-input" value={asOfDate} onChange={e => setAsOfDate(e.target.value)} />
        <label style={{ fontSize: 13, color: "var(--text-muted)" }}>Age from:</label>
        <select className="ap-input" value={ageBasis} onChange={e => setAgeBasis(e.target.value as "invoice" | "due")}>
          <option value="invoice">Invoice date</option>
          <option value="due">Due date</option>
        </select>
        <AgingTagFilters tags={tags} className="ap-input" />

        <div style={{ position: "relative" }} ref={supplierDropdownRef}>
          <button
            className="ap-btn"
            onClick={() => setShowSupplierDropdown(!showSupplierDropdown)}
            style={{ minWidth: 280 }}
          >
            <span>{pick.button("Suppliers")}</span>
            <X size={14} color="var(--text-muted)" onClick={(e) => { e.stopPropagation(); clearSupplierFilter(); }} />
          </button>
          {showSupplierDropdown && (
            <div style={{
              position: "absolute", top: "100%", left: 0, right: 0, zIndex: 100,
              background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8,
              maxHeight: 220, overflowY: "auto", boxShadow: "0 4px 12px rgba(0,0,0,0.15)",
            }}>
              <div style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", gap: 8 }}>
                <Search size={14} color="var(--text-muted)" style={{ flexShrink: 0 }} />
                <input
                  style={{ flex: 1, height: 32, border: "1px solid var(--border)", borderRadius: 6, padding: "0 8px", fontSize: 13, background: "var(--bg)", color: "var(--text)" }}
                  placeholder="Search suppliers…"
                  value={supplierSearch}
                  onChange={e => setSupplierSearch(e.target.value)}
                  autoFocus
                />
                {supplierSearch && (
                  <button
                    onClick={() => setSupplierSearch("")}
                    style={{
                      background: "none", border: "none", cursor: "pointer",
                      color: "var(--text-muted)", display: "flex", alignItems: "center",
                      justifyContent: "center", flexShrink: 0, padding: 2,
                    }}
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
              <div style={{ display: "flex", gap: 8, padding: "8px 12px", borderBottom: "1px solid var(--border)" }}>
                <button type="button" className="ap-btn" style={{ flex: 1, justifyContent: "center", padding: "8px 6px" }} onClick={clearSupplierFilter}>
                  <Check size={14} /> Select all
                </button>
                <button type="button" className="ap-btn" style={{ flex: 1, justifyContent: "center", padding: "8px 6px" }} onClick={deselectAllSuppliers}>
                  <X size={14} /> Deselect all
                </button>
              </div>
              {filteredSupplierOptions.map(s => (
                <button
                  key={s.id}
                  onClick={() => toggleSupplierSelection(s.id)}
                  style={{ display: "flex", width: "100%", alignItems: "center", justifyContent: "space-between", padding: "8px 12px", cursor: "pointer", border: "none", background: "transparent", color: "var(--text)", fontSize: 13 }}
                >
                  <span>{s.name}</span>
                  {pick.isOn(s.id) && <Check size={14} color="var(--primary)" />}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Summary cards */}
      <div className="summary-grid">
        <div className="summary-card">
          <div className="summary-label">Current</div>
          <div className="summary-value" style={{ color: "var(--success)" }}>{fmt(totals.current)}</div>
        </div>
        <div className="summary-card">
          <div className="summary-label">1-30 days</div>
          <div className="summary-value" style={{ color: "var(--warning)" }}>{fmt(totals.days1to30)}</div>
        </div>
        <div className="summary-card">
          <div className="summary-label">31-60 days</div>
          <div className="summary-value" style={{ color: "#F97316" }}>{fmt(totals.days31to60)}</div>
        </div>
        <div className="summary-card">
          <div className="summary-label">61-90 days</div>
          <div className="summary-value" style={{ color: "var(--danger)" }}>{fmt(totals.days61to90)}</div>
        </div>
        <div className="summary-card">
          <div className="summary-label">&gt;90 days</div>
          <div className="summary-value" style={{ color: "var(--danger)" }}>{fmt(totals.over90)}</div>
        </div>
        <div className="summary-card" style={{ border: "2px solid var(--border-strong)", background: "var(--card)" }}>
          <div className="summary-label">Grand Total</div>
          <div className="summary-value" style={{ color: "#1E3A8A" }}>{fmt(totals.total)}</div>
        </div>
      </div>

      {/* Table */}
      <div className="ap-card">
        <div className="ap-header-row">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span>Supplier</span>
            <button
              onClick={allExpanded ? collapseAll : expandAll}
              disabled={groups.length === 0}
              style={{
                padding: "2px 8px", borderRadius: 4, border: "1px solid var(--border)",
                background: "var(--card)", color: "var(--text-muted)", cursor: "pointer",
                fontSize: 11, fontWeight: 600,
              }}
            >
              {allExpanded ? "Collapse all" : "Expand all"}
            </button>
          </div>
          <div style={{ textAlign: "right" }}>Current</div>
          <div style={{ textAlign: "right" }}>1-30</div>
          <div style={{ textAlign: "right" }}>31-60</div>
          <div style={{ textAlign: "right" }}>61-90</div>
          <div style={{ textAlign: "right" }}>&gt;90</div>
          <div style={{ textAlign: "right" }}>Total due</div>
        </div>

        {(loading || tags.pending) && <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading…</div>}
        {!loading && offsetNet && groups.length > 0 && (
          <div style={{ margin: "0 0 10px", padding: "8px 12px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--card-alt)", color: "var(--text-muted)", fontSize: 12 }}>
            Customer/Vendor offsets are applied to the oldest documents first, so only what is still open is shown.
          </div>
        )}
        {!loading && groups.length === 0 && loadError && (
          <div role="alert" style={{ margin: 16, padding: "14px 16px", borderRadius: 10, border: "1px solid var(--danger)", background: "var(--danger-bg)", color: "var(--text)", display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
            <span style={{ fontSize: 13, lineHeight: 1.5 }}><b>This report could not be loaded.</b> {loadError}</span>
            <button className="ap-btn" onClick={() => setReloadKey(k => k + 1)}>Retry</button>
          </div>
        )}
        {!loading && tags.error && <div role="alert" style={{ padding: 16, color: "var(--danger)", fontSize: 13 }}>The Location / Activity filter could not be applied: {tags.error}</div>}
        {!loading && !tags.pending && !tags.error && groups.length === 0 && !loadError && <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>{pick.none ? "No supplier selected." : "No outstanding payables found."}</div>}

        {!loading && groups.map(g => {
          const isOpen = expanded.has(g.supplierId)
          const isRisky = g.over90 > 0 || g.days61to90 > 0
          return (
            <div key={g.supplierId}>
              <div className="ap-group-row" onClick={() => toggleExpand(g.supplierId)}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600, color: "var(--primary)" }}>
                  <ChevronRight size={16} style={{ transform: isOpen ? "rotate(90deg)" : "rotate(0deg)", transition: "transform 0.2s" }} />
                  <DrillLink href={`/dashboard/reports/vendor-ledger?supplierId=${g.supplierId}`} title="Open vendor ledger">{g.supplierName}</DrillLink>
                  {isRisky && (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "1px 8px", borderRadius: 20, background: "var(--danger-bg)", color: "var(--danger)", fontSize: 11, fontWeight: 600 }}>
                      <AlertTriangle size={12} /> At risk
                    </span>
                  )}
                  <span style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 400 }}>
                    ({g.invoices.length} {g.invoices.length === 1 ? "invoice" : "invoices"})
                  </span>
                </div>
                <Cell value={isOpen ? 0 : g.current} />
                <Cell value={isOpen ? 0 : g.days1to30} />
                <Cell value={isOpen ? 0 : g.days31to60} />
                <Cell value={isOpen ? 0 : g.days61to90} danger />
                <Cell value={isOpen ? 0 : g.over90} danger />
                <div style={{ textAlign: "right", fontWeight: 700, color: "var(--text)" }}>{isOpen ? "–" : <>{fmt(g.total)}{g.ccy && <div style={{ fontSize: 11, fontWeight: 500, color: "var(--text-muted)" }}>{g.ccy} {fmtMoney(g.fcBal || 0)}</div>}</>}</div>
              </div>

              {isOpen && (
                <div>
                  {g.invoices.map(inv => (
                    <div key={String(inv.invoiceId) + "-" + inv.invoiceNo} className="ap-invoice-row">
                      <div><DrillLink href={agingDocHref("ap", inv.invoiceId)} title="Open document">{inv.invoiceNo}</DrillLink> <span style={{ color: "var(--text-muted)", fontSize: 11 }}>· {inv.invoiceDate}</span></div>
                      <Cell value={inv.current} muted />
                      <Cell value={inv.days1to30} muted />
                      <Cell value={inv.days31to60} muted />
                      <Cell value={inv.days61to90} muted danger />
                      <Cell value={inv.over90} muted danger />
                      <div style={{ textAlign: "right" }}><>{fmt(inv.total)}{inv.ccy && <div style={{ fontSize: 11, fontWeight: 500, color: "var(--text-muted)" }}>{inv.ccy} {fmtMoney(inv.fcBal || 0)}</div>}</></div>
                    </div>
                  ))}
                  <div className="ap-subtotal-row">
                    <div>Total {g.supplierName}</div>
                    <Cell value={g.current} />
                    <Cell value={g.days1to30} />
                    <Cell value={g.days31to60} />
                    <Cell value={g.days61to90} danger />
                    <Cell value={g.over90} danger />
                    <div style={{ textAlign: "right" }}><>{fmt(g.total)}{g.ccy && <div style={{ fontSize: 11, fontWeight: 500, color: "var(--text-muted)" }}>{g.ccy} {fmtMoney(g.fcBal || 0)}</div>}</></div>
                  </div>
                </div>
              )}
            </div>
          )
        })}

        {!loading && groups.length > 0 && (
          <div className="ap-grand-row">
            <div>Grand Total</div>
            <div style={{ textAlign: "right" }}>{fmt(totals.current)}</div>
            <div style={{ textAlign: "right" }}>{fmt(totals.days1to30)}</div>
            <div style={{ textAlign: "right" }}>{fmt(totals.days31to60)}</div>
            <div style={{ textAlign: "right" }}>{fmt(totals.days61to90)}</div>
            <div style={{ textAlign: "right" }}>{fmt(totals.over90)}</div>
            <div style={{ textAlign: "right" }}>{fmt(totals.total)}</div>
          </div>
        )}
      </div>
    </div>
  )
}