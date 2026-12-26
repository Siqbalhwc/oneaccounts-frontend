"use client"

import DateField from "@/components/DateField"
import { activeCompanyToday } from "@/lib/companyTime"
import { showDate } from "@/lib/dates"
import { usePartyDialCodes } from "@/lib/usePartyDialCodes"
import { useState, useEffect, useMemo } from "react"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
import Cur from "@/components/Cur"
import { searchMatches } from "@/lib/searchMatch"
import { createBrowserClient } from "@supabase/ssr"
import { useRouter } from "next/navigation"
import { Plus, Eye, Edit, Search, ArrowUpDown, ArrowUp, ArrowDown, Undo2, CheckCircle, AlertCircle, X } from "lucide-react"
import { useRole } from "@/contexts/RoleContext"
import { usePlan } from "@/contexts/PlanContext"
import { getWhatsAppLink, composeMessage } from "@/lib/whatsapp"
import { SHARE_FEATURE, sendWhatsAppWithLink } from "@/lib/shareLinkClient"
import ActionSlots from "@/components/ActionSlots"
import { fmtMoney } from "@/lib/money"
import CurrencyTag from "@/components/CurrencyTag"
import CashAmount from "@/components/CashAmount"
import { cashAmountText } from "@/lib/fcCash"
import ListPager from "@/components/ListPager"
import { useServerList } from "@/hooks/useServerList"
import ColumnPicker from "@/components/ColumnPicker"
import { useColumnPicker } from "@/lib/useColumnPicker"
import ExcelButton from "@/components/ExcelButton"
import { downloadExcel, pickedCols, xToday } from "@/lib/excelExport"
import { isForeignCash } from "@/lib/fcCash"

// COLUMN-PICKER: columns a user can show or hide. The first five are the original columns (all ON by default).
const PAY_COLS = [
  { key: "payment_no", label: "Payment #", defaultOn: true },
  { key: "payment_date", label: "Date", defaultOn: true },
  { key: "supplier", label: "Supplier", defaultOn: true },
  { key: "amount", label: "Amount", defaultOn: true },
  { key: "payment_method", label: "Method", defaultOn: true },
  { key: "bank", label: "Bank account", defaultOn: false },
  { key: "reference", label: "Reference", defaultOn: false },
  { key: "notes", label: "Notes", defaultOn: false },
  { key: "expense", label: "Expense account", defaultOn: false },
  { key: "party_code", label: "Supplier code", defaultOn: false },
  { key: "phone", label: "Supplier phone", defaultOn: false },
  { key: "status", label: "Status", defaultOn: false },
  { key: "created_by", label: "Created by", defaultOn: false },
]

type SortField = "payment_no" | "payment_date" | "supplier" | "amount" | "payment_method"
type SortDir = "asc" | "desc"

const WhatsAppIcon = (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor">
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/>
  </svg>
)

function SkeletonRow() {
  return (
    <tr>
      {[60, 50, 70, 40, 50, 80].map((w, i) => (
        <td key={i} style={{ padding: "12px 16px" }}>
          <div style={{
            width: `${w}%`, height: 12,
            background: "var(--bg-soft)", borderRadius: 4,
            animation: "shimmer 1.5s ease-in-out infinite"
          }} />
        </td>
      ))}
    </tr>
  )
}

