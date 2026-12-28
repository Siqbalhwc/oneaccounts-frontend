"use client"

import { showDate } from "@/lib/dates"
import { fmtQty } from "@/lib/format-number"
import { round2, fmtMoney, fmtRate } from "@/lib/money"
import CurrencyTag from "@/components/CurrencyTag"
import { useState, useEffect } from "react"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
import Cur from "@/components/Cur"
import BackButton from "@/components/BackButton"
import { useBreadcrumbContext } from "@/contexts/BreadcrumbContext"
import { useRouter, useParams } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { Printer, Send, Pencil, Undo2, Wallet, Receipt } from "lucide-react"
import { generateInvoicePDF } from "@/lib/pdf/invoicePDF"
import { useInvoiceOptions } from "@/lib/useInvoiceOptions"
import { generateCashSaleSlipPDF, openCashSaleSlip, SlipWidth } from "@/lib/pdf/cashSaleSlipPDF"
import RecordHistory from "@/components/RecordHistory"
import { usePlan } from "@/contexts/PlanContext"
import { useCompany } from "@/contexts/CompanyContext"
import { sendWhatsAppWithLink, stopShareLinks } from "@/lib/shareLinkClient"
import { Link2Off } from "lucide-react"
import { getWhatsAppLink, composeMessage } from "@/lib/whatsapp"
import { useRole } from "@/contexts/RoleContext"
import DocOfficerInfo from "@/components/DocOfficerInfo"
import CashSaleReturnModal from "@/components/CashSaleReturnModal"
import CashSaleBalancePaymentModal, { ExistingBalancePayment } from "@/components/CashSaleBalancePaymentModal"

interface CashSaleItem {
  id: number
  description: string
  qty: number
  unit_price: number
  total: number
  product_id: number | null
  product_code?: string
  product_name?: string
  product_image?: string | null
}

interface CashSale {
  id: number
  sale_no: string
  date: string
  total: number
  total_cogs: number
  discount_amount?: number
  amount_received?: number
  reference?: string
  notes?: string
  party_id: number | null
  created_by?: string
  status?: string
  returned_at?: string | null
  company_id?: string
  items?: CashSaleItem[]
  customer?: {
    name: string
    code: string
    phone?: string
    country_code?: string
    address?: string
    email?: string
  }
}

