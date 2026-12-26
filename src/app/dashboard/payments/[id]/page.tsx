"use client"

import { showDate } from "@/lib/dates"
import { useState, useEffect } from "react"
import Cur from "@/components/Cur"
import BackButton from "@/components/BackButton"
import { useBreadcrumbContext } from "@/contexts/BreadcrumbContext"
import { useRouter, useParams } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { Printer, Send, Upload, Trash2, FileText, Image, CheckCircle, Paperclip, Link2Off } from "lucide-react"
import { generatePaymentPDF } from "@/lib/pdf/paymentPDF"
import RecordHistory from "@/components/RecordHistory"
import { usePlan } from "@/contexts/PlanContext"
import { useCompany } from "@/contexts/CompanyContext"
import { getWhatsAppLink, composeMessage } from "@/lib/whatsapp"
import { SHARE_FEATURE, sendWhatsAppWithLink, stopShareLinks } from "@/lib/shareLinkClient"
import { fmtMoney } from "@/lib/money"
import CurrencyTag from "@/components/CurrencyTag"
import FxCashSummary from "@/components/FxCashSummary"
import { isForeignCash, cashAmountText } from "@/lib/fcCash"

interface Payment {
  id: number
  payment_no: string
  payment_date: string
  amount: number
  payment_method: string
  payment_type: string
  party_type: string
  bank_account_id: number | null
  reference?: string
  notes?: string
  party_id: number | null
  supplier?: {
    name: string
    code: string
    phone?: string
    email?: string
  }
  allocations?: {
    invoice_id: number
    invoice_no: string
    amount: number
    amount_fc?: number
  }[]
  created_by?: string
  updated_by?: string
  currency_code?: string
  amount_fc?: number
  exchange_rate?: number
  fx_gain_loss?: number
}

interface JournalLine {
  account_id: number
  account_code?: string
  account_name?: string
  debit: number
  credit: number
  source_type: string
  description?: string
  amount_currency?: number | null
}

interface Attachment {
  id: number
  file_name: string
  file_url: string
  file_size: number
  mime_type: string
}