export default function PaymentsPage() {
  const { currency: baseCur } = useBaseCurrency()
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  const router = useRouter()
  const { role } = useRole()
  const { hasFeature } = usePlan()
  const canView = role === "admin" || role === "accountant"
  const canEdit = role === "admin" || role === "accountant"

  const [search, setSearch] = useState("")
  const [sortField, setSortField] = useState<SortField>("payment_date")
  const [sortDir, setSortDir] = useState<SortDir>("desc")
  const [companyId, setCompanyId] = useState("")

  // One page at a time - search, sorting and paging run in the database
  const list = useServerList({
    supabase, enabled: !!role && canView,
    pageFn: "get_cash_doc_page", summaryFn: "get_cash_doc_summary",
    filters: { p_kind: "payment" }, search,
    sort: ({ payment_no: "no", payment_date: "date", supplier: "party", amount: "amount", payment_method: "method" } as Record<string, string>)[sortField] || "date",
    dir: sortDir,
  })
  const payments = list.rows
  // COLUMN-PICKER: which columns are shown (remembered in this browser) + lookups for the optional ones
  const colPick = useColumnPicker("payments", PAY_COLS, companyId)
  const isOn = colPick.isOn
  const extraOn = PAY_COLS.slice(5).filter(c => isOn(c.key))
  const colCount = PAY_COLS.slice(0, 5).filter(c => isOn(c.key)).length + extraOn.length + 1
  const [bankMap, setBankMap] = useState<Record<string, string>>({})
  const [acctMap, setAcctMap] = useState<Record<string, string>>({})
  const bankOn = isOn("bank")
  const acctOn = isOn("expense")
  useEffect(() => {
    if (!companyId || !bankOn) return
    supabase.from("bank_accounts").select("id, bank_name").eq("company_id", companyId)
      .then(({ data }) => { const m: Record<string, string> = {}; (data || []).forEach((b: any) => { m[String(b.id)] = b.bank_name }); setBankMap(m) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, bankOn])
  useEffect(() => {
    if (!companyId || !acctOn) return
    supabase.from("accounts").select("id, code, name").eq("company_id", companyId)
      .then(({ data }) => { const m: Record<string, string> = {}; (data || []).forEach((a: any) => { m[String(a.id)] = a.code + " - " + a.name }); setAcctMap(m) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, acctOn])
  const cellText = (r: any, key: string): string => {
    switch (key) {
      case "bank": return r.bank_account_id ? (bankMap[String(r.bank_account_id)] || "") : ""
      case "reference": return r.reference || ""
      case "notes": return r.notes || ""
      case "expense": return r.expense_account_id ? (acctMap[String(r.expense_account_id)] || "") : ""
      case "party_code": return r.party_code || ""
      case "phone": return r.party_phone || ""
      case "status": return r.status || ""
      case "created_by": return r.created_by || ""
      default: return ""
    }
  }
  // EXCEL-EXPORT: every payment matching the search (not only this page), ticked columns only
  const exportExcel = async (progress: (t: string) => void) => {
    const rows = await list.fetchAll(progress)
    if (rows.length === 0) { alert("No payments to export"); return }
    const cols = pickedCols(PAY_COLS, isOn, { payment_date: "date", amount: "money" }, ["amount"], { amount: `Amount (${baseCur})` })
    if (isOn("amount") && rows.some(isForeignCash)) cols.push({ key: "_cur", label: "Currency" }, { key: "_fc", label: "Amount (currency)", kind: "money" })
    downloadExcel({
      fileBase: "Payments_" + xToday(), title: "Supplier Payments",
      subtitle: search.trim() ? "Search: " + search.trim() : "All payments",
      sheets: [{ name: "Payments", cols, rows, totalsLabel: "Total (excl. reversed)", countInTotal: (r) => r.status !== "reversed",
        value: (r, k) => {
          switch (k) {
            case "payment_no": return r.payment_no
            case "payment_date": return r.payment_date
            case "supplier": return r.party_name || ""
            case "amount": return Number(r.amount) || 0
            case "payment_method": return r.payment_method || ""
            case "_cur": return isForeignCash(r) ? r.currency_code : ""
            case "_fc": return isForeignCash(r) ? Number(r.amount_fc ?? 0) : ""
            default: return cellText(r, k)
          }
        } }],
    })
  }
  const loading = list.loading
  // Name / phone of the suppliers on the current page (rows and WhatsApp use it)
  const supplierMap = useMemo(() => {
    const m: Record<number, { name: string; phone: string; code?: string }> = {}
    payments.forEach((r: any) => { m[r.party_id] = { name: r.party_name || "", phone: r.party_phone || "", code: r.party_code || "" } })
    return m
  }, [payments])
  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string } | null>(null)
  const [reverseTarget, setReverseTarget] = useState<any>(null)
  const [reversing, setReversing] = useState(false)
  // REVERSAL-DATE: the user chooses the date the reversal is posted on (default = date of the document)
  const [reverseDate, setReverseDate] = useState("")
  const reverseToday = () => activeCompanyToday()
  const reverseMax = (docDate: string) => (docDate > reverseToday() ? docDate : reverseToday())
  const reverseDateBad = (docDate: string) => !/^\d{4}-\d{2}-\d{2}$/.test(reverseDate) || reverseDate < docDate || reverseDate > reverseMax(docDate)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (banner?.type === "success") {
      const t = setTimeout(() => setBanner(null), 8000)
      return () => clearTimeout(t)
    }
    return undefined
  }, [banner])

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) setCompanyId(cid)
    })
  }, [])

  const sortedFiltered = payments
  const totalPayments = list.summary?.total ?? list.total
  const totalAmount = Number(list.summary?.sum_amount) || 0

  const handleSort = (field: SortField) => {
    if (sortField === field) setSortDir(prev => prev === "asc" ? "desc" : "asc")
    else { setSortField(field); setSortDir("asc") }
  }
  const getSortIcon = (field: SortField) => {
    if (sortField !== field) return <ArrowUpDown size={12} style={{ opacity: 0.5 }} />
    return sortDir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />
  }

  const handleReverse = (paymentId: number) => {
    const pay = payments.find(p => p.id === paymentId)
    if (pay) { setReverseTarget(pay); setReverseDate(String(pay.payment_date || "").slice(0, 10)) }
  }

  const friendlyReverseError = (msg: string) => {
    const m = (msg || "").toLowerCase()
    if (m.includes("already been reversed")) return "This payment has already been reversed. Please refresh the page to see its current status."
    if (m.includes("not found")) return "This payment could not be found. Please refresh the page and try again."
    if (m.includes("cannot be reversed") || m.includes("only supplier payments")) return msg
    return `The payment could not be reversed. ${msg || "Please try again."}`
  }

  const confirmReverse = async () => {
    if (!reverseTarget || reversing) return
    const pay = reverseTarget
    if (reverseDateBad(String(pay.payment_date || "").slice(0, 10))) return
    setReversing(true)
    const { error } = await supabase.rpc('reverse_vendor_payment', { p_payment_id: pay.id, p_company_id: companyId, p_reversal_date: reverseDate })
    setReversing(false)
    setReverseTarget(null)
    if (error) {
      setBanner({ type: "error", text: friendlyReverseError(error.message) })
      return
    }
    setBanner({ type: "success", text: `Payment ${pay.payment_no} has been reversed. The supplier ledger and balances are updated.` })
    list.reload()
  }

  const dialCodes = usePartyDialCodes("suppliers", payments.map((r: any) => r.party_id))

  const sendWhatsApp = (pay: any) => {
    const supp = supplierMap[pay.party_id]
    if (!supp?.phone) { setBanner({ type: "error", text: "This supplier has no phone number on file, so the WhatsApp message could not be sent." }); return }
    sendWhatsAppWithLink({
      secureOn: hasFeature(SHARE_FEATURE),
      docType: "payment",
      docId: pay.id,
      onError: (message) => setBanner({ type: "error", text: message }),
      build: (paymentLink) => {
        const msg = composeMessage(supp.name, `Your payment ${pay.payment_no} of ${cashAmountText(pay)} has been recorded.`,
          [`View online: ${paymentLink}`, `Date: ${showDate(pay.payment_date)}`])
        return getWhatsAppLink(supp.phone, msg, dialCodes[pay.party_id])
      },
    })
  }

  const thStyle: React.CSSProperties = { padding: "12px 16px", background: "var(--card-hover)", borderBottom: "1px solid var(--border)", fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--text-muted)", whiteSpace: "nowrap", userSelect: "none" }
  const tdStyle: React.CSSProperties = { padding: "12px 16px", borderBottom: "1px solid var(--border)", fontSize: 13, verticalAlign: "middle" }

  const SortTh = ({ field, children, style }: { field: SortField; children: React.ReactNode; style?: React.CSSProperties }) => (
    <th style={{ ...thStyle, ...style }}>
      <button onClick={() => handleSort(field)} style={{ background: "none", border: "none", cursor: "pointer", font: "inherit", fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--text-muted)", display: "inline-flex", alignItems: "center", gap: 4, padding: 0, whiteSpace: "nowrap" }}>
        {children} {getSortIcon(field)}
      </button>
    </th>
  )

  // Shared "more actions" list, used by both the desktop table row and the mobile card
  const rowOverflowActions = (pay: any, isReversed: boolean) => [
    {
      key: "reverse",
      label: "Reverse",
      color: "#F59E0B",
      hidden: !(canEdit && !isReversed),
      icon: <Undo2 size={14} />,
      onClick: () => handleReverse(pay.id),
    },
  ]

  if (!role) return <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)" }}>Loading</div>
  if (!canView) return <div style={{ padding: 24, textAlign: "center", color: "var(--text)" }}><h2>Access Denied</h2></div>

  return (
    <div className="page-wrap" style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        @keyframes shimmer { 0% { opacity: 0.4; } 50% { opacity: 0.8; } 100% { opacity: 0.4; } }
        .pay-table { width: 100%; border-collapse: collapse; }
        .pay-table tbody tr:last-child td { border-bottom: none; }
        .pay-table tbody tr:hover td { background: var(--card-hover); }
        .btn-icon { background: transparent; border: 1.5px solid var(--border); color: var(--text-muted); padding: 5px; border-radius: 6px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; line-height: 1; }
        .btn-icon:hover { background: var(--card-hover); }
        .search-input { width: 100%; height: 38px; border: 1.5px solid var(--border); border-radius: 8px; padding: 0 12px 0 36px; font-size: 13px; background: var(--card); color: var(--text); outline: none; box-sizing: border-box; }
        .search-input:focus { border-color: var(--primary); }
        .summary-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 20px; }
        .summary-item { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 16px; }
        .summary-label { font-size: 10px; font-weight: 700; text-transform: uppercase; color: var(--text-muted); margin-bottom: 4px; }
        .summary-value { font-size: 22px; font-weight: 800; color: var(--text); }
        .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; overflow: hidden; box-shadow: var(--shadow-sm); }
        .table-scroll { overflow-x: auto; scrollbar-width: thin; scrollbar-color: var(--border) transparent; }
        .table-scroll::-webkit-scrollbar { height: 4px; }
        .table-scroll::-webkit-scrollbar-thumb { background: var(--border); border-radius: 2px; }
        .pay-table { min-width: 700px; }
        .badge { padding: 2px 8px; border-radius: 100px; font-size: 11px; font-weight: 600; display: inline-block; }
        .badge-reversed { background: rgba(148,163,184,0.15); color: #94a3b8; border: 1px solid rgba(148,163,184,0.3); }
        .badge-edited { background: rgba(59,130,246,0.15); color: #3b82f6; border: 1px solid rgba(59,130,246,0.3); }
        @media (max-width: 480px) { .page-wrap { padding: 12px !important; } .summary-grid { grid-template-columns: repeat(2, 1fr) !important; } }

        /* -- Mobile card list: hidden by default (desktop/tablet shows the table) -- */
        .pay-cards { display: none; flex-direction: column; gap: 10px; }
        .pay-card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; box-shadow: var(--shadow-sm); }
        .pay-card-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
        .pay-card-no { font-size: 13px; font-weight: 700; color: var(--primary); }
        .pay-card-date { font-size: 12px; color: var(--text-muted); margin-top: 2px; }
        .pay-card-amt { font-size: 15px; font-weight: 800; white-space: nowrap; text-align: right; }
        .pay-card-name { font-size: 14px; color: var(--text); margin-top: 6px; }
        .pay-card-meta { display: flex; justify-content: space-between; align-items: center; margin-top: 6px; font-size: 12px; color: var(--text-muted); }
        .pay-card-actions { display: flex; justify-content: flex-end; align-items: center; gap: 6px; margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--border); }
        .pay-card-empty { text-align: center; color: var(--text-muted); padding: 32px 16px; background: var(--card); border: 1px solid var(--border); border-radius: 12px; }

        @media (max-width: 640px) {
          .desktop-table { display: none; }
          .pay-cards { display: flex; }
        }
      `}</style>

      <div className="oa-list-header">
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>💳 Payments</h1>
          <p style={{ fontSize: 13, color: "var(--text-muted)", margin: 0 }}>{canEdit ? "Record supplier payments" : "View payments"}</p>
        </div>
        {canEdit && (
          <div className="oa-list-actions">
            <button className="oa-btn" onClick={() => router.push("/dashboard/receipts/apply-advance?type=supplier")}>
              Apply Advance
            </button>
            <button className="oa-btn oa-btn-primary" onClick={() => router.push("/dashboard/payments/new")}>
              <Plus size={16} /> New Payment
            </button>
          </div>
        )}
      </div>

      {banner && (
        <div style={{ background: "var(--card)", border: `1px solid ${banner.type === "success" ? "var(--success)" : "var(--danger)"}`, color: "var(--text)", padding: "10px 14px", borderRadius: 8, marginBottom: 16, fontSize: 13, display: "flex", alignItems: "center", gap: 8 }}>
          {banner.type === "success" ? <CheckCircle size={16} style={{ color: "var(--success)", flexShrink: 0 }} /> : <AlertCircle size={16} style={{ color: "var(--danger)", flexShrink: 0 }} />}
          <span style={{ flex: 1 }}>{banner.text}</span>
          <button onClick={() => setBanner(null)} aria-label="Dismiss" style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)", display: "inline-flex", padding: 0 }}><X size={14} /></button>
        </div>
      )}

      <div className="summary-grid">
        <div className="summary-item"><div className="summary-label">Total Payments</div><div className="summary-value">{totalPayments}</div></div>
        <div className="summary-item"><div className="summary-label">Total Amount (excl. reversed)</div><div className="summary-value" style={{ color: "#10B981", fontVariantNumeric: "tabular-nums" }}><CurrencyTag size={12} />{fmtMoney(totalAmount)}</div></div>
      </div>

      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 16 }}>
        <div style={{ position: "relative", flex: "1 1 240px", maxWidth: 320 }}>
          <Search size={16} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
          <input className="search-input" placeholder="Search by payment # or supplier..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <ColumnPicker cols={PAY_COLS} isOn={isOn} onToggle={colPick.toggle} onReset={colPick.reset} isDefault={colPick.isDefault} />
        <ExcelButton onExport={exportExcel} disabled={list.total === 0} />
      </div>

      <div className="card desktop-table">
        <div className="table-scroll">
          <table className="pay-table" style={{ minWidth: 700 + extraOn.length * 150 }}>
            <colgroup>
              {isOn("payment_no") && <col style={{ width: 130 }} />}{isOn("payment_date") && <col style={{ width: 100 }} />}{isOn("supplier") && <col />}{isOn("amount") && <col style={{ width: 120 }} />}{isOn("payment_method") && <col style={{ width: 110 }} />}{extraOn.map(c => <col key={c.key} style={{ width: 150 }} />)}<col style={{ width: 130 }} />
            </colgroup>
            <thead>
              <tr>
                {isOn("payment_no") && <SortTh field="payment_no">Payment #</SortTh>}
                {isOn("payment_date") && <SortTh field="payment_date">Date</SortTh>}
                {isOn("supplier") && <SortTh field="supplier" style={{ textAlign: "left" }}>Supplier</SortTh>}
                {isOn("amount") && <SortTh field="amount" style={{ textAlign: "right" }}>Amount (<Cur />)</SortTh>}
                {isOn("payment_method") && <SortTh field="payment_method" style={{ textAlign: "center" }}>Method</SortTh>}
                {extraOn.map(c => <th key={c.key} style={{ ...thStyle, textAlign: "left" }}>{c.label}</th>)}
                <th style={{ ...thStyle, textAlign: "center" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                [1,2,3,4,5].map(i => <SkeletonRow key={i} />)
              ) : sortedFiltered.length === 0 ? (
                <tr><td colSpan={colCount} style={{ ...tdStyle, textAlign: "center", color: "var(--text-muted)", padding: 40 }}>No payments found.</td></tr>
              ) : (
                sortedFiltered.map((pay) => {
                  const supp = supplierMap[pay.party_id]
                  const suppName = supp?.name || "-"
                  const isReversed = pay.status === 'reversed'
                  const isEdited = pay.status === 'edited'
                  return (
                    <tr key={pay.id} style={{ opacity: isReversed ? 0.6 : 1 }}>
                      {isOn("payment_no") && (
                        <td style={tdStyle}>
                          <span style={{ fontWeight: 600, color: "var(--primary)" }}>{pay.payment_no}</span>
                          {isReversed && <span className="badge badge-reversed" style={{ marginLeft: 6 }}>Reversed</span>}
                          {isEdited && <span className="badge badge-edited" style={{ marginLeft: 6 }}>Edited</span>}
                        </td>
                      )}
                      {isOn("payment_date") && (
                        <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>{showDate(pay.payment_date)}</td>
                      )}
                      {isOn("supplier") && (
                        <td style={{ ...tdStyle, maxWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{suppName}</td>
                      )}
                      {isOn("amount") && (
                        <td style={{ ...tdStyle, textAlign: "right", fontWeight: 600, color: isReversed ? "var(--text-muted)" : "#10B981", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}><CashAmount doc={pay} /></td>
                      )}
                      {isOn("payment_method") && (
                        <td style={{ ...tdStyle, textAlign: "center", whiteSpace: "nowrap" }}>{pay.payment_method || "-"}</td>
                      )}
                      {extraOn.map(c => { const v = cellText(pay, c.key); return <td key={c.key} title={v} style={{ ...tdStyle, maxWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{v || "-"}</td> })}
                      <td style={{ ...tdStyle, textAlign: "center" }}>
                        <div style={{ display: "flex", gap: 4, justifyContent: "center", alignItems: "center" }}>
                          <ActionSlots
                            slot1={{
                              icon: <Eye size={13} />,
                              title: "View",
                              onClick: () => router.push(`/dashboard/payments/${pay.id}`),
                            }}
                            slot2={(canEdit && !isReversed) ? {
                              icon: <Edit size={13} />,
                              title: "Edit",
                              onClick: () => router.push(`/dashboard/payments/new?id=${pay.id}`),
                            } : null}
                            slot3={hasFeature("whatsapp_invoice") ? {
                              icon: WhatsAppIcon,
                              title: "Send via WhatsApp",
                              color: "#25D366",
                              onClick: () => sendWhatsApp(pay),
                            } : null}
                            overflow={rowOverflowActions(pay, isReversed)}
                          />
                          {isReversed && <span style={{ fontSize: 11, color: "var(--text-muted)" }}>Reversed</span>}
                        </div>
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
      <div className="pay-cards">
        {loading ? (
          [1, 2, 3, 4].map(i => (
            <div className="pay-card" key={i}>
              <div style={{ width: "55%", height: 14, background: "var(--bg-soft)", borderRadius: 4, animation: "shimmer 1.5s ease-in-out infinite", marginBottom: 8 }} />
              <div style={{ width: "35%", height: 12, background: "var(--bg-soft)", borderRadius: 4, animation: "shimmer 1.5s ease-in-out infinite" }} />
            </div>
          ))
        ) : sortedFiltered.length === 0 ? (
          <div className="pay-card-empty">No payments found.</div>
        ) : (
          sortedFiltered.map((pay) => {
            const supp = supplierMap[pay.party_id]
            const suppName = supp?.name || "-"
            const isReversed = pay.status === 'reversed'
            const isEdited = pay.status === 'edited'
            return (
              <div key={pay.id} className="pay-card" style={{ opacity: isReversed ? 0.6 : 1 }}>
                <div className="pay-card-top">
                  <div>
                    <div className="pay-card-no">
                      {pay.payment_no}
                      {isReversed && <span className="badge badge-reversed" style={{ marginLeft: 6 }}>Reversed</span>}
                      {isEdited && <span className="badge badge-edited" style={{ marginLeft: 6 }}>Edited</span>}
                    </div>
                    <div className="pay-card-date">{showDate(pay.payment_date)}</div>
                  </div>
                  <div className="pay-card-amt" style={{ color: isReversed ? "var(--text-muted)" : "#10B981" }}>
                    <CashAmount doc={pay} card />
                  </div>
                </div>
                <div className="pay-card-name">{suppName}</div>
                <div className="pay-card-meta">
                  <span>{pay.payment_method || "-"}</span>
                </div>
                {extraOn.map(c => { const v = cellText(pay, c.key); return v ? <div key={c.key} style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4, wordBreak: "break-word" }}><span style={{ fontWeight: 600 }}>{c.label}:</span> {v}</div> : null })}
                <div className="pay-card-actions">
                  <ActionSlots
                    slot1={{
                      icon: <Eye size={13} />,
                      title: "View",
                      onClick: () => router.push(`/dashboard/payments/${pay.id}`),
                    }}
                    slot2={(canEdit && !isReversed) ? {
                      icon: <Edit size={13} />,
                      title: "Edit",
                      onClick: () => router.push(`/dashboard/payments/new?id=${pay.id}`),
                    } : null}
                    slot3={hasFeature("whatsapp_invoice") ? {
                      icon: WhatsAppIcon,
                      title: "Send via WhatsApp",
                      color: "#25D366",
                      onClick: () => sendWhatsApp(pay),
                    } : null}
                    overflow={rowOverflowActions(pay, isReversed)}
                  />
                </div>
              </div>
            )
          })
        )}
      </div>

      <ListPager page={list.page} pageSize={list.pageSize} total={list.total} fetching={list.fetching}
        onPage={list.setPage} onPageSize={list.setPageSize} />
      {list.error && <div style={{ marginTop: 10, color: "#EF4444", fontSize: 13 }}>{list.error}</div>}
      {reverseTarget && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000 }} onClick={() => { if (!reversing) setReverseTarget(null) }}>
          <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, padding: 24, maxWidth: 440, width: "90%", boxShadow: "0 12px 32px rgba(0,0,0,0.3)" }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: "0 0 12px 0", fontSize: 16, fontWeight: 700, color: "var(--text)" }}>Reverse Payment?</h3>
            <p style={{ fontSize: 13, color: "var(--text)", margin: "0 0 10px 0", lineHeight: 1.5 }}>
              You are about to reverse payment <strong>{reverseTarget.payment_no}</strong> to <strong>{supplierMap[reverseTarget.party_id]?.name || "this supplier"}</strong> for <strong>{cashAmountText(reverseTarget)}</strong>.
            </p>
            <p style={{ fontSize: 13, color: "var(--text-muted)", margin: "0 0 20px 0", lineHeight: 1.5 }}>
              A reversing journal entry will be posted, and the supplier balance and any bills paid by this payment will be restored. The original entry is kept for audit.
            </p>
            <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--text-muted)", margin: "0 0 6px 0" }}>Reversal date</label>
            <DateField value={reverseDate} min={String(reverseTarget.payment_date || "").slice(0, 10)} max={reverseMax(String(reverseTarget.payment_date || "").slice(0, 10))} onChange={(e) => setReverseDate(e.target.value)} disabled={reversing}
              style={{ width: "100%", boxSizing: "border-box", padding: "8px 10px", fontSize: 16, border: "1px solid var(--border)", borderRadius: 8, background: "var(--card)", color: "var(--text)", marginBottom: 6 }} />
            <p style={{ fontSize: 11.5, color: "var(--text-muted)", margin: "0 0 18px 0", lineHeight: 1.4 }}>The reversal is posted on this date. It starts at the payment date; change it only if the reversal belongs to a later date.</p>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button className="oa-btn" onClick={() => setReverseTarget(null)} disabled={reversing}>Cancel</button>
              <button className="oa-btn oa-btn-primary" onClick={confirmReverse} disabled={reversing || reverseDateBad(String(reverseTarget.payment_date || "").slice(0, 10))}>{reversing ? "Reversing..." : "Reverse Payment"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}