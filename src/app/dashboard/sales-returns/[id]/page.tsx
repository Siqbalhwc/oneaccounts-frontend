"use client"

import { fmtQty } from "@/lib/format-number"
import { useState, useEffect } from "react"
import Cur from "@/components/Cur"
import BackButton from "@/components/BackButton"
import { useBreadcrumbContext } from "@/contexts/BreadcrumbContext"
import { useRouter, useParams } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { Printer, FileText, Undo2, AlertTriangle, X } from "lucide-react"
import { useRole } from "@/contexts/RoleContext"
import GatePassChip from "@/components/GatePassChip"
import RecordHistory from "@/components/RecordHistory"
import { usePlan } from "@/contexts/PlanContext"
import { useCompany } from "@/contexts/CompanyContext"
import { fmtMoney, fmtRate } from "@/lib/money"
import CurrencyTag from "@/components/CurrencyTag"
import { generateCreditNotePDF } from "@/lib/pdf/salesDocsPDF"
import { useInvoiceOptions } from "@/lib/useInvoiceOptions"

interface ReturnItem {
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

interface SalesReturn {
  id: number
  invoice_no: string
  date: string
  due_date: string
  total: number
  paid: number
  status: string
  reversed_at?: string | null
  gp_ref?: string | null
  gp_vehicle?: string | null
  gp_driver?: string | null
  gp_received_by?: string | null
  gp_verified_by?: string | null
  gp_verified_at?: string | null
  reversed_by?: string | null
  reversal_reason?: string | null
  reference?: string
  notes?: string
  party_id: number
  original_invoice_id?: number
  original_invoice_no?: string
  customer?: {
    name: string
    code: string
    phone?: string
  }
  items?: ReturnItem[]
}

interface JournalLine {
  account_id: number
  account_code?: string
  account_name?: string
  debit: number
  credit: number
}

export default function SalesReturnDetailPage() {
  const router = useRouter()
  const params = useParams()
  const returnId = params?.id as string
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const { hasFeature } = usePlan()
  const { companyName, companyTagline, logoUrl } = useCompany()
  const invOpts = useInvoiceOptions()

  const [ret, setRet] = useState<SalesReturn | null>(null)
  const { setCurrentLabel } = useBreadcrumbContext()
  useEffect(() => { if (ret?.invoice_no) setCurrentLabel(String(ret?.invoice_no)) }, [ret?.invoice_no, setCurrentLabel])
  const [loading, setLoading] = useState(true)
  const [companyId, setCompanyId] = useState("")
  const [journalLines, setJournalLines] = useState<JournalLine[]>([])
  const { role } = useRole()
  const canReverse = role === "admin" || role === "accountant"
  const [showRev, setShowRev] = useState(false)
  const [revReason, setRevReason] = useState("")
  const [revDate, setRevDate] = useState(new Date().toLocaleDateString("en-CA"))
  const [revBusy, setRevBusy] = useState(false)
  const [revErr, setRevErr] = useState("")

  const doReverse = async () => {
    if (!ret || revBusy) return
    if (revReason.trim().length < 3) { setRevErr("Please write the reason for reversing this return."); return }
    setRevBusy(true); setRevErr("")
    const { data: { user } } = await supabase.auth.getUser()
    const { error } = await supabase.rpc(ret.original_invoice_id ? "reverse_sales_return" : "reverse_historical_sales_return", {
      p_company_id: companyId, p_return_id: ret.id, p_reason: revReason.trim(),
      p_user_email: user?.email || "", p_reversal_date: revDate || null,
    })
    if (error) { setRevErr(error.message); setRevBusy(false); return }
    window.location.reload()
  }

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) setCompanyId(cid)
    })
  }, [])

  useEffect(() => {
    if (!companyId || !returnId) return
    setLoading(true)

    // Load return header
    supabase
      .from("invoices")
      .select("*")
      .eq("id", returnId)
      .eq("company_id", companyId)
      .eq("type", "sale_return")
      .single()
      .then(async ({ data }) => {
        if (!data) { setLoading(false); return }

        const returnData: SalesReturn = data

        // Customer
        if (returnData.party_id) {
          const { data: cust } = await supabase
            .from("customers")
            .select("name, code, phone")
            .eq("id", returnData.party_id)
            .single()
          returnData.customer = cust || undefined
        }

        // Original invoice number (for linking)
        if (returnData.original_invoice_id) {
          const { data: orig } = await supabase
            .from("invoices")
            .select("invoice_no")
            .eq("id", returnData.original_invoice_id)
            .maybeSingle()
          if (orig) {
            returnData.original_invoice_no = orig.invoice_no
          }
        }

        // Items
        const { data: items } = await supabase
          .from("invoice_items")
          .select("*")
          .eq("invoice_id", returnData.id)

        if (items && items.length > 0) {
          const productIds = items
            .map((i: any) => i.product_id)
            .filter((id: any) => id != null)

          if (productIds.length > 0) {
            const { data: products } = await supabase
              .from("products")
              .select("id, code, name, image_path")
              .in("id", productIds)

            const productMap: Record<number, any> = {}
            if (products) {
              products.forEach((p: any) => { productMap[p.id] = p })
            }

            returnData.items = items.map((item: any) => {
              const prod = productMap[item.product_id]
              return {
                ...item,
                product_code:  prod?.code       || "",
                product_name:  prod?.name       || "",
                product_image: prod?.image_path || null,
              }
            })
          } else {
            returnData.items = items.map((item: any) => ({
              ...item,
              product_code:  "",
              product_name:  "",
              product_image: null,
            }))
          }
        } else {
          returnData.items = []
        }

        setRet(returnData)
        setLoading(false)
      })

    // Load journal lines for this return
    supabase
      .from("journal_lines")
      .select("account_id, debit, credit, accounts(code, name)")
      .eq("company_id", companyId)
      .eq("source_type", "sale_return")
      .eq("source_id", returnId)
      .then(({ data: lines }) => {
        if (lines && lines.length > 0) {
          const formatted = lines.map((l: any) => ({
            account_id:   l.account_id,
            account_code: l.accounts?.code || "",
            account_name: l.accounts?.name || "",
            debit:        l.debit  || 0,
            credit:       l.credit || 0,
          }))
          setJournalLines(formatted)
        }
      })
  }, [companyId, returnId])

  if (loading)   return <div style={{ padding: 24, textAlign: "center", background: "var(--bg)", minHeight: "100vh", color: "var(--text-muted)" }}>Loading…</div>
  if (!ret)      return <div style={{ padding: 24, textAlign: "center", background: "var(--bg)", minHeight: "100vh", color: "var(--text-muted)" }}>Return not found</div>

  const balanceDue = ret.total - (ret.paid || 0)
  const totalDebit  = journalLines.reduce((s: number, l: JournalLine) => s + l.debit,  0)
  const totalCredit = journalLines.reduce((s: number, l: JournalLine) => s + l.credit, 0)

  const handleCreditNotePDF = async () => {
    if (!ret) return
    try {
      const { data: cu } = await supabase.from("customers")
        .select("name, code, phone, address, email, ntn, strn").eq("id", ret.party_id).maybeSingle()
      const { data: stl } = await supabase.from("sales_return_settlements").select("applied_to_invoice, freed_to_advance").eq("return_id", ret.id).maybeSingle()
      let hist: { appliedToInvoice: number; movedToAdvance: number; appliedLabel: string } | null = null
      if (!ret.original_invoice_id) {
        const { data: al } = await supabase.from("historical_return_allocations").select("amount").eq("return_id", ret.id).is("invoice_id", null)
        if (al) {
          const opening = al.reduce((s: number, a: any) => s + Number(a.amount), 0)
          hist = { appliedToInvoice: opening, movedToAdvance: Number(ret.total) - opening, appliedLabel: "Adjusted against opening balance" }
        }
      }
      const fmt = (d?: string) => (d ? new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "")
      const lines = (ret.items || []).map((i: any) => ({
        description: i.description || i.product_name || "",
        qty: Number(i.qty || 0), unit_price: Number(i.unit_price || 0),
        tax_rate: Number(i.tax_rate || 0), tax_amount: Number(i.tax_amount || 0), total: Number(i.total || 0),
      }))
      const totalTax = lines.reduce((s: number, l: any) => s + l.tax_amount, 0)
      const note = String(ret.notes || "")
      const m = note.match(/Reason:\s*(.*)$/)
      const reason = m ? m[1] : (note && !/^Return of Invoice/.test(note) ? note : null)
      const doc = await generateCreditNotePDF({
        companyName: companyName || "", companyAddress: "", companyPhone: "", companyEmail: "",
        companyTagline: companyTagline || "", logoUrl, hideLogo: invOpts.hideLogo,
        showNtnStrn: invOpts.showNtnStrn, companyNtn: invOpts.companyNtn, companyStrn: invOpts.companyStrn,
        creditNoteNo: ret.invoice_no, date: fmt(ret.date),
        originalInvoiceNo: ret.original_invoice_no || null,
        reference: ret.reference || null,
        customer: { name: (cu as any)?.name || ret.customer?.name || "", code: (cu as any)?.code, phone: (cu as any)?.phone, address: (cu as any)?.address, email: (cu as any)?.email, ntn: (cu as any)?.ntn, strn: (cu as any)?.strn },
        items: lines,
        subtotal: Number(ret.total) - totalTax, totalTax, total: Number(ret.total),
        reason, settlement: stl ? { appliedToInvoice: Number((stl as any).applied_to_invoice), movedToAdvance: Number((stl as any).freed_to_advance) } : hist,
      })
      doc.save("CreditNote_" + String(ret.invoice_no).replace(/\//g, "-") + ".pdf")
    } catch (e: any) {
      window.alert(e?.message || "Could not create the credit note PDF")
    }
  }


  return (
    <div style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 20px; margin-bottom: 16px; box-shadow: var(--shadow-sm); }
        .row { display: flex; margin-bottom: 10px; font-size: 14px; align-items: center; }
        .label { width: 130px; color: var(--text-muted); font-weight: 600; font-size: 12px; text-transform: uppercase; }
        .value { color: var(--text); font-weight: 500; }
        table { width: 100%; border-collapse: collapse; margin-top: 12px; }
        th { text-align: left; padding: 10px 12px; background: var(--card-hover); font-weight: 700; color: var(--text-muted); font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; border-bottom: 1px solid var(--border); }
        td { padding: 10px 12px; border-bottom: 1px solid var(--border); font-size: 13px; color: var(--text); }
        tr:hover td { background: var(--card-hover); }
        .badge { display: inline-block; padding: 2px 10px; border-radius: 12px; font-size: 12px; font-weight: 700; }
        .badge-return { background: #065F46; color: #6EE7B7; }
        .record-history { background: var(--bg-soft); border-radius: 8px; padding: 8px; }
        @media (max-width: 640px) {
          .row { flex-direction: column; align-items: flex-start; }
          .label { margin-bottom: 2px; }
        }
      `}</style>

      <div className="oa-detail-header">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <BackButton fallbackHref="/dashboard/sales-returns" className="oa-btn" />
          <div>
            <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>Return #{ret.invoice_no}</h1>
            <p style={{ color: "var(--text-muted)", fontSize: 13, margin: 0 }}>{ret.customer?.name || "Unknown Customer"}</p>
          </div>
        </div>
        <div className="oa-detail-actions">
          {canReverse && !ret.reversed_at && (
            <button className="oa-btn" style={{ color: "var(--danger)", borderColor: "var(--danger)" }} onClick={() => { setRevErr(""); setShowRev(true) }}><Undo2 size={14} /> Reverse return</button>
          )}
          <button className="oa-btn" onClick={handleCreditNotePDF}><FileText size={14} /> PDF</button>
          <button className="oa-btn" onClick={() => window.print()}><Printer size={14} /> Print</button>
        </div>
      </div>

      {ret.reversed_at && (
        <div className="card" role="status" style={{ borderColor: "var(--danger)", background: "var(--danger-bg)", display: "flex", gap: 10, alignItems: "flex-start" }}>
          <Undo2 size={18} style={{ color: "var(--danger)", flexShrink: 0, marginTop: 2 }} />
          <div style={{ fontSize: 13, color: "var(--text)", lineHeight: 1.5 }}>
            <b>This return was reversed</b> on {new Date(ret.reversed_at).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
            {ret.reversed_by ? <> by {ret.reversed_by}</> : null}. Stock, accounts, the invoice and the customer balance were restored, and the quantity can be returned again.
            {ret.reversal_reason && <div style={{ marginTop: 4 }}><b>Reason:</b> {ret.reversal_reason}</div>}
          </div>
        </div>
      )}

      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "var(--text)" }}>Return Details</h3>
          {!ret.reversed_at && hasFeature("sales_orders") && <GatePassChip kind="inward" companyId={companyId} docId={ret.id} onSaved={() => window.location.reload()}
            data={ret.gp_ref ? { ref: ret.gp_ref, vehicle: ret.gp_vehicle || "", driver: ret.gp_driver || "", receiver: ret.gp_received_by, by: ret.gp_verified_by, at: ret.gp_verified_at } : null} />}
        </div>
        <div className="row"><span className="label">Date</span><span className="value">{ret.date}</span></div>
        <div className="row"><span className="label">Due Date</span><span className="value">{ret.due_date}</span></div>
        <div className="row"><span className="label">Customer</span><span className="value">{ret.customer?.code} – {ret.customer?.name}</span></div>
        <div className="row"><span className="label">Total</span><span className="value" style={{ fontSize: 18, fontWeight: 700, color: "#F59E0B", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}><CurrencyTag size={12} />{fmtMoney(ret.total)}</span></div>
        <div className="row"><span className="label">Paid</span><span className="value" style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(ret.paid)}</span></div>
        <div className="row"><span className="label">Due</span><span className="value" style={{ color: balanceDue > 0 ? "#EF4444" : "#10B981", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(balanceDue)}</span></div>
        <div className="row">
          <span className="label">Status</span>
          {ret.reversed_at
            ? <span className="badge" style={{ background: "var(--danger-bg)", color: "var(--danger)", border: "1px solid var(--danger)" }}>Reversed</span>
            : <span className={`badge badge-return`}>{ret.status}</span>}
        </div>
        {ret.reference && <div className="row"><span className="label">Reference</span><span className="value">{ret.reference}</span></div>}
        {ret.notes && <div className="row"><span className="label">Notes</span><span className="value">{ret.notes}</span></div>}
        {!ret.original_invoice_id && (
          <div className="row">
            <span className="label">Original Invoice</span>
            <span className="value">Not linked to any invoice</span>
          </div>
        )}
        {ret.original_invoice_id && (
          <div className="row">
            <span className="label">Original Invoice</span>
            <span className="value">
              <a href={`/dashboard/invoices/${ret.original_invoice_id}`} style={{ color: "var(--primary)" }}>
                {ret.original_invoice_no || `Invoice #${ret.original_invoice_id}`}
              </a>
            </span>
          </div>
        )}
      </div>

      {ret.items && ret.items.length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }}>Items</h3>
          <table>
            <thead>
              <tr>
                <th>Product</th>
                <th>Description</th>
                <th style={{ textAlign: "center" }}>Qty</th>
                <th style={{ textAlign: "right" }}>Unit Price (<Cur />)</th>
                <th style={{ textAlign: "right" }}>Total (<Cur />)</th>
              </tr>
            </thead>
            <tbody>
              {ret.items.map(item => (
                <tr key={item.id}>
                  <td style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    {item.product_image ? (
                      <img src={item.product_image} alt="" style={{ width: 28, height: 28, objectFit: "cover", borderRadius: 4 }} />
                    ) : (
                      <div style={{ width: 28, height: 28, background: "var(--card-hover)", borderRadius: 4 }} />
                    )}
                    <span style={{ fontWeight: 600 }}>{item.product_code ? `${item.product_code} – ${item.product_name || ""}` : item.description}</span>
                  </td>
                  <td style={{ color: "var(--text-muted)" }}>{item.product_code ? item.description : ""}</td>
                  <td style={{ textAlign: "center" }}>{fmtQty(item.qty)}</td>
                  <td style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtRate(item.unit_price)}</td>
                  <td style={{ textAlign: "right", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(item.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {journalLines.length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }}>📒 Journal Entry (Reversal)</h3>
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
                  <td style={{ textAlign: "right", color: line.debit  > 0 ? "#F87171" : "var(--text-muted)" }}>
                    {line.debit  > 0 ? fmtMoney(line.debit)  : "–"}
                  </td>
                  <td style={{ textAlign: "right", color: line.credit > 0 ? "#2DD4BF" : "var(--text-muted)" }}>
                    {line.credit > 0 ? fmtMoney(line.credit) : "–"}
                  </td>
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
      )}

      <div className="card">
        <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }}>📝 Change History</h3>
        <div className="record-history">
          <RecordHistory tableName="invoices" recordId={String(ret.id)} />
        </div>
      </div>

      {showRev && ret && (
        <div onClick={() => { if (!revBusy) setShowRev(false) }} style={{ position: "fixed", inset: 0, background: "var(--overlay, rgba(0,0,0,0.5))", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div role="dialog" aria-modal="true" aria-labelledby="rev-title" onClick={e => e.stopPropagation()}
            style={{ background: "var(--card)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 14, width: "100%", maxWidth: 480, padding: 20, boxShadow: "var(--shadow-lg, 0 20px 50px rgba(0,0,0,.3))" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <h3 id="rev-title" style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>Reverse return {ret.invoice_no}?</h3>
              <button type="button" className="oa-btn" onClick={() => setShowRev(false)} disabled={revBusy} aria-label="Close"><X size={14} /></button>
            </div>
            <div style={{ display: "flex", gap: 8, padding: "10px 12px", borderRadius: 8, border: "1px solid var(--warning)", background: "var(--warning-bg)", fontSize: 12, lineHeight: 1.5, marginBottom: 14 }}>
              <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1, color: "var(--warning)" }} />
              <span>This undoes the whole return: the stock (good units leave stock again), the accounts (a counter journal entry is posted), the invoice, and the customer balance. The quantity becomes returnable again. It cannot be edited, only reversed and posted again.</span>
            </div>
            <label className="label" style={{ width: "auto", display: "block", marginBottom: 4 }} htmlFor="rev-date">Reversal date</label>
            <input id="rev-date" type="date" value={revDate} min={ret.date} onChange={e => setRevDate(e.target.value)}
              style={{ width: "100%", height: 38, borderRadius: 8, border: "1px solid var(--border)", background: "var(--card)", color: "var(--text)", padding: "0 10px", marginBottom: 12, fontFamily: "inherit" }} />
            <label className="label" style={{ width: "auto", display: "block", marginBottom: 4 }} htmlFor="rev-reason">Reason (required)</label>
            <textarea id="rev-reason" value={revReason} onChange={e => setRevReason(e.target.value)} rows={3} placeholder="Why is this return being reversed?"
              style={{ width: "100%", borderRadius: 8, border: "1px solid var(--border)", background: "var(--card)", color: "var(--text)", padding: 10, fontFamily: "inherit", resize: "vertical" }} />
            {revErr && <div role="alert" style={{ marginTop: 10, padding: "8px 12px", borderRadius: 8, border: "1px solid var(--danger)", background: "var(--danger-bg)", fontSize: 12, lineHeight: 1.5 }}>{revErr}</div>}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
              <button type="button" className="oa-btn" onClick={() => setShowRev(false)} disabled={revBusy}>Cancel</button>
              <button type="button" className="oa-btn" disabled={revBusy || revReason.trim().length < 3}
                style={{ background: "var(--danger)", color: "var(--card)", borderColor: "var(--danger)", fontWeight: 700 }} onClick={doReverse}>
                {revBusy ? "Reversing..." : "Reverse return"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}