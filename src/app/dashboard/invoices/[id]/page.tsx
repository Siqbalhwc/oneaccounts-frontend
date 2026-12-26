"use client"

import { showDate } from "@/lib/dates"
import { fmtQty } from "@/lib/format-number"
import { useState, useEffect } from "react"
import Cur from "@/components/Cur"
import BackButton from "@/components/BackButton"
import { useBreadcrumbContext } from "@/contexts/BreadcrumbContext"
import { useRouter, useParams } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { Printer, Send, Paperclip, FileText, Pencil, Undo2, Wallet, Link2Off } from "lucide-react"
import { generateInvoicePDF } from "@/lib/pdf/invoicePDF"
import { useInvoiceOptions } from "@/lib/useInvoiceOptions"
import RecordHistory from "@/components/RecordHistory"
import { usePlan } from "@/contexts/PlanContext"
import { useCompany } from "@/contexts/CompanyContext"
import { getWhatsAppLink, composeMessage } from "@/lib/whatsapp"
import { SHARE_FEATURE, sendWhatsAppWithLink, stopShareLinks } from "@/lib/shareLinkClient"
import GatePassChip, { type GatePassData } from "@/components/GatePassChip"
import EditInvoiceDetails from "@/components/EditInvoiceDetails"
import { useRole } from "@/contexts/RoleContext"
import DocOfficerInfo from "@/components/DocOfficerInfo"
import SalesReturnModal from "@/components/SalesReturnModal"
import { round2, fmtMoney, fmtRate } from "@/lib/money"
import CurrencyTag from "@/components/CurrencyTag"
import { fcDocView, isForeignDoc, docAmountText } from "@/lib/fcView"

interface InvoiceItem {
  id: number
  description: string
  qty: number
  unit_price: number
  total: number
  product_id: number | null
  product_code?: string
  product_name?: string
  product_image?: string | null
  product_alt_name?: string | null
  tax_code_id?: string | null
  tax_code_snapshot?: string
  tax_name_snapshot?: string
  tax_rate?: number
  tax_amount?: number
  discount_type?: string | null
  discount_value?: number
  discount_amount?: number
}

interface Invoice {
  id: number
  invoice_no: string
  date: string
  due_date: string
  total: number
  total_tax: number
  total_discount?: number
  discount_account_id?: number | null
  paid: number
  status: string
  reference?: string
  notes?: string
  party_id: number
  company_id?: string
  created_by?: string
  items?: InvoiceItem[]
  customer?: {
    name: string
    code: string
    phone?: string
    country_code?: string
    address?: string
    email?: string
    payment_terms?: string
  }
}

interface JournalLine {
  account_id: number
  account_code?: string
  account_name?: string
  debit: number
  credit: number
}

