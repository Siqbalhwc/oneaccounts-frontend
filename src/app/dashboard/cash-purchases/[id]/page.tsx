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
import { Printer, Pencil, Undo2, Wallet } from "lucide-react"
import { generateBillPDF } from "@/lib/pdf/billPDF"
import RecordHistory from "@/components/RecordHistory"
import { useCompany } from "@/contexts/CompanyContext"
import { useRole } from "@/contexts/RoleContext"
import CashPurchaseReturnModal from "@/components/CashPurchaseReturnModal"
import CashPurchaseBalancePaymentModal, { ExistingPurchasePayment } from "@/components/CashPurchaseBalancePaymentModal"

interface PurchaseItem {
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

interface CashPurchase {
  id: number
  purchase_no: string
  date: string
  total: number
  discount_amount?: number
  amount_paid?: number
  wht_rate?: number
  wht_at_create?: number
  reference?: string
  notes?: string
  party_id: number | null
  bank_account_id?: number | null
  created_by?: string
  status?: string
  company_id?: string
  items?: PurchaseItem[]
  supplier?: { name: string; code: string; phone?: string }
}

export default function CashPurchaseDetailPage() {
  const { currency: baseCur } = useBaseCurrency()
  const router = useRouter()
  const params = useParams()
  const purchaseId = params?.id as string
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const { companyName, companyTagline, logoUrl } = useCompany()
  const [purchase, setPurchase] = useState<CashPurchase | null>(null)
  const { setCurrentLabel } = useBreadcrumbContext()
  useEffect(() => { if (purchase?.purchase_no) setCurrentLabel(String(purchase.purchase_no)) }, [purchase?.purchase_no, setCurrentLabel])
  const [loading, setLoading] = useState(true)
  const [companyId, setCompanyId] = useState<string>("")
  const { role } = useRole()
  const canReturn = role === "admin" || role === "accountant"
  const [showReturn, setShowReturn] = useState(false)
  const [payments, setPayments] = useState<(ExistingPurchasePayment & { status?: string })[]>([])
  const [bankAccounts, setBankAccounts] = useState<{ id: number; bank_name: string; account_number?: string }[]>([])
  const [balanceModal, setBalanceModal] = useState<{ mode: "pay" | "edit"; payment?: ExistingPurchasePayment } | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [summary, setSummary] = useState<any>(null)

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) setCompanyId(cid)
    })
  }, [])

  useEffect(() => {
    if (!companyId || !purchaseId) return
    setLoading(true)
    supabase
      .from("cash_purchases")
      .select("*")
      .eq("id", purchaseId)
      .eq("company_id", companyId)
      .single()
      .then(async ({ data }) => {
        if (!data) { setLoading(false); return }
        const cp: CashPurchase = data

        if (cp.party_id) {
          const { data: sup } = await supabase
            .from("suppliers")
            .select("name, code, phone")
            .eq("id", cp.party_id)
            .single()
          cp.supplier = sup || undefined
        }

        const { data: items } = await supabase
          .from("cash_purchase_items")
          .select("*")
          .eq("cash_purchase_id", cp.id)
          .eq("company_id", companyId)
        const productIds = (items || []).map((i: any) => i.product_id).filter((id: any) => id != null)
        const productMap: Record<number, any> = {}
        if (productIds.length > 0) {
          const { data: products } = await supabase.from("products")
            .select("id, code, name, image_path").in("id", productIds)
          ;(products || []).forEach((p: any) => { productMap[p.id] = p })
        }
        cp.items = (items || []).map((item: any) => ({
          ...item,
          product_code: productMap[item.product_id]?.code || "",
          product_name: productMap[item.product_id]?.name || "",
          product_image: productMap[item.product_id]?.image_path || null,
        }))

        setPurchase(cp)
        setLoading(false)

        const { data: pays } = await supabase
          .from("cash_purchase_payments")
          .select("id, amount, wht_amount, payment_date, bank_account_id, status, reference")
          .eq("cash_purchase_id", cp.id)
          .eq("company_id", companyId)
          .order("payment_date", { ascending: true })
        setPayments(pays || [])

        const { data: banks } = await supabase
          .from("bank_accounts")
          .select("id, bank_name, account_number")
          .eq("company_id", companyId)
          .eq("is_active", true)
        setBankAccounts(banks || [])

        const { data: sum } = await supabase.rpc("get_cash_purchase_return_summary", {
          p_company_id: companyId,
          p_purchase_id: cp.id,
        })
        setSummary(sum || null)
      })
  }, [companyId, purchaseId, reloadKey])

  const isReturned = !!purchase && purchase.status === "returned"
  const netTotal = purchase ? round2((purchase.total || 0) - (purchase.discount_amount || 0)) : 0
  const amountPaid = purchase ? round2(purchase.amount_paid ?? purchase.total ?? 0) : 0
  const returnedNet = Number(summary?.totals?.returned_net || 0)
  const apDebited = Number(summary?.totals?.ap_debited || 0)
  const moneyBack = Number(summary?.totals?.cash_received || 0)
  const whtReversed = Number(summary?.totals?.wht_reversed || 0)
  const returnList: any[] = summary?.returns || []
  const hasReturns = returnList.length > 0
  const canReturnMore = summary ? !!summary.totals?.can_return : true
  const fullyReturned = hasReturns && !canReturnMore
  const netAfterReturns = round2(netTotal - returnedNet)
  const itemReturnInfo: Record<number, any> = {}
  ;(summary?.items || []).forEach((i: any) => { itemReturnInfo[i.cash_purchase_item_id] = i })
  const dueAmount = Math.max(0, round2(netTotal - amountPaid - apDebited))
  const isPartial = !isReturned && dueAmount > 0
  const whtRate = Number(purchase?.wht_rate || 0)
  const whtTotal = round2(Number(purchase?.wht_at_create || 0) + payments
    .filter(p => p.status !== "reversed")
    .reduce((a, p) => a + Number(p.wht_amount || 0), 0)) - whtReversed

  const handlePrintPDF = async () => {
    if (!purchase) return
    try {
      const disc = round2(purchase.discount_amount || 0)
      const doc = await generateBillPDF({
        companyName: companyName || "",
        companyAddress: "",
        companyPhone: "",
        companyEmail: "",
        companyTagline: companyTagline || "",
        logoUrl,
        billNo: purchase.purchase_no,
        date: purchase.date,
        dueDate: purchase.date,
        supplierName: purchase.supplier?.name || "Walk‑in Supplier",
        supplierAddress: "",
        supplierPhone: purchase.supplier?.phone || "",
        paymentTerms: null,
        notes: [purchase.notes, disc > 0 ? `Discount received: ${baseCur} ${fmtMoney(disc)}` : ""].filter(Boolean).join("  |  ") || null,
        status: isReturned || fullyReturned ? "Returned" : (dueAmount > 0 ? "Partial" : "Paid"),
        items: (purchase.items || []).map(item => ({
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
        subtotal: round2(purchase.total || 0),
        total: netTotal,
        totalTax: 0,
        paid: amountPaid,
        balanceDue: dueAmount,
      } as any)
      doc.save(`CashPurchase_${purchase.purchase_no.replace(/\//g, "-")}.pdf`)
    } catch (err) {
      alert("Failed to generate PDF. Please try again.")
      console.error(err)
    }
  }

  if (loading) return <div style={{ padding: 24, textAlign: "center", background: "var(--bg)", minHeight: "100vh", color: "var(--text-muted)" }}>Loading…</div>
  if (!purchase) return <div style={{ padding: 24, textAlign: "center", background: "var(--bg)", minHeight: "100vh", color: "var(--text-muted)" }}>Cash purchase not found</div>

  const h3: React.CSSProperties = { marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }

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
          <BackButton fallbackHref="/dashboard/cash-purchases" className="oa-btn" />
          <div>
            <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>Cash Purchase #{purchase.purchase_no}</h1>
            <p style={{ color: "var(--text-muted)", fontSize: 13, margin: 0 }}>{purchase.supplier?.name || "Walk‑in Supplier"}</p>
          </div>
        </div>
        <div className="oa-detail-actions">
          {!isReturned && !fullyReturned && dueAmount > 0 && (
            <button className="oa-btn oa-btn-primary" onClick={() => setBalanceModal({ mode: "pay" })}><Wallet size={14} /> Pay Balance</button>
          )}
          {!isReturned && !hasReturns && <button className="oa-btn" onClick={() => router.push(`/dashboard/cash-purchases/new?id=${purchase.id}`)}><Pencil size={14} /> Edit</button>}
          {!isReturned && canReturn && canReturnMore && <button className="oa-btn" onClick={() => setShowReturn(true)} title="Return all or part of this purchase to the supplier"><Undo2 size={14} /> Return</button>}
          {(isReturned || fullyReturned) && <span className="badge-returned">Returned</span>}
          <button className="oa-btn" onClick={handlePrintPDF}><Printer size={14} /> PDF</button>
        </div>
      </div>

      <div className="card">
        <h3 style={h3}>Cash Purchase Details</h3>
        <div className="grid-2col">
          <div><div className="label">Purchase No</div><div className="value">{purchase.purchase_no}</div></div>
          <div><div className="label">Date</div><div className="value">{showDate(purchase.date)}</div></div>
          <div><div className="label">Supplier</div><div className="value">{purchase.supplier?.code ? `${purchase.supplier.code} – ` : ""}{purchase.supplier?.name || "Walk‑in Supplier"}</div></div>
          <div>
            <div className="label">Total</div>
            <div className="value" style={{ fontSize: 18, fontWeight: 700, color: "#10B981", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}><CurrencyTag size={12} />{fmtMoney(purchase.total)}</div>
          </div>
          {(purchase.discount_amount || 0) > 0 && (
            <>
              <div><div className="label">Discount Received</div><div className="value" style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(purchase.discount_amount || 0)}</div></div>
              <div><div className="label">Net Payable</div><div className="value" style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(netTotal)}</div></div>
            </>
          )}
          {hasReturns && (
            <>
              <div><div className="label">Less: Returns</div><div className="value" style={{ fontVariantNumeric: "tabular-nums", color: "#EF4444" }}>-{fmtMoney(returnedNet)}</div></div>
              <div><div className="label">Net Purchase After Returns</div><div className="value" style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(netAfterReturns)}</div></div>
              {moneyBack > 0 && (
                <div><div className="label">Money Received Back</div><div className="value" style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(moneyBack)}</div></div>
              )}
            </>
          )}
          <div><div className="label">Paid</div><div className="value" style={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(amountPaid)}</div></div>
          {whtRate > 0 && (
            <div><div className="label">Withholding Tax ({whtRate}%)</div><div className="value" style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(whtTotal)}</div></div>
          )}
          {isPartial && (
            <div><div className="label">Due</div><div className="value" style={{ fontWeight: 700, color: "#F59E0B", fontVariantNumeric: "tabular-nums" }}>{fmtMoney(dueAmount)}</div></div>
          )}
          <div>
            <div className="label">Status</div>
            {isReturned || fullyReturned
              ? <span className="badge-returned">RETURNED</span>
              : <>
                  {hasReturns && <span className="badge-partial" style={{ marginRight: 6 }}>PARTIALLY RETURNED</span>}
                  {isPartial ? <span className="badge-partial">PARTIAL</span> : <span className="badge-paid">PAID</span>}
                </>}
          </div>
          {purchase.reference && <div><div className="label">Reference</div><div className="value">{purchase.reference}</div></div>}
          {purchase.notes && <div><div className="label">Notes</div><div className="value">{purchase.notes}</div></div>}
        </div>
      </div>

      {purchase.items && purchase.items.length > 0 && (
        <div className="card">
          <h3 style={h3}>Items</h3>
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
                {purchase.items.map(item => (
                  <tr key={item.id}>
                    <td style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      {item.product_image ? (
                        <img src={item.product_image} alt="" style={{ width: 28, height: 28, objectFit: "cover", borderRadius: 4 }} />
                      ) : (
                        <div style={{ width: 28, height: 28, background: "var(--card-hover)", borderRadius: 4 }} />
                      )}
                      <span style={{ fontWeight: 600 }}>
                        {item.product_code ? `${item.product_code} – ${item.product_name || ""}` : (item.description || "Manual line")}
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
          <h3 style={h3}>Returns To Supplier</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Return No</th>
                  <th>Date</th>
                  <th style={{ textAlign: "center" }}>Items</th>
                  <th style={{ textAlign: "right" }}>Net Return (<Cur />)</th>
                  <th style={{ textAlign: "right" }}>Reduced Payable (<Cur />)</th>
                  <th style={{ textAlign: "right" }}>Money Back (<Cur />)</th>
                </tr>
              </thead>
              <tbody>
                {returnList.map((r: any) => (
                  <tr key={r.id}>
                    <td style={{ fontWeight: 600 }}>{r.return_no}</td>
                    <td>{showDate(r.return_date)}</td>
                    <td style={{ textAlign: "center" }}>{r.item_count}</td>
                    <td style={{ textAlign: "right", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(r.net_amount)}</td>
                    <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtMoney(r.ap_debit)}</td>
                    <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtMoney(r.cash_received)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {payments.length > 0 && (
        <div className="card">
          <h3 style={h3}>Payment History</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th style={{ textAlign: "right" }}>Amount (<Cur />)</th>
                  {whtRate > 0 && <th style={{ textAlign: "right" }}>WHT (<Cur />)</th>}
                  {whtRate > 0 && <th style={{ textAlign: "right" }}>Cash Out (<Cur />)</th>}
                  <th>Reference</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p: any) => (
                  <tr key={p.id}>
                    <td>{showDate(p.payment_date)}</td>
                    <td style={{ textAlign: "right", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(p.amount)}</td>
                    {whtRate > 0 && <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtMoney(p.wht_amount || 0)}</td>}
                    {whtRate > 0 && <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtMoney(round2(Number(p.amount) - Number(p.wht_amount || 0)))}</td>}
                    <td style={{ color: "var(--text-muted)" }}>{p.reference || "—"}</td>
                    <td>
                      {p.status === "reversed"
                        ? <span className="badge-returned">REVERSED</span>
                        : p.status === "edited"
                          ? <span className="badge-paid">EDITED</span>
                          : <span className="badge-paid">POSTED</span>}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      {p.status !== "reversed" && !isReturned && !hasReturns && (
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

      {balanceModal && purchase.company_id && (
        <CashPurchaseBalancePaymentModal
          mode={balanceModal.mode}
          purchase={{
            id: purchase.id,
            purchase_no: purchase.purchase_no,
            company_id: purchase.company_id,
            due: balanceModal.mode === "edit" && balanceModal.payment
              ? round2(dueAmount + Number(balanceModal.payment.amount))
              : dueAmount,
            whtRate,
          }}
          payment={balanceModal.payment}
          bankAccounts={bankAccounts}
          onClose={() => setBalanceModal(null)}
          onDone={() => { setBalanceModal(null); setReloadKey(k => k + 1) }}
        />
      )}

      {showReturn && purchase.company_id && (
        <CashPurchaseReturnModal
          purchase={{ id: purchase.id, purchase_no: purchase.purchase_no, date: purchase.date, company_id: purchase.company_id, bank_account_id: purchase.bank_account_id ?? null }}
          itemLabels={Object.fromEntries((purchase.items || []).map(i => [i.id, i.product_code ? `${i.product_code} - ${i.product_name || ""}` : (i.description || "Item")]))}
          bankAccounts={bankAccounts}
          onClose={() => setShowReturn(false)}
          onDone={() => { setShowReturn(false); setReloadKey(k => k + 1) }}
        />
      )}

      <div className="card hide-mobile">
        <h3 style={h3}>📝 Change History</h3>
        <div className="record-history">
          <RecordHistory tableName="cash_purchases" recordId={String(purchase.id)} />
        </div>
      </div>
    </div>
  )
}
