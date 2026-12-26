"use client"

// Customer Portal - "I have paid": the customer tells the supplier about a payment.
// Nothing changes in the books until the supplier checks the money and approves it.

import { activeCompanyToday } from "@/lib/companyTime"
import { useCallback, useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { CheckCircle2, Landmark, Banknote, Send } from "lucide-react"
import { fmtMoney, round2 } from "@/lib/money"
import { PortalMessage, PortalShell, fmtDate, usePortalHome } from "@/components/portal/portalClient"

type Claim = {
  id: number; createdAt: string; paymentDate: string; amount: number; method: string; paidTo: string
  reference: string; note: string; status: string; rejectReason: string; approvedAmount: number | null
  receiptNo: string; invoiceNos: string
}

const STATUS: Record<string, { text: string; cls: string }> = {
  pending:   { text: "Waiting for confirmation", cls: "warn" },
  approved:  { text: "Confirmed", cls: "ok" },
  rejected:  { text: "Not accepted", cls: "bad" },
  cancelled: { text: "Cancelled", cls: "mute" },
}

const todayStr = () => activeCompanyToday()

export default function PortalPayPage() {
  const router = useRouter()
  const { data, error, loading, reload } = usePortalHome(false)
  const [claims, setClaims] = useState<Claim[]>([])
  const [cLoading, setCLoading] = useState(true)
  const [picked, setPicked] = useState<Record<number, boolean>>({})
  const [amount, setAmount] = useState("")
  const [amountTouched, setAmountTouched] = useState(false)
  const [method, setMethod] = useState<"bank_transfer" | "cash">("bank_transfer")
  const [paidTo, setPaidTo] = useState("")
  const [date, setDate] = useState(todayStr())
  const [reference, setReference] = useState("")
  const [note, setNote] = useState("")
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [preset, setPreset] = useState(false)

  const loadClaims = useCallback(async () => {
    try {
      const res = await fetch("/api/portal/claims", { cache: "no-store" })
      if (res.status === 401) { router.replace("/portal"); return }
      const j = await res.json().catch(() => ({}))
      if (res.ok) setClaims(j.claims || [])
    } catch { /* keep what we have */ }
    finally { setCLoading(false) }
  }, [router])
  useEffect(() => { loadClaims() }, [loadClaims])

  const invoices = useMemo(() => (data?.items || []).filter(i => i.isInvoice && i.outstanding > 0), [data])
  const pickedIds = useMemo(() => invoices.filter(i => picked[i.id]).map(i => i.id), [invoices, picked])
  const pickedTotal = useMemo(() => round2(invoices.filter(i => picked[i.id]).reduce((s, i) => s + i.outstanding, 0)), [invoices, picked])

  // "I paid this" buttons on the home page link here with ?invoice=ID: tick that invoice once
  useEffect(() => {
    if (preset || !data) return
    setPreset(true)
    try {
      const id = Number(new URLSearchParams(window.location.search).get("invoice"))
      if (Number.isInteger(id) && id > 0 && invoices.some(i => i.id === id)) setPicked({ [id]: true })
    } catch { /* ignore */ }
  }, [data, invoices, preset])

  // the amount follows the ticked invoices until the customer types their own figure
  useEffect(() => { if (!amountTouched) setAmount(pickedTotal > 0 ? pickedTotal.toFixed(2) : "") }, [pickedTotal, amountTouched])

  if (loading) return <PortalMessage text="Loading…" />
  if (error || !data) return <PortalMessage text={error || "Could not load."} error />

  const amt = round2(amount)
  const advance = pickedIds.length === 0 ? amt : round2(Math.max(0, amt - pickedTotal))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    setMsg(null)
    if (!(amt > 0)) { setMsg({ ok: false, text: "Enter the amount you paid." }); return }
    setBusy(true)
    try {
      const res = await fetch("/api/portal/claims", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create", amount: amt, method, paidTo, paymentDate: date, reference, note, invoiceIds: pickedIds }),
      })
      const j = await res.json().catch(() => ({}))
      if (res.status === 401) { router.replace("/portal"); return }
      if (!res.ok) { setMsg({ ok: false, text: j?.error || "Could not send your payment." }); setBusy(false); return }
      setMsg({ ok: true, text: "Sent to your supplier. Your balance changes after they confirm the payment." })
      setPicked({}); setAmount(""); setAmountTouched(false); setPaidTo(""); setReference(""); setNote(""); setDate(todayStr())
      setBusy(false)
      loadClaims()
      window.scrollTo({ top: 0, behavior: "smooth" })
    } catch { setMsg({ ok: false, text: "Could not reach the server. Please try again." }); setBusy(false) }
  }

  const cancel = async (c: Claim) => {
    if (!window.confirm("Cancel this payment message?")) return
    try {
      const res = await fetch("/api/portal/claims", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "cancel", id: c.id }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) setMsg({ ok: false, text: j?.error || "Could not cancel." })
    } catch { setMsg({ ok: false, text: "Could not reach the server." }) }
    loadClaims(); reload()
  }

  return (
    <PortalShell data={data} active="pay" subtitle="Tell your supplier about a payment you made. Your account only changes after they confirm they received it.">
      {msg?.ok && (
        <div className="pt-ok" role="status" style={{ marginTop: 0, marginBottom: 16, display: "flex", gap: 10, alignItems: "center" }}>
          <CheckCircle2 size={18} aria-hidden="true" style={{ flex: "none" }} /> {msg.text}
        </div>
      )}
      <div className="pt-cols two">
        <form className="pt-card" onSubmit={submit}>
          <h2 className="pt-h2">New payment message</h2>
          {invoices.length > 0 && (
            <>
              <div className="pt-lab">Which invoices did you pay? <span className="pt-muted">(optional)</span></div>
              <div>
                {invoices.map(i => (
                  <label className={`pt-pick${picked[i.id] ? " on" : ""}`} key={i.id}>
                    <input type="checkbox" checked={!!picked[i.id]} onChange={e => setPicked(p => ({ ...p, [i.id]: e.target.checked }))} />
                    <span className="mid"><b>{i.no}</b><span className="pt-muted">due {fmtDate(i.dueDate)}{i.daysOverdue > 0 ? ` · ${i.daysOverdue} days late` : ""}</span></span>
                    <span className="amt">{fmtMoney(i.outstanding)}</span>
                  </label>
                ))}
              </div>
              <div className="pt-muted">Leave all unticked if this is an advance payment.</div>
            </>
          )}

          <label className="pt-lab" htmlFor="pa">Amount you paid</label>
          <input id="pa" className="pt-in" style={{ fontSize: 20, fontWeight: 800 }} inputMode="decimal" value={amount} placeholder="0.00"
            onChange={e => { setAmountTouched(true); setAmount(e.target.value.replace(/[^0-9.]/g, "")) }}
            onBlur={() => { if (amount) setAmount(round2(amount).toFixed(2)) }} />
          {amt > 0 && advance > 0 && <div className="pt-muted" style={{ marginTop: 6 }}>{fmtMoney(advance)} will be treated as an advance payment.</div>}

          <div className="pt-lab">How did you pay?</div>
          <div className="pt-seg" role="group" aria-label="Payment method">
            <button type="button" aria-pressed={method === "bank_transfer"} onClick={() => setMethod("bank_transfer")}><Landmark size={16} aria-hidden="true" style={{ verticalAlign: "-3px", marginRight: 6 }} />Bank transfer</button>
            <button type="button" aria-pressed={method === "cash"} onClick={() => setMethod("cash")}><Banknote size={16} aria-hidden="true" style={{ verticalAlign: "-3px", marginRight: 6 }} />Cash</button>
          </div>

          <div className="pt-two">
            <div>
              <label className="pt-lab" htmlFor="pd">Date paid</label>
              <input id="pd" className="pt-in" type="date" value={date} max={todayStr()} onChange={e => setDate(e.target.value)} />
            </div>
            <div>
              <label className="pt-lab" htmlFor="pr">Reference / transaction no.</label>
              <input id="pr" className="pt-in" value={reference} maxLength={80} onChange={e => setReference(e.target.value)} autoCapitalize="none" />
            </div>
          </div>
          <label className="pt-lab" htmlFor="pt">Paid to (bank / person)</label>
          <input id="pt" className="pt-in" value={paidTo} maxLength={120} onChange={e => setPaidTo(e.target.value)} placeholder="for example HBL account, or the person you handed cash to" />
          <label className="pt-lab" htmlFor="pn">Note <span className="pt-muted">(optional)</span></label>
          <input id="pn" className="pt-in" value={note} maxLength={300} onChange={e => setNote(e.target.value)} />

          {msg && !msg.ok && <div className="pt-err" role="alert">{msg.text}</div>}

          <div className="pt-savebar">
            <div className="t"><small>You are reporting</small><b>{fmtMoney(amt)}</b></div>
            <button className="pt-btn gold" disabled={busy || !(amt > 0)}><Send size={16} aria-hidden="true" /> {busy ? "Sending…" : "Send message"}</button>
          </div>
        </form>

        <div className="pt-card">
          <div className="pt-h2row"><div><h2 className="pt-h2">My payments</h2><div className="pt-sub">Latest first</div></div></div>
          {cLoading ? <div className="pt-empty">Loading…</div> : claims.length === 0 ? (
            <div className="pt-empty">You have not sent any payment messages yet.</div>
          ) : claims.map(c => {
            const st = STATUS[c.status] || STATUS.pending
            return (
              <div className="pt-row" key={c.id}>
                <div className="top">
                  <span><b style={{ fontSize: 16, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(c.approvedAmount ?? c.amount)}</b>
                    <div className="pt-muted">{fmtDate(c.paymentDate)} · {c.method === "cash" ? "Cash" : "Bank transfer"}</div></span>
                  <span className={`pt-chip ${st.cls}`}>{st.text}</span>
                </div>
                {c.invoiceNos && <div className="pt-muted" style={{ marginTop: 6 }}>For: {c.invoiceNos}</div>}
                {(c.reference || c.paidTo) && <div className="pt-muted">{[c.paidTo, c.reference && `Ref ${c.reference}`].filter(Boolean).join(" · ")}</div>}
                {c.status === "approved" && c.receiptNo && <div className="pt-muted" style={{ marginTop: 4 }}>Receipt {c.receiptNo}. It now shows in your statement.</div>}
                {c.status === "rejected" && c.rejectReason && <div className="pt-late" style={{ fontSize: 12, fontWeight: 600, marginTop: 4 }}>Reason: {c.rejectReason}</div>}
                {c.status === "pending" && (
                  <div style={{ marginTop: 10 }}><button type="button" className="pt-link pt-noprint" onClick={() => cancel(c)}>Cancel</button></div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </PortalShell>
  )
}
