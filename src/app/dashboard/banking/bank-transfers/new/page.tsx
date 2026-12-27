"use client"

import { useState, useEffect } from "react"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
import Cur from "@/components/Cur"
import { useCompanyTime } from "@/hooks/useCompanyTime"
import { focusFirstField } from "@/lib/saveAndStay"
import { useRouter } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { ArrowLeft, ArrowRightLeft, CheckCircle } from "lucide-react"

export default function NewBankTransferPage() {
  const { currency: baseCur } = useBaseCurrency()
  const router = useRouter()
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const [companyId, setCompanyId] = useState("")
  const [bankAccounts, setBankAccounts] = useState<any[]>([])   // will hold { id, bank_name, account_id }
  const [fromAccountId, setFromAccountId] = useState<number | null>(null) // stores GL account_id
  const [toAccountId, setToAccountId] = useState<number | null>(null)
  const [amount, setAmount] = useState("")
  const [amountFc, setAmountFc] = useState("")   // Multi-Currency: the foreign amount when a foreign bank is involved
  const { today } = useCompanyTime()
  const [transferDate, setTransferDate] = useState(today)
  const [reference, setReference] = useState("")
  const [notes, setNotes] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [flash, setFlash] = useState<string | null>(null)
  const [totalTransfers, setTotalTransfers] = useState(0)
  const ccyOf = (gl: number | null) => (bankAccounts.find((b: any) => b.account_id === gl)?.currency_code || "PKR") as string
  const fromCcy = ccyOf(fromAccountId)
  const ccyLabel = (c: string) => (c === "PKR" ? baseCur : c) // STAGE-A: "PKR" on a bank means the company's own currency
  const toCcy = ccyOf(toAccountId)
  const fcCode = fromCcy !== "PKR" ? fromCcy : (toCcy !== "PKR" ? toCcy : "")
  const crossCcy = fcCode !== "" && fromCcy !== toCcy
  const badPair = fromCcy !== "PKR" && toCcy !== "PKR" && fromCcy !== toCcy
  const derivedRate = Number(amount) > 0 && Number(amountFc) > 0 ? Number(amount) / Number(amountFc) : 0

  useEffect(() => {
    const init = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      const cid = (user?.app_metadata as any)?.company_id
      if (!cid) return
      setCompanyId(cid)

      // Fetch bank accounts (from bank_accounts table) for the current company
      const { data: banks, error: banksError } = await supabase
        .from("bank_accounts")
        .select("id, bank_name, account_id, currency_code")
        .eq("company_id", cid)
        .eq("is_active", true)
        .order("bank_name")

      if (banksError) {
        console.error("Error fetching bank accounts:", banksError)
      } else if (banks) {
        setBankAccounts(banks)
      }

      const { count } = await supabase
        .from("bank_transfers")
        .select("id", { count: "exact", head: true })
        .eq("company_id", cid)
      setTotalTransfers(count || 0)
    }
    init()
  }, [])

  const handleSubmit = async () => {
    if (!companyId) { setError("Company not loaded"); return }
    if (!fromAccountId || !toAccountId || !(fcCode ? (Number(amountFc) > 0 && (!crossCcy || Number(amount) > 0)) : amount)) {
      setError("Please fill all required fields.")
      return
    }
    if (fromAccountId === toAccountId) {
      setError("From and To accounts must be different.")
      return
    }
    if (badPair) {
      setError(`Transfers between a ${fromCcy} account and a ${toCcy} account are not supported yet. Move the money through a ${baseCur} account.`)
      return
    }

    setLoading(true)
    setError("")

    try {
      const res = await fetch("/api/banking/bank-transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          from_gl_account_id: fromAccountId,
          to_gl_account_id: toAccountId,
          amount: amount ? parseFloat(amount) : 0,
          amount_fc: fcCode ? parseFloat(amountFc) : undefined,
          transfer_date: transferDate,
          reference,
          notes,
        }),
      })

      const result = await res.json()
      if (!result.success) {
        setError(result.error || "Transfer failed")
        setLoading(false)
        return
      }

      setFlash("✅ Transfer recorded and balances updated!")
      // Keep the date and the From / To banks for faster repeat entry
      setAmount(""); setAmountFc(""); setReference(""); setNotes("")
      setTotalTransfers(prev => prev + 1)
      setLoading(false)
      focusFirstField()
      setTimeout(() => setFlash(null), 4000)
    } catch (err) {
      setError("Network error")
      setLoading(false)
    }
  }

  if (!companyId) return <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading company data…</div>

  return (
    <div className="page-wrap" style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .form-card {
          background: var(--card); border: 1px solid var(--border); border-radius: 12px;
          padding: 24px; margin-bottom: 16px;
        }
        .summary-card {
          background: var(--card); border: 1px solid var(--border); border-radius: 12px;
          padding: 20px;
        }
        .label { font-size: 11px; font-weight: 600; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px; display: block; }
        .input, .select {
          width: 100%; height: 40px; border: 1.5px solid var(--border); border-radius: 8px;
          padding: 0 12px; font-size: 13px; box-sizing: border-box;
          font-family: inherit; background: var(--bg); color: var(--text);
        }
        .input:focus, .select:focus { border-color: var(--primary); outline: none; box-shadow: 0 0 0 3px rgba(37,99,235,0.1); }
        .layout { display: flex; gap: 24px; align-items: flex-start; }
        .form-side { flex: 1; min-width: 0; }
        .summary-side { width: 260px; flex-shrink: 0; }
        @media (max-width: 860px) { .layout { flex-direction: column; } .summary-side { width: 100%; } }

        /* Mobile save bar: hidden on desktop, sticky to the bottom on mobile (same as New Customer) */
        .mobile-save-bar { display: none; }
        @media (max-width: 860px) {
          .summary-side .desktop-save { display: none; }
          .mobile-save-bar {
            display: flex; position: sticky; bottom: 0; background: var(--card);
            border-top: 1px solid var(--border); padding: 10px 0; margin-top: 16px; z-index: 50;
          }
          .mobile-save-bar .oa-btn { width: 100%; min-height: 44px; }
        }
        @media (max-width: 600px) {
          .page-wrap { padding: 12px !important; }
          .inline-group { grid-template-columns: 1fr; }
          .form-card { padding: 16px; }
          .mobile-save-bar { margin-left: -12px; margin-right: -12px; padding: 10px 12px; }
          /* 16px stops iOS Safari auto-zooming the page when a field is tapped */
          .input, .select { font-size: 16px; }
        }
      `}</style>

      <div style={{ maxWidth: 1100, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
          <button className="oa-btn oa-btn-outline" style={{ padding: "6px 12px" }} onClick={() => router.push("/dashboard/banking/bank-transfers")}><ArrowLeft size={16} /></button>
          <div>
            <h1 style={{ fontSize: 20, fontWeight: 800, color: "var(--text)", margin: 0 }}>↔️ New Bank Transfer</h1>
            <p style={{ color: "var(--text-muted)", fontSize: 13 }}>Record a transfer between accounts</p>
          </div>
        </div>

        {error && <div style={{ background: "var(--card)", color: "#FCA5A5", padding: "10px 14px", borderRadius: 8, marginBottom: 12, fontSize: 13, border: "1px solid #FECACA" }}>{error}</div>}
        {flash && <div style={{ background: "var(--card)", border: "1px solid #065F46", color: "#6EE7B7", padding: "10px 14px", borderRadius: 8, marginBottom: 12, fontSize: 13, display: "flex", alignItems: "center", gap: 8 }}><CheckCircle size={16} /> {flash}</div>}

        <div className="layout">
          <div className="form-side">
            <div className="form-card">
              <div style={{ marginBottom: 16 }}>
                <label className="label">From Account *</label>
                <select className="select" value={fromAccountId ?? ""} onChange={e => setFromAccountId(e.target.value ? Number(e.target.value) : null)}>
                  <option value="">— Select Bank Account —</option>
                  {bankAccounts.map(bank => (
                    <option key={bank.id} value={bank.account_id}>{bank.bank_name}{bank.currency_code && bank.currency_code !== "PKR" ? ` [${bank.currency_code}]` : ""} {bank.account_number ? `(${bank.account_number})` : ""}</option>
                  ))}
                </select>
              </div>

              <div style={{ marginBottom: 16 }}>
                <label className="label">To Account *</label>
                <select className="select" value={toAccountId ?? ""} onChange={e => setToAccountId(e.target.value ? Number(e.target.value) : null)}>
                  <option value="">— Select Bank Account —</option>
                  {bankAccounts.map(bank => (
                    <option key={bank.id} value={bank.account_id}>{bank.bank_name}{bank.currency_code && bank.currency_code !== "PKR" ? ` [${bank.currency_code}]` : ""} {bank.account_number ? `(${bank.account_number})` : ""}</option>
                  ))}
                </select>
              </div>

              {fcCode === "" ? (
                <div style={{ marginBottom: 16 }}>
                  <label className="label">Amount *</label>
                  <input data-first-field className="input" type="number" min="0" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0" />
                </div>
              ) : badPair ? (
                <div style={{ marginBottom: 16, padding: 12, borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-soft)", fontSize: 13, color: "var(--text)" }}>
                  Transfers between a {fromCcy} account and a {toCcy} account are not supported yet. Move the money through a <Cur /> account.
                </div>
              ) : (
                <div style={{ marginBottom: 16, padding: 14, borderRadius: 10, border: "1px solid var(--border)", background: "var(--bg-soft)" }}>
                  {crossCcy ? (
                    <div className="inline-group" style={{ marginBottom: 8 }}>
                      <div><label className="label">{`Amount sent (${ccyLabel(fromCcy)}) *`}</label>
                        <input className="input" type="number" min="0" step="0.01" value={fromCcy === "PKR" ? amount : amountFc} onChange={e => (fromCcy === "PKR" ? setAmount(e.target.value) : setAmountFc(e.target.value))} placeholder="0.00" /></div>
                      <div><label className="label">{`Amount received (${ccyLabel(toCcy)}) *`}</label>
                        <input className="input" type="number" min="0" step="0.01" value={toCcy === "PKR" ? amount : amountFc} onChange={e => (toCcy === "PKR" ? setAmount(e.target.value) : setAmountFc(e.target.value))} placeholder="0.00" /></div>
                    </div>
                  ) : (
                    <div className="inline-group" style={{ marginBottom: 8 }}>
                      <div><label className="label">Amount ({fcCode}) *</label><input data-first-field className="input" type="number" min="0" step="0.01" value={amountFc} onChange={e => setAmountFc(e.target.value)} placeholder="0.00" /></div>
                      <div><label className="label"><Cur /> value (optional)</label><input className="input" type="number" min="0" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} placeholder="from saved rate" /></div>
                    </div>
                  )}
                  <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                    {derivedRate > 0 ? <>Rate: 1 {fcCode} = <Cur /> <b style={{ color: "var(--text)" }}>{derivedRate.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 })}</b></> : crossCcy ? "The rate is worked out from the two amounts." : `Leave the ${baseCur} value empty to use the saved ${fcCode} rate of the transfer date (Settings > Currencies).`}
                  </div>
                </div>
              )}

              <div style={{ marginBottom: 16 }}>
                <label className="label">Transfer Date</label>
                <input className="input" type="date" value={transferDate} onChange={e => setTransferDate(e.target.value)} />
              </div>

              <div style={{ marginBottom: 16 }}>
                <label className="label">Reference</label>
                <input className="input" value={reference} onChange={e => setReference(e.target.value)} placeholder="Optional" />
              </div>

              <div style={{ marginBottom: 16 }}>
                <label className="label">Notes</label>
                <input className="input" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Optional" />
              </div>
            </div>
          </div>

          <div className="summary-side">
            <div className="summary-card">
              <h2 style={{ fontSize: 14, fontWeight: 700, color: "var(--text)", marginBottom: 16 }}>↔️ Summary</h2>
              <div style={{ background: "var(--bg-soft)", borderRadius: 10, padding: 14 }}>
                <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", color: "var(--text-muted)", marginBottom: 4 }}>Total Transfers</div>
                <div style={{ fontSize: 24, fontWeight: 800, color: "var(--text)" }}>{totalTransfers}</div>
              </div>
            </div>

            <div className="desktop-save">
            <button
              className="oa-btn oa-btn-primary"
              style={{ width: "100%", justifyContent: "center", marginTop: 16 }}
              onClick={handleSubmit}
              disabled={loading}
            >
              {loading ? "Saving..." : <> <ArrowRightLeft size={16} /> Record Transfer </>}
            </button>
            </div>
          </div>
        </div>
        <div className="mobile-save-bar">
          <button className="oa-btn oa-btn-primary" style={{ justifyContent: "center" }} onClick={handleSubmit} disabled={loading}>
            {loading ? "Saving..." : <> <ArrowRightLeft size={16} /> Record Transfer </>}
          </button>
        </div>
      </div>
    </div>
  )
}
