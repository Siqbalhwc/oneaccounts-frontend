"use client"

import { useDocLabels } from "@/hooks/useDocLabels"
import { useState, useEffect, useRef } from "react"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
import Cur from "@/components/Cur"
import { ilikeOrFilters } from "@/lib/searchMatch"
import { usePersistedState } from "@/hooks/useReportFilters"
import { createBrowserClient } from "@supabase/ssr"
import { useRouter } from "next/navigation"
import { useRole } from "@/contexts/RoleContext"
import { usePlan } from "@/contexts/PlanContext"
import { Plus, Search, Edit, Trash2, Eye, RotateCcw, ArrowUpDown, ArrowUp, ArrowDown, FileText, Download, Upload } from "lucide-react"
import CustomerVendorLink from "@/components/CustomerVendorLink"
import ActionSlots from "@/components/ActionSlots"
import ColumnPicker from "@/components/ColumnPicker"
import { useColumnPicker } from "@/lib/useColumnPicker"
import ExcelButton from "@/components/ExcelButton"
import { downloadExcel, pickedCols, xToday } from "@/lib/excelExport"

// COLUMN-PICKER: columns a user can show or hide. The first five are the original columns (all ON by default).
const SUP_COLS_BASE = [ // STAGE-B
  { key: "code", label: "Code", defaultOn: true },
  { key: "name", label: "Name", defaultOn: true },
  { key: "phone", label: "Phone", defaultOn: true },
  { key: "opening_balance", label: "Opening balance", defaultOn: true },
  { key: "balance", label: "Balance", defaultOn: true },
  { key: "email", label: "Email", defaultOn: false },
  { key: "address", label: "Address", defaultOn: false },
  { key: "payment_terms", label: "Payment terms", defaultOn: false },
  { key: "ntn", label: "NTN", defaultOn: false },
  { key: "strn", label: "STRN", defaultOn: false },
  { key: "currency", label: "Currency", defaultOn: false },
  { key: "fc_balance", label: "Balance (currency)", defaultOn: false },
  { key: "status", label: "Status", defaultOn: false },
]
const SUP_MONEY = ["opening_balance", "balance", "fc_balance"]

interface Supplier {
  id: number
  code: string
  name: string
  phone: string
  email: string
  address: string
  opening_balance: number
  balance: number
  payment_terms?: string | null
  archived_at?: string | null
}

type SortField = "code" | "name" | "phone" | "balance"
const fmtFc = (n: number) => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
type SortDir = "asc" | "desc"

function SkeletonRow() {
  return (
    <tr>
      {[60, 70, 50, 50, 60, 80].map((w, i) => (
        <td key={i} style={{ padding: "12px 16px" }}>
          <div style={{
            width: `${w}%`,
            height: 12,
            background: "var(--bg-soft)",
            borderRadius: 4,
            animation: "shimmer 1.5s ease-in-out infinite"
          }} />
        </td>
      ))}
    </tr>
  )
}

