"use client"

import DateField from "@/components/DateField"
import { showDate } from "@/lib/dates"
import { usePartyDialCodes } from "@/lib/usePartyDialCodes"
import { useState, useEffect, useMemo } from "react"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
import Cur from "@/components/Cur"
import { searchMatches } from "@/lib/searchMatch"
import { useRouter } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { Plus, Eye, Edit, Search, ArrowUpDown, ArrowUp, ArrowDown, FileText, Send, Undo2, Receipt } from "lucide-react"
import { useRole } from "@/contexts/RoleContext"
import { usePlan } from "@/contexts/PlanContext"
import { sendWhatsAppWithLink } from "@/lib/shareLinkClient"
import { getWhatsAppLink, composeMessage } from "@/lib/whatsapp"
import { generateInvoicePDF } from "@/lib/pdf/invoicePDF"
import { useInvoiceOptions } from "@/lib/useInvoiceOptions"
import { generateCashSaleSlipPDF, openCashSaleSlip, SlipWidth } from "@/lib/pdf/cashSaleSlipPDF"
import { useCompany } from "@/contexts/CompanyContext"
import ActionSlots from "@/components/ActionSlots"
import CashSaleReturnModal from "@/components/CashSaleReturnModal"
import { round2, fmtMoney, fmtRate } from "@/lib/money"
import CurrencyTag from "@/components/CurrencyTag"
import ListPager from "@/components/ListPager"
import { useServerList } from "@/hooks/useServerList"
import ColumnPicker from "@/components/ColumnPicker"
import { useColumnPicker } from "@/lib/useColumnPicker"
import ExcelButton from "@/components/ExcelButton"
import { downloadExcel, pickedCols, xToday } from "@/lib/excelExport"

// COLUMN-PICKER: columns a user can show or hide. The first four are the original columns (all ON by default).
const CS_COLS = [
  { key: "sale_no", label: "Sale No", defaultOn: true },
  { key: "date", label: "Date", defaultOn: true },
  { key: "customer", label: "Customer", defaultOn: true },
  { key: "amount", label: "Amount", defaultOn: true },
  { key: "status", label: "Status", defaultOn: false },
  { key: "gross", label: "Total before discount", defaultOn: false },
  { key: "discount", label: "Discount", defaultOn: false },
  { key: "received", label: "Received", defaultOn: false },
  { key: "due", label: "Due", defaultOn: false },
  { key: "reference", label: "Reference", defaultOn: false },
  { key: "notes", label: "Notes", defaultOn: false },
  { key: "party_code", label: "Customer code", defaultOn: false },
  { key: "phone", label: "Customer phone", defaultOn: false },
  { key: "created_by", label: "Created by", defaultOn: false },
]
const CS_MONEY = ["amount", "gross", "discount", "received", "due"]

type SortField = "sale_no" | "date" | "customer" | "total"
type SortDir = "asc" | "desc"
type StatusFilter = "all" | "paid" | "partial" | "returned"
type DatePreset = "all" | "today" | "this_month" | "last_month" | "custom"

const PAGE_SIZE = 50
const WALK_IN = "Walk‑in Customer"

