"use client"

import NumberInput from "@/components/NumberInput"
import DateField from "@/components/DateField"
import { activeCompanyToday } from "@/lib/companyTime"
import { useEffect, useState } from "react"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
import Cur from "@/components/Cur"
import { createBrowserClient } from "@supabase/ssr"
import { X, AlertTriangle } from "lucide-react"
import { fmtMoney, round2 } from "@/lib/money"

/**
 * Pays (or corrects) a payment against a cash purchase's outstanding balance.
 * Two database functions, chosen by `mode`:
 *   pay_cash_purchase_balance(company, cash_purchase, amount, date, bank_account, reference)
 *   edit_cash_purchase_balance_payment(payment_id, company, amount, date, bank_account, reference)
 * Each posts its own independent journal entry. The original purchase entry is never touched, and
 * (for edit) the earlier payment entry is reversed and reposted - nothing is edited in place.
 * Withholding tax (when the purchase has a WHT code) is worked out by the database from the saved rate.
 */

export interface BalancePaymentPurchase {
  id: number
  purchase_no: string
  company_id: string
  due: number          // outstanding now - for "edit" mode pass the due EXCLUDING the payment being edited
  whtRate: number      // 0 when the purchase has no withholding tax
}

export interface ExistingPurchasePayment {
  id: number
  amount: number
  wht_amount?: number | null
  payment_date: string
  bank_account_id: number | null
  reference: string | null
}

interface BankAccount { id: number; bank_name: string; account_number?: string }

interface Props {
  mode: "pay" | "edit"
  purchase: BalancePaymentPurchase
  payment?: ExistingPurchasePayment
  bankAccounts: BankAccount[]
  onClose: () => void
  onDone: () => void
}

function todayLocal(): string {
  return activeCompanyToday()
}

const lbl: React.CSSProperties = { display: "block", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--text-muted)", marginBottom: 4 }
// 16px on small screens keeps phones from zooming into the field
const inp: React.CSSProperties = { width: "100%", boxSizing: "border-box", height: 38, padding: "0 10px", border: "1.5px solid var(--border)", borderRadius: 8, background: "var(--card)", color: "var(--text)", fontSize: 16 }

