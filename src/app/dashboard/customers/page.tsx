"use client"

import { useDocLabels } from "@/hooks/useDocLabels"
import { usePartyDialCodes } from "@/lib/usePartyDialCodes"
import { useState, useEffect, useRef } from "react"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
import Cur from "@/components/Cur"
import { searchMatches } from "@/lib/searchMatch"
import { usePersistedState } from "@/hooks/useReportFilters"
import { createBrowserClient } from "@supabase/ssr"
import { useRouter } from "next/navigation"
import { Plus, Eye, Edit, Trash2, RotateCcw, Search, ArrowUpDown, ArrowUp, ArrowDown, FileText, Download, Upload } from "lucide-react"
import RoleGuard from "@/components/RoleGuard"
import { useRole } from "@/contexts/RoleContext"
import { usePlan } from "@/contexts/PlanContext"
import { getWhatsAppLink, composeMessage } from "@/lib/whatsapp"
import CustomerVendorLink from "@/components/CustomerVendorLink"
import type { RowAction } from "@/components/RowActionsMenu"
import ActionSlots from "@/components/ActionSlots"
import ColumnPicker from "@/components/ColumnPicker"
import { useColumnPicker } from "@/lib/useColumnPicker"
import ExcelButton from "@/components/ExcelButton"
import { downloadExcel, pickedCols, xToday } from "@/lib/excelExport"

// COLUMN-PICKER: columns a user can show or hide. The first four are the original columns (all ON by default).
const CUST_COLS_BASE = [ // STAGE-B
  { key: "code", label: "Code", defaultOn: true },
  { key: "name", label: "Name", defaultOn: true },
  { key: "phone", label: "Phone", defaultOn: true },
  { key: "balance", label: "Balance", defaultOn: true },
  { key: "old_customer_id", label: "Old customer ID", defaultOn: false },
  { key: "email", label: "Email", defaultOn: false },
  { key: "address", label: "Address", defaultOn: false },
  { key: "payment_terms", label: "Payment terms", defaultOn: false },
  { key: "ntn", label: "NTN", defaultOn: false },
  { key: "strn", label: "STRN", defaultOn: false },
  { key: "opening_balance", label: "Opening balance", defaultOn: false },
  { key: "currency", label: "Currency", defaultOn: false },
  { key: "fc_balance", label: "Balance (currency)", defaultOn: false },
  { key: "status", label: "Status", defaultOn: false },
  { key: "location", label: "Location", defaultOn: false },
  { key: "sales_officer", label: "Sales Officer", defaultOn: false },
]
const CUST_MONEY = ["balance", "opening_balance", "fc_balance"]

type SortField = "code" | "name" | "phone" | "balance"
const fmtFc = (n: number) => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
type SortDir = "asc" | "desc"

const WhatsAppIcon = (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
  </svg>
)

