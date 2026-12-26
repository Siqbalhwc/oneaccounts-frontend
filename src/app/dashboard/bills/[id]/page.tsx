"use client"

import { showDate } from "@/lib/dates"
import { fmtQty } from "@/lib/format-number"
import { useState, useEffect } from "react"
import Cur from "@/components/Cur"
import BackButton from "@/components/BackButton"
import { useBreadcrumbContext } from "@/contexts/BreadcrumbContext"
import { useRouter, useParams } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { Printer, Send, Package, Eye, Paperclip, FileText, Pencil, Undo2, Wallet, Link2Off } from "lucide-react"
import { generateBillPDF } from "@/lib/pdf/billPDF"
import RecordHistory from "@/components/RecordHistory"
import { usePlan } from "@/contexts/PlanContext"
import { useCompany } from "@/contexts/CompanyContext"
import { getWhatsAppLink, composeMessage } from "@/lib/whatsapp"
import { SHARE_FEATURE, sendWhatsAppWithLink, stopShareLinks } from "@/lib/shareLinkClient"
import { useRole } from "@/contexts/RoleContext"
import PurchaseReturnModal from "@/components/PurchaseReturnModal"
import { round2, fmtMoney, fmtRate } from "@/lib/money"
import CurrencyTag from "@/components/CurrencyTag"
import { fcDocView, isForeignDoc, docAmountText } from "@/lib/fcView"

interface BillItem {
  id: number
  description: string
  qty: number
  unit_price: number
  total: number
  tax_code_id?: string | null
  tax_code_snapshot?: string
  tax_name_snapshot?: string
  tax_rate?: number
  tax_amount?: number
  asset_id?: number | null
}

interface Bill {
  id: number
  invoice_no: string
  date: string
  due_date: string
  total: number
  total_tax: number
  paid: number
  status: string
  reference?: string
  notes?: string
  party_id: number
  company_id?: string
  items?: BillItem[]
  supplier?: {
    name: string
    code: string
    phone?: string
    address?: string
    email?: string
    payment_terms?: string
  }
  created_by?: string
  updated_by?: string
}

interface WhtData {
  wht_tax_code_id: string
  wht_rate: number
  wht_amount: number
}

