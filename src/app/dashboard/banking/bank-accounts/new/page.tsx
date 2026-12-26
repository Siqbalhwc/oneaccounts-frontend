"use client"

import { useState, useEffect } from "react"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
import Cur from "@/components/Cur"
import AccountPicker from "@/components/AccountPicker"
import { focusFirstField } from "@/lib/saveAndStay"
import { useRouter } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { ArrowLeft, Plus, CheckCircle } from "lucide-react"
import { useCurrencies, localToday } from "@/lib/useCurrencies"

export default function NewBankAccountPage() {
  const { currency: baseCur } = useBaseCurrency()
  const router = useRouter()
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const [companyId, setCompanyId] = useState("")
  const [cashAccounts, setCashAccounts] = useState<any[]>([])
  const [selectedAccountId, setSelectedAccountId] = useState<number | null>(null)
  const [bankName, setBankName] = useState("")
  const [branch, setBranch] = useState("")
  const [accountNumber, setAccountNumber] = useState("")
  const [isActive, setIsActive] = useState(true)
  // Multi-Currency: a bank account can hold PKR (default) or one foreign currency
  const [bankCcy, setBankCcy] = useState("PKR")
  const [openingFc, setOpeningFc] = useState("")
  const [openingRate, setOpeningRate] = useState("")
  const [openingDate, setOpeningDate] = useState(localToday())
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [flash, setFlash] = useState<string | null>(null)

  const [totalAccounts, setTotalAccounts] = useState(0)
  const [totalBalance, setTotalBalance] = useState(0)
  const mcc = useCurrencies(companyId)

  useEffect(() => {
    const init = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      const cid = (user?.app_metadata as any)?.company_id
      if (!cid) return
      setCompanyId(cid)

      // Fetch ONLY Cash & Bank accounts (correct category)
      const { data: accounts } = await supabase
        .from("accounts")
        .select("id, code, name, balance")
        .eq("type", "Asset")
        .like("code", "10%")
        .eq("category", "Cash & Bank")   // ← correct category name
        .eq("company_id", cid)
        .order("code")
      if (accounts) setCashAccounts(accounts)

      const { data: bankData } = await supabase
        .from("bank_accounts")
        .select("id")
        .eq("company_id", cid)
      setTotalAccounts(bankData?.length || 0)
      setTotalBalance(accounts?.reduce((s, a) => s + (a.balance || 0), 0) || 0)
    }
    init()
  }, [])

  const handleSubmit = async () => {
    if (!companyId) { setError("Company not loaded"); return }
    if (!selectedAccountId || !bankName.trim()) {
      setError("GL Account and Bank Name are required.")
      return
    }

    if (bankCcy !== "PKR" && (Number(openingFc) > 0) !== (Number(openingRate) > 0)) {
      setError("For an opening balance enter both the amount and the exchange rate (or leave both empty).")
      return
    }

    setLoading(true)
    setError("")

    const { data: { user } } = await supabase.auth.getUser()
    const userEmail = user?.email || "system"

    const { data, error: insertErr } = await supabase
      .from("bank_accounts")
      .insert({
        company_id: companyId,
        account_id: selectedAccountId,
        bank_name: bankName.trim(),
        branch: branch.trim(),
        account_number: accountNumber.trim(),
        is_active: isActive,
        currency_code: bankCcy,
        created_by: userEmail,
        updated_by: userEmail,
      })
      .select("id, bank_name")
      .single()

    if (insertErr) {
      setError(insertErr.message)
      setLoading(false)
      return
    }

    if (bankCcy !== "PKR" && Number(openingFc) > 0 && Number(openingRate) > 0) {
      const or = await fetch("/api/banking/bank-accounts/opening", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bank_account_id: data.id, date: openingDate, amount_fc: Number(openingFc), rate: Number(openingRate) }),
      })
      const oj = await or.json().catch(() => ({}))
      if (!oj.success) {
        setError(`The bank account was created, but the opening balance was not saved: ${oj.error || "unknown error"}. Open the bank account list and try again.`)
        setLoading(false)
        return
      }
    }
    setFlash(`✅ Bank account "${data.bank_name}" created!`)
    setBankName(""); setBranch(""); setAccountNumber(""); setSelectedAccountId(null); setIsActive(true)
    setBankCcy("PKR"); setOpeningFc(""); setOpeningRate("")
    setTotalAccounts(prev => prev + 1)
    setLoading(false)
    focusFirstField()
    setTimeout(() => setFlash(null), 4000)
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
        .inline-group { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }

        .layout {
          display: flex;
          gap: 24px;
          align-items: flex-start;
        }
        .form-side { flex: 1; min-width: 0; }
        .summary-side { width: 260px; flex-shrink: 0; }

        @media (max-width: 860px) {
          .layout { flex-direction: column; }
          .summary-side { width: 100%; }
        }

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
          <button className="oa-btn oa-btn-outline" style={{ padding: "6px 12px" }} onClick={() => router.push("/dashboard/banking/bank-accounts")}><ArrowLeft size={16} /></button>
          <div>
            <h1 style={{ fontSize: 20, fontWeight: 800, color: "var(--text)", margin: 0 }}>➕ New Bank Account</h1>
            <p style={{ color: "var(--text-muted)", fontSize: 13 }}>Link a GL account with bank details</p>
          </div>
        </div>

        {error && <div style={{ background: "var(--card)", color: "#FCA5A5", padding: "10px 14px", borderRadius: 8, marginBottom: 12, fontSize: 13, border: "1px solid #FECACA" }}>{error}</div>}
        {flash && <div style={{ background: "var(--card)", border: "1px solid #065F46", color: "#6EE7B7", padding: "10px 14px", borderRadius: 8, marginBottom: 12, fontSize: 13, display: "flex", alignItems: "center", gap: 8 }}><CheckCircle size={16} /> {flash}</div>}

        <div className="layout">
          <div className="form-side">
            <div className="form-card">
              <div style={{ marginBottom: 16 }}>
                <label className="label">GL Account *</label>
                <AccountPicker className="select" accounts={cashAccounts.map(a => ({ ...a, name: a.name + ` (${baseCur} ` + (a.balance?.toLocaleString() ?? "0") + ")" }))} value={selectedAccountId ?? ""} onChange={v => setSelectedAccountId(v ? Number(v) : null)} placeholder="— Select Account —" />
              </div>

              {mcc.enabled && mcc.currencies.length > 0 && (
                <div style={{ marginBottom: 16 }}>
                  <label className="label">Currency</label>
                  <select className="select" value={bankCcy} onChange={e => setBankCcy(e.target.value)}>
                    <option value="PKR">{baseCur} (default)</option>
                    {mcc.currencies.map(c => <option key={c.code} value={c.code}>{c.code} - {c.name}</option>)}
                  </select>
                  {bankCcy !== "PKR" && (
                    <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 6, lineHeight: 1.5 }}>
                      A {bankCcy} bank account needs a ledger account of its own that has no entries yet (create a new 10xx account in the Chart of Accounts first). It accepts only {bankCcy} receipts, payments and transfers.
                    </div>
                  )}
                </div>
              )}

              <div style={{ marginBottom: 16 }}>
                <label className="label">Bank Name *</label>
                <input data-first-field className="input" value={bankName} onChange={e => setBankName(e.target.value)} placeholder="e.g. HBL, UBL" />
              </div>

              <div className="inline-group" style={{ marginBottom: 16 }}>
                <div>
                  <label className="label">Branch</label>
                  <input className="input" value={branch} onChange={e => setBranch(e.target.value)} placeholder="e.g. Main Branch" />
                </div>
                <div>
                  <label className="label">Account Number</label>
                  <input className="input" value={accountNumber} onChange={e => setAccountNumber(e.target.value)} placeholder="e.g. 123456789" />
                </div>
              </div>

              {bankCcy !== "PKR" && (
                <div style={{ marginBottom: 16, padding: 14, borderRadius: 10, border: "1px solid var(--border)", background: "var(--bg-soft)" }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text)", marginBottom: 10 }}>Opening balance (optional)</div>
                  <div className="inline-group" style={{ marginBottom: 10 }}>
                    <div><label className="label">Amount ({bankCcy})</label><input className="input" type="number" min="0" step="0.01" value={openingFc} onChange={e => setOpeningFc(e.target.value)} placeholder="0.00" /></div>
                    <div><label className="label">Rate (<Cur /> per {bankCcy})</label><input className="input" type="number" min="0" step="0.000001" value={openingRate} onChange={e => setOpeningRate(e.target.value)} placeholder="0.00" /></div>
                  </div>
                  <div className="inline-group">
                    <div><label className="label">As of date</label><input className="input" type="date" value={openingDate} onChange={e => setOpeningDate(e.target.value)} /></div>
                    <div style={{ alignSelf: "end", fontSize: 12, color: "var(--text-muted)", paddingBottom: 10 }}>
                      {Number(openingFc) > 0 && Number(openingRate) > 0 ? <>Booked as <Cur /> <b style={{ color: "var(--text)" }}>{(Math.round(Number(openingFc) * Number(openingRate) * 100) / 100).toLocaleString()}</b></> : `${baseCur} value = amount x rate`}
                    </div>
                  </div>
                </div>
              )}

              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 16 }}>
                <input type="checkbox" checked={isActive} onChange={e => setIsActive(e.target.checked)} />
                <span style={{ fontSize: 13, color: "var(--text)" }}>Active</span>
              </div>
            </div>
          </div>

          <div className="summary-side">
            <div className="summary-card">
              <h2 style={{ fontSize: 14, fontWeight: 700, color: "var(--text)", marginBottom: 16 }}>🏦 Summary</h2>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ background: "var(--bg-soft)", borderRadius: 10, padding: 14 }}>
                  <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", color: "var(--text-muted)", marginBottom: 4 }}>Total Bank Accounts</div>
                  <div style={{ fontSize: 24, fontWeight: 800, color: "var(--text)" }}>{totalAccounts}</div>
                </div>
                <div style={{ background: "var(--bg-soft)", borderRadius: 10, padding: 14 }}>
                  <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", color: "var(--text-muted)", marginBottom: 4 }}>Total Balance</div>
                  <div style={{ fontSize: 24, fontWeight: 800, color: "#10B981" }}><Cur /> {totalBalance.toLocaleString()}</div>
                </div>
              </div>
            </div>

            <div className="desktop-save">
            <button
              className="oa-btn oa-btn-primary"
              style={{ width: "100%", justifyContent: "center", marginTop: 16 }}
              onClick={handleSubmit}
              disabled={loading}
            >
              {loading ? "Saving..." : <> <Plus size={16} /> Create Bank Account </>}
            </button>
            </div>
          </div>
        </div>
        <div className="mobile-save-bar">
          <button className="oa-btn oa-btn-primary" style={{ justifyContent: "center" }} onClick={handleSubmit} disabled={loading}>
            {loading ? "Saving..." : <> <Plus size={16} /> Create Bank Account </>}
          </button>
        </div>
      </div>
    </div>
  )
}