export default function CashPurchaseBalancePaymentModal({ mode, purchase, payment, bankAccounts, onClose, onDone }: Props) {
  const { currency: baseCur } = useBaseCurrency()
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const [amount, setAmount] = useState<number | "">(mode === "edit" && payment ? payment.amount : purchase.due)
  const [paymentDate, setPaymentDate] = useState<string>(mode === "edit" && payment ? payment.payment_date : todayLocal())
  const [bankAccountId, setBankAccountId] = useState<number | null>(mode === "edit" && payment ? payment.bank_account_id : null)
  const [reference, setReference] = useState<string>(mode === "edit" && payment ? (payment.reference || "") : "")
  // tax: starts at the purchase rate (or the rate the saved payment really used); the user may change the rate or type the amount (0 = exempt)
  const [rate, setRate] = useState<number>(mode === "edit" && payment ? (Number(payment.amount) > 0 ? Math.round(Number(payment.wht_amount || 0) * 1e6 / Number(payment.amount)) / 1e4 : 0) : purchase.whtRate)
  const [whtManual, setWhtManual] = useState<number | null>(mode === "edit" && payment ? Number(payment.wht_amount || 0) : null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [busy, onClose])

  const amt = amount === "" ? 0 : Number(amount)
  const wht = purchase.whtRate > 0 && amt > 0 ? (whtManual === null ? round2(amt * rate / 100) : round2(Math.max(whtManual, 0))) : 0
  const cashOut = round2(amt - wht)

  const submit = async () => {
    if (busy) return
    if (amount === "" || Number(amount) <= 0) { setError("Enter an amount greater than zero."); return }
    if (round2(Number(amount)) > round2(purchase.due)) { setError(`Amount cannot exceed the balance due (${baseCur} ${fmtMoney(purchase.due)}).`); return }
    if (!paymentDate) { setError("Please choose a date."); return }
    if (wht > amt + 0.005) { setError("Withholding tax cannot be more than the payment."); return }

    setBusy(true)
    setError("")
    const { data: { user } } = await supabase.auth.getUser()

    const rpcResult = mode === "pay"
      ? await supabase.rpc("pay_cash_purchase_balance", {
          p_company_id: purchase.company_id,
          p_cash_purchase_id: purchase.id,
          p_amount: round2(Number(amount)),
          p_payment_date: paymentDate,
          p_bank_account_id: bankAccountId,
          p_reference: reference || "",
          p_user_email: user?.email || "system",
          p_wht_amount: purchase.whtRate > 0 ? wht : null,
        })
      : await supabase.rpc("edit_cash_purchase_balance_payment", {
          p_payment_id: payment!.id,
          p_company_id: purchase.company_id,
          p_amount: round2(Number(amount)),
          p_payment_date: paymentDate,
          p_bank_account_id: bankAccountId,
          p_reference: reference || "",
          p_user_email: user?.email || "system",
          p_wht_amount: purchase.whtRate > 0 ? wht : null,
        })

    if (rpcResult.error) {
      setError(rpcResult.error.message || "This could not be saved. Nothing was changed.")
      setBusy(false)
      return
    }
    const result: any = rpcResult.data
    if (!result || !result.success) {
      setError("This did not complete. Nothing was changed.")
      setBusy(false)
      return
    }
    onDone()
  }

  return (
    <div
      onClick={() => { if (!busy) onClose() }}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%", maxWidth: 480, maxHeight: "90vh", overflowY: "auto",
          background: "var(--card)", color: "var(--text)", border: "1px solid var(--border)",
          borderRadius: 14, boxShadow: "var(--shadow-lg)", padding: 22, fontFamily: "'Inter', sans-serif",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>{mode === "pay" ? "Pay Balance" : "Edit Payment"}</h2>
            <p style={{ margin: "2px 0 0", fontSize: 13, color: "var(--text-muted)" }}>
              {purchase.purchase_no} &middot; Due <Cur /> {fmtMoney(purchase.due)}
            </p>
          </div>
          <button
            onClick={() => { if (!busy) onClose() }}
            disabled={busy}
            title="Close"
            style={{ background: "transparent", border: "none", cursor: busy ? "default" : "pointer", color: "var(--text-muted)", padding: 4 }}
          >
            <X size={18} />
          </button>
        </div>

        {mode === "edit" && (
          <div style={{ background: "var(--bg-soft)", border: "1px solid var(--border)", borderRadius: 10, padding: 12, fontSize: 12, lineHeight: 1.5, marginBottom: 14, color: "var(--text-muted)" }}>
            Saving reverses the original payment entry and posts a new, corrected one - nothing is edited in place, so the full history stays visible.
          </div>
        )}

        <div style={{ display: "grid", gap: 12 }}>
          <div>
            <label style={lbl}>Amount (settles the payable)</label>
            <NumberInput
              inputMode="decimal" min={0} step="0.01" max={purchase.due}
              value={amount}
              onChange={(e) => { setAmount(e.target.value === "" ? "" : Number(e.target.value)); setWhtManual(null) }}
              disabled={busy}
              style={inp}
            />
          </div>

          {purchase.whtRate > 0 && amt > 0 && (
            <div style={{ background: "var(--bg-soft)", border: "1px solid var(--border)", borderRadius: 10, padding: 10, fontSize: 13, lineHeight: 1.7 }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 8 }}>
                <div>
                  <label style={lbl}>WHT rate % (0 = exempt)</label>
                  <NumberInput inputMode="decimal" min={0} max={100} step="0.01" value={rate} onChange={(e) => { setRate(Math.min(Math.max(Number(e.target.value) || 0, 0), 100)); setWhtManual(null) }} disabled={busy} style={{ ...inp, textAlign: "right" }} />
                </div>
                <div>
                  <label style={lbl}>Tax deducted (<Cur />)</label>
                  <NumberInput inputMode="decimal" min={0} step="0.01" value={wht} onChange={(e) => setWhtManual(e.target.value === "" ? 0 : Number(e.target.value))} disabled={busy} style={{ ...inp, textAlign: "right" }} />
                </div>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}><span>Cash / bank paid out</span><b style={{ fontVariantNumeric: "tabular-nums" }}><Cur /> {fmtMoney(cashOut)}</b></div>
            </div>
          )}

          <div>
            <label style={lbl}>Date</label>
            <DateField value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} disabled={busy} style={inp} />
          </div>
          <div>
            <label style={lbl}>Paid From</label>
            <select value={bankAccountId ?? ""} onChange={(e) => setBankAccountId(e.target.value ? Number(e.target.value) : null)} disabled={busy} style={inp}>
              <option value="">Cash (default)</option>
              {bankAccounts.map(b => <option key={b.id} value={b.id}>{b.bank_name}{b.account_number ? ` - ${b.account_number}` : ""}</option>)}
            </select>
          </div>
          <div>
            <label style={lbl}>Reference (optional)</label>
            <input type="text" value={reference} onChange={(e) => setReference(e.target.value)} disabled={busy} style={inp} />
          </div>
        </div>

        {error && (
          <div style={{ marginTop: 14, display: "flex", gap: 8, alignItems: "flex-start", background: "color-mix(in srgb, var(--danger) 12%, transparent)", border: "1px solid var(--danger)", color: "var(--danger)", borderRadius: 10, padding: 12, fontSize: 13 }}>
            <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <div style={{ whiteSpace: "pre-wrap", lineHeight: 1.5 }}>{error}</div>
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
          <button
            onClick={onClose}
            disabled={busy}
            style={{ padding: "8px 16px", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: busy ? "default" : "pointer", border: "1.5px solid var(--border)", background: "transparent", color: "var(--text-muted)", fontFamily: "inherit" }}
          >
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={busy}
            style={{ padding: "8px 16px", borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: busy ? "default" : "pointer", border: "none", background: busy ? "var(--border)" : "var(--primary)", color: "var(--primary-text)", fontFamily: "inherit" }}
          >
            {busy ? "Saving..." : (mode === "pay" ? "Pay Balance" : "Save Correction")}
          </button>
        </div>
      </div>
    </div>
  )
}