export default function BillDetailPage() {
  const router = useRouter()
  const params = useParams()
  const billId = params?.id as string
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const { hasFeature } = usePlan()
  const taxEnabled = hasFeature("tax_management")
  const assetEnabled = hasFeature("asset_management")
  const { companyName, companyTagline, logoUrl } = useCompany()

  const [bill, setBill] = useState<Bill | null>(null)
  const { setCurrentLabel } = useBreadcrumbContext()
  useEffect(() => { if (bill?.invoice_no) setCurrentLabel(String(bill?.invoice_no)) }, [bill?.invoice_no, setCurrentLabel])
  const [whtData, setWhtData] = useState<WhtData | null>(null)
  const [loading, setLoading] = useState(true)
  const [companyId, setCompanyId] = useState<string>("")
  const [attachments, setAttachments] = useState<any[]>([])
  const { role } = useRole()
  const canReturn = role === "admin" || role === "accountant"
  const [showReturn, setShowReturn] = useState(false)
  const [partyAdvance, setPartyAdvance] = useState(0)
  const [returnDoc, setReturnDoc] = useState<{ id: number; invoice_no: string } | null>(null)

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) setCompanyId(cid)
    })
  }, [])

  useEffect(() => {
    if (!companyId || !billId) return
    let cancelled = false

    const loadBill = async () => {
      setLoading(true)

      const { data } = await supabase
        .from("invoices")
        .select("*")
        .eq("id", billId)
        .eq("type", "purchase")
        .single()

      if (!data) {
        if (!cancelled) setLoading(false)
        return
      }

      const b: Bill = data

      if (b.party_id) {
        const { data: supp } = await supabase
          .from("suppliers")
          .select("name, code, phone, country_code, address, email, payment_terms")
          .eq("id", b.party_id)
          .single()
        b.supplier = supp || undefined

        if (taxEnabled) {
          const { data: wht } = await supabase
            .from("bill_withholding")
            .select("*")
            .eq("bill_id", b.id)
            .maybeSingle()
          if (wht) {
            setWhtData({
              wht_tax_code_id: wht.wht_tax_code_id,
              wht_rate: wht.wht_rate,
              wht_amount: wht.wht_amount,
            })
          }
        }
      }

      const { data: items } = await supabase
        .from("invoice_items")
        .select("*")
        .eq("invoice_id", b.id)
        .eq("company_id", companyId)

      b.items = (items || []).map(item => ({
        ...item,
        asset_id: item.asset_id ?? null,
      }))

      if (b.status === "Returned") {
        const { data: rd } = await supabase
          .from("invoices")
          .select("id, invoice_no")
          .eq("type", "purchase_return")
          .eq("original_invoice_id", b.id)
          .is("deleted_at", null)
          .maybeSingle()
        if (!cancelled) setReturnDoc(rd || null)
      }

      if (!cancelled) {
        setBill(fcDocView(b))
        setLoading(false)
      }
    }

    loadBill()
    return () => { cancelled = true }
  }, [companyId, billId, taxEnabled])

  useEffect(() => {
    if (!companyId || !billId) return
    supabase.rpc("get_bill_attachments", { p_company_id: companyId, p_bill_id: Number(billId) })
      .then(({ data }) => { if (data) setAttachments(data) })
  }, [companyId, billId])

  useEffect(() => {
    if (!companyId || !bill?.party_id) return
    supabase.rpc("get_supplier_advance", { p_company_id: companyId, p_supplier_id: bill.party_id })
      .then(({ data }) => setPartyAdvance(Number(data) || 0))
  }, [companyId, bill?.party_id, bill?.paid])

  const buildWaLink = (docLink: string) => bill && bill.supplier
    ? getWhatsAppLink(
        bill.supplier.phone || "",
        composeMessage(bill.supplier.name, `Your bill ${bill.invoice_no} of ${docAmountText(bill)} has been recorded.`,
          [`View online: ${docLink}`, `Date: ${showDate(bill.date)}`, bill.due_date && `Due: ${showDate(bill.due_date)}`]),
        (bill.supplier as any).country_code
      )
    : ""
  const waLink = buildWaLink(`https://app.oneaccountsbysiqbal.com/bill/${bill?.id}`)

  const handlePrintPDF = async () => {
    if (!bill) return
    const supplier = bill.supplier
    const subTotal = bill.items?.reduce((s, i) => s + i.total, 0) || 0

    const pdfData = {
      companyName:    companyName || "",
      companyAddress: "",
      companyPhone:   "",
      companyEmail:   "",
      companyTagline: companyTagline || "",
      logoUrl:        logoUrl,
      billNo:         bill.invoice_no,
      date:           bill.date,
      dueDate:        bill.due_date,
      supplierName:    supplier?.name || "Unknown",
      supplierAddress: supplier?.address || "",
      supplierPhone:   supplier?.phone || "",
      supplierEmail:   supplier?.email || "",
      paymentTerms:    supplier?.payment_terms || null,
      notes:          bill.notes || null,
      status:         bill.status,
      items: (bill.items || []).map(item => ({
        description: item.description,
        qty:          item.qty,
        unit_price:   item.unit_price,
        total:        item.total,
        tax_rate:     item.tax_rate || 0,
        tax_amount:   item.tax_amount || 0,
      })),
      currency:   (bill as any).currency_code || "PKR",
      subtotal:   subTotal,
      total:      bill.total,
      totalTax:   bill.total_tax || 0,
      paid:       bill.paid || 0,
      balanceDue: bill.status === "Returned" ? 0 : bill.total - (bill.paid || 0),
      whtRate:    whtData?.wht_rate,
      whtAmount:  whtData?.wht_amount,
    }

    // Account balance summary (as at issue) - shown on the PDF only
    let balanceSummary: { partyType: "customer" | "supplier"; opening: number; current: number; total: number } | null = null
    try {
      const { data: bsum } = await supabase.rpc(isForeignDoc(bill) ? "get_document_balance_summary_fc" : "get_document_balance_summary", {
        p_company_id: companyId,
        p_invoice_id: Number(billId),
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
    const doc = await generateBillPDF({ ...pdfData, balanceSummary })
    doc.save(`Bill_${bill.invoice_no}.pdf`)
  }

  if (loading) return <div style={{ padding: 24, textAlign: "center", background: "var(--bg)", minHeight: "100vh", color: "var(--text-muted)" }}>Loading…</div>
  if (!bill) return <div style={{ padding: 24, textAlign: "center", background: "var(--bg)", minHeight: "100vh", color: "var(--text-muted)" }}>Bill not found</div>

  const isReturned = bill.status === "Returned"
  const balanceDue = isReturned ? 0 : bill.total - (bill.paid || 0)

  return (
    <div style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 20px; margin-bottom: 16px; box-shadow: var(--shadow-sm); }
        .grid-2col { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
        .label { font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 4px; }
        .value { font-size: 14px; font-weight: 500; color: var(--text); }
        table { width: 100%; border-collapse: collapse; }
        th { text-align: left; padding: 10px 12px; background: var(--card-hover); font-weight: 700; color: var(--text-muted); font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; border-bottom: 1px solid var(--border); }
        td { padding: 10px 12px; border-bottom: 1px solid var(--border); font-size: 13px; color: var(--text); }
        tr:hover td { background: var(--card-hover); }
        .badge-returned { background: #1D4ED8; color: #DBEAFE; padding: 6px 12px; border-radius: 12px; font-size: 12px; font-weight: 700; display: inline-flex; align-items: center; }
        .btn-asset { color: var(--primary); border-color: var(--primary); padding: 4px 10px; font-size: 11px; }
        .btn-asset:hover { background: var(--primary); color: var(--primary-text); }
        .btn-view-asset { color: #10B981; border-color: #10B981; padding: 4px 10px; font-size: 11px; }
        .btn-view-asset:hover { background: #10B981; color: white; }
        .record-history { background: var(--bg-soft); border-radius: 8px; padding: 8px; }
        .wht-card { background: var(--bg-soft); border: 1px solid var(--border); border-radius: 10px; padding: 12px 16px; margin-top: 12px; }

        /* ── NEW: responsive table container ── */
        .table-responsive {
          overflow-x: auto;
          -webkit-overflow-scrolling: touch;
          margin-top: 12px;
        }
        .table-responsive table {
          margin-top: 0;
          min-width: 650px;      /* forces scroll on small screens */
        }

        @media (max-width: 640px) {
          .grid-2col { grid-template-columns: 1fr; }
        }
      `}</style>

      <div className="oa-detail-header">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <BackButton fallbackHref="/dashboard/bills" className="oa-btn" />
          <div>
            <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>Bill #{bill.invoice_no}</h1>
            <p style={{ color: "var(--text-muted)", fontSize: 13, margin: 0 }}>{bill.supplier?.name || "Unknown Supplier"}</p>
          </div>
        </div>
        <div className="oa-detail-actions">
          {!isReturned && (
            <button className="oa-btn" onClick={() => router.push(`/dashboard/bills/new?id=${bill.id}`)}>
              <Pencil size={14} /> Edit
            </button>
          )}
          {!isReturned && canReturn && !isForeignDoc(bill) && (
            <button className="oa-btn" onClick={() => setShowReturn(true)} title="Fully reverse this bill">
              <Undo2 size={14} /> Return
            </button>
          )}
          {isReturned && <span className="badge-returned">Returned</span>}
          {waLink && hasFeature("whatsapp_invoice") && (
            <a href={waLink} target="_blank" rel="noopener noreferrer" className="oa-btn oa-btn-whatsapp" onClick={hasFeature(SHARE_FEATURE) ? (e) => { e.preventDefault(); sendWhatsAppWithLink({ secureOn: true, docType: "bill", docId: bill.id, build: buildWaLink }) } : undefined}>
              <Send size={14} /> WhatsApp
            </a>
          )}
          {!isReturned && canReturn && partyAdvance > 0.004 && balanceDue > 0.004 && (
            <button className="oa-btn oa-btn-primary" onClick={() => router.push(`/dashboard/receipts/apply-advance?type=supplier&party=${bill.party_id}&doc=${bill.id}`)}>
              <Wallet size={14} /> Apply Advance
            </button>
          )}
          {hasFeature(SHARE_FEATURE) && (
            <button className="oa-btn" onClick={() => stopShareLinks("bill", bill.id)} title="Switch off every link already sent for this bill">
              <Link2Off size={14} /> Stop links
            </button>
          )}
          <button className="oa-btn" onClick={handlePrintPDF}>
            <Printer size={14} /> PDF
          </button>
        </div>
      </div>

      <div className="card">
        <div className="grid-2col">
          <div><div className="label">Date</div><div className="value">{showDate(bill.date)}</div></div>
          <div><div className="label">Due Date</div><div className="value">{showDate(bill.due_date)}</div></div>
          <div><div className="label">Supplier</div><div className="value">{bill.supplier?.code} – {bill.supplier?.name || "Unknown"}</div></div>
          {isForeignDoc(bill) && <div><div className="label">Foreign currency</div><div className="value" style={{ fontVariantNumeric: "tabular-nums" }}>{(bill as any).currency_code} @ {fmtRate((bill as any).exchange_rate)} = <Cur /> {fmtMoney((bill as any).pkr_total)}</div></div>}
          <div><div className="label">Total</div><div className="value" style={{ fontSize: 18, fontWeight: 700, color: "#F59E0B", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}><CurrencyTag size={12} code={(bill as any).currency_code || "PKR"} />{fmtMoney(bill.total)}</div></div>
          {taxEnabled && bill.total_tax > 0 && <div><div className="label">Input Tax</div><div className="value" style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(bill.total_tax)}</div></div>}
          <div><div className="label">Paid</div><div className="value" style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(bill.paid)}</div></div>
          <div><div className="label">Due</div><div className="value" style={{ color: balanceDue > 0 ? "#EF4444" : "#10B981", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(balanceDue)}</div></div>
          <div>
            <div className="label">Status</div>
            <span style={{ padding: "2px 10px", borderRadius: 12, fontSize: 12, fontWeight: 700, background: bill.status === "Paid" ? "#065F46" : isReturned ? "#1D4ED8" : "#7C2D12", color: bill.status === "Paid" ? "#6EE7B7" : isReturned ? "#DBEAFE" : "#FCA5A5" }}>{bill.status}</span>
          </div>
          {isReturned && returnDoc && (
            <div>
              <div className="label">Return Document</div>
              <div className="value">
                <a href={`/dashboard/purchase-returns/${returnDoc.id}`} style={{ color: "var(--primary)", fontWeight: 600 }}>{returnDoc.invoice_no}</a>
              </div>
            </div>
          )}
          {bill.reference && <div><div className="label">Reference</div><div className="value">{bill.reference}</div></div>}
          {bill.notes && <div><div className="label">Notes</div><div className="value">{bill.notes}</div></div>}
          {bill.created_by && <div><div className="label">Created by</div><div className="value">{bill.created_by}</div></div>}
          {bill.updated_by && <div><div className="label">Last updated by</div><div className="value">{bill.updated_by}</div></div>}
        </div>

        {taxEnabled && whtData && (
          <div className="wht-card">
            <div className="label" style={{ marginBottom: 8, color: "#EF4444" }}>Withholding Tax (WHT)</div>
            <div style={{ display: "flex", gap: 24, flexWrap: "wrap" }}>
              <div><div className="label">Rate</div><div className="value" style={{ color: "#EF4444", fontWeight: 600 }}>{whtData.wht_rate}%</div></div>
              <div><div className="label">Amount</div><div className="value" style={{ color: "#EF4444", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(whtData.wht_amount)}</div></div>
              <div><div className="label">Net Payable</div><div className="value" style={{ color: "#10B981", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(round2(bill.total - whtData.wht_amount))}</div></div>
            </div>
          </div>
        )}
      </div>

      {bill.items && bill.items.length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }}>Items</h3>
          {/* ── table wrapped for mobile scroll ── */}
          <div className="table-responsive">
            <table>
              <thead>
                <tr>
                  <th>Description</th>
                  <th style={{ textAlign: "center" }}>Qty</th>
                  <th style={{ textAlign: "right" }}>Unit Price ({(bill as any).currency_code || "PKR"})</th>
                  {taxEnabled && <th style={{ textAlign: "right" }}>Tax Rate</th>}
                  <th style={{ textAlign: "right" }}>Total ({(bill as any).currency_code || "PKR"})</th>
                  {taxEnabled && <th style={{ textAlign: "right" }}>Tax ({(bill as any).currency_code || "PKR"})</th>}
                  {assetEnabled && <th style={{ textAlign: "center", width: 80 }}>Asset</th>}
                </tr>
              </thead>
              <tbody>
                {bill.items.map(item => (
                  <tr key={item.id}>
                    <td>{item.description}</td>
                    <td style={{ textAlign: "center" }}>{fmtQty(item.qty)}</td>
                    <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtRate(item.unit_price)}</td>
                    {taxEnabled && (
                      <td style={{ textAlign: "right", color: "var(--text-muted)" }}>
                        {(item.tax_rate ?? 0) > 0 ? `${item.tax_rate}%` : "—"}
                      </td>
                    )}
                    <td style={{ textAlign: "right", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(item.total)}</td>
                    {taxEnabled && (
                      <td style={{ textAlign: "right", color: (item.tax_amount ?? 0) > 0 ? "#EF4444" : "var(--text-muted)" }}>
                        {(item.tax_amount ?? 0) > 0 ? fmtMoney(item.tax_amount ?? 0) : "—"}
                      </td>
                    )}
                    {assetEnabled && (
                      <td style={{ textAlign: "center" }}>
                        {item.asset_id ? (
                          <button
                            className="oa-btn btn-view-asset"
                            onClick={() => router.push(`/dashboard/assets/${item.asset_id}`)}
                            title="View linked asset"
                          >
                            <Eye size={12} /> View
                          </button>
                        ) : isReturned ? null : (
                          <button
                            className="oa-btn btn-asset"
                            onClick={() => router.push(`/dashboard/assets/new?billId=${bill.id}&itemId=${item.id}`)}
                            title="Create a fixed asset from this purchase"
                          >
                            <Package size={12} /> Asset
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              {taxEnabled && bill.total_tax > 0 && (
                <tfoot>
                  <tr style={{ background: "var(--card-hover)", fontWeight: 700 }}>
                    <td colSpan={taxEnabled ? 5 : 3} style={{ textAlign: "right" }}>Total Tax</td>
                    <td style={{ textAlign: "right", color: "#EF4444", fontVariantNumeric: "tabular-nums" }}>{fmtMoney(bill.total_tax)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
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

      {showReturn && bill.company_id && (
        <PurchaseReturnModal
          bill={{ id: bill.id, invoice_no: bill.invoice_no, date: bill.date, total: bill.total, company_id: bill.company_id }}
          onClose={() => setShowReturn(false)}
          onDone={(returnId) => router.push(`/dashboard/purchase-returns/${returnId}`)}
        />
      )}

      {bill && (
        <div className="card">
          <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }}>
            📝 Change History
          </h3>
          <div className="record-history">
            <RecordHistory tableName="invoices" recordId={String(bill.id)} />
          </div>
        </div>
      )}
    </div>
  )
}