const pad2 = (n: number) => String(n).padStart(2, "0")
const isoDate = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`

// Money figures for one cash sale. `total` is the gross (before discount).
function saleFigures(sale: any) {
  const net = round2((sale.total || 0) - (sale.discount_amount || 0))
  const received = round2(sale.amount_received ?? sale.total ?? 0)
  const due = Math.max(0, round2(net - received))
  const returned = sale.status === "returned"
  const key: "paid" | "partial" | "returned" = returned ? "returned" : (due > 0 ? "partial" : "paid")
  return { net, received, due, key }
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
          <div style={{
            width: w === 999 ? "70%" : w,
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

export default function CashSalesListPage() {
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

  const [returnSale, setReturnSale] = useState<any | null>(null)
  const [search, setSearch] = useState("")
  const [sortField, setSortField] = useState<SortField>("date")
  const [sortDir, setSortDir] = useState<SortDir>("desc")
  const [companyId, setCompanyId] = useState("")
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all")
  const [datePreset, setDatePreset] = useState<DatePreset>("all")
  const [dateFrom, setDateFrom] = useState("")
  const [dateTo, setDateTo] = useState("")
  const [todayStats, setTodayStats] = useState<{ count: number; amount: number }>({ count: 0, amount: 0 })


  const { companyId: ctxCompanyId, companyName, companyTagline, logoUrl } = useCompany()
  const invOpts = useInvoiceOptions()

  // Company: use the one provided by the dashboard; fall back to the login token.
  useEffect(() => {
    if (ctxCompanyId) { setCompanyId(ctxCompanyId); return }
    supabase.auth.getUser().then(({ data: { user } }) => {
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) setCompanyId(cid)
    })
  }, [ctxCompanyId])

  // Date range sent to the database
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

  // One page at a time - search, dates, status, sorting and paging all run in the database
  const list = useServerList({
    supabase, enabled: !!role && canView,
    pageFn: "get_cash_sale_page", summaryFn: "get_cash_sale_summary",
    filters: { p_from: range.from || null, p_to: range.to || null, p_key: statusFilter === "all" ? null : statusFilter },
    search,
    sort: sortField === "customer" ? "party" : sortField, dir: sortDir,
  })
  const sales = list.rows
  const loading = list.loading
  // COLUMN-PICKER: which columns are shown (remembered in this browser, per company)
  const colPick = useColumnPicker("cash_sales", CS_COLS, ctxCompanyId)
  const isOn = colPick.isOn
  const extraOn = CS_COLS.slice(4).filter(c => isOn(c.key))
  const colCount = CS_COLS.slice(0, 4).filter(c => isOn(c.key)).length + extraOn.length + 1
  const csValue = (s: any, key: string): string | number => {
    const f = saleFigures(s)
    switch (key) {
      case "sale_no": return s.sale_no
      case "date": return s.date
      case "customer": return s.party_id ? (s.party_name || "") : WALK_IN
      case "amount": return f.net
      case "status": return STATUS_STYLE[f.key]?.label || ""
      case "gross": return Number(s.total) || 0
      case "discount": return Number(s.discount_amount) || 0
      case "received": return f.received
      case "due": return f.due
      case "reference": return s.reference || ""
      case "notes": return s.notes || ""
      case "party_code": return s.party_code || ""
      case "phone": return s.party_phone || ""
      case "created_by": return s.created_by || ""
      default: return ""
    }
  }
  const csShow = (s: any, key: string): string => { const v = csValue(s, key); return typeof v === "number" ? fmtMoney(v) : v }
  // EXCEL-EXPORT: every cash sale matching search + dates + status (not only this page), ticked columns only
  const exportExcel = async (progress: (t: string) => void) => {
    const rows = await list.fetchAll(progress)
    if (rows.length === 0) { alert("No cash sales to export"); return }
    const kinds: Record<string, any> = { date: "date" }
    CS_MONEY.forEach(k => { kinds[k] = "money" })
    const cols = pickedCols(CS_COLS, isOn, kinds, CS_MONEY, { amount: `Amount (${baseCur})` })
    const parts: string[] = []
    if (range.from || range.to) parts.push("Period: " + (range.from || "start") + " to " + (range.to || "today"))
    if (statusFilter !== "all") parts.push("Status: " + statusFilter)
    if (search.trim()) parts.push("Search: " + search.trim())
    downloadExcel({
      fileBase: "Cash_Sales_" + xToday(), title: "Cash Sales", subtitle: parts.join("   |   ") || "All",
      sheets: [{ name: "Cash Sales", cols, rows, totalsLabel: "Total (excl. returned)", countInTotal: (s) => s.status !== "returned", value: csValue }],
    })
  }
  // Name / phone of the customers on the current page (rows, WhatsApp and PDF use it)
  const customerMap = useMemo(() => {
    const m: Record<number, { name: string; phone: string; code?: string }> = {}
    sales.forEach((s: any) => { m[s.party_id] = { name: s.party_name || "", phone: s.party_phone || "", code: s.party_code || "" } })
    return m
  }, [sales])

  // "Today" card is independent of the filters above
  useEffect(() => {
    if (!role || !canView || !companyId) return
    supabase
      .from("cash_sales")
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
  }, [role, canView, companyId, sales])

  // Chip counts and cards come from the database summary (they cover every page, not just this one)
  const summary = list.summary
  const counts = { all: summary?.base_count ?? 0, paid: summary?.paid ?? 0, partial: summary?.partial ?? 0, returned: summary?.returned ?? 0 }
  const visibleRows = sales
  const totalSales = summary?.active_count ?? 0
  const netAmount = Number(summary?.net_amount) || 0
  const totalDue = Number(summary?.total_due) || 0

  const handleSort = (field: SortField) => {
    if (sortField === field) setSortDir(prev => prev === "asc" ? "desc" : "asc")
    else { setSortField(field); setSortDir("asc") }
  }

  const getSortIcon = (field: SortField) => {
    if (sortField !== field) return <ArrowUpDown size={12} style={{ opacity: 0.5 }} />
    return sortDir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />
  }

  const dialCodes = usePartyDialCodes("customers", sales.map((s: any) => s.party_id))

  const sendWhatsApp = (sale: any) => {
    const cust = customerMap[sale.party_id]
    if (!cust?.phone) { alert("No phone number."); return }
    // Secret link: opens without a login and can be stopped later
    sendWhatsAppWithLink({ secureOn: true, docType: "cash_sale", docId: sale.id, build: (link) => {
    const message = composeMessage(cust.name, `Your cash sale ${sale.sale_no} of ${baseCur} ${fmtMoney(saleFigures(sale).net)} has been recorded.`,
      [`View online: ${link}`, `Date: ${showDate(sale.date)}`])
    return getWhatsAppLink(cust.phone, message, dialCodes[sale.party_id])
    } })
  }

  const handlePrintPDF = async (sale: any) => {
    try {
      // Fetch customer data (already in map, but we need full object for PDF)
      const cust = customerMap[sale.party_id]
      const customer = cust ? { name: cust.name, code: "", phone: cust.phone } : undefined

      // Fetch line items
      const { data: items } = await supabase
        .from("cash_sale_items")
        .select("*")
        .eq("cash_sale_id", sale.id)
        .eq("company_id", companyId)

      // Enrich with product images if any
      let enrichedItems = items || []
      if (enrichedItems.length > 0) {
        const productIds = enrichedItems.map((i: any) => i.product_id).filter((id: any) => id != null)
        if (productIds.length > 0) {
          const { data: products } = await supabase.from("products")
            .select("id, code, name, image_path").in("id", productIds)
          const productMap: Record<number, any> = {}
          if (products) products.forEach((p: any) => { productMap[p.id] = p })
          enrichedItems = enrichedItems.map((item: any) => {
            const prod = productMap[item.product_id]
            return {
              ...item,
              product_code: prod?.code || "",
              product_name: prod?.name || "",
              product_image: prod?.image_path || null
            }
          })
        }
      }

      const subTotal = enrichedItems.reduce((s: number, i: any) => s + (i.total || 0), 0)

      const pdfData = {
        title: "INVOICE", // STAGE-B: cash sales carry no tax, so no tax-invoice title
        companyName: companyName || "",
        companyAddress: "",
        companyPhone: "",
        companyEmail: "",
        companyTagline: companyTagline || "",
        logoUrl,
        hideLogo: invOpts.hideLogo,
        showNtnStrn: invOpts.showNtnStrn,
        companyNtn: invOpts.companyNtn,
        companyStrn: invOpts.companyStrn,
        businessType: "",
        invoiceNo: sale.sale_no,
        date: sale.date,
        dueDate: sale.date,
        customerName: customer?.name || "Walk‑in Customer",
        customerAddress: "",
        customerPhone: customer?.phone || "",
        customerEmail: "",
        paymentTerms: null,
        notes: sale.notes || null,
        createdBy: sale.created_by || "—",
        status: "Paid",
        items: enrichedItems.map((item: any) => ({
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
        subtotal: subTotal,
        total: sale.total,
        totalTax: 0,
        paid: sale.total,
        balanceDue: 0,
        hideTerms: true,
      }

      const doc = await generateInvoicePDF(pdfData)
      doc.save(`CashSale_${sale.sale_no}.pdf`)
    } catch (err) {
      alert("Failed to generate PDF. Please try again.")
      console.error(err)
    }
  }

  const handlePrintSlip = async (sale: any, width: SlipWidth) => {
    try {
      await openCashSaleSlip(async () => {
        const cust = customerMap[sale.party_id]
        const { data: items } = await supabase
          .from("cash_sale_items")
          .select("*")
          .eq("cash_sale_id", sale.id)
          .eq("company_id", companyId)

        const rows: any[] = items || []
        const productIds = rows.map((i: any) => i.product_id).filter((id: any) => id != null)
        const productMap: Record<number, any> = {}
        if (productIds.length > 0) {
          const { data: products } = await supabase.from("products")
            .select("id, name").in("id", productIds)
          if (products) products.forEach((p: any) => { productMap[p.id] = p })
        }

        const f = saleFigures(sale)
        return generateCashSaleSlipPDF({
          companyName: companyName || "",
          companyTagline: companyTagline || "",
          logoUrl,
          saleNo: sale.sale_no,
          date: sale.date,
          customerName: cust?.name || "Walk-in Customer",
          returned: f.key === "returned",
          items: rows.map((item: any) => ({
            name: productMap[item.product_id]?.name || item.description || "",
            qty: item.qty || 0,
            rate: item.unit_price || 0,
            total: item.total || 0,
          })),
          subtotal: round2(sale.total || 0),
          discount: round2(sale.discount_amount || 0),
          net: f.net,
          received: f.received,
          due: f.due,
        }, width)
      }, `CashSaleSlip_${sale.sale_no}.pdf`)
    } catch (err) {
      alert("Failed to generate the slip. Please try again.")
      console.error(err)
    }
  }

  if (!role) return <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)" }}>Loading…</div>
  if (!canView) return <div style={{ padding: 24, textAlign: "center", color: "var(--text)" }}><h2>Access Denied</h2></div>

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

  const StatusBadge = ({ k }: { k: string }) => {
    if (k === "paid") return null // the normal case needs no badge
    const st = STATUS_STYLE[k]
    return (
      <span style={{ fontSize: 10, fontWeight: 700, color: st.color, border: `1px solid ${st.color}`, borderRadius: 4, padding: "1px 6px", whiteSpace: "nowrap" }}>
        {st.label.toUpperCase()}
      </span>
    )
  }

  const renderActions = (sale: any, cust: any) => (
    <ActionSlots
      slot1={{
        icon: <Eye size={13} />,
        title: "View",
        onClick: () => router.push(`/dashboard/cash-sales/${sale.id}`),
      }}
      slot2={sale.status === "returned" ? null : {
        icon: <Edit size={13} />,
        title: "Edit",
        onClick: () => router.push(`/dashboard/cash-sales/new?id=${sale.id}`),
      }}
      slot3={(hasFeature("whatsapp_invoice") && cust?.phone) ? {
        icon: <Send size={13} />,
        title: "Send WhatsApp",
        color: "#25D366",
        onClick: () => sendWhatsApp(sale),
      } : null}
      overflow={[
        {
          key: "return",
          label: "Return cash sale",
          color: "#EF4444",
          hidden: !(canEdit && sale.status !== "returned"),
          icon: <Undo2 size={14} />,
          onClick: () => setReturnSale(sale),
        },
        {
          key: "pdf",
          label: "PDF",
          icon: <FileText size={14} />,
          onClick: () => handlePrintPDF(sale),
        },
        {
          key: "slip80",
          label: "Slip 80 mm",
          hidden: !hasFeature("thermal_slip"),
          icon: <Receipt size={14} />,
          onClick: () => handlePrintSlip(sale, 80),
        },
        {
          key: "slip58",
          label: "Slip 58 mm",
          hidden: !hasFeature("thermal_slip"),
          icon: <Receipt size={14} />,
          onClick: () => handlePrintSlip(sale, 58),
        },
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
        @keyframes shimmer {
          0%   { opacity: 0.4; }
          50%  { opacity: 0.8; }
          100% { opacity: 0.4; }
        }
        .cs-table { width: 100%; border-collapse: collapse; }
        .cs-table tbody tr:last-child td { border-bottom: none; }
        .cs-table tbody tr:hover td { background: var(--card-hover); }
        .cs-table tbody tr.cs-row { cursor: pointer; }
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
        .cs-select, .cs-date {
          height: 38px; border: 1.5px solid var(--border); border-radius: 8px;
          padding: 0 10px; font-size: 13px; background: var(--card); color: var(--text);
          outline: none; box-sizing: border-box;
        }
        .cs-select:focus, .cs-date:focus { border-color: var(--primary); }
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
        .summary-sub { font-size: 11px; color: var(--text-muted); margin-top: 2px; }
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
        .cs-table { min-width: 650px; }

        .header-row { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; flex-wrap: wrap; gap: 12px; }

        .cs-filters { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
        .cs-search { position: relative; flex: 1; min-width: 200px; max-width: 320px; }
        .cs-clear { background: none; border: none; color: var(--primary); font-size: 13px; font-weight: 600; cursor: pointer; padding: 8px 4px; white-space: nowrap; }
        .cs-clear:hover { text-decoration: underline; }

        /* Mobile card list: hidden by default (desktop/tablet shows the table) */
        .cs-cards { display: none; flex-direction: column; gap: 10px; }
        .cs-card-row {
          background: var(--card); border: 1px solid var(--border); border-radius: 12px;
          padding: 14px 16px; box-shadow: var(--shadow-sm); cursor: pointer;
        }
        .cs-card-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
        .cs-card-no { font-size: 15px; font-weight: 700; color: var(--primary); line-height: 1.3; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
        .cs-card-cust { font-size: 13px; color: var(--text); margin-top: 4px; }
        .cs-card-date { font-size: 12px; color: var(--text-muted); margin-top: 2px; }
        .cs-card-amount { font-size: 15px; font-weight: 800; white-space: nowrap; text-align: right; color: var(--text); }
        .cs-card-sub { font-size: 11px; font-weight: 600; text-align: right; margin-top: 2px; }
        .cs-card-actions { display: flex; justify-content: flex-end; gap: 4px; margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--border); }
        .cs-card-empty { text-align: center; color: var(--text-muted); padding: 32px 16px; background: var(--card); border: 1px solid var(--border); border-radius: 12px; }
        .cs-more { display: flex; justify-content: center; margin-top: 14px; }

        @media (max-width: 640px) {
          .page-wrap { padding: 12px !important; }
          .summary-grid { grid-template-columns: 1fr 1fr !important; }
          .summary-value { font-size: 18px; }
          .header-row { flex-direction: column; align-items: stretch; }
          .cs-search { max-width: 100%; min-width: 100%; }
          .cs-filters .cs-select, .cs-filters .cs-date { flex: 1; min-width: 120px; }
          .desktop-table { display: none; }
          .cs-cards { display: flex; }
        }
      `}</style>

      <div className="oa-list-header">
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>Cash Sales</h1>
          <p style={{ fontSize: 13, color: "var(--text-muted)", margin: 0 }}>Record of direct cash counter sales</p>
        </div>
        {canEdit && (
          <button className="oa-btn oa-btn-primary" onClick={() => router.push("/dashboard/cash-sales/new")}><Plus size={16} /> New Cash Sale</button>
        )}
      </div>

      <div className="summary-grid">
        <div className="summary-item">
          <div className="summary-label">Sales</div>
          <div className="summary-value">{totalSales}</div>
        </div>
        <div className="summary-item">
          <div className="summary-label">Net Sales</div>
          <div className="summary-value" style={{ color: "#10B981", fontVariantNumeric: "tabular-nums" }}><CurrencyTag size={12} />{fmtMoney(netAmount)}</div>
          <div className="summary-sub">after discount</div>
        </div>
        <div className="summary-item">
          <div className="summary-label">Outstanding Due</div>
          <div className="summary-value" style={{ color: totalDue > 0 ? "#F59E0B" : "var(--text)", fontVariantNumeric: "tabular-nums" }}><CurrencyTag size={12} />{fmtMoney(totalDue)}</div>
          <div className="summary-sub">partial sales</div>
        </div>
        <div className="summary-item">
          <div className="summary-label">Today</div>
          <div className="summary-value" style={{ color: "#10B981", fontVariantNumeric: "tabular-nums" }}><CurrencyTag size={12} />{fmtMoney(todayStats.amount)}</div>
          <div className="summary-sub">{todayStats.count} {todayStats.count === 1 ? "sale" : "sales"}</div>
        </div>
      </div>

      <div className="cs-filters">
        <div className="cs-search">
          <Search size={16} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
          <input className="input" placeholder="Search sale no, customer, phone…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className="cs-select" value={datePreset} onChange={(e) => setDatePreset(e.target.value as DatePreset)} aria-label="Date range">
          <option value="all">All time</option>
          <option value="today">Today</option>
          <option value="this_month">This month</option>
          <option value="last_month">Last month</option>
          <option value="custom">Custom range</option>
        </select>
        {datePreset === "custom" && (
          <>
            <DateField compact className="cs-date" value={dateFrom} max={dateTo || undefined} onChange={(e) => setDateFrom(e.target.value)} aria-label="From date" />
            <DateField compact className="cs-date" value={dateTo} min={dateFrom || undefined} onChange={(e) => setDateTo(e.target.value)} aria-label="To date" />
          </>
        )}
        <select className="cs-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)} aria-label="Status">
          {chips.map(c => (
            <option key={c.key} value={c.key}>{c.key === "all" ? "All statuses" : c.label} ({counts[c.key]})</option>
          ))}
        </select>
        {(search || datePreset !== "all" || statusFilter !== "all") && (
          <button type="button" className="cs-clear" onClick={() => { setSearch(""); setStatusFilter("all"); setDatePreset("all"); setDateFrom(""); setDateTo("") }}>
            Clear filters
          </button>
        )}
        <ColumnPicker cols={CS_COLS} isOn={isOn} onToggle={colPick.toggle} onReset={colPick.reset} isDefault={colPick.isDefault} />
        <ExcelButton onExport={exportExcel} disabled={list.total === 0} />
      </div>

      {/* Table (desktop / tablet) */}
      <div className="card desktop-table">
        <div className="table-scroll">
          <table className="cs-table" style={{ minWidth: 650 + extraOn.length * 140 }}>
            <colgroup>
              {isOn("sale_no") && <col style={{ width: 170 }} />}
              {isOn("date") && <col style={{ width: 110 }} />}
              {isOn("customer") && <col />}
              {isOn("amount") && <col style={{ width: 140 }} />}
              {extraOn.map(c => <col key={c.key} style={{ width: 140 }} />)}
              <col style={{ width: 160 }} />  {/* Actions */}
            </colgroup>
            <thead>
              <tr>
                {isOn("sale_no") && <SortTh field="sale_no">Sale No</SortTh>}
                {isOn("date") && <SortTh field="date">Date</SortTh>}
                {isOn("customer") && <SortTh field="customer" style={{ textAlign: "left" }}>Customer</SortTh>}
                {isOn("amount") && <SortTh field="total" style={{ textAlign: "right" }}>Amount (<Cur />)</SortTh>}
                {extraOn.map(c => <th key={c.key} style={{ ...thStyle, textAlign: CS_MONEY.includes(c.key) ? "right" : "left" }}>{c.label}</th>)}
                <th style={{ ...thStyle, textAlign: "center" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                [1, 2, 3, 4, 5].map(i => <SkeletonRow key={i} />)
              ) : visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={colCount} style={{ ...tdStyle, textAlign: "center", color: "var(--text-muted)", padding: 40 }}>
                    No cash sales found.
                  </td>
                </tr>
              ) : (
                visibleRows.map((sale) => {
                  const cust = customerMap[sale.party_id]
                  const custName = cust?.name || WALK_IN
                  const f = saleFigures(sale)
                  return (
                    <tr key={sale.id} className="cs-row" onClick={() => router.push(`/dashboard/cash-sales/${sale.id}`)}>
                      {isOn("sale_no") && (
                      <td style={tdStyle}>
                        <span style={{ fontWeight: 600, color: "var(--primary)", marginRight: 8 }}>{sale.sale_no}</span>
                        <StatusBadge k={f.key} />
                      </td>
                      )}
                      {isOn("date") && <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>{showDate(sale.date)}</td>}
                      {isOn("customer") && (
                      <td style={{ ...tdStyle, maxWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {custName}
                      </td>
                      )}
                      {isOn("amount") && (
                      <td style={{ ...tdStyle, textAlign: "right", fontWeight: 600, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                        {fmtMoney(f.net)}
                        {f.key === "partial" && (
                          <div style={{ fontSize: 11, fontWeight: 600, color: "#F59E0B" }}>Due {fmtMoney(f.due)}</div>
                        )}
                        {(sale.discount_amount || 0) > 0 && f.key !== "partial" && (
                          <div style={{ fontSize: 11, fontWeight: 500, color: "var(--text-muted)" }}>Disc {fmtMoney(sale.discount_amount || 0)}</div>
                        )}
                      </td>
                      )}
                      {extraOn.map(c => { const v = csShow(sale, c.key); return <td key={c.key} title={v} style={{ ...tdStyle, textAlign: CS_MONEY.includes(c.key) ? "right" : "left", maxWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{v || "-"}</td> })}
                      <td style={{ ...tdStyle, textAlign: "center" }} onClick={(e) => e.stopPropagation()}>
                        {renderActions(sale, cust)}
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
      <div className="cs-cards">
        {loading ? (
          [1, 2, 3, 4].map(i => (
            <div className="cs-card-row" key={i}>
              <div style={{ width: "55%", height: 14, background: "var(--bg-soft)", borderRadius: 4, animation: "shimmer 1.5s ease-in-out infinite", marginBottom: 8 }} />
              <div style={{ width: "35%", height: 12, background: "var(--bg-soft)", borderRadius: 4, animation: "shimmer 1.5s ease-in-out infinite" }} />
            </div>
          ))
        ) : visibleRows.length === 0 ? (
          <div className="cs-card-empty">No cash sales found.</div>
        ) : (
          visibleRows.map((sale) => {
            const cust = customerMap[sale.party_id]
            const custName = cust?.name || WALK_IN
            const f = saleFigures(sale)
            return (
              <div key={sale.id} className="cs-card-row" onClick={() => router.push(`/dashboard/cash-sales/${sale.id}`)}>
                <div className="cs-card-top">
                  <div style={{ minWidth: 0 }}>
                    <div className="cs-card-no">{sale.sale_no} <StatusBadge k={f.key} /></div>
                    <div className="cs-card-cust">{custName}</div>
                    <div className="cs-card-date">{showDate(sale.date)}</div>
                  </div>
                  <div>
                    <div className="cs-card-amount" style={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}><CurrencyTag />{fmtMoney(f.net)}</div>
                    {f.key === "partial" && (
                      <div className="cs-card-sub" style={{ color: "#F59E0B" }}>Due {fmtMoney(f.due)}</div>
                    )}
                    {(sale.discount_amount || 0) > 0 && f.key !== "partial" && (
                      <div className="cs-card-sub" style={{ color: "var(--text-muted)", fontWeight: 500 }}>Disc {fmtMoney(sale.discount_amount || 0)}</div>
                    )}
                  </div>
                </div>
                <div className="cs-card-actions" onClick={(e) => e.stopPropagation()}>
                  {renderActions(sale, cust)}
                </div>
              </div>
            )
          })
        )}
      </div>

      <ListPager page={list.page} pageSize={list.pageSize} total={list.total} fetching={list.fetching}
        onPage={list.setPage} onPageSize={list.setPageSize} />
      {list.error && <div style={{ marginTop: 10, color: "#EF4444", fontSize: 13 }}>{list.error}</div>}

      {returnSale && (
        <CashSaleReturnModal
          sale={{ id: returnSale.id, sale_no: returnSale.sale_no, date: returnSale.date, company_id: returnSale.company_id, bank_account_id: returnSale.bank_account_id ?? null }}
          onClose={() => setReturnSale(null)}
          onDone={(result) => router.push(`/dashboard/cash-sales/${result?.cash_sale_id ?? returnSale.id}`)}
        />
      )}
    </div>
  )
}
