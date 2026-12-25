"use client"

import { useEffect, useState } from "react"
import Cur from "@/components/Cur"
import BackButton from "@/components/BackButton"
import { useBreadcrumbContext } from "@/contexts/BreadcrumbContext"
import { useParams, useRouter } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { Printer, Send, Paperclip, FileText, Link2Off } from "lucide-react"
import { useRole } from "@/contexts/RoleContext"
import DocOfficerInfo from "@/components/DocOfficerInfo"
import { usePlan } from "@/contexts/PlanContext"
import { generateReceiptPDF } from "@/lib/pdf/receiptPDF"
import { useCompany } from "@/contexts/CompanyContext"
import RecordHistory from "@/components/RecordHistory"
import { getWhatsAppLink, composeMessage } from "@/lib/whatsapp"
import { SHARE_FEATURE, sendWhatsAppWithLink, stopShareLinks } from "@/lib/shareLinkClient"
import { fmtMoney } from "@/lib/money"
import CurrencyTag from "@/components/CurrencyTag"
import FxCashSummary from "@/components/FxCashSummary"
import { isForeignCash, cashAmountText, fmtFxRate } from "@/lib/fcCash"

interface Receipt {
  id: number
  receipt_no: string
  date: string
  amount: number
  payment_method: string
  bank_account_id: number | null
  income_account_id: number | null
  party_id: number | null
  reference?: string
  notes?: string
  currency_code?: string
  amount_fc?: number
  exchange_rate?: number
  fx_gain_loss?: number
}

interface Customer {
  id: number
  code: string
  name: string
  phone?: string
  country_code?: string
  balance: number
}

interface Bank {
  id: number
  bank_name: string
  account_number?: string
}

interface JournalLine {
  account_id: number
  account_code?: string
  account_name?: string
  description?: string
  debit: number
  credit: number
  amount_currency?: number | null
}