export default function SuppliersPage() {
  const dl = useDocLabels()
  const SUP_COLS = SUP_COLS_BASE
    .filter(c => !(c.key === "ntn" && !dl.reg1) && !(c.key === "strn" && !dl.reg2))
    .map(c => (c.key === "ntn" ? { ...c, label: dl.reg1 } : c.key === "strn" ? { ...c, label: dl.reg2 } : c))
  const { currency: baseCur } = useBaseCurrency()
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  const router = useRouter()
  const { role, loading: roleLoading } = useRole()
  const { hasFeature } = usePlan()
  const showImportExport = hasFeature("csv_import_export")
  const fileInputRef = useRef<HTMLInputElement>(null)

  const canEdit = role === "admin" || role === "accountant"
  const canView = role === "admin" || role === "accountant"

  const [companyId, setCompanyId] = useState<string>("")
  const [loading, setLoading] = useState(true)
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [search, setSearch] = usePersistedState("search", "")
  const [page, setPage] = usePersistedState("page", 1)
  const [total, setTotal] = useState(0)
  const pageSize = 25

  const [sortField, setSortField] = usePersistedState<SortField>("sortField", "name")
  const [sortDir, setSortDir] = usePersistedState<SortDir>("sortDir", "asc")

  const [importMessage, setImportMessage] = useState("")
  const [importing, setImporting] = useState(false)
  const [customersForLink, setCustomersForLink] = useState<any[]>([])
  // Multi-Currency: payable to each foreign supplier in its own currency (empty when none)
  const [fcBal, setFcBal] = useState<Record<number, { ccy: string; bal: number }>>({})
  const [showArchived, setShowArchived] = usePersistedState("showArchived", false)
  const [balanceFilter, setBalanceFilter] = usePersistedState<"all" | "owe" | "zero" | "advance">("balanceFilter", "all")
  const [totalPayables, setTotalPayables] = useState(0)
  const [confirmTarget, setConfirmTarget] = useState<any>(null)
  const [checkingUsage, setCheckingUsage] = useState<number | null>(null)

  const refreshLinkData = () => {
    fetchSuppliers()
    if (!companyId) return
    supabase
      .from("customers")
      .select("id, name, phone, balance, linked_supplier_id")
      .eq("company_id", companyId)
      .is("deleted_at", null)
      .then(({ data }) => setCustomersForLink(data || []))
  }

  useEffect(() => {
    if (!companyId) return
    supabase
      .from("customers")
      .select("id, name, phone, balance, linked_supplier_id")
      .eq("company_id", companyId)
      .is("deleted_at", null)
      .then(({ data }) => setCustomersForLink(data || []))
  }, [companyId])

  useEffect(() => {
    if (!companyId) return
    supabase.rpc("mc_party_balances_fc", { p_company_id: companyId, p_kind: "supplier" }).then(({ data, error }: any) => {
      const m: Record<number, { ccy: string; bal: number }> = {}
      if (!error) (data || []).forEach((r: any) => { m[r.party_id] = { ccy: r.currency_code, bal: Number(r.balance_fc) || 0 } })
      setFcBal(m)
    })
  }, [companyId, suppliers])

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) setCompanyId(cid)
    })
  }, [])

  // Balance filter (positive = we owe the supplier, negative = advance paid to the supplier). Applied on the server.
  const applyBalanceFilter = (q: any) => {
    if (balanceFilter === "owe") return q.gt("balance", 0.004)
    if (balanceFilter === "advance") return q.lt("balance", -0.004)
    if (balanceFilter === "zero") return q.or("balance.is.null,and(balance.gte.-0.004,balance.lte.0.004)")
    return q
  }

  const fetchSuppliers = () => {
    if (!companyId) return
    setLoading(true)
    const start = (page - 1) * pageSize
    const end = start + pageSize - 1

    // One set of filters for the list AND the total, so "Total Payables" covers every matching supplier, not just this page
    const applyFilters = (q: any) => {
      q = q.eq("company_id", companyId).is("deleted_at", null)
      if (!showArchived) q = q.is("archived_at", null)
      if (search.trim()) {
        for (const f of ilikeOrFilters(search, ["name", "code", "phone"])) q = q.or(f)
      }
      return applyBalanceFilter(q)
    }

    applyFilters(supabase.from("suppliers").select("*", { count: "exact" }))
      .order(sortField, { ascending: sortDir === "asc" })
      .range(start, end)
      .then(({ data, count }: any) => {
        setSuppliers(data || [])
        setTotal(count || 0)
        setLoading(false)
      })

    applyFilters(supabase.from("suppliers").select("balance"))
      .then(({ data }: any) => {
        setTotalPayables((data || []).reduce((s: number, r: any) => s + (Number(r.balance) || 0), 0))
      })
  }

  useEffect(() => { fetchSuppliers() }, [companyId, search, page, sortField, sortDir, showArchived, balanceFilter])

  // COLUMN-PICKER + EXCEL-EXPORT
  const colPick = useColumnPicker("suppliers", SUP_COLS, companyId)
  const isOn = colPick.isOn
  const extraOn = SUP_COLS.slice(5).filter(c => isOn(c.key))
  const colCount = SUP_COLS.slice(0, 5).filter(c => isOn(c.key)).length + extraOn.length + 1
  const supValue = (s: any, key: string): string | number => {
    switch (key) {
      case "opening_balance": return Number(s.opening_balance) || 0
      case "balance": return Number(s.balance) || 0
      case "currency": return s.currency_code || "PKR"
      case "fc_balance": return fcBal[s.id] ? fcBal[s.id].bal : ""
      case "status": return s.archived_at ? "Archived" : "Active"
      default: return s[key] ?? ""
    }
  }
  const supShow = (s: any, key: string): string => { const v = supValue(s, key); return typeof v === "number" ? fmtFc(v) : String(v) }
  // every supplier matching search / balance filter / archived (all pages), same filters as the list
  const exportExcel = async (progress: (t: string) => void) => {
    const rows: any[] = []
    for (let i = 0; i < 500; i++) {
      let q: any = supabase.from("suppliers").select("*").eq("company_id", companyId).is("deleted_at", null)
      if (!showArchived) q = q.is("archived_at", null)
      if (search.trim()) { for (const f of ilikeOrFilters(search, ["name", "code", "phone"])) q = q.or(f) }
      q = applyBalanceFilter(q)
      const { data, error } = await q.order(sortField, { ascending: sortDir === "asc" }).order("id").range(rows.length, rows.length + 499)
      if (error) throw new Error("Could not load suppliers")
      rows.push(...(data || []))
      progress(`Exporting ${rows.length}...`)
      if (!data || data.length < 500) break
    }
    if (rows.length === 0) { alert("No suppliers to export"); return }
    const kinds: Record<string, any> = {}
    SUP_MONEY.forEach(k => { kinds[k] = "money" })
    const parts: string[] = []
    if (balanceFilter !== "all") parts.push("Balance: " + ({ owe: "I owe", zero: "Zero balance", advance: "Advance paid" } as any)[balanceFilter])
    if (search.trim()) parts.push("Search: " + search.trim())
    if (showArchived) parts.push("Including archived")
    downloadExcel({
      fileBase: "Suppliers_" + xToday(), title: "Suppliers", subtitle: parts.join("   |   ") || "All suppliers",
      sheets: [{ name: "Suppliers", rows, value: supValue,
        cols: pickedCols(SUP_COLS, isOn, kinds, ["opening_balance", "balance"], { balance: `Balance (${baseCur})`, opening_balance: `Opening balance (${baseCur})` }) }],
    })
  }

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir(prev => prev === "asc" ? "desc" : "asc")
    } else {
      setSortField(field)
      setSortDir("asc")
    }
  }

  const getSortIcon = (field: SortField) => {
    if (sortField !== field) return <ArrowUpDown size={12} style={{ opacity: 0.5 }} />
    return sortDir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />
  }

  const openNew = () => router.push("/dashboard/suppliers/new")
  const openEdit = (s: Supplier) => router.push(`/dashboard/suppliers/new?id=${s.id}`)

  const handleArchiveOrDelete = async (s: Supplier) => {
    setCheckingUsage(s.id)
    const hasBalance = Math.abs(s.balance || 0) > 0 || Math.abs(s.opening_balance || 0) > 0
    let hasHistory = hasBalance
    if (!hasHistory) {
      const [{ count: billCount }, { count: payCount }] = await Promise.all([
        supabase.from("bills").select("id", { count: "exact", head: true }).eq("supplier_id", s.id).eq("company_id", companyId),
        supabase.from("payments").select("id", { count: "exact", head: true }).eq("party_id", s.id).eq("company_id", companyId),
      ])
      hasHistory = (billCount || 0) > 0 || (payCount || 0) > 0
    }
    setCheckingUsage(null)
    setConfirmTarget({ ...s, _willArchive: hasHistory })
  }

  const confirmArchiveOrDelete = async () => {
    if (!confirmTarget) return
    const s = confirmTarget

    if (s._willArchive) {
      await supabase.from("suppliers").update({ archived_at: new Date().toISOString() }).eq("id", s.id).eq("company_id", companyId)
    } else {
      await supabase.from("suppliers").update({ deleted_at: new Date().toISOString() }).eq("id", s.id).eq("company_id", companyId)
    }
    setConfirmTarget(null)
    fetchSuppliers()
  }

  const restoreSupplier = async (s: Supplier) => {
    await supabase.from("suppliers").update({ archived_at: null }).eq("id", s.id).eq("company_id", companyId)
    fetchSuppliers()
  }

  const handleExport = () => {
    if (suppliers.length === 0) { alert("No data to export"); return }
    const headers = ["code", "name", "phone", "email", "address", "opening_balance", "balance", "payment_terms"]
    const csvRows = [headers.join(",")]
    suppliers.forEach((s: any) => {
      csvRows.push(headers.map(h => (s[h] ?? "").toString().replace(/,/g, " ")).join(","))
    })
    const blob = new Blob([csvRows.join("\n")], { type: "text/csv" })
    const url = window.URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = "suppliers.csv"
    a.click()
    window.URL.revokeObjectURL(url)
  }

  const downloadTemplate = () => {
    const headers = ["code", "name", "phone", "email", "address", "opening_balance", "balance", "payment_terms"]
    const sample = ["SUP-001", "Acme Corp", "+923001234567", "acme@example.com", "123 Street", "0", "0", "Net 15"]
    const csvRows = [headers.join(","), sample.join(",")]
    const blob = new Blob([csvRows.join("\n")], { type: "text/csv" })
    const url = window.URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = "supplier_template.csv"
    a.click()
    window.URL.revokeObjectURL(url)
  }

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    setImporting(true)
    setImportMessage("")

    const formData = new FormData()
    formData.append("file", file)
    formData.append("table", "suppliers")
    formData.append("company_id", companyId)

    try {
      const res = await fetch("/api/import", { method: "POST", body: formData })
      const result = await res.json()
      if (result.success) {
        setImportMessage(`Imported ${result.count} suppliers successfully`)
        fetchSuppliers()
      } else {
        setImportMessage(`Error: ${result.error}`)
      }
    } catch (err: any) {
      setImportMessage(`Network error: ${err.message}`)
    } finally {
      setImporting(false)
      if (fileInputRef.current) fileInputRef.current.value = ""
    }
  }

  const thStyle: React.CSSProperties = {
    padding: "12px 16px",
    background: "var(--card-hover)",
    borderBottom: "1px solid var(--border)",
    fontSize: 12,
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    color: "var(--text-muted)",
    whiteSpace: "nowrap",
    userSelect: "none",
  }
  const tdStyle: React.CSSProperties = {
    padding: "12px 16px",
    borderBottom: "1px solid var(--border)",
    fontSize: 13,
    verticalAlign: "middle",
  }

  const SortTh = ({ field, children, style }: { field: SortField; children: React.ReactNode; style?: React.CSSProperties }) => (
    <th style={{ ...thStyle, ...style }}>
      <button
        onClick={() => handleSort(field)}
        style={{
          background: "none", border: "none", cursor: "pointer",
          font: "inherit", fontSize: 12, fontWeight: 700,
          textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--text-muted)",
          display: "inline-flex", alignItems: "center", gap: 4, padding: 0,
          whiteSpace: "nowrap",
        }}
      >
        {children} {getSortIcon(field)}
      </button>
    </th>
  )

  // Shared "more actions" list (Link / Restore / Archive-Delete) used by both
  // the desktop table row and the mobile card, so the two stay in sync.
  const rowOverflowActions = (s: Supplier) => {
    const isArchived = !!s.archived_at
    return [
      {
        key: "link",
        label: "Link",
        icon: <></>,
        hidden: !(canEdit && companyId),
        render: () => (
          <CustomerVendorLink
            partyType="supplier"
            party={s}
            companyId={companyId!}
            counterparts={customersForLink}
            onUpdated={refreshLinkData}
            asMenuItem
          />
        ),
      },
      {
        key: "restore",
        label: "Restore",
        icon: <RotateCcw size={14} />,
        color: "#10B981",
        hidden: !(canEdit && isArchived),
        onClick: () => restoreSupplier(s),
      },
      {
        key: "archive",
        label: checkingUsage === s.id ? "Checking..." : "Archive / Delete",
        icon: <Trash2 size={14} />,
        color: "#EF4444",
        hidden: !(canEdit && !isArchived),
        onClick: () => { if (checkingUsage === null) handleArchiveOrDelete(s) },
      },
    ]
  }

  if (roleLoading || !role) {
    return <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading...</div>
  }
  if (!canView) {
    return (
      <div style={{ padding: 40, textAlign: "center", color: "var(--text)" }}>
        <h2>Access Denied</h2>
        <p style={{ color: "var(--text-muted)" }}>You do not have permission to view this page.</p>
      </div>
    )
  }
  if (!companyId) return <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading company data...</div>

  return (
    <div className="page-wrap" style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        @keyframes shimmer {
          0%   { opacity: 0.4; }
          50%  { opacity: 0.8; }
          100% { opacity: 0.4; }
        }
        .sup-table { width: 100%; border-collapse: collapse; }
        .sup-table tbody tr:last-child td { border-bottom: none; }
        .sup-table tbody tr:hover td { background: var(--card-hover); }
        .btn-icon {
          background: transparent; border: 1.5px solid var(--border);
          color: var(--text-muted); padding: 5px; border-radius: 6px;
          cursor: pointer; display: inline-flex; align-items: center;
          justify-content: center; flex-shrink: 0; line-height: 1;
        }
        .btn-icon:hover { background: var(--card-hover); }
        .search-input {
          width: 100%; height: 38px; border: 1.5px solid var(--border);
          border-radius: 8px; padding: 0 12px 0 36px; font-size: 13px;
          background: var(--card); color: var(--text); outline: none;
          box-sizing: border-box;
        }
        .search-input:focus { border-color: var(--primary); }
        .sup-select {
          height: 38px; border: 1.5px solid var(--border); border-radius: 8px;
          padding: 0 10px; font-size: 13px; background: var(--card); color: var(--text);
          outline: none; box-sizing: border-box; min-width: 150px; cursor: pointer;
        }
        .sup-select:focus { border-color: var(--primary); }
        .sup-clear { background: none; border: none; color: var(--primary); font-size: 13px; font-weight: 600; cursor: pointer; padding: 8px 4px; white-space: nowrap; }
        .sup-clear:hover { text-decoration: underline; }
        .summary-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
          gap: 12px; margin-bottom: 20px;
        }
        .summary-item {
          background: var(--card); border: 1px solid var(--border);
          border-radius: 12px; padding: 16px;
        }
        .summary-label { font-size: 10px; font-weight: 700; text-transform: uppercase; color: var(--text-muted); margin-bottom: 4px; }
        .summary-value { font-size: 22px; font-weight: 800; color: var(--text); }
        .card {
          background: var(--card); border: 1px solid var(--border);
          border-radius: 12px; overflow: hidden;
          box-shadow: var(--shadow-sm);
        }
        .table-scroll {
          overflow-x: auto;
          -webkit-overflow-scrolling: touch;
          scrollbar-width: thin;
          scrollbar-color: var(--border) transparent;
        }
        .table-scroll::-webkit-scrollbar { height: 4px; }
        .table-scroll::-webkit-scrollbar-thumb { background: var(--border); border-radius: 2px; }
        .sup-table { min-width: 700px; }

        .message { padding: 10px 14px; border-radius: 8px; margin-bottom: 12px; font-size: 13px; }

        .header-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 20px;
          flex-wrap: wrap;
          gap: 12px;
        }
        .header-row .title-area { flex: 1; }
        .header-row .actions { display: flex; gap: 8px; flex-wrap: wrap; }

        .search-section {
          margin-bottom: 16px;
          max-width: 320px;
          position: relative;
        }

        @media (max-width: 640px) {
          .page-wrap { padding: 12px !important; }
          .summary-grid { grid-template-columns: 1fr 1fr; }
          .header-row { flex-direction: column; align-items: stretch; }
          .header-row .title-area { margin-bottom: 8px; text-align: left; }
          .header-row .actions { width: 100%; justify-content: space-between; }
          .search-section { max-width: 100%; }
          .search-section { flex-wrap: wrap !important; gap: 8px 16px !important; } .search-box { flex: 1 1 100% !important; max-width: 100% !important; } .summary-grid { grid-template-columns: 1fr 1fr; } .summary-item { padding: 12px; }
        }

        /* -- Mobile card list: hidden by default (desktop/tablet shows the table) -- */
        .sup-cards { display: none; flex-direction: column; gap: 10px; }
        .sup-card {
          background: var(--card); border: 1px solid var(--border); border-radius: 12px;
          padding: 14px 16px; box-shadow: var(--shadow-sm);
        }
        .sup-card-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
        .sup-card-name { font-size: 15px; font-weight: 700; color: var(--text); line-height: 1.3; }
        .sup-card-code { font-size: 12px; font-weight: 600; color: var(--primary); margin-top: 2px; }
        .sup-card-balance { font-size: 15px; font-weight: 800; white-space: nowrap; text-align: right; }
        .sup-card-phone { font-size: 13px; color: var(--text-muted); margin-top: 6px; }
        .sup-card-opening { font-size: 12px; color: var(--text-muted); margin-top: 2px; }
        .sup-card-actions { display: flex; justify-content: flex-end; gap: 4px; margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--border); }
        .sup-card-badge { display: inline-block; margin-left: 8px; font-size: 10px; font-weight: 700; color: var(--text-muted); border: 1px solid var(--border); border-radius: 4px; padding: 1px 6px; vertical-align: middle; }
        .sup-card-empty { text-align: center; color: var(--text-muted); padding: 32px 16px; background: var(--card); border: 1px solid var(--border); border-radius: 12px; }

        /* -- Below 640px: switch from horizontal-scroll table to stacked cards -- */
        @media (max-width: 640px) {
          .desktop-table { display: none; }
          .sup-cards { display: flex; }
        }
      `}</style>

      <div className="oa-list-header">
        <div className="title-area">
          <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>Suppliers</h1>
          <p style={{ fontSize: 13, color: "var(--text-muted)", margin: 0 }}>Manage your supplier accounts</p>
        </div>
        <div className="oa-list-actions">
          {showImportExport && (
            <>
              <button className="oa-btn oa-btn-outline" onClick={() => router.push("/dashboard/import-parties?type=vendor")} title="Import from Excel or CSV">
                <Upload size={14} /> Import
              </button>
              <button className="oa-btn oa-btn-outline" onClick={handleExport} title="Export to CSV">
                <Download size={14} /> Export
              </button>
            </>
          )}
          {canEdit && (
            <button className="oa-btn oa-btn-primary" onClick={openNew}>
              <Plus size={16} /> Add Supplier
            </button>
          )}
        </div>
      </div>

      {importMessage && (
        <div className="message" style={{ background: importMessage.startsWith("OK") ? "#065F46" : "#7C2D12", color: "white" }}>
          {importMessage}
        </div>
      )}

      <div className="summary-grid">
        <div className="summary-item"><div className="summary-label">Total Suppliers</div><div className="summary-value">{total}</div></div>
        <div className="summary-item"><div className="summary-label">Total Payables</div><div className="summary-value" style={{ color: totalPayables >= 0 ? "#10B981" : "#EF4444" }}><Cur /> {totalPayables.toLocaleString()}</div></div>
      </div>

      <div className="search-section" style={{ display: "flex", alignItems: "center", gap: 16, maxWidth: "none", flexWrap: "wrap" }}>
        <div className="search-box" style={{ position: "relative", maxWidth: 320, flex: 1 }}>
          <Search size={14} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
          <input className="search-input" placeholder="Search by code, name, or phone..." value={search} onChange={e => { setSearch(e.target.value); setPage(1) }} />
        </div>
        <select className="sup-select" value={balanceFilter} onChange={(e) => { setBalanceFilter(e.target.value as any); setPage(1) }} aria-label="Balance">
          <option value="all">All balances</option>
          <option value="owe">I owe</option>
          <option value="zero">Zero balance</option>
          <option value="advance">Advance paid</option>
        </select>
        {(search || balanceFilter !== "all") && (
          <button type="button" className="sup-clear" onClick={() => { setSearch(""); setBalanceFilter("all"); setPage(1) }}>Clear filters</button>
        )}
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--text-muted)", cursor: "pointer", whiteSpace: "nowrap" }}>
          <input type="checkbox" checked={showArchived} onChange={(e) => { setShowArchived(e.target.checked); setPage(1) }} />
          Show Archived
        </label>
        <ColumnPicker cols={SUP_COLS} isOn={isOn} onToggle={colPick.toggle} onReset={colPick.reset} isDefault={colPick.isDefault} />
        <ExcelButton onExport={exportExcel} disabled={loading || total === 0} />
      </div>

      <div className="card desktop-table">
        <div className="table-scroll">
          <table className="sup-table" style={{ minWidth: 700 + extraOn.length * 140 }}>
            <colgroup>
              {isOn("code") && <col style={{ width: 110 }} />}
              {isOn("name") && <col />}
              {isOn("phone") && <col style={{ width: 120 }} />}
              {isOn("opening_balance") && <col style={{ width: 120 }} />}
              {isOn("balance") && <col style={{ width: 130 }} />}
              {extraOn.map(c => <col key={c.key} style={{ width: 140 }} />)}
              <col style={{ width: 140 }} />
            </colgroup>
            <thead>
              <tr>
                {isOn("code") && <SortTh field="code">Code</SortTh>}
                {isOn("name") && <SortTh field="name" style={{ textAlign: "left" }}>Name</SortTh>}
                {isOn("phone") && <SortTh field="phone" style={{ textAlign: "left" }}>Phone</SortTh>}
                {isOn("opening_balance") && <th style={{ ...thStyle, textAlign: "right" }}>Opening Bal.</th>}
                {isOn("balance") && <SortTh field="balance" style={{ textAlign: "right" }}>Balance</SortTh>}
                {extraOn.map(c => <th key={c.key} style={{ ...thStyle, textAlign: SUP_MONEY.includes(c.key) ? "right" : "left" }}>{c.label}</th>)}
                <th style={{ ...thStyle, textAlign: "center" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                [1, 2, 3, 4, 5].map(i => <SkeletonRow key={i} />)
              ) : suppliers.length === 0 ? (
                <tr>
                  <td colSpan={colCount} style={{ ...tdStyle, textAlign: "center", color: "var(--text-muted)", padding: 40 }}>
                    {(search || balanceFilter !== "all") ? "No matching suppliers found." : "No suppliers yet. Add your first supplier."}
                  </td>
                </tr>
              ) : (
                suppliers.map((s) => {
                  const isArchived = !!s.archived_at
                  return (
                  <tr key={s.id} style={isArchived ? { opacity: 0.5 } : {}}>
                    {isOn("code") && <td style={tdStyle}><span style={{ fontWeight: 600, color: "var(--primary)" }}>{s.code}</span></td>}
                    {isOn("name") && (
                    <td style={{ ...tdStyle, maxWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {s.name}
                      {isArchived && <span style={{ marginLeft: 8, fontSize: 10, fontWeight: 700, color: "var(--text-muted)", border: "1px solid var(--border)", borderRadius: 4, padding: "1px 6px" }}>ARCHIVED</span>}
                    </td>
                    )}
                    {isOn("phone") && <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>{s.phone || "-"}</td>}
                    {isOn("opening_balance") && <td style={{ ...tdStyle, textAlign: "right", whiteSpace: "nowrap" }}>{fcBal[s.id] ? <>{fcBal[s.id].ccy} {fmtFc((s as any).opening_fc || 0)}<div style={{ fontSize: 11, fontWeight: 500, color: "var(--text-muted)" }}><Cur /> {s.opening_balance?.toLocaleString() ?? "0"}</div></> : <><Cur /> {s.opening_balance?.toLocaleString() ?? "0"}</>}</td>}
                    {isOn("balance") && <td style={{ ...tdStyle, textAlign: "right", fontWeight: 600, color: s.balance >= 0 ? "#10B981" : "#EF4444", whiteSpace: "nowrap" }}>{fcBal[s.id] ? <>{fcBal[s.id].ccy} {fmtFc(fcBal[s.id].bal)}<div style={{ fontSize: 11, fontWeight: 500, color: "var(--text-muted)" }}><Cur /> {s.balance?.toLocaleString()}</div></> : <><Cur /> {s.balance?.toLocaleString()}</>}</td>}
                    {extraOn.map(c => { const v = supShow(s, c.key); return <td key={c.key} title={v} style={{ ...tdStyle, textAlign: SUP_MONEY.includes(c.key) ? "right" : "left", maxWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{v || "-"}</td> })}
                    <td style={{ ...tdStyle, textAlign: "center" }}>
                      <ActionSlots
                        slot1={{
                          icon: <Eye size={13} />,
                          title: "View Ledger",
                          onClick: () => router.push(`/dashboard/reports/vendor-ledger?supplierId=${s.id}`),
                        }}
                        slot2={canEdit ? {
                          icon: <Edit size={13} />,
                          title: "Edit",
                          onClick: () => openEdit(s),
                        } : null}
                        overflow={rowOverflowActions(s)}
                      />
                    </td>
                  </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* -- MOBILE: card list, shown instead of the table below 640px -- */}
      <div className="sup-cards">
        {loading ? (
          [1, 2, 3, 4].map(i => (
            <div className="sup-card" key={i}>
              <div style={{ width: "55%", height: 14, background: "var(--bg-soft)", borderRadius: 4, animation: "shimmer 1.5s ease-in-out infinite", marginBottom: 8 }} />
              <div style={{ width: "35%", height: 12, background: "var(--bg-soft)", borderRadius: 4, animation: "shimmer 1.5s ease-in-out infinite" }} />
            </div>
          ))
        ) : suppliers.length === 0 ? (
          <div className="sup-card-empty">{(search || balanceFilter !== "all") ? "No matching suppliers found." : "No suppliers yet. Add your first supplier."}</div>
        ) : (
          suppliers.map((s) => {
            const isArchived = !!s.archived_at
            return (
              <div key={s.id} className="sup-card" style={isArchived ? { opacity: 0.5 } : {}}>
                <div className="sup-card-top">
                  <div>
                    <div className="sup-card-name">
                      {s.name}
                      {isArchived && <span className="sup-card-badge">ARCHIVED</span>}
                    </div>
                    <div className="sup-card-code">{s.code}</div>
                  </div>
                  <div className="sup-card-balance" style={{ color: s.balance >= 0 ? "#10B981" : "#EF4444" }}>
                    {fcBal[s.id] ? <>{fcBal[s.id].ccy} {fmtFc(fcBal[s.id].bal)}<div style={{ fontSize: 11, fontWeight: 500, color: "var(--text-muted)" }}><Cur /> {s.balance?.toLocaleString()}</div></> : <><Cur /> {s.balance?.toLocaleString()}</>}
                  </div>
                </div>
                {s.phone && <div className="sup-card-phone">{s.phone}</div>}
                {!!s.opening_balance && <div className="sup-card-opening">Opening balance: {fcBal[s.id] ? fcBal[s.id].ccy + " " + fmtFc((s as any).opening_fc || 0) + ` (${baseCur} ` + s.opening_balance.toLocaleString() + ")" : `${baseCur} ` + s.opening_balance.toLocaleString()}</div>}
                <div className="sup-card-actions">
                  <ActionSlots
                    slot1={{
                      icon: <Eye size={13} />,
                      title: "View Ledger",
                      onClick: () => router.push(`/dashboard/reports/vendor-ledger?supplierId=${s.id}`),
                    }}
                    slot2={canEdit ? {
                      icon: <Edit size={13} />,
                      title: "Edit",
                      onClick: () => openEdit(s),
                    } : null}
                    overflow={rowOverflowActions(s)}
                  />
                </div>
              </div>
            )
          })
        )}
      </div>

      {importing && <div style={{ textAlign: "center", padding: 20, color: "var(--text-muted)" }}>Importing...</div>}

      {total > pageSize && (
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 16, fontSize: 13, color: "var(--text-muted)" }}>
          <span>Showing {Math.min(pageSize, total - (page-1)*pageSize)} of {total}</span>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="oa-btn oa-btn-outline" disabled={page === 1} onClick={() => setPage(p => p - 1)}>Previous</button>
            <button className="oa-btn oa-btn-outline" disabled={page * pageSize >= total} onClick={() => setPage(p => p + 1)}>Next</button>
          </div>
        </div>
      )}

      {confirmTarget && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000 }} onClick={() => setConfirmTarget(null)}>
          <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, padding: 24, maxWidth: 380, width: "90%", boxShadow: "0 12px 32px rgba(0,0,0,0.3)" }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: "0 0 12px 0", fontSize: 16, fontWeight: 700, color: "var(--text)" }}>
              {confirmTarget._willArchive ? "Archive Supplier?" : "Delete Supplier?"}
            </h3>
            <p style={{ fontSize: 13, color: "var(--text-muted)", margin: "0 0 20px 0", lineHeight: 1.5 }}>
              {confirmTarget._willArchive
                ? `${confirmTarget.name} has existing balance, bills, or payments, so it will be archived (hidden from the list, fully recoverable) instead of deleted.`
                : `${confirmTarget.name} has no transaction history and can be safely deleted. This cannot be undone.`}
            </p>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button className="oa-btn oa-btn-outline" onClick={() => setConfirmTarget(null)}>Cancel</button>
              <button className="oa-btn oa-btn-primary" onClick={confirmArchiveOrDelete}>Confirm</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}