export default function InvoiceDetailPage() {
  const router = useRouter()
  const params = useParams()
  const invoiceId = params?.id as string
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const { hasFeature } = usePlan()
  const taxEnabled = hasFeature("tax_management")
  const { companyName, companyTagline, logoUrl } = useCompany()
  const invOpts = useInvoiceOptions()

  const [invoice, setInvoice] = useState<Invoice | null>(null)
  const { setCurrentLabel } = useBreadcrumbContext()
  useEffect(() => { if (invoice?.invoice_no) setCurrentLabel(String(invoice?.invoice_no)) }, [invoice?.invoice_no, setCurrentLabel])
  const [loading, setLoading] = useState(true)
  const [companyId, setCompanyId] = useState<string>("")
  const [journalLines, setJournalLines] = useState<JournalLine[]>([])
  const [attachments, setAttachments] = useState<any[]>([])
  const { hasFeature: hasFeat2, businessType } = usePlan()
  const itemReturns = hasFeat2("sales_orders") || businessType === "trading"   // item-wise returns on
  const { role } = useRole()
  const canReturn = role === "admin" || role === "accountant"
  const [showReturn, setShowReturn] = useState(false)
  const [showEditDetails, setShowEditDetails] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const canEditDetails = role === "admin" || role === "accountant"
  // ?return=full opens the old full-return window (for invoices that cannot be returned item by item)
  useEffect(() => {
    if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("return") === "full") setShowReturn(true)
  }, [])
  const [soInfo, setSoInfo] = useState<{ id: number; so_no: string } | null>(null)
  const [gpData, setGpData] = useState<GatePassData>(null)
  const loadGp = () => {
    const iid = (invoice as any)?.id
    if (!iid || !(invoice as any)?.so_id || !companyId) { setGpData(null); return }
    supabase.from("sales_gate_passes").select("vehicle_no, driver_name, receiver_name, remarks, verified_by, verified_at").eq("invoice_id", iid).eq("company_id", companyId).maybeSingle()
      .then(({ data }) => setGpData(data ? { vehicle: data.vehicle_no, driver: data.driver_name, receiver: data.receiver_name, remarks: data.remarks, by: data.verified_by, at: data.verified_at } : null))
  }
  useEffect(loadGp, [(invoice as any)?.id, (invoice as any)?.so_id, companyId])
  const [partyAdvance, setPartyAdvance] = useState(0)
  const [returnDoc, setReturnDoc] = useState<{ id: number; invoice_no: string } | null>(null)

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) setCompanyId(cid)
    })
  }, [])

  // An invoice made from a Sales Order: find the order so the page can explain why it cannot be edited
  useEffect(() => {
    const sid = (invoice as any)?.so_id
    if (!sid || !companyId) { setSoInfo(null); return }
    supabase.from("sales_orders").select("id, so_no").eq("id", sid).eq("company_id", companyId).maybeSingle()
      .then(({ data }) => setSoInfo(data ? { id: data.id, so_no: data.so_no } : { id: sid, so_no: "" }))
  }, [(invoice as any)?.so_id, companyId])

  useEffect(() => {
    if (!companyId || !invoiceId) return
    setLoading(true)

    supabase
      .from("invoices")
      .select("*")
      .eq("id", invoiceId)
      .eq("company_id", companyId)
      .single()
      .then(async ({ data }) => {
        if (!data) { setLoading(false); return }
        const inv: Invoice = data

        if (inv.party_id) {
          const { data: cust } = await supabase
            .from("customers")
            .select("name, code, phone, country_code, address, email, payment_terms, ntn, strn")
            .eq("id", inv.party_id)
            .single()
          inv.customer = cust || undefined
        }

        const { data: items } = await supabase
          .from("invoice_items")
          .select("*")
          .eq("invoice_id", inv.id)

        if (items && items.length > 0) {
          const productIds = items.map((i: any) => i.product_id).filter((id: any) => id != null)
          if (productIds.length > 0) {
            const { data: products } = await supabase.from("products")
              .select("id, code, name, image_path, alt_name").in("id", productIds)
            const productMap: Record<number, any> = {}
            if (products) products.forEach((p: any) => { productMap[p.id] = p })
            inv.items = items.map((item: any) => {
              const prod = productMap[item.product_id]
              return { ...item, product_code: prod?.code || "", product_name: prod?.name || "", product_image: prod?.image_path || null, product_alt_name: prod?.alt_name || null }
            })
          } else {
            inv.items = items.map((item: any) => ({ ...item, product_code: "", product_name: "", product_image: null }))
          }
        } else {
          inv.items = []
        }

        if (inv.status === "Returned") {
          const { data: rd } = await supabase
            .from("invoices")
            .select("id, invoice_no")
            .eq("type", "sale_return")
            .eq("original_invoice_id", inv.id)
            .is("deleted_at", null)
            .maybeSingle()
          setReturnDoc(rd || null)
        }

        setInvoice(fcDocView(inv))
        setLoading(false)
      })

    supabase
      .from("journal_lines")
      .select("account_id, debit, credit, accounts(code, name)")
      .eq("company_id", companyId)
      .eq("source_type", "sale_invoice")
      .eq("source_id", invoiceId)
      .then(({ data: lines }) => {
        if (lines && lines.length > 0) {
          setJournalLines(lines.map((l: any) => ({
            account_id: l.account_id, account_code: l.accounts?.code || "", account_name: l.accounts?.name || "",
            debit: l.debit || 0, credit: l.credit || 0
          })))
        }
      })
  }, [companyId, invoiceId, reloadKey])

  useEffect(() => {
    if (!companyId || !invoiceId) return
    supabase.rpc("get_invoice_attachments", { p_company_id: companyId, p_invoice_id: Number(invoiceId) })
      .then(({ data }) => { if (data) setAttachments(data) })
  }, [companyId, invoiceId])

  useEffect(() => {
    if (!companyId || !invoice?.party_id) return
    supabase.rpc("get_customer_advance", { p_company_id: companyId, p_customer_id: invoice.party_id })
      .then(({ data }) => setPartyAdvance(Number(data) || 0))
  }, [companyId, invoice?.party_id, invoice?.paid])

  const buildWaLink = (docLink: string) => invoice && invoice.customer
    ? getWhatsAppLink(invoice.customer.phone || "", composeMessage(invoice.customer.name, `Your invoice ${invoice.invoice_no} of ${docAmountText(invoice)} has been generated.`,
        [`View online: ${docLink}`, `Date: ${showDate(invoice.date)}`, invoice.due_date && `Due: ${showDate(invoice.due_date)}`]), invoice.customer.country_code)
    : ""
  const waLink = buildWaLink(`https://app.oneaccountsbysiqbal.com/invoice/${invoice?.id}`)

  const buildReminderLink = (docLink: string) => invoice && invoice.customer
    ? getWhatsAppLink(invoice.customer.phone || "", composeMessage(invoice.customer.name, `Friendly reminder: Your invoice ${invoice.invoice_no} for ${docAmountText(invoice)} is overdue.`,
        [`View and pay: ${docLink}`], "Thank you."), invoice.customer.country_code)
    : ""
  const reminderLink = buildReminderLink(`https://app.oneaccountsbysiqbal.com/invoice/${invoice?.id}`)

  const handlePrintPDF = async () => {
    if (!invoice) return
    const customer = invoice.customer
    const subTotal = invoice.items?.reduce((s, i) => s + i.total, 0) || 0
    const pdfData = {
      companyName: companyName || "", companyAddress: "", companyPhone: "", companyEmail: "",
      companyTagline: companyTagline || "", logoUrl, businessType: "", hideLogo: invOpts.hideLogo, showNtnStrn: invOpts.showNtnStrn, companyNtn: invOpts.companyNtn, companyStrn: invOpts.companyStrn,
      invoiceNo: invoice.invoice_no, date: invoice.date, dueDate: invoice.due_date,
      customerName: customer?.name || "Unknown", customerAddress: customer?.address || "",
      customerPhone: customer?.phone || "", customerEmail: customer?.email || "", customerNtn: (customer as any)?.ntn || null, customerStrn: (customer as any)?.strn || null,
      reference: invoice.reference || undefined, notes: invoice.notes || null,
      paymentTerms: customer?.payment_terms || null, createdBy: invoice.created_by || "—", status: invoice.status,
      items: (invoice.items || []).map(item => ({
        description: item.description || "", qty: item.qty || 0, unit_price: item.unit_price || 0,
        total: item.total || 0, image_path: item.product_image || null, alt_name: item.product_alt_name || null,
        product_id: item.product_code || null, product_name: item.product_name || "",
        tax_rate: item.tax_rate || 0, tax_amount: item.tax_amount || 0,
        discount_amount: item.discount_amount || 0,
        discount_pct: item.discount_type === "percent" && (item.discount_amount || 0) > 0 ? (item.discount_value || 0) : 0
      })),
      totalDiscount: invoice.total_discount || 0,
      currency: (invoice as any).currency_code || "PKR",
      subtotal: subTotal, total: invoice.total, totalTax: invoice.total_tax || 0,
      paid: invoice.paid || 0, balanceDue: invoice.status === "Returned" ? 0 : invoice.total - (invoice.paid || 0)
    }
    // Account balance summary (as at issue) - shown on the PDF only
    let balanceSummary: { partyType: "customer" | "supplier"; opening: number; current: number; total: number } | null = null
    try {
      const { data: bsum } = await supabase.rpc(isForeignDoc(invoice) ? "get_document_balance_summary_fc" : "get_document_balance_summary", {
        p_company_id: companyId,
        p_invoice_id: Number(invoiceId),
      })
      if (bsum) {
        balanceSummary = {
          partyType: bsum.party_type,
          opening: Number(bsum.opening_balance),
          current: Number(bsum.document_amount),
          total: Number(bsum.total),
        }
      }
    } catch {}
    const doc = await generateInvoicePDF({ ...pdfData, balanceSummary })
    doc.save(`Invoice_${invoice.invoice_no}.pdf`)
  }

  if (loading) return <div style={{ padding: 24, textAlign: "center", background: "var(--bg)", minHeight: "100vh", color: "var(--text-muted)" }}>Loading…</div>
  if (!invoice) return <div style={{ padding: 24, textAlign: "center", background: "var(--bg)", minHeight: "100vh", color: "var(--text-muted)" }}>Invoice not found</div>

  const isReturned = invoice.status === "Returned"
  const balanceDue = isReturned ? 0 : invoice.total - (invoice.paid || 0)
  const hasDisc = (invoice.items || []).some(i => Number(i.discount_amount || 0) > 0)
  const nCols = 5 + (taxEnabled ? 2 : 0) + (hasDisc ? 1 : 0)   // columns of the items table
  const isOverdue  = invoice.status !== "Paid" && new Date(invoice.due_date) < new Date()
  const totalDebit  = journalLines.reduce((s, l) => s + l.debit, 0)
  const totalCredit = journalLines.reduce((s, l) => s + l.credit, 0)

  return (
    <div style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 20px; margin-bottom: 16px; box-shadow: var(--shadow-sm); }
        .grid-2col { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
        .label { font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 4px; }
        .value { font-size: 14px; font-weight: 500; color: var(--text); }
        .table-wrap { overflow-x: auto; -webkit-overflow-scrolling: touch; }
        table { width: 100%; border-collapse: collapse; margin-top: 12px; min-width: 500px; }
        th { text-align: left; padding: 10px 12px; background: var(--card-hover); font-weight: 700; color: var(--text-muted); font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; border-bottom: 1px solid var(--border); white-space: nowrap; }
        td { padding: 10px 12px; border-bottom: 1px solid var(--border); font-size: 13px; color: var(--text); }
        tr:hover td { background: var(--card-hover); }
        .badge { display: inline-block; padding: 2px 10px; border-radius: 12px; font-size: 12px; font-weight: 700; }
        .badge-paid    { background: #065F46; color: #6EE7B7; }
        .badge-unpaid  { background: #7C2D12; color: #FCA5A5; }
        .badge-overdue { background: #7C2D12; color: #FCA5A5; }
        .badge-returned { background: #1D4ED8; color: #DBEAFE; }
        .record-history { background: var(--bg-soft); border-radius: 8px; padding: 8px; }
        .hide-mobile { }
        @media (max-width: 640px) {
          .grid-2col { grid-template-columns: 1fr; }
          .hide-mobile { display: none; }
          table { min-width: 480px; font-size: 12px; }
          th, td { padding: 8px 10px; }
        }
      `}</style>

      <div className="oa-detail-header">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <BackButton fallbackHref="/dashboard/invoices" className="oa-btn" />
          <div>
            <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>Invoice #{invoice.invoice_no}</h1>
            <p style={{ color: "var(--text-muted)", fontSize: 13, margin: 0 }}>{invoice.customer?.name || "Unknown Customer"}</p>
          </div>
        </div>
        <div className="oa-detail-actions">
          {!isReturned && !(invoice as any).so_id && !(itemReturns && Number((invoice as any).returned_amount || 0) > 0) && <button className="oa-btn" onClick={() => router.push(`/dashboard/invoices/new?id=${invoice.id}`)}><Pencil size={14} /> Edit</button>}
          {(invoice as any).so_id && canEditDetails && !(invoice as any).reversed_at && <button className="oa-btn" onClick={() => setShowEditDetails(true)} title="Change the invoice number, reference or notes"><Pencil size={14} /> Edit details</button>}
          {!isReturned && canReturn && !isForeignDoc(invoice) && <button className="oa-btn" onClick={() => (itemReturns ? router.push(`/dashboard/sales-returns/create?invoice=${invoice.id}`) : setShowReturn(true))} title={itemReturns ? "Return items from this invoice" : "Fully reverse this invoice"}><Undo2 size={14} /> Return</button>}
          {isReturned && <span className="badge badge-returned">Returned</span>}
          {waLink && hasFeature("whatsapp_invoice") && <a href={waLink} target="_blank" rel="noopener noreferrer" className="oa-btn oa-btn-whatsapp" onClick={hasFeature(SHARE_FEATURE) ? (e) => { e.preventDefault(); sendWhatsAppWithLink({ secureOn: true, docType: "invoice", docId: invoice.id, build: buildWaLink }) } : undefined}><Send size={14} /> WhatsApp</a>}
          {reminderLink && hasFeature("payment_reminders") && isOverdue && !isReturned && <a href={reminderLink} target="_blank" rel="noopener noreferrer" className="oa-btn oa-btn-warning" onClick={hasFeature(SHARE_FEATURE) ? (e) => { e.preventDefault(); sendWhatsAppWithLink({ secureOn: true, docType: "invoice", docId: invoice.id, build: buildReminderLink }) } : undefined}><Send size={14} /> Remind</a>}
          {hasFeature(SHARE_FEATURE) && <button className="oa-btn" onClick={() => stopShareLinks("invoice", invoice.id)} title="Switch off every link already sent for this invoice"><Link2Off size={14} /> Stop links</button>}
          <button className="oa-btn" onClick={handlePrintPDF}><Printer size={14} /> PDF</button>
          {!isReturned && canReturn && partyAdvance > 0.004 && balanceDue > 0.004 && <button className="oa-btn oa-btn-primary" onClick={() => router.push(`/dashboard/receipts/apply-advance?type=customer&party=${invoice.party_id}&doc=${invoice.id}`)}><Wallet size={14} /> Apply Advance</button>}
        </div>
      </div>

      {(invoice as any).so_id && (
        <div role="status" className="card" style={{ display: "flex", gap: 10, alignItems: "flex-start", border: "1px solid var(--primary)", background: "var(--primary-bg, var(--card-alt))", padding: "12px 14px" }}>
          <Link2Off size={16} style={{ flexShrink: 0, marginTop: 2, color: "var(--primary)" }} />
          <div style={{ fontSize: 13, lineHeight: 1.5, color: "var(--text)", flex: 1, minWidth: 0 }}>
            <b>Created from Sales Order{soInfo?.so_no ? ` ${soInfo.so_no}` : ""}.</b> It is tied to the order&apos;s quantities, stock and returns, so its items and amounts cannot be edited. Use <b>Edit details</b> for the number, reference and notes.
            To change it, use <b>Return</b> to take the items back, then invoice the order again.
            {soInfo?.id ? <> <a href={`/dashboard/sales-orders/${soInfo.id}`} style={{ color: "var(--primary)", fontWeight: 700 }}>Open the order</a>.</> : null}
          </div>
          {<div style={{ flexShrink: 0 }}><GatePassChip kind="outward" companyId={companyId} docId={invoice.id} data={gpData} onSaved={loadGp} /></div>}
        </div>
      )}

      <div className="card">
        <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }}>Invoice Details</h3>
        <div className="grid-2col">
          <div>
            <div className="label">Date</div>
            <div className="value">{showDate(invoice.date)}</div>
          </div>
          <div>
            <div className="label">Due Date</div>
            <div className="value">{showDate(invoice.due_date)}</div>
          </div>
          <div>
            <div className="label">Customer</div>
            <div className="value">{invoice.customer?.code} – {invoice.customer?.name}</div>
          </div>
          {isForeignDoc(invoice) && (
            <div>
              <div className="label">Foreign currency</div>
              <div className="value" style={{ fontVariantNumeric: "tabular-nums" }}>{(invoice as any).currency_code} @ {fmtRate((invoice as any).exchange_rate)} = <Cur /> {fmtMoney((invoice as any).pkr_total)}</div>
            </div>
          )}
          <div>
            <div className="label">Total</div>
            <div className="value" style={{ fontSize: 18, fontWeight: 700, color: "#F59E0B", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}><CurrencyTag size={12} code={(invoice as any).currency_code || "PKR"} />{fmtMoney(invoice.total)}</div>
          </div>
          {(invoice.total_discount || 0) > 0 && (
            <div>
              <div className="label">Discount</div>
              <div className="value" style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(invoice.total_discount || 0)}</div>
            </div>
          )}
          {taxEnabled && invoice.total_tax > 0 && (
            <div>
              <div className="label">Tax</div>
              <div className="value" style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(invoice.total_tax)}</div>
            </div>
          )}
          <div>
            <div className="label">Paid</div>
            <div className="value" style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(invoice.paid)}</div>
          </div>
          <div>
            <div className="label">Due</div>
            <div className="value" style={{ color: balanceDue > 0 ? "#EF4444" : "#10B981", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(balanceDue)}</div>
          </div>
          <div>
            <div className="label">Status</div>
            <span className={`badge ${invoice.status === "Paid" ? "badge-paid" : invoice.status === "Returned" ? "badge-returned" : invoice.status === "Overdue" ? "badge-overdue" : "badge-unpaid"}`}>{invoice.status}</span>
          </div>
          {isReturned && returnDoc && (
            <div>
              <div className="label">Return Document</div>
              <div className="value">
                <a href={`/dashboard/sales-returns/${returnDoc.id}`} style={{ color: "var(--primary)", fontWeight: 600 }}>{returnDoc.invoice_no}</a>
              </div>
            </div>
          )}
          <DocOfficerInfo kind="invoice" docId={invoice.id} />
          {invoice.reference && <div><div className="label">Reference</div><div className="value">{invoice.reference}</div></div>}
          {invoice.notes && <div><div className="label">Notes</div><div className="value">{invoice.notes}</div></div>}
        </div>
      </div>

      {invoice.items && invoice.items.length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }}>Items</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Description</th>
                  <th style={{ textAlign: "center" }}>Qty</th>
                  <th style={{ textAlign: "right" }}>Unit Price</th>
                  {hasDisc && <th style={{ textAlign: "right" }}>Discount</th>}
                  {taxEnabled && <th style={{ textAlign: "right" }}>Tax Rate</th>}
                  <th style={{ textAlign: "right" }}>Total</th>
                  {taxEnabled && <th style={{ textAlign: "right" }}>Tax</th>}
                </tr>
              </thead>
              <tbody>
                {invoice.items.map(item => (
                  <tr key={item.id}>
                    <td style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      {item.product_image ? <img src={item.product_image} alt="" style={{ width: 28, height: 28, objectFit: "cover", borderRadius: 4 }} /> : <div style={{ width: 28, height: 28, background: "var(--card-hover)", borderRadius: 4 }} />}
                      <span style={{ fontWeight: 600 }}>{item.product_code ? `${item.product_code} – ${item.product_name || ""}` : item.description}</span>
                    </td>
                    <td style={{ color: "var(--text-muted)" }}>{item.product_code ? item.description : ""}</td>
                    <td style={{ textAlign: "center" }}>{fmtQty(item.qty)}</td>
                    <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtRate(item.unit_price)}</td>
                    {hasDisc && <td style={{ textAlign: "right", color: "var(--text-muted)", fontVariantNumeric: "tabular-nums" }}>{Number(item.discount_amount || 0) > 0 ? `${fmtMoney(item.discount_amount || 0)}${item.discount_type === "percent" ? ` (${item.discount_value}%)` : ""}` : "—"}</td>}
                    {taxEnabled && <td style={{ textAlign: "right", color: "var(--text-muted)" }}>{(item.tax_rate ?? 0) > 0 ? `${item.tax_rate}%` : "—"}</td>}
                    <td style={{ textAlign: "right", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(item.total)}</td>
                    {taxEnabled && <td style={{ textAlign: "right", color: (item.tax_amount ?? 0) > 0 ? "#EF4444" : "var(--text-muted)" }}>{(item.tax_amount ?? 0) > 0 ? fmtMoney(item.tax_amount ?? 0) : "—"}</td>}
                  </tr>
                ))}
              </tbody>
              {(hasDisc || (taxEnabled && invoice.total_tax > 0)) && (
                <tfoot>
                  {hasDisc && (
                    <tr style={{ background: "var(--card-hover)", fontWeight: 700 }}>
                      <td colSpan={nCols - 1} style={{ textAlign: "right" }}>Total Discount</td>
                      <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtMoney(invoice.total_discount || 0)}</td>
                    </tr>
                  )}
                  {taxEnabled && invoice.total_tax > 0 && (
                    <tr style={{ background: "var(--card-hover)", fontWeight: 700 }}>
                      <td colSpan={nCols - 1} style={{ textAlign: "right" }}>Total Tax</td>
                      <td style={{ textAlign: "right", color: "#EF4444", fontVariantNumeric: "tabular-nums" }}>{fmtMoney(invoice.total_tax)}</td>
                    </tr>
                  )}
                </tfoot>
              )}
            </table>
          </div>
        </div>
      )}

      {journalLines.length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }}>📒 Journal Entry</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Account</th>
                  <th style={{ textAlign: "right" }}>Debit (<Cur />)</th>
                  <th style={{ textAlign: "right" }}>Credit (<Cur />)</th>
                </tr>
              </thead>
              <tbody>
                {journalLines.map((line, idx) => (
                  <tr key={idx}>
                    <td>{line.account_code} – {line.account_name}</td>
                    <td style={{ textAlign: "right", color: line.debit > 0 ? "#F87171" : "var(--text-muted)" }}>{line.debit > 0 ? fmtMoney(line.debit) : "–"}</td>
                    <td style={{ textAlign: "right", color: line.credit > 0 ? "#2DD4BF" : "var(--text-muted)" }}>{line.credit > 0 ? fmtMoney(line.credit) : "–"}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr style={{ background: "var(--card-hover)", fontWeight: 700 }}>
                  <td>Total</td>
                  <td style={{ textAlign: "right", color: "#F87171" }}>{fmtMoney(totalDebit)}</td>
                  <td style={{ textAlign: "right", color: "#2DD4BF" }}>{fmtMoney(totalCredit)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {showEditDetails && companyId && (
        <EditInvoiceDetails companyId={companyId} invoiceId={invoice.id} invoiceNo={invoice.invoice_no}
          reference={(invoice as any).reference || ""} notes={invoice.notes || ""}
          hasReturns={isReturned || Number((invoice as any).returned_amount || 0) > 0}
          onClose={() => setShowEditDetails(false)} onSaved={() => { setShowEditDetails(false); setReloadKey(k => k + 1) }} />
      )}
      {showReturn && invoice.company_id && (
        <SalesReturnModal
          invoice={{ id: invoice.id, invoice_no: invoice.invoice_no, date: invoice.date, total: invoice.total, company_id: invoice.company_id }}
          onClose={() => setShowReturn(false)}
          onDone={(returnId) => router.push(`/dashboard/sales-returns/${returnId}`)}
        />
      )}

      {attachments.length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12, display: "flex", alignItems: "center", gap: 8 }}>
            <Paperclip size={16} /> Attachments
          </h3>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {attachments.map((att: any) => (
              <a
                key={att.id}
                href={att.file_url}
                target="_blank"
                rel="noopener noreferrer"
                style={{ display: "flex", alignItems: "center", gap: 8, padding: 10, border: "1px solid var(--border)", borderRadius: 8, textDecoration: "none", color: "var(--text)" }}
              >
                <FileText size={16} style={{ color: "var(--primary)", flexShrink: 0 }} />
                <span style={{ fontSize: 13, flex: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{att.file_name}</span>
              </a>
            ))}
          </div>
        </div>
      )}

      {invoice && (
        <div className="card hide-mobile">
          <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }}>📝 Change History</h3>
          <div className="record-history">
            <RecordHistory tableName="invoices" recordId={String(invoice.id)} />
          </div>
        </div>
      )}
    </div>
  )
}
// stage3c-sales-officer