export default function ReceiptDetailPage() {
  const { id } = useParams()
  const router = useRouter()
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  const { role } = useRole()
  const { hasFeature } = usePlan()
  const { companyName, companyTagline, logoUrl } = useCompany()

  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const { setCurrentLabel } = useBreadcrumbContext()
  useEffect(() => { if (receipt?.receipt_no) setCurrentLabel(String(receipt?.receipt_no)) }, [receipt?.receipt_no, setCurrentLabel])
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [bank, setBank] = useState<Bank | null>(null)
  const [journalLines, setJournalLines] = useState<JournalLine[]>([])
  const [allocations, setAllocations] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [attachments, setAttachments] = useState<any[]>([])

  useEffect(() => {
    if (!role || !id) return

    const fetchData = async () => {
      // 1. Receipt
      const { data: rec } = await supabase
        .from("receipts")
        .select("*")
        .eq("id", id)
        .single()
      if (!rec) { setLoading(false); return }
      setReceipt(rec)

      // 2. Customer
      if (rec.party_id) {
        const { data: cust } = await supabase
          .from("customers")
          .select("id, code, name, phone, country_code, balance")
          .eq("id", rec.party_id)
          .single()
        setCustomer(cust)
      }

      // 3. Bank
      if (rec.bank_account_id) {
        const { data: bk } = await supabase
          .from("bank_accounts")
          .select("id, bank_name, account_number")
          .eq("id", rec.bank_account_id)
          .single()
        setBank(bk ? { id: bk.id, bank_name: bk.bank_name, account_number: bk.account_number } : null)
      }

      // 4. Journal lines
      const { data: lines } = await supabase
        .from("journal_lines")
        .select("account_id, debit, credit, amount_currency, accounts(code, name)")
        .eq("source_type", "receipt")
        .eq("source_id", id)
      if (lines) {
        const formatted = lines.map((l: any) => ({
          account_id: l.account_id,
          account_code: l.accounts?.code || "",
          account_name: l.accounts?.name || "",
          description: l.description || "",
          debit: l.debit || 0,
          credit: l.credit || 0,
          amount_currency: l.amount_currency ?? null,
        }))
        setJournalLines(formatted)
      }

      // 5. Allocations
      supabase
        .from("receipt_allocations")
        .select("amount, amount_fc, invoices(invoice_no)")
        .eq("receipt_id", rec.id)
        .then(({ data: allocs }) => {
          if (allocs) {
            const mapped = allocs.map((a: any) => ({
              invoice_no: a.invoices?.invoice_no || "—",
              amount: a.amount,
              amount_fc: a.amount_fc,
            }))
            setAllocations(mapped)
          }
        })

      // 6. Attachments
      supabase.rpc("get_receipt_attachments", { p_company_id: rec.company_id, p_receipt_id: rec.id })
        .then(({ data }) => { if (data) setAttachments(data) })
      setLoading(false)
    }
    fetchData()
  }, [role, id])

  // Safe WhatsApp link using the helper
  const buildWaLink = (docLink: string) => customer?.phone
    ? getWhatsAppLink(
        customer.phone,
        composeMessage(customer.name, `Your receipt ${receipt?.receipt_no} of ${cashAmountText(receipt)} has been recorded.`,
          [`View online: ${docLink}`, `Date: ${receipt?.date}`]),
        customer.country_code
      )
    : ""
  const waLink = buildWaLink(`https://app.oneaccountsbysiqbal.com/receipt/${receipt?.id}`)

  const handlePDF = async () => {
    if (!receipt) return

    // Account balance summary (as at issue) - null if unavailable, PDF simply hides it
    let balanceSummary: { opening: number; current: number; total: number } | null = null
    try {
      const { data: bsum } = await supabase.rpc(isForeignCash(receipt) ? "get_receipt_balance_summary_fc" : "get_receipt_balance_summary", {
        p_company_id: (receipt as any).company_id,
        p_receipt_id: Number(receipt.id),
      })
      if (bsum) {
        balanceSummary = {
          opening: Number(bsum.opening_balance),
          current: Number(bsum.document_amount),
          total:   Number(bsum.total),
        }
      }
    } catch {
      balanceSummary = null
    }

    const pdfData: any = {
      balanceSummary,
      companyName:    companyName || "OneAccounts",
      companyAddress: "",
      companyPhone:   "",
      companyEmail:   "",
      companyTagline: companyTagline || "",
      logoUrl:        logoUrl,
      receiptNo:      receipt.receipt_no,
      date:           receipt.date,
      customerName:    customer?.name || "Customer",
      customerAddress: "",
      customerPhone:   customer?.phone || "",
      customerEmail:   "",
      paymentMethod:   receipt.payment_method,
      amount:          receipt.amount || 0,
      currency:        isForeignCash(receipt) ? receipt.currency_code : "PKR",
      amountFc:        Number(receipt.amount_fc || 0),
      exchangeRate:    Number(receipt.exchange_rate || 1),
      fxGainLoss:      Number(receipt.fx_gain_loss || 0),
      reference:       receipt.reference || "",
      notes:           receipt.notes || "",
      status:          "Active",
      journalLines:    journalLines.map(l => ({
        account_code: l.account_code || "",
        account_name: l.account_name || "",
        description:   l.description || "",
        debit:         l.debit,
        credit:        l.credit,
      })),
    }

    const doc = await generateReceiptPDF(pdfData)
    doc.save(`Receipt_${receipt.receipt_no}.pdf`)
  }

  if (loading || !role) {
    return <div style={{ padding: 24, textAlign: "center", background: "var(--bg)", minHeight: "100vh", color: "var(--text-muted)" }}>Loading…</div>
  }
  if (!receipt) {
    return <div style={{ padding: 24, textAlign: "center", background: "var(--bg)", minHeight: "100vh", color: "var(--text-muted)" }}>Receipt not found.</div>
  }

  const totalDebit = journalLines.reduce((s, l) => s + l.debit, 0)
  const totalCredit = journalLines.reduce((s, l) => s + l.credit, 0)

  return (
    <div style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .receipt-card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 20px; margin-bottom: 16px; box-shadow: var(--shadow-sm); }
        .grid-2col { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
        .label { font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 4px; }
        .value { font-size: 14px; font-weight: 500; color: var(--text); }
        table { width: 100%; border-collapse: collapse; margin-top: 12px; }
        th { text-align: left; padding: 10px 12px; background: var(--card); font-weight: 700; color: var(--text-muted); font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; border-bottom: 2px solid var(--border); }
        td { padding: 10px 12px; border-bottom: 1px solid var(--border); font-size: 13px; color: var(--text); }
        tr:hover td { background: var(--card-hover); }
        .record-history { background: var(--bg); border-radius: 8px; padding: 8px; }
        .status-badge { padding: 2px 10px; border-radius: 12px; font-size: 12px; font-weight: 700; background: #065F46; color: #6EE7B7; display: inline-block; }
        @media (max-width: 640px) {
          .grid-2col { grid-template-columns: 1fr; }
          .receipt-card { padding: 16px; }
        }
      `}</style>

      {/* Header */}
      <div className="oa-detail-header">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <BackButton fallbackHref="/dashboard/receipts" className="oa-btn" />
          <div>
            <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>Receipt #{receipt.receipt_no}</h1>
            <p style={{ color: "var(--text-muted)", fontSize: 13, margin: 0 }}>{customer?.name || "Unknown Customer"}</p>
          </div>
        </div>
        <div className="oa-detail-actions">
          {waLink && hasFeature("whatsapp_invoice") && (
            <a href={waLink} target="_blank" rel="noopener noreferrer" className="oa-btn oa-btn-whatsapp" onClick={hasFeature(SHARE_FEATURE) ? (e) => { e.preventDefault(); sendWhatsAppWithLink({ secureOn: true, docType: "receipt", docId: receipt.id, build: buildWaLink }) } : undefined}>
              <Send size={14} /> WhatsApp
            </a>
          )}
          {hasFeature(SHARE_FEATURE) && (
            <button className="oa-btn" onClick={() => stopShareLinks("receipt", receipt.id)} title="Switch off every link already sent for this receipt">
              <Link2Off size={14} /> Stop links
            </button>
          )}
          <button className="oa-btn" onClick={handlePDF}><Printer size={14} /> PDF</button>
        </div>
      </div>

      {/* Details card */}
      <div className="receipt-card">
        <div className="grid-2col">
          <div>
            <div className="label">Date</div>
            <div className="value">{new Date(receipt.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}</div>
          </div>
          <div>
            <div className="label">Customer</div>
            <div className="value">{customer ? `${customer.code} – ${customer.name}` : "—"}</div>
          </div>
          <div>
            <div className="label">Amount</div>
            <div className="value" style={{ fontSize: 18, fontWeight: 700, color: "#F59E0B", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{isForeignCash(receipt) ? <><CurrencyTag size={12} code={receipt.currency_code} />{fmtMoney(receipt.amount_fc)}</> : <><CurrencyTag size={12} />{fmtMoney(receipt.amount)}</>}</div>
          </div>
          <div>
            <div className="label">Payment Method</div>
            <div className="value">{receipt.payment_method || "—"}</div>
          </div>
          <div>
            <div className="label">Bank Account</div>
            <div className="value">{bank ? `${bank.bank_name} · ${bank.account_number || "—"}` : "—"}</div>
          </div>
          <DocOfficerInfo kind="receipt" docId={receipt.id} />
          <div>
            <div className="label">Reference</div>
            <div className="value">{receipt.reference || "—"}</div>
          </div>
          <div>
            <div className="label">Notes</div>
            <div className="value">{receipt.notes || "—"}</div>
          </div>
          <div>
            <div className="label">Status</div>
            <span className="status-badge">Active</span>
          </div>
        </div>
      </div>

      <FxCashSummary doc={receipt} kind="receipt" />

      {/* Allocations */}
      {allocations.length > 0 && (
        <div className="receipt-card">
          <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }}>Applied to Invoices</h3>
          <table>
            <thead>
              <tr>
                <th>Invoice Number</th>
                {isForeignCash(receipt)
                  ? <><th style={{ textAlign: "right" }}>Amount ({receipt.currency_code})</th><th style={{ textAlign: "right" }}>Booked at (<Cur />)</th></>
                  : <th style={{ textAlign: "right" }}>Amount (<Cur />)</th>}
              </tr>
            </thead>
            <tbody>
              {allocations.map((alloc, idx) => (
                <tr key={idx}>
                  <td>{alloc.invoice_no}</td>
                  {isForeignCash(receipt)
                    ? <><td style={{ textAlign: "right", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(alloc.amount_fc)}</td><td style={{ textAlign: "right", color: "var(--text-muted)", fontVariantNumeric: "tabular-nums" }}>{fmtMoney(alloc.amount)}</td></>
                    : <td style={{ textAlign: "right", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(alloc.amount)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Journal Entry */}
      {journalLines.length > 0 && (
        <div className="receipt-card">
          <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }}>📒 Journal Entry</h3>
          <div style={{ overflowX: "auto" }}>
            <table style={{ minWidth: "400px" }}>
              <thead>
                <tr>
                  <th>Account</th>
                  <th style={{ textAlign: "right" }}>Debit (<Cur />)</th>
                  <th style={{ textAlign: "right" }}>Credit (<Cur />)</th>
                  {isForeignCash(receipt) && <th style={{ textAlign: "right" }}>{receipt.currency_code}</th>}
                </tr>
              </thead>
              <tbody>
                {journalLines.map((line, idx) => (
                  <tr key={idx}>
                    <td>{line.account_code} – {line.account_name}</td>
                    <td style={{ textAlign: "right", color: line.debit > 0 ? "#F87171" : "inherit" }}>
                      {line.debit > 0 ? fmtMoney(line.debit) : "–"}
                    </td>
                    <td style={{ textAlign: "right", color: line.credit > 0 ? "#2DD4BF" : "inherit" }}>
                      {line.credit > 0 ? fmtMoney(line.credit) : "–"}
                    </td>
                    {isForeignCash(receipt) && <td style={{ textAlign: "right", color: "var(--text-muted)", fontVariantNumeric: "tabular-nums" }}>{line.amount_currency != null ? fmtMoney(line.amount_currency) : "–"}</td>}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr style={{ background: "var(--card-hover)", fontWeight: 700 }}>
                  <td>Total</td>
                  <td style={{ textAlign: "right", color: "#F87171" }}>{fmtMoney(totalDebit)}</td>
                  <td style={{ textAlign: "right", color: "#2DD4BF" }}>{fmtMoney(totalCredit)}</td>
                  {isForeignCash(receipt) && <td />}
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {attachments.length > 0 && (
        <div className="receipt-card">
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
      {/* Change History */}
      <div className="receipt-card">
        <h3 style={{ marginTop: 0, fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }}>
          📝 Change History
        </h3>
        <div className="record-history">
          <RecordHistory tableName="receipts" recordId={String(receipt.id)} />
        </div>
      </div>
    </div>
  )
}
// stage3c-sales-officer