function SkeletonRow() {
  return (
    <tr>
      {[60, 70, 80, 50, 80].map((w, i) => (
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

export default function CustomersPage() {
  const dl = useDocLabels()
  const CUST_COLS = CUST_COLS_BASE
    .filter(c => !(c.key === "ntn" && !dl.reg1) && !(c.key === "strn" && !dl.reg2))
    .map(c => (c.key === "ntn" ? { ...c, label: dl.reg1 } : c.key === "strn" ? { ...c, label: dl.reg2 } : c))
  const { currency: baseCur } = useBaseCurrency()
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  const router = useRouter()
  const { role, loading: roleLoading } = useRole()
  const { hasFeature, businessType } = usePlan()
  const showImportExport = hasFeature("csv_import_export")
  const fileInputRef = useRef<HTMLInputElement>(null)

  const canView = role === "admin" || role === "accountant"
  const canEdit = role === "admin" || role === "accountant"

  const [companyId, setCompanyId] = useState("")
  const [customers, setCustomers] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = usePersistedState("search", "")
  const [sortField, setSortField] = usePersistedState<SortField>("sortField", "name")
  const [sortDir, setSortDir] = usePersistedState<SortDir>("sortDir", "asc")
  const [importing, setImporting] = useState(false)
  const [importMessage, setImportMessage] = useState("")
  const [showArchived, setShowArchived] = usePersistedState("showArchived", false)
  const [balanceFilter, setBalanceFilter] = usePersistedState<"all" | "owe" | "zero" | "advance">("balanceFilter", "all")
  const [confirmTarget, setConfirmTarget] = useState<any>(null)
  const [checkingUsage, setCheckingUsage] = useState<number | null>(null)
  const [suppliersForLink, setSuppliersForLink] = useState<any[]>([])
  // Multi-Currency: balance of each foreign customer in its own currency (empty when none)
  const [fcBal, setFcBal] = useState<Record<number, { ccy: string; bal: number }>>({})
  // Location (optional tags) and Sales Officer (optional feature): names for columns, filters and export
  const locOn = hasFeature("analytic_tags") && businessType !== "" && businessType !== "ngo" && businessType !== "construction"
  const offOn = hasFeature("sales_officers")
  const [locMap, setLocMap] = useState<Record<number, string>>({})
  const [offMap, setOffMap] = useState<Record<number, string>>({})
  const [locLabel, setLocLabel] = useState("Location")
  const [locationFilter, setLocationFilter] = usePersistedState<string>("locationFilter", "all")
  const [officerFilter, setOfficerFilter] = usePersistedState<string>("officerFilter", "all")
  const filtersActive = !!search || balanceFilter !== "all" || (locOn && locationFilter !== "all") || (offOn && officerFilter !== "all")
  useEffect(() => {
    if (!companyId) return
    supabase.from("locations").select("id, name").eq("company_id", companyId).is("deleted_at", null).order("name")
      .then(({ data }: any) => { const m: Record<number, string> = {}; (data || []).forEach((r: any) => { m[r.id] = r.name }); setLocMap(m) })
    supabase.from("sales_officers").select("id, name").eq("company_id", companyId).is("deleted_at", null).order("name")
      .then(({ data }: any) => { const m: Record<number, string> = {}; (data || []).forEach((r: any) => { m[r.id] = r.name }); setOffMap(m) })
    supabase.from("companies").select("location_label").eq("id", companyId).single()
      .then(({ data }: any) => { if (data?.location_label) setLocLabel(data.location_label) })
  }, [companyId])

  const refreshLinkData = () => {
    if (!companyId) return
    supabase
      .from("customers")
      .select("*")
      .eq("company_id", companyId)
      .is("deleted_at", null)
      .then(({ data }) => setCustomers(data || []))
    supabase
      .from("suppliers")
      .select("id, name, phone, balance, linked_customer_id")
      .eq("company_id", companyId)
      .is("deleted_at", null)
      .then(({ data }) => setSuppliersForLink(data || []))
  }

  // -- Fetch company ID from JWT --
  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) setCompanyId(cid)
    })
  }, [])

  // -- Fetch customers  waits for companyId --
  useEffect(() => {
    if (!role) return
    if (!canView) { setLoading(false); return }
    if (!companyId) return

    setLoading(true)
    supabase
      .from("customers")
      .select("*")
      .eq("company_id", companyId)
      .is("deleted_at", null)
      .order(sortField === "balance" ? "balance" : sortField, { ascending: sortDir === "asc" })
      .then(({ data }) => {
        setCustomers(data || [])
        setLoading(false)
      })
  }, [role, canView, companyId, sortField, sortDir])

  // -- Fetch suppliers list too, for the vendor-link / net-position feature --
  useEffect(() => {
    if (!companyId) return
    supabase
      .from("suppliers")
      .select("id, name, phone, balance, linked_customer_id")
      .eq("company_id", companyId)
      .is("deleted_at", null)
      .then(({ data }) => setSuppliersForLink(data || []))
  }, [companyId])

  useEffect(() => {
    if (!companyId) return
    supabase.rpc("mc_party_balances_fc", { p_company_id: companyId, p_kind: "customer" }).then(({ data, error }: any) => {
      const m: Record<number, { ccy: string; bal: number }> = {}
      if (!error) (data || []).forEach((r: any) => { m[r.party_id] = { ccy: r.currency_code, bal: Number(r.balance_fc) || 0 } })
      setFcBal(m)
    })
  }, [companyId, customers])

  const visibleCustomers = showArchived ? customers : customers.filter(c => !c.archived_at)

  // -- Filter by search --
  // Balance filter: positive = customer owes us, negative = customer has paid in advance (credit)
  const balanceOk = (b: any) => {
    const n = Number(b) || 0
    if (balanceFilter === "owe") return n > 0.004
    if (balanceFilter === "advance") return n < -0.004
    if (balanceFilter === "zero") return Math.abs(n) <= 0.004
    return true
  }
  const filtered = visibleCustomers.filter((c) => {
    if (!balanceOk(c.balance)) return false
    if (locOn && locationFilter !== "all") {
      if (locationFilter === "none") { if (c.default_location_id) return false }
      else if (String(c.default_location_id ?? "") !== locationFilter) return false
    }
    if (offOn && officerFilter !== "all") {
      if (officerFilter === "none") { if (c.default_sales_officer_id) return false }
      else if (String(c.default_sales_officer_id ?? "") !== officerFilter) return false
    }
    if (!search.trim()) return true
    return searchMatches(search, c.code, c.old_customer_id, c.name, c.phone, c.email)
  })

  // -- Sorting (already pre-sorted by DB, but we re-sort client-side for consistency) --
  const sortedFiltered = [...filtered].sort((a, b) => {
    let valA: any, valB: any
    if (sortField === "balance") {
      valA = Number(a.balance) || 0
      valB = Number(b.balance) || 0
    } else {
      valA = (a[sortField] || "").toLowerCase()
      valB = (b[sortField] || "").toLowerCase()
    }
    return sortDir === "asc" ? (valA < valB ? -1 : 1) : (valA > valB ? -1 : 1)
  })

  // COLUMN-PICKER + EXCEL-EXPORT
  const colPick = useColumnPicker("customers", CUST_COLS, companyId)
  const custCols = CUST_COLS
    .filter(c => (c.key !== "location" || locOn) && (c.key !== "sales_officer" || offOn))
    .map(c => c.key === "location" ? { ...c, label: locLabel } : c)
  const isOn = colPick.isOn
  const extraOn = custCols.slice(4).filter(c => isOn(c.key))
  const colCount = CUST_COLS.slice(0, 4).filter(c => isOn(c.key)).length + extraOn.length + 1
  const custValue = (c: any, key: string): string | number => {
    switch (key) {
      case "code": return c.code || ""
      case "name": return c.name || ""
      case "phone": return c.phone || ""
      case "balance": return Number(c.balance) || 0
      case "opening_balance": return Number(c.opening_balance) || 0
      case "currency": return c.currency_code || "PKR"
      case "fc_balance": return fcBal[c.id] ? fcBal[c.id].bal : ""
      case "status": return c.archived_at ? "Archived" : "Active"
      case "location": return locMap[c.default_location_id] || ""
      case "sales_officer": return offMap[c.default_sales_officer_id] || ""
      default: return c[key] ?? ""
    }
  }
  const custShow = (c: any, key: string): string => { const v = custValue(c, key); return typeof v === "number" ? fmtFc(v) : String(v) }
  // all customers matching search / balance filter / archived (this list already holds every row)
  const exportExcel = () => {
    if (sortedFiltered.length === 0) { alert("No customers to export"); return }
    const kinds: Record<string, any> = {}
    CUST_MONEY.forEach(k => { kinds[k] = "money" })
    const parts: string[] = []
    if (balanceFilter !== "all") parts.push("Balance: " + ({ owe: "Owes me", zero: "Zero balance", advance: "Advance (credit)" } as any)[balanceFilter])
    if (search.trim()) parts.push("Search: " + search.trim())
    if (locOn && locationFilter !== "all") parts.push(locLabel + ": " + (locationFilter === "none" ? "Unassigned" : (locMap[Number(locationFilter)] || locationFilter)))
    if (offOn && officerFilter !== "all") parts.push("Sales Officer: " + (officerFilter === "none" ? "Unassigned" : (offMap[Number(officerFilter)] || officerFilter)))
    if (showArchived) parts.push("Including archived")
    downloadExcel({
      fileBase: "Customers_" + xToday(), title: "Customers", subtitle: parts.join("   |   ") || "All customers",
      sheets: [{ name: "Customers", rows: sortedFiltered, value: custValue,
        cols: pickedCols(custCols, isOn, kinds, ["balance", "opening_balance"], { balance: `Balance (${baseCur})`, opening_balance: `Opening balance (${baseCur})` }) }],
    })
  }

  const totalCustomers = sortedFiltered.length
  const totalReceivables = sortedFiltered.reduce((s, c) => s + (c.balance || 0), 0)
  const activeCustomers = sortedFiltered.filter(c => (c.balance || 0) > 0).length

  const handleSort = (field: SortField) => {
    if (sortField === field) setSortDir(prev => prev === "asc" ? "desc" : "asc")
    else { setSortField(field); setSortDir("asc") }
  }

  const getSortIcon = (field: SortField) => {
    if (sortField !== field) return <ArrowUpDown size={12} style={{ opacity: 0.5 }} />
    return sortDir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />
  }

  const handleArchiveOrDelete = async (cust: any) => {
    setCheckingUsage(cust.id)
    const hasBalance = Math.abs(cust.balance || 0) > 0 || Math.abs(cust.opening_balance || 0) > 0
    let hasHistory = hasBalance
    if (!hasHistory) {
      const [{ count: invCount }, { count: recCount }] = await Promise.all([
        supabase.from("invoices").select("id", { count: "exact", head: true }).eq("customer_id", cust.id).eq("company_id", companyId),
        supabase.from("receipts").select("id", { count: "exact", head: true }).eq("party_id", cust.id).eq("company_id", companyId),
      ])
      hasHistory = (invCount || 0) > 0 || (recCount || 0) > 0
    }
    setCheckingUsage(null)
    setConfirmTarget({ ...cust, _willArchive: hasHistory })
  }

  const confirmArchiveOrDelete = async () => {
    if (!confirmTarget) return
    const cust = confirmTarget

    if (cust._willArchive) {
      await supabase.from("customers").update({ archived_at: new Date().toISOString() }).eq("id", cust.id)
      setCustomers(prev => prev.map(c => c.id === cust.id ? { ...c, archived_at: new Date().toISOString() } : c))
    } else {
      await supabase.from("customers").update({ deleted_at: new Date().toISOString() }).eq("id", cust.id)
      setCustomers(prev => prev.filter(c => c.id !== cust.id))
    }
    setConfirmTarget(null)
  }

  const restoreCustomer = async (cust: any) => {
    await supabase.from("customers").update({ archived_at: null }).eq("id", cust.id)
    setCustomers(prev => prev.map(c => c.id === cust.id ? { ...c, archived_at: null } : c))
  }

  // WhatsApp for customer  send a friendly message with balance info
  const dialCodes = usePartyDialCodes("customers", customers.map((c: any) => c.id))

  const sendWhatsApp = (cust: any) => {
    if (!cust.phone) { alert("No phone number for this customer."); return }
    const message = composeMessage(cust.name, `Your current balance with us is ${fcBal[cust.id] ? fcBal[cust.id].ccy + " " + fmtFc(fcBal[cust.id].bal) : baseCur + " " + (cust.balance || 0).toLocaleString()}.`)
    const link = getWhatsAppLink(cust.phone, message, cust.country_code || dialCodes[cust.id])
    if (link) window.open(link, "_blank")
  }

  // CSV Export
  const handleExport = () => {
    if (sortedFiltered.length === 0) { alert("No data to export"); return }
    // column names match the import template, so this file can also be read by Import
    const headers = ["code", "name", "country_code", "phone", "email", "address", "payment_terms", "ntn", "strn", "opening_balance", "currency", "exchange_rate", "old_customer_id", "balance"]
    const codes = ["+971", "+966", "+880", "+92", "+91", "+86", "+81", "+61", "+49", "+44", "+33", "+27", "+1"]
    const num = (n: any) => Math.round((Number(n) || 0) * 100) / 100
    const cell = (v: any) => {
      let s = String(v ?? "")
      // stop Excel from running typed text as a formula
      if (typeof v === "string" && /^[=@]|^[+-](?!\d+$)/.test(s)) s = "'" + s
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
    }
    const csvRows = [headers.join(",")]
    sortedFiltered.forEach(c => {
      const full = String(c.phone || "")
      const cc = codes.find(x => full.startsWith(x)) || ""
      const foreign = (c.currency_code || "PKR") !== "PKR"
      const row: Record<string, any> = {
        ...c,
        country_code: cc,
        phone: full.slice(cc.length).trim(),
        opening_balance: num(foreign ? c.opening_fc : c.opening_balance),
        currency: c.currency_code || "PKR",
        exchange_rate: foreign ? c.opening_rate : "",
        balance: num(c.balance),
      }
      csvRows.push(headers.map(h => cell(row[h])).join(","))
    })
    const blob = new Blob(["\uFEFF" + csvRows.join("\r\n")], { type: "text/csv;charset=utf-8" })
    const url = window.URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = "customers.csv"
    a.click()
    window.URL.revokeObjectURL(url)
  }

  // Download Template
  const downloadTemplate = () => {
    const headers = ["code", "name", "phone", "email", "address", "country_code", "payment_terms", "opening_balance", "balance"]
    const sample = ["C001", "John Doe", "+923001234567", "john@example.com", "123 Street", "+92", "Net 30", "0", "0"]
    const csvRows = [headers.join(","), sample.join(",")]
    const blob = new Blob([csvRows.join("\n")], { type: "text/csv" })
    const url = window.URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = "customer_template.csv"
    a.click()
    window.URL.revokeObjectURL(url)
  }

  // Handle file import
  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    setImporting(true)
    setImportMessage("")

    const formData = new FormData()
    formData.append("file", file)
    formData.append("table", "customers")
    formData.append("company_id", companyId)

    try {
      const res = await fetch("/api/import", { method: "POST", body: formData })
      const result = await res.json()
      if (result.success) {
        setImportMessage(`Imported ${result.count} customers successfully`)
        const { data } = await supabase
          .from("customers")
          .select("*")
          .eq("company_id", companyId)
          .is("deleted_at", null)
          .order("name")
        setCustomers(data || [])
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

  // Shared th/td styles (identical to invoice page)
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
  const rowOverflowActions = (cust: any): RowAction[] => {
    const isArchived = !!cust.archived_at
    return [
      {
        key: "link",
        label: "Link",
        icon: <></>,
        hidden: !(canEdit && companyId),
        render: () => (
          <CustomerVendorLink
            partyType="customer"
            party={cust}
            companyId={companyId!}
            counterparts={suppliersForLink}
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
        onClick: () => restoreCustomer(cust),
      },
      {
        key: "archive",
        label: checkingUsage === cust.id ? "Checking..." : "Archive / Delete",
        icon: <Trash2 size={14} />,
        color: "#EF4444",
        hidden: !(canEdit && !isArchived),
        onClick: () => { if (checkingUsage === null) handleArchiveOrDelete(cust) },
      },
    ]
  }

  if (!role) return <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)" }}>Loading</div>
  if (!canView) return <div style={{ padding: 24, textAlign: "center", color: "var(--text)" }}><h2>Access Denied</h2></div>

  return (
    <RoleGuard allowedRoles={["admin", "accountant"]}>
      <div className="page-wrap" style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
        <style>{`
          @keyframes shimmer {
            0%   { opacity: 0.4; }
            50%  { opacity: 0.8; }
            100% { opacity: 0.4; }
          }
          .cust-table { width: 100%; border-collapse: collapse; }
          .cust-table tbody tr:last-child td { border-bottom: none; }
          .cust-table tbody tr:hover td { background: var(--card-hover); }
          .btn-icon {
            background: transparent; border: 1.5px solid var(--border);
            color: var(--text-muted); padding: 5px; border-radius: 6px;
            cursor: pointer; display: inline-flex; align-items: center;
            justify-content: center; flex-shrink: 0; line-height: 1;
          }
          .btn-icon:hover { background: var(--card-hover); }
          .input {
            width: 100%; height: 38px; border: 1.5px solid var(--border);
            border-radius: 8px; padding: 0 12px 0 36px; font-size: 13px;
            background: var(--card); color: var(--text); outline: none;
            box-sizing: border-box;
          }
          .input:focus { border-color: var(--primary); }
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
          .cust-table { min-width: 650px; }

          .message { padding: 10px 14px; border-radius: 8px; margin-bottom: 12px; font-size: 13px; }

          /* -- DESKTOP: original header layout (buttons in one row, search below) -- */
          .header-row {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 20px;
            flex-wrap: wrap;
            gap: 12px;
          }
          .header-row .title-area {
            flex: 1;
          }
          .header-row .actions {
            display: flex;
            gap: 8px;
            flex-wrap: wrap;
          }

          .cust-select {
            height: 38px; border: 1.5px solid var(--border); border-radius: 8px;
            padding: 0 10px; font-size: 13px; background: var(--card); color: var(--text);
            outline: none; box-sizing: border-box; min-width: 150px; cursor: pointer;
          }
          .cust-select:focus { border-color: var(--primary); }
          .cust-clear { background: none; border: none; color: var(--primary); font-size: 13px; font-weight: 600; cursor: pointer; padding: 8px 4px; white-space: nowrap; }
          .cust-clear:hover { text-decoration: underline; }

          /* search bar sits naturally after summary cards */
          .search-section {
            margin-bottom: 16px;
            max-width: 320px;
            position: relative;
          }

          /* -- MOBILE ONLY -- */
          @media (max-width: 640px) {
            .page-wrap { padding: 12px !important; }
            .summary-grid { grid-template-columns: 1fr 1fr; }
            .summary-card-active { display: none; }

            .header-row {
              flex-direction: column;
              align-items: stretch;
            }
            .header-row .title-area {
              margin-bottom: 8px;
            }
            .header-row .actions {
              width: 100%;
              justify-content: space-between;
            }
            .search-section {
              max-width: 100%;
            }
            .search-section { flex-wrap: wrap !important; gap: 8px 16px !important; } .search-box { flex: 1 1 100% !important; max-width: 100% !important; } .summary-grid { grid-template-columns: 1fr 1fr; } .summary-item { padding: 12px; }
          }

          /* -- Mobile card list: hidden by default (desktop/tablet shows the table) -- */
          .cust-cards { display: none; flex-direction: column; gap: 10px; }
          .cust-card {
            background: var(--card); border: 1px solid var(--border); border-radius: 12px;
            padding: 14px 16px; box-shadow: var(--shadow-sm);
          }
          .cust-card-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
          .cust-card-name { font-size: 15px; font-weight: 700; color: var(--text); line-height: 1.3; }
          .cust-card-code { font-size: 12px; font-weight: 600; color: var(--primary); margin-top: 2px; }
          .cust-card-balance { font-size: 15px; font-weight: 800; white-space: nowrap; text-align: right; }
          .cust-card-phone { font-size: 13px; color: var(--text-muted); margin-top: 6px; }
          .cust-card-actions { display: flex; justify-content: flex-end; gap: 4px; margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--border); }
          .cust-card-badge { display: inline-block; margin-left: 8px; font-size: 10px; font-weight: 700; color: var(--text-muted); border: 1px solid var(--border); border-radius: 4px; padding: 1px 6px; vertical-align: middle; }
          .cust-card-empty { text-align: center; color: var(--text-muted); padding: 32px 16px; background: var(--card); border: 1px solid var(--border); border-radius: 12px; }

          /* -- Below 640px: switch from horizontal-scroll table to stacked cards -- */
          @media (max-width: 640px) {
            .desktop-table { display: none; }
            .cust-cards { display: flex; }
          }
        `}</style>

        {/* -- HEADER ROW: title left, all buttons right -- */}
        <div className="oa-list-header">
          <div className="title-area">
            <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>Customers</h1>
            <p style={{ color: "var(--text-muted)", fontSize: 13, margin: 0 }}>Manage your customer accounts</p>
          </div>
          <div className="oa-list-actions">
            {showImportExport && (
              <>
                <button className="oa-btn oa-btn-outline" onClick={() => router.push("/dashboard/import-parties?type=customer")} title="Import from Excel or CSV">
                  <Upload size={14} /> Import
                </button>
                <button className="oa-btn oa-btn-outline" onClick={handleExport} title="Export to CSV">
                  <Download size={14} /> Export
                </button>
              </>
            )}
            {canEdit && (
              <button className="oa-btn oa-btn-primary" onClick={() => router.push("/dashboard/customers/new")}>
                <Plus size={16} /> Add Customer
              </button>
            )}
          </div>
        </div>

        {importMessage && (
          <div className="message" style={{ background: importMessage.startsWith("?") ? "#065F46" : "#7C2D12", color: "white" }}>
            {importMessage}
          </div>
        )}

        {/* -- Summary cards -- */}
        <div className="summary-grid">
          <div className="summary-item"><div className="summary-label">Total Customers</div><div className="summary-value">{totalCustomers}</div></div>
          <div className="summary-item"><div className="summary-label">Total Receivables</div><div className="summary-value" style={{ color: totalReceivables >= 0 ? "#10B981" : "#EF4444" }}><Cur /> {totalReceivables.toLocaleString()}</div></div>
          <div className="summary-item summary-card-active"><div className="summary-label">Active</div><div className="summary-value" style={{ color: "#10B981" }}>{activeCustomers}</div></div>
        </div>

        {/* -- Search (below summary) -- */}
        <div className="search-section" style={{ display: "flex", alignItems: "center", gap: 16, maxWidth: "none", flexWrap: "wrap" }}>
          <div className="search-box" style={{ position: "relative", maxWidth: 320, flex: 1 }}>
            <Search size={16} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
            <input className="input" placeholder="Search by code, old ID, name, phone, email..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <select className="cust-select" value={balanceFilter} onChange={(e) => setBalanceFilter(e.target.value as any)} aria-label="Balance">
            <option value="all">All balances</option>
            <option value="owe">Owes me</option>
            <option value="zero">Zero balance</option>
            <option value="advance">Advance (credit)</option>
          </select>
          {locOn && (
            <select className="cust-select" value={locationFilter} onChange={(e) => setLocationFilter(e.target.value)} aria-label={locLabel}>
              <option value="all">All {locLabel.toLowerCase()}s</option>
              <option value="none">Unassigned</option>
              {Object.keys(locMap).map(id => <option key={id} value={id}>{locMap[Number(id)]}</option>)}
            </select>
          )}
          {offOn && (
            <select className="cust-select" value={officerFilter} onChange={(e) => setOfficerFilter(e.target.value)} aria-label="Sales Officer">
              <option value="all">All sales officers</option>
              <option value="none">Unassigned</option>
              {Object.keys(offMap).map(id => <option key={id} value={id}>{offMap[Number(id)]}</option>)}
            </select>
          )}
          {filtersActive && (
            <button type="button" className="cust-clear" onClick={() => { setSearch(""); setBalanceFilter("all"); setLocationFilter("all"); setOfficerFilter("all") }}>Clear filters</button>
          )}
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--text-muted)", cursor: "pointer", whiteSpace: "nowrap" }}>
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
            Show Archived
          </label>
          <ColumnPicker cols={custCols} isOn={isOn} onToggle={colPick.toggle} onReset={colPick.reset} isDefault={colPick.isDefault} />
          <ExcelButton onExport={exportExcel} disabled={loading || sortedFiltered.length === 0} />
        </div>

        {/* -- Table (desktop / tablet) -- */}
        <div className="card desktop-table">
          <div className="table-scroll">
            <table className="cust-table" style={{ minWidth: 650 + extraOn.length * 140 }}>
              <colgroup>
                {isOn("code") && <col style={{ width: 110 }} />}
                {isOn("name") && <col />}
                {isOn("phone") && <col style={{ width: 120 }} />}
                {isOn("balance") && <col style={{ width: 130 }} />}
                {extraOn.map(c => <col key={c.key} style={{ width: 140 }} />)}
                <col style={{ width: 140 }} />  {/* Actions */}
              </colgroup>
              <thead>
                <tr>
                  {isOn("code") && <SortTh field="code">Code</SortTh>}
                  {isOn("name") && <SortTh field="name" style={{ textAlign: "left" }}>Name</SortTh>}
                  {isOn("phone") && <SortTh field="phone" style={{ textAlign: "left" }}>Phone</SortTh>}
                  {isOn("balance") && <SortTh field="balance" style={{ textAlign: "right" }}>Balance</SortTh>}
                  {extraOn.map(c => <th key={c.key} style={{ ...thStyle, textAlign: CUST_MONEY.includes(c.key) ? "right" : "left" }}>{c.label}</th>)}
                  <th style={{ ...thStyle, textAlign: "center" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  [1, 2, 3, 4, 5].map(i => <SkeletonRow key={i} />)
                ) : sortedFiltered.length === 0 ? (
                  <tr>
                    <td colSpan={colCount} style={{ ...tdStyle, textAlign: "center", color: "var(--text-muted)", padding: 40 }}>
                      {filtersActive ? "No customers match your filters." : <>No customers found. {canEdit && "Add a customer to get started."}</>}
                    </td>
                  </tr>
                ) : (
                  sortedFiltered.map((cust) => {
                    const balance = cust.balance || 0
                    const isArchived = !!cust.archived_at
                    return (
                      <tr key={cust.id} style={isArchived ? { opacity: 0.5 } : {}}>
                        {isOn("code") && (
                        <td style={tdStyle}>
                          <span style={{ fontWeight: 600, color: "var(--primary)" }}>{cust.code}</span>
                          {cust.old_customer_id && <div style={{ fontSize: 11, color: "var(--text-muted)", overflowWrap: "anywhere" }}>Old: {cust.old_customer_id}</div>}
                        </td>
                        )}
                        {isOn("name") && (
                        <td style={{ ...tdStyle, maxWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {cust.name}
                          {isArchived && <span style={{ marginLeft: 8, fontSize: 10, fontWeight: 700, color: "var(--text-muted)", border: "1px solid var(--border)", borderRadius: 4, padding: "1px 6px" }}>ARCHIVED</span>}
                        </td>
                        )}
                        {isOn("phone") && <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>{cust.phone || "-"}</td>}
                        {isOn("balance") && (
                        <td style={{ ...tdStyle, textAlign: "right", fontWeight: 600, color: balance >= 0 ? "#10B981" : "#EF4444", whiteSpace: "nowrap" }}>
                          {fcBal[cust.id] ? <>{fcBal[cust.id].ccy} {fmtFc(fcBal[cust.id].bal)}<div style={{ fontSize: 11, fontWeight: 500, color: "var(--text-muted)" }}><Cur /> {balance.toLocaleString()}</div></> : <><Cur /> {balance.toLocaleString()}</>}
                        </td>
                        )}
                        {extraOn.map(c => { const v = custShow(cust, c.key); return <td key={c.key} title={v} style={{ ...tdStyle, textAlign: CUST_MONEY.includes(c.key) ? "right" : "left", maxWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{v || "-"}</td> })}
                        <td style={{ ...tdStyle, textAlign: "center" }}>
                          <ActionSlots
                            slot1={{
                              icon: <Eye size={13} />,
                              title: "View Ledger",
                              onClick: () => router.push(`/dashboard/reports/customer-ledger?customerId=${cust.id}`),
                            }}
                            slot2={canEdit ? {
                              icon: <Edit size={13} />,
                              title: "Edit",
                              onClick: () => router.push(`/dashboard/customers/new?id=${cust.id}`),
                            } : null}
                            slot3={(hasFeature("whatsapp_invoice") && cust.phone) ? {
                              icon: WhatsAppIcon,
                              title: "Send WhatsApp",
                              color: "#25D366",
                              onClick: () => sendWhatsApp(cust),
                            } : null}
                            overflow={rowOverflowActions(cust)}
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
        <div className="cust-cards">
          {loading ? (
            [1, 2, 3, 4].map(i => (
              <div className="cust-card" key={i}>
                <div style={{ width: "55%", height: 14, background: "var(--bg-soft)", borderRadius: 4, animation: "shimmer 1.5s ease-in-out infinite", marginBottom: 8 }} />
                <div style={{ width: "35%", height: 12, background: "var(--bg-soft)", borderRadius: 4, animation: "shimmer 1.5s ease-in-out infinite" }} />
              </div>
            ))
          ) : sortedFiltered.length === 0 ? (
            <div className="cust-card-empty">{filtersActive ? "No customers match your filters." : <>No customers found. {canEdit && "Add a customer to get started."}</>}</div>
          ) : (
            sortedFiltered.map((cust) => {
              const balance = cust.balance || 0
              const isArchived = !!cust.archived_at
              return (
                <div key={cust.id} className="cust-card" style={isArchived ? { opacity: 0.5 } : {}}>
                  <div className="cust-card-top">
                    <div>
                      <div className="cust-card-name">
                        {cust.name}
                        {isArchived && <span className="cust-card-badge">ARCHIVED</span>}
                      </div>
                      <div className="cust-card-code">{cust.code}</div>
                      {cust.old_customer_id && <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2, overflowWrap: "anywhere" }}>Old ID: {cust.old_customer_id}</div>}
                    </div>
                    <div className="cust-card-balance" style={{ color: balance >= 0 ? "#10B981" : "#EF4444" }}>
                      {fcBal[cust.id] ? <>{fcBal[cust.id].ccy} {fmtFc(fcBal[cust.id].bal)}<div style={{ fontSize: 11, fontWeight: 500, color: "var(--text-muted)" }}><Cur /> {balance.toLocaleString()}</div></> : <><Cur /> {balance.toLocaleString()}</>}
                    </div>
                  </div>
                  {cust.phone && <div className="cust-card-phone">{cust.phone}</div>}
                  {[(locOn && isOn("location")) ? locMap[cust.default_location_id] : "", (offOn && isOn("sales_officer")) ? offMap[cust.default_sales_officer_id] : ""].filter(Boolean).length > 0 && (
                    <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>
                      {[(locOn && isOn("location")) ? locMap[cust.default_location_id] : "", (offOn && isOn("sales_officer")) ? offMap[cust.default_sales_officer_id] : ""].filter(Boolean).join(" \u00B7 ")}
                    </div>
                  )}
                  <div className="cust-card-actions">
                    <ActionSlots
                      slot1={{
                        icon: <Eye size={13} />,
                        title: "View Ledger",
                        onClick: () => router.push(`/dashboard/reports/customer-ledger?customerId=${cust.id}`),
                      }}
                      slot2={canEdit ? {
                        icon: <Edit size={13} />,
                        title: "Edit",
                        onClick: () => router.push(`/dashboard/customers/new?id=${cust.id}`),
                      } : null}
                      slot3={(hasFeature("whatsapp_invoice") && cust.phone) ? {
                        icon: WhatsAppIcon,
                        title: "Send WhatsApp",
                        color: "#25D366",
                        onClick: () => sendWhatsApp(cust),
                      } : null}
                      overflow={rowOverflowActions(cust)}
                    />
                  </div>
                </div>
              )
            })
          )}
        </div>

        {importing && <div style={{ textAlign: "center", padding: 20, color: "var(--text-muted)" }}>Importing...</div>}

        {confirmTarget && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000 }} onClick={() => setConfirmTarget(null)}>
            <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, padding: 24, maxWidth: 380, width: "90%", boxShadow: "0 12px 32px rgba(0,0,0,0.3)" }} onClick={(e) => e.stopPropagation()}>
              <h3 style={{ margin: "0 0 12px 0", fontSize: 16, fontWeight: 700, color: "var(--text)" }}>
                {confirmTarget._willArchive ? "Archive Customer?" : "Delete Customer?"}
              </h3>
              <p style={{ fontSize: 13, color: "var(--text-muted)", margin: "0 0 20px 0", lineHeight: 1.5 }}>
                {confirmTarget._willArchive
                  ? `${confirmTarget.name} has existing balance, invoices, or receipts, so it will be archived (hidden from the list, fully recoverable) instead of deleted.`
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
    </RoleGuard>
  )
}
// stage2-sales-officer