export default function PaymentDetailPage() {
  const router = useRouter()
  const params = useParams()
  const paymentId = params?.id as string
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const { hasFeature } = usePlan()
  const { companyName, companyTagline, logoUrl } = useCompany()

  const [payment, setPayment] = useState<Payment | null>(null)
  const { setCurrentLabel } = useBreadcrumbContext()
  useEffect(() => { if (payment?.payment_no) setCurrentLabel(String(payment?.payment_no)) }, [payment?.payment_no, setCurrentLabel])
  const [loading, setLoading] = useState(true)
  const [companyId, setCompanyId] = useState<string>("")
  const [bankName, setBankName] = useState<string>("")
  const [journalLines, setJournalLines] = useState<JournalLine[]>([])
  const [attachments, setAttachments] = useState<any[]>([])

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) setCompanyId(cid)
    })
  }, [])

  // Fetch payment details
  useEffect(() => {
    if (!companyId || !paymentId) return
    setLoading(true)

    supabase
      .from("payments")
      .select("*")
      .eq("id", paymentId)
      .eq("company_id", companyId)
      .single()
      .then(async ({ data }) => {
        if (!data) { setLoading(false); return }
        const pmt: Payment = data

        if (pmt.bank_account_id) {
          const { data: bank } = await supabase
            .from("bank_accounts")
            .select("bank_name")
            .eq("id", pmt.bank_account_id)
            .single()
          if (bank) setBankName(bank.bank_name)
        }

        if (pmt.party_id && pmt.party_type === "supplier") {
          const { data: supp } = await supabase
            .from("suppliers")
            .select("name, code, phone, country_code, email")
            .eq("id", pmt.party_id)
            .single()
          pmt.supplier = supp || undefined
        }

        const { data: allocs } = await supabase
          .from("payment_allocations")
          .select("allocated_amount, allocated_amount_fc, invoice_id, invoices(invoice_no)")
          .eq("payment_id", pmt.id)

        pmt.allocations = (allocs || []).map((a: any) => ({
          invoice_id: a.invoice_id,
          invoice_no: a.invoices?.invoice_no || "—",
          amount: a.allocated_amount ?? a.amount,
          amount_fc: a.allocated_amount_fc,
        }))

        setPayment(pmt)
        setLoading(false)
      })

    // Fetch ALL journal lines (payment + reversal) for this payment
    supabase
      .from("journal_lines")
      .select("account_id, debit, credit, amount_currency, source_type, accounts(code, name), journal_entries(description)")
      .eq("company_id", companyId)
      .in("source_type", ["payment", "payment_reversal"])
      .eq("source_id", paymentId)
      .order("entry_id", { ascending: true })
      .then(({ data: lines }) => {
        if (lines && lines.length > 0) {
          const formatted = lines.map((l: any) => ({
            account_id: l.account_id,
            account_code: l.accounts?.code || "",
            account_name: l.accounts?.name || "",
            debit: l.debit || 0,
            credit: l.credit || 0,
            amount_currency: l.amount_currency ?? null,
            source_type: l.source_type,
            description: l.journal_entries?.description || "",
          }))
          setJournalLines(formatted)
        } else {
          setJournalLines([])
        }
      })
  }, [companyId, paymentId])





  // WhatsApp link
  useEffect(() => {
    if (!paymentId || !companyId) return
    supabase.rpc("get_payment_attachments", { p_company_id: companyId, p_payment_id: Number(paymentId) })
      .then(({ data }) => { if (data) setAttachments(data) })
  }, [companyId, paymentId])

  const buildWaLink = (docLink: string) => payment && payment.supplier
    ? getWhatsAppLink(
        payment.supplier.phone || "",
        composeMessage(payment.supplier.name, `Your payment ${payment.payment_no} of ${cashAmountText(payment)} has been recorded.`,
          [`View online: ${docLink}`, `Date: ${showDate(payment.payment_date)}`]),
        (payment.supplier as any).country_code
      )
    : ""
  const waLink = buildWaLink(`https://app.oneaccountsbysiqbal.com/payment/${payment?.id}`)

  const handlePrintPDF = async () => {
    if (!payment) return

    // Account balance summary (as at issue) - null if unavailable, PDF simply hides it
    let balanceSummary: { opening: number; current: number; total: number } | null = null
    try {
      const { data: bsum } = await supabase.rpc(isForeignCash(payment) ? "get_payment_balance_summary_fc" : "get_payment_balance_summary", {
        p_company_id: companyId,
        p_payment_id: Number(payment.id),
      })
      if (bsum) {
        balanceSummary = {
          opening: bsum.opening_balance,
          current: bsum.document_amount,
          total:   bsum.total,
        }
      }
    } catch {
      balanceSummary = null
    }

    const fcPay = isForeignCash(payment)
    const payFigure = fcPay ? Number(payment.amount_fc || 0) : payment.amount
    const pdfData = {
      companyName:    companyName || "OneAccounts",
      companyAddress: "",
      companyPhone:   "",
      companyEmail:   "",
      companyTagline: companyTagline || "",
      logoUrl:        logoUrl,
      paymentNo:      payment.payment_no,
      date:           payment.payment_date,
      supplierName:    payment.supplier?.name || "Supplier",
      supplierAddress: "",
      supplierPhone:   payment.supplier?.phone || "",
      supplierEmail:   payment.supplier?.email || "",
      paymentMethod:  payment.payment_method,
      notes:          payment.notes || null,
      status:         "Processed",
      items:          [{ description: `Payment ${payment.payment_no}`, qty: 1, unit_price: payFigure, total: payFigure }],
      subtotal:       payFigure,
      total:          payFigure,
      paid:           payFigure,
      balanceDue:     0,
      balanceSummary,
      currency:       fcPay ? payment.currency_code : "PKR",
      cashPkr:        payment.amount,
      exchangeRate:   Number(payment.exchange_rate || 1),
      fxGainLoss:     Number(payment.fx_gain_loss || 0),
    }
    const doc = await generatePaymentPDF(pdfData)
    doc.save(`Payment_${payment.payment_no}.pdf`)
  }

  if (loading) return <div style={{ padding: 24, textAlign: "center", background: "var(--bg)", color: "var(--text-muted)" }}>Loading…</div>
  if (!payment) return <div style={{ padding: 24, textAlign: "center", background: "var(--bg)", color: "var(--text-muted)" }}>Payment not found</div>

  // Separate original, reversal, and edited lines for clarity (optional)
  const originalLines = journalLines.filter(l => l.source_type === 'payment')
  const reversalLines = journalLines.filter(l => l.source_type === 'payment_reversal')
  const totalDebit = journalLines.reduce((s, l) => s + l.debit, 0)
  const totalCredit = journalLines.reduce((s, l) => s + l.credit, 0)

  return (
    <div style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 20px; margin-bottom: 16px; box-shadow: var(--shadow-sm); }
        .grid-2col { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
        .label { font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 4px; }
        .value { font-size: 14px; font-weight: 500; color: var(--text); }
        table { width: 100%; border-collapse: collapse; margin-top: 12px; min-width: 600px; }
        th { text-align: left; padding: 10px 12px; background: var(--card-hover); font-weight: 700; color: var(--text-muted); font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; border-bottom: 1px solid var(--border); }
        td { padding: 10px 12px; border-bottom: 1px solid var(--border); font-size: 13px; color: var(--text); }
        tr:hover td { background: var(--card-hover); }
        .record-history { background: var(--bg-soft); border-radius: 8px; padding: 8px; }
        .table-wrapper { overflow-x: auto; -webkit-overflow-scrolling: touch; margin-top: 8px; }
        .attachments-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 12px;
          max-height: 200px;
          overflow-y: auto;
          padding: 4px 0;
        }
        .attachment-item {
          display: flex;
          align-items: center;
          justify-content: space-between;
          background: var(--bg-soft);
          border-radius: 6px;
          padding: 6px 8px;
          font-size: 12px;
        }
        .attachment-link {
          display: flex;
          align-items: center;
          gap: 6px;
          color: var(--primary);
          text-decoration: none;
          overflow: hidden;
          white-space: nowrap;
          text-overflow: ellipsis;
          max-width: calc(100% - 30px);
        }
        .attachment-link:hover { text-decoration: underline; }
        .toast {
          position: fixed;
          bottom: 24px;
          right: 24px;
          background: #065F46;
          color: white;
          padding: 10px 16px;
          border-radius: 8px;
          font-size: 13px;
          display: flex;
          align-items: center;
          gap: 8px;
          z-index: 200;
          box-shadow: 0 4px 12px rgba(0,0,0,0.2);
          animation: fadeOut 3s forwards;
        }
        @keyframes fadeOut {
          0% { opacity: 1; }
          70% { opacity: 1; }
          100% { opacity: 0; visibility: hidden; }
        }
        .source-tag {
          font-size: 10px;
          font-weight: 700;
          padding: 2px 6px;
          border-radius: 4px;
          margin-left: 6px;
          background: rgba(148,163,184,0.15);
          color: #94a3b8;
          display: inline-block;
        }
        @media (max-width: 640px) {
          .grid-2col { grid-template-columns: 1fr; }
          .attachments-grid { grid-template-columns: 1fr; }
        }
      `}</style>



      <div className="oa-detail-header">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <BackButton fallbackHref="/dashboard/payments" className="oa-btn" />
          <div>
            <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>Payment #{payment.payment_no}</h1>
            <p style={{ color: "var(--text-muted)", fontSize: 13, margin: 0 }}>{payment.supplier?.name || "Unknown Supplier"}</p>
          </div>
        </div>
        <div className="oa-detail-actions">
          {waLink && hasFeature("whatsapp_invoice") && (
            <a href={waLink} target="_blank" rel="noopener noreferrer" className="oa-btn oa-btn-whatsapp" onClick={hasFeature(SHARE_FEATURE) ? (e) => { e.preventDefault(); sendWhatsAppWithLink({ secureOn: true, docType: "payment", docId: payment.id, build: buildWaLink }) } : undefined}>
              <Send size={14} /> WhatsApp
            </a>
          )}
          {hasFeature(SHARE_FEATURE) && (
            <button className="oa-btn" onClick={() => stopShareLinks("payment", payment.id)} title="Switch off every link already sent for this payment">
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
          <div>
            <div className="label">Payment No.</div>
            <div className="value">{payment.payment_no}</div>
          </div>
          <div>
            <div className="label">Date</div>
            <div className="value">{showDate(payment.payment_date)}</div>
          </div>
          <div>
            <div className="label">Type</div>
            <div className="value">{payment.payment_type === "expense" ? "Expense Payment" : "Supplier Payment"}</div>
          </div>
          <div>
            <div className="label">Supplier</div>
            <div className="value">{payment.supplier?.code} – {payment.supplier?.name || "—"}</div>
          </div>
          <div>
            <div className="label">Amount</div>
            <div className="value" style={{ fontSize: 18, fontWeight: 700, color: "#F59E0B", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{isForeignCash(payment) ? <><CurrencyTag size={12} code={payment.currency_code} />{fmtMoney(payment.amount_fc)}</> : <><CurrencyTag size={12} />{fmtMoney(payment.amount)}</>}</div>
          </div>
          <div>
            <div className="label">Bank</div>
            <div className="value">{bankName || "—"}</div>
          </div>
          <div>
            <div className="label">Method</div>
            <div className="value">{payment.payment_method}</div>
          </div>
          <div>
            <div className="label">Status</div>
            <span style={{ padding: "2px 10px", borderRadius: 12, fontSize: 12, fontWeight: 700, background: "#065F46", color: "#6EE7B7" }}>Processed</span>
          </div>
          {payment.reference && (
            <div>
              <div className="label">Reference</div>
              <div className="value">{payment.reference}</div>
            </div>
          )}
          {payment.notes && (
            <div>
              <div className="label">Notes</div>
              <div className="value">{payment.notes}</div>
            </div>
          )}
          {payment.created_by && (
            <div>
              <div className="label">Created by</div>
              <div className="value">{payment.created_by}</div>
            </div>
          )}
          {payment.updated_by && (
            <div>
              <div className="label">Last updated by</div>
              <div className="value">{payment.updated_by}</div>
            </div>
          )}
        </div>
      </div>

      <FxCashSummary doc={payment} kind="payment" />

      {payment.allocations && payment.allocations.length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }}>Applied to Bills</h3>
          <div className="table-wrapper">
            <table>
              <thead>
                <tr><th>Bill Number</th>{isForeignCash(payment) ? <><th style={{ textAlign: "right" }}>Amount ({payment.currency_code})</th><th style={{ textAlign: "right" }}>Booked at (<Cur />)</th></> : <th style={{ textAlign: "right" }}>Amount (<Cur />)</th>}</tr>
              </thead>
              <tbody>
                {payment.allocations.map((alloc, idx) => (
                  <tr key={idx}>
                    <td>{alloc.invoice_no}</td>
                    {isForeignCash(payment)
                      ? <><td style={{ textAlign: "right", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(alloc.amount_fc)}</td><td style={{ textAlign: "right", color: "var(--text-muted)", fontVariantNumeric: "tabular-nums" }}>{fmtMoney(alloc.amount)}</td></>
                      : <td style={{ textAlign: "right", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(alloc.amount)}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {journalLines.length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }}>📒 Journal Entries (incl. reversals)</h3>
          <div className="table-wrapper">
            <table>
              <thead>
                <tr><th>Account</th><th style={{ textAlign: "right" }}>Debit (<Cur />)</th><th style={{ textAlign: "right" }}>Credit (<Cur />)</th>{isForeignCash(payment) && <th style={{ textAlign: "right" }}>{payment.currency_code}</th>}</tr>
              </thead>
              <tbody>
                {journalLines.map((line, idx) => (
                  <tr key={idx} style={line.source_type === 'payment_reversal' ? { opacity: 0.8, fontStyle: 'italic' } : {}}>
                    <td>
                      {line.account_code} – {line.account_name}
                      {line.source_type === 'payment_reversal' && <span className="source-tag">REVERSAL</span>}
                      {line.source_type === 'payment' && line.description?.includes('(edited)') && <span className="source-tag" style={{background: 'rgba(59,130,246,0.15)', color:'#3b82f6'}}>EDITED</span>}
                    </td>
                    <td style={{ textAlign: "right", color: line.debit > 0 ? "#F87171" : "var(--text-muted)" }}>{line.debit > 0 ? fmtMoney(line.debit) : "–"}</td>
                    <td style={{ textAlign: "right", color: line.credit > 0 ? "#2DD4BF" : "var(--text-muted)" }}>{line.credit > 0 ? fmtMoney(line.credit) : "–"}</td>
                    {isForeignCash(payment) && <td style={{ textAlign: "right", color: "var(--text-muted)" }}>{line.amount_currency != null ? fmtMoney(line.amount_currency) : "–"}</td>}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr style={{ background: "var(--card-hover)", fontWeight: 700 }}>
                  <td>Total</td>
                  <td style={{ textAlign: "right", color: "#F87171" }}>{fmtMoney(totalDebit)}</td>
                  <td style={{ textAlign: "right", color: "#2DD4BF" }}>{fmtMoney(totalCredit)}</td>
                  {isForeignCash(payment) && <td />}
                </tr>
              </tfoot>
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
      {payment && payment.id && (
        <div className="card">
          <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }}>📝 Change History</h3>
          <div className="record-history">
            <RecordHistory tableName="payments" recordId={String(payment.id)} />
          </div>
        </div>
      )}
    </div>
  )
}