export default function CashSaleDetailPage() {
  const { currency: baseCur } = useBaseCurrency()
  const router = useRouter()
  const params = useParams()
  const saleId = params?.id as string
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const { hasFeature } = usePlan()
  const { companyName, companyTagline, logoUrl } = useCompany()
  const invOpts = useInvoiceOptions()

  const [sale, setSale] = useState<CashSale | null>(null)
  const { setCurrentLabel } = useBreadcrumbContext()
  useEffect(() => { if (sale?.sale_no) setCurrentLabel(String(sale?.sale_no)) }, [sale?.sale_no, setCurrentLabel])
  const [loading, setLoading] = useState(true)
  const [companyId, setCompanyId] = useState<string>("")
  const { role } = useRole()
  const canReturn = role === "admin" || role === "accountant"
  const [showReturn, setShowReturn] = useState(false)

  const [payments, setPayments] = useState<ExistingBalancePayment[]>([])
  const [bankAccounts, setBankAccounts] = useState<{ id: number; bank_name: string; account_number?: string }[]>([])
  const [balanceModal, setBalanceModal] = useState<{ mode: "receive" | "edit"; payment?: ExistingBalancePayment } | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  // Current return figures (from the database) - null until loaded / if no returns feature yet
  const [summary, setSummary] = useState<any>(null)
  const [returnCogs, setReturnCogs] = useState(0)

  // Thermal slip width (80 mm / 58 mm) - remembered in this browser
  const [slipWidth, setSlipWidth] = useState<SlipWidth>(80)
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("oa_slip_width")
      if (saved === "58" || saved === "80") setSlipWidth(Number(saved) as SlipWidth)
    } catch {}
  }, [])
  const changeSlipWidth = (w: SlipWidth) => {
    setSlipWidth(w)
    try { window.localStorage.setItem("oa_slip_width", String(w)) } catch {}
  }

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) setCompanyId(cid)
    })
  }, [])

  useEffect(() => {
    if (!companyId || !saleId) return
    setLoading(true)

    supabase
      .from("cash_sales")
      .select("*")
      .eq("id", saleId)
      .eq("company_id", companyId)
      .single()
      .then(async ({ data }) => {
        if (!data) { setLoading(false); return }
        const cs: CashSale = data

        if (cs.party_id) {
          const { data: cust } = await supabase
            .from("customers")
            .select("name, code, phone, country_code, address, email, ntn, strn")
            .eq("id", cs.party_id)
            .single()
          cs.customer = cust || undefined
        }

        const { data: items } = await supabase
          .from("cash_sale_items")
          .select("*")
          .eq("cash_sale_id", cs.id)

        if (items && items.length > 0) {
          const productIds = items.map((i: any) => i.product_id).filter((id: any) => id != null)
          if (productIds.length > 0) {
            const { data: products } = await supabase.from("products")
              .select("id, code, name, image_path").in("id", productIds)
            const productMap: Record<number, any> = {}
            if (products) products.forEach((p: any) => { productMap[p.id] = p })
            cs.items = items.map((item: any) => {
              const prod = productMap[item.product_id]
              return {
                ...item,
                product_code: prod?.code || "",
                product_name: prod?.name || "",
                product_image: prod?.image_path || null
              }
            })
          } else {
            cs.items = items.map((item: any) => ({
              ...item,
              product_code: "",
              product_name: "",
              product_image: null
            }))
          }
        } else {
          cs.items = []
        }

        setSale(cs)
        setLoading(false)

        const { data: pays } = await supabase
          .from("cash_sale_payments")
          .select("id, amount, payment_date, bank_account_id, status, reference")
          .eq("cash_sale_id", cs.id)
          .eq("company_id", companyId)
          .order("payment_date", { ascending: true })
        setPayments(pays || [])

        const { data: banks } = await supabase
          .from("bank_accounts")
          .select("id, bank_name, account_number")
          .eq("company_id", companyId)
          .eq("is_active", true)
        setBankAccounts(banks || [])

        // Returns: current figures per item + totals (database is the single source)
        const { data: sum } = await supabase.rpc("get_cash_sale_return_summary", {
          p_company_id: companyId,
          p_sale_id: cs.id,
        })
        setSummary(sum || null)
        const { data: rets } = await supabase
          .from("cash_sale_returns")
          .select("cogs_amount")
          .eq("cash_sale_id", cs.id)
          .eq("company_id", companyId)
          .eq("status", "posted")
        setReturnCogs(round2((rets || []).reduce((a: number, r: any) => a + Number(r.cogs_amount || 0), 0)))
      })
  }, [companyId, saleId, reloadKey])

  const isReturned = !!sale && sale.status === "returned"
  const netTotal = sale ? round2((sale.total || 0) - (sale.discount_amount || 0)) : 0
  const amountReceived = sale ? round2(sale.amount_received ?? sale.total ?? 0) : 0
  const returnedNet = Number(summary?.totals?.returned_net || 0)
  const arCredited = Number(summary?.totals?.ar_credited || 0)
  const cashRefunded = Number(summary?.totals?.cash_refunded || 0)
  const returnList: any[] = summary?.returns || []
  const returnedGross = returnList.reduce((a: number, r: any) => a + Number(r.gross_amount || 0), 0)
  const hasReturns = returnList.length > 0
  const canReturnMore = summary ? !!summary.totals?.can_return : true
  const fullyReturned = hasReturns && !canReturnMore
  const netAfterReturns = round2(netTotal - returnedNet)
  const itemReturnInfo: Record<number, any> = {}
  ;(summary?.items || []).forEach((i: any) => { itemReturnInfo[i.cash_sale_item_id] = i })
  const dueAmount = Math.max(0, round2(netTotal - amountReceived - arCredited))
  const grossProfitShown = hasReturns
    ? round2(((sale?.total || 0) - returnedGross) - ((sale?.total_cogs || 0) - returnCogs))
    : round2((sale?.total || 0) - (sale?.total_cogs || 0))
  const isPartial = !isReturned && dueAmount > 0
  const activePayments = payments.filter(p => (p as any).status !== "reversed")

  // Secret link: the customer opens it without a login
  const buildWaLink = (docLink: string) => sale && sale.customer
    ? getWhatsAppLink(
        sale.customer.phone || "",
        composeMessage(sale.customer.name, `Your cash sale ${sale.sale_no} of ${baseCur} ${fmtMoney(netTotal)} has been recorded.`,
          [`View online: ${docLink}`, `Date: ${showDate(sale.date)}`]),
        sale.customer.country_code
      )
    : ""

  const handlePrintPDF = async () => {
    if (!sale) return
    const customer = sale.customer
    const subTotal = sale.items?.reduce((s, i) => s + i.total, 0) || 0

    // Map cash sale data into the invoice PDF structure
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
      dueDate: sale.date,   // cash sale has no due date, use same date

      customerName: customer?.name || "Walk‑in Customer",
      customerAddress: customer?.address || "",
      customerPhone: customer?.phone || "",
      customerEmail: customer?.email || "", customerNtn: (customer as any)?.ntn || null, customerStrn: (customer as any)?.strn || null,

      paymentTerms: null,
      notes: sale.notes || null,
      createdBy: sale.created_by || "—",
      status: sale.status === "returned" ? "Returned" : (dueAmount > 0 ? "Partial" : "Paid"),

      items: (sale.items || []).map(item => ({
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
      paid: amountReceived,
      balanceDue: dueAmount,
    }

    const doc = await generateInvoicePDF(pdfData)
    doc.save(`CashSale_${sale.sale_no}.pdf`)
  }

  const handlePrintSlip = async () => {
    if (!sale) return
    try {
      await openCashSaleSlip(
        () => generateCashSaleSlipPDF({
          companyName: companyName || "",
          companyTagline: companyTagline || "",
          logoUrl,
          saleNo: sale.sale_no,
          date: sale.date,
          customerName: sale.customer?.name || "Walk-in Customer",
          returned: isReturned,
          items: (sale.items || []).map(item => ({
            name: item.product_name || item.description || "",
            qty: item.qty || 0,
            rate: item.unit_price || 0,
            total: item.total || 0,
          })),
          subtotal: round2(sale.total || 0),
          discount: round2(sale.discount_amount || 0),
          net: netTotal,
          received: amountReceived,
          due: dueAmount,
        }, slipWidth),
        `CashSaleSlip_${sale.sale_no}.pdf`
      )
    } catch (err) {
      alert("Failed to generate the slip. Please try again.")
      console.error(err)
    }
  }

  if (loading) return <div style={{ padding: 24, textAlign: "center", background: "var(--bg)", minHeight: "100vh", color: "var(--text-muted)" }}>Loading…</div>
  if (!sale) return <div style={{ padding: 24, textAlign: "center", background: "var(--bg)", minHeight: "100vh", color: "var(--text-muted)" }}>Cash sale not found</div>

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
        .badge-returned { display: inline-block; padding: 2px 10px; border-radius: 12px; font-size: 12px; font-weight: 700; background: #1D4ED8; color: #DBEAFE; }
        .badge-paid { display: inline-block; padding: 2px 10px; border-radius: 12px; font-size: 12px; font-weight: 700; background: #065F46; color: #6EE7B7; }
        .badge-partial { display: inline-block; padding: 2px 10px; border-radius: 12px; font-size: 12px; font-weight: 700; background: #92400E; color: #FDE68A; }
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
          <BackButton fallbackHref="/dashboard/cash-sales" className="oa-btn" />
          <div>
            <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>Cash Sale #{sale.sale_no}</h1>
            <p style={{ color: "var(--text-muted)", fontSize: 13, margin: 0 }}>{sale.customer?.name || "Walk‑in Customer"}</p>
          </div>
        </div>
        <div className="oa-detail-actions">
          {!isReturned && dueAmount > 0 && (
            <button className="oa-btn oa-btn-primary" onClick={() => setBalanceModal({ mode: "receive" })}><Wallet size={14} /> Receive Balance</button>
          )}
          {!isReturned && !hasReturns && <button className="oa-btn" onClick={() => router.push(`/dashboard/cash-sales/new?id=${sale.id}`)}><Pencil size={14} /> Edit</button>}
          {!isReturned && canReturn && canReturnMore && <button className="oa-btn" onClick={() => setShowReturn(true)} title="Return all or part of this sale"><Undo2 size={14} /> Return</button>}
          {(isReturned || fullyReturned) && <span className="badge-returned">Returned</span>}
          {sale.customer?.phone && hasFeature("whatsapp_invoice") && (
            <button className="oa-btn oa-btn-whatsapp" onClick={() => sendWhatsAppWithLink({ secureOn: true, docType: "cash_sale", docId: sale.id, build: buildWaLink })}>
              <Send size={14} /> WhatsApp
            </button>
          )}
          {hasFeature("whatsapp_invoice") && <button className="oa-btn" onClick={() => stopShareLinks("cash_sale", sale.id)} title="Switch off every link already sent for this cash sale"><Link2Off size={14} /> Stop links</button>}
          <button className="oa-btn" onClick={handlePrintPDF}>
            <Printer size={14} /> PDF
          </button>
          {hasFeature("thermal_slip") && (<>
          <select
            className="oa-btn"
            value={slipWidth}
            onChange={e => changeSlipWidth(Number(e.target.value) as SlipWidth)}
            title="Slip paper width"
            style={{ paddingRight: 4 }}
          >
            <option value={80}>80 mm</option>
            <option value={58}>58 mm</option>
          </select>
          <button className="oa-btn" onClick={handlePrintSlip} title="Print on thermal roll">
            <Receipt size={14} /> Slip
          </button>
          </>)}
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }}>Cash Sale Details</h3>
        <div className="grid-2col">
          <div>
            <div className="label">Sale No</div>
            <div className="value">{sale.sale_no}</div>
          </div>
          <div>
            <div className="label">Date</div>
            <div className="value">{showDate(sale.date)}</div>
          </div>
          <div>
            <div className="label">Customer</div>
            <div className="value">{sale.customer?.code ? `${sale.customer.code} – ` : ""}{sale.customer?.name || "Walk‑in Customer"}</div>
          </div>
          <div>
            <div className="label">Total</div>
            <div className="value" style={{ fontSize: 18, fontWeight: 700, color: "#10B981", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}><CurrencyTag size={12} />{fmtMoney(sale.total)}</div>
          </div>
          {(sale.discount_amount || 0) > 0 && (
            <div>
              <div className="label">Discount</div>
              <div className="value" style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(sale.discount_amount || 0)}</div>
            </div>
          )}
          {hasReturns && (
            <>
              <div>
                <div className="label">Less: Returns</div>
                <div className="value" style={{ fontVariantNumeric: "tabular-nums", color: "#EF4444" }}>-{fmtMoney(returnedNet)}</div>
              </div>
              <div>
                <div className="label">Net Sale After Returns</div>
                <div className="value" style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(netAfterReturns)}</div>
              </div>
              {cashRefunded > 0 && (
                <div>
                  <div className="label">Cash Refunded</div>
                  <div className="value" style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(cashRefunded)}</div>
                </div>
              )}
            </>
          )}
          {isPartial && (
            <>
              <div>
                <div className="label">Received</div>
                <div className="value" style={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(amountReceived)}</div>
              </div>
              <div>
                <div className="label">Due</div>
                <div className="value" style={{ fontWeight: 700, color: "#F59E0B", fontVariantNumeric: "tabular-nums" }}>{fmtMoney(dueAmount)}</div>
              </div>
            </>
          )}
          {sale.total_cogs > 0 && (
            <div>
              <div className="label">Cost of Goods</div>
              <div className="value" style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(sale.total_cogs)}</div>
            </div>
          )}
          <div>
            <div className="label">Gross Profit</div>
            <div className="value" style={{ color: "#10B981", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>
              {fmtMoney(grossProfitShown)}
            </div>
          </div>
          <div>
            <div className="label">Status</div>
            {isReturned || fullyReturned
              ? <span className="badge-returned">RETURNED</span>
              : <>
                  {hasReturns && <span className="badge-partial" style={{ marginRight: 6 }}>PARTIALLY RETURNED</span>}
                  {isPartial ? <span className="badge-partial">PARTIAL</span> : <span className="badge-paid">PAID</span>}
                </>}
          </div>
          {isReturned && sale.returned_at && <div><div className="label">Returned On</div><div className="value">{sale.returned_at}</div></div>}
          <DocOfficerInfo kind="cash_sale" docId={sale.id} />
          {sale.reference && <div><div className="label">Reference</div><div className="value">{sale.reference}</div></div>}
          {sale.notes && <div><div className="label">Notes</div><div className="value">{sale.notes}</div></div>}
        </div>
      </div>

      {sale.items && sale.items.length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }}>Items</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Description</th>
                  <th style={{ textAlign: "center" }}>Qty</th>
                  {hasReturns && <th style={{ textAlign: "center" }}>Returned</th>}
                  {hasReturns && <th style={{ textAlign: "center" }}>Net Qty</th>}
                  <th style={{ textAlign: "right" }}>Unit Price (<Cur />)</th>
                  <th style={{ textAlign: "right" }}>Total (<Cur />)</th>
                </tr>
              </thead>
              <tbody>
                {sale.items.map(item => (
                  <tr key={item.id}>
                    <td style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      {item.product_image ? (
                        <img src={item.product_image} alt="" style={{ width: 28, height: 28, objectFit: "cover", borderRadius: 4 }} />
                      ) : (
                        <div style={{ width: 28, height: 28, background: "var(--card-hover)", borderRadius: 4 }} />
                      )}
                      <span style={{ fontWeight: 600 }}>
                        {item.product_code ? `${item.product_code} – ${item.product_name || ""}` : item.description}
                      </span>
                    </td>
                    <td style={{ color: "var(--text-muted)" }}>{item.product_code ? item.description : ""}</td>
                    <td style={{ textAlign: "center" }}>{fmtQty(item.qty)}</td>
                    {hasReturns && <td style={{ textAlign: "center", color: Number(itemReturnInfo[item.id]?.qty_returned || 0) > 0 ? "#EF4444" : "var(--text-muted)" }}>{fmtQty(itemReturnInfo[item.id]?.qty_returned || 0)}</td>}
                    {hasReturns && <td style={{ textAlign: "center", fontWeight: 600 }}>{fmtQty(itemReturnInfo[item.id]?.qty_remaining ?? item.qty)}</td>}
                    <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtRate(item.unit_price)}</td>
                    <td style={{ textAlign: "right", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(item.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {hasReturns && (
        <div className="card">
          <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }}>Returns Against This Sale</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Return No</th>
                  <th>Date</th>
                  <th style={{ textAlign: "center" }}>Items</th>
                  <th style={{ textAlign: "right" }}>Net Return (<Cur />)</th>
                  <th style={{ textAlign: "right" }}>Reduced Due (<Cur />)</th>
                  <th style={{ textAlign: "right" }}>Cash Refunded (<Cur />)</th>
                </tr>
              </thead>
              <tbody>
                {returnList.map((r: any) => (
                  <tr key={r.id}>
                    <td style={{ fontWeight: 600 }}>{r.return_no}</td>
                    <td>{showDate(r.return_date)}</td>
                    <td style={{ textAlign: "center" }}>{r.item_count}</td>
                    <td style={{ textAlign: "right", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(r.net_amount)}</td>
                    <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtMoney(r.ar_credit)}</td>
                    <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtMoney(r.cash_refund)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {payments.length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }}>Payment History</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th style={{ textAlign: "right" }}>Amount (<Cur />)</th>
                  <th>Reference</th>
                  <th>Status</th>
                  <th className="hide-mobile"></th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p: any) => (
                  <tr key={p.id}>
                    <td>{showDate(p.payment_date)}</td>
                    <td style={{ textAlign: "right", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(p.amount)}</td>
                    <td style={{ color: "var(--text-muted)" }}>{p.reference || "—"}</td>
                    <td>
                      {p.status === "reversed"
                        ? <span className="badge-returned">REVERSED</span>
                        : p.status === "edited"
                          ? <span className="badge-paid">EDITED</span>
                          : <span className="badge-paid">POSTED</span>}
                    </td>
                    <td className="hide-mobile" style={{ textAlign: "right" }}>
                      {p.status !== "reversed" && !isReturned && (
                        <button
                          className="oa-btn"
                          style={{ padding: "4px 10px", fontSize: 12 }}
                          onClick={() => setBalanceModal({ mode: "edit", payment: p })}
                        >
                          Edit
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {balanceModal && sale && sale.company_id && (
        <CashSaleBalancePaymentModal
          mode={balanceModal.mode}
          sale={{
            id: sale.id,
            sale_no: sale.sale_no,
            company_id: sale.company_id,
            due: balanceModal.mode === "edit" && balanceModal.payment
              ? dueAmount + Number(balanceModal.payment.amount)
              : dueAmount,
          }}
          payment={balanceModal.payment}
          bankAccounts={bankAccounts}
          onClose={() => setBalanceModal(null)}
          onDone={() => { setBalanceModal(null); setReloadKey(k => k + 1) }}
        />
      )}

      {showReturn && sale && sale.company_id && (
        <CashSaleReturnModal
          sale={{ id: sale.id, sale_no: sale.sale_no, date: sale.date, company_id: sale.company_id, bank_account_id: (sale as any).bank_account_id ?? null }}
          itemLabels={Object.fromEntries((sale.items || []).map(i => [i.id, i.product_code ? `${i.product_code} - ${i.product_name || ""}` : (i.description || "Item")]))}
          bankAccounts={bankAccounts}
          onClose={() => setShowReturn(false)}
          onDone={() => window.location.reload()}
        />
      )}

      {sale && (
        <div className="card hide-mobile">
          <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }}>📝 Change History</h3>
          <div className="record-history">
            <RecordHistory tableName="cash_sales" recordId={String(sale.id)} />
          </div>
        </div>
      )}
    </div>
  )
}
// stage3c-sales-officer
