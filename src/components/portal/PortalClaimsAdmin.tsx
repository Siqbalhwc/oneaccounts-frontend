"use client"

// Portal Access - payments the customers say they made. Staff choose the bank/cash account and approve;
// approving posts a normal receipt (same routine as Receive Payment). Rejecting needs a reason.

import { useCallback, useEffect, useState } from "react"
import { fmtMoney, round2 } from "@/lib/money"

type Inv = { id: number; no: string; outstanding: number }
type Claim = {
  id: number; customerName: string; customerCode: string; amount: number; method: string; paidTo: string
  paymentDate: string; reference: string; note: string; status: string; rejectReason: string
  approvedAmount: number | null; receiptNo: string; createdAt: string; invoices: Inv[]
}
type Bank = { id: number; name: string; number: string }

const fmtD = (iso?: string | null) =>
  iso ? new Date(String(iso).slice(0, 10) + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—"

export default function PortalClaimsAdmin() {
  const [waiting, setWaiting] = useState<Claim[]>([])
  const [recent, setRecent] = useState<Claim[]>([])
  const [banks, setBanks] = useState<Bank[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState("")
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState<number | null>(null)
  const [form, setForm] = useState<Record<number, { bank: string; amount: string; date: string; rejecting: boolean; reason: string }>>({})
  const [showRecent, setShowRecent] = useState(false)

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/portal-claims", { cache: "no-store" })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { setErr(j?.error || "Could not load payment claims."); return }
      setErr(""); setWaiting(j.waiting || []); setRecent(j.recent || []); setBanks(j.banks || [])
    } catch { setErr("Could not load payment claims.") }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t) }, [load])

  const f = (c: Claim) => form[c.id] || { bank: banks.length === 1 ? String(banks[0].id) : "", amount: c.amount.toFixed(2), date: c.paymentDate, rejecting: false, reason: "" }
  const set = (c: Claim, patch: Partial<ReturnType<typeof f>>) => setForm(s => ({ ...s, [c.id]: { ...f(c), ...patch } }))

  const post = async (c: Claim, body: any) => {
    setBusy(c.id); setNote(null)
    try {
      const res = await fetch("/api/portal-claims", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ claimId: c.id, ...body }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { setNote({ ok: false, text: j?.error || "Something went wrong." }); return false }
      return j
    } catch { setNote({ ok: false, text: "Could not reach the server." }); return false }
    finally { setBusy(null) }
  }
  const approve = async (c: Claim) => {
    const x = f(c)
    if (!x.bank) { setNote({ ok: false, text: "Choose the bank or cash account the money went into." }); return }
    if (!(round2(x.amount) > 0)) { setNote({ ok: false, text: "Enter the amount you received." }); return }
    if (!window.confirm(`Post a receipt of ${fmtMoney(x.amount)} for ${c.customerName}? This updates the customer ledger and the bank account.`)) return
    const j = await post(c, { action: "approve", bankAccountId: Number(x.bank), amount: round2(x.amount), date: x.date })
    if (j) { setNote({ ok: true, text: `Approved. Receipt ${j.receiptNo || ""} for ${fmtMoney(x.amount)} was posted to your books.` }); await load() }
  }
  const reject = async (c: Claim) => {
    const x = f(c)
    const j = await post(c, { action: "reject", reason: x.reason })
    if (j) { setNote({ ok: true, text: "Claim rejected. The customer can see your reason." }); await load() }
  }

  if (loading) return null
  if (err) return <div className="pa-card pa-muted">{err}</div>

  return (
    <div className="pa-card" id="payment-claims" style={{ marginTop: 12 }}>
      <style>{`
        .pc-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 12px; margin-top: 12px; }
        .pc-item { border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px; background: var(--card); min-width: 0; }
        .pc-top { display: flex; justify-content: space-between; gap: 8px; align-items: flex-start; }
        .pc-amt { font-size: 18px; font-weight: 800; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .pc-lines { font-size: 12px; color: var(--text-muted); margin-top: 4px; line-height: 1.5; word-break: break-word; }
        .pc-form { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 10px; }
        .pc-form .full { grid-column: 1 / -1; }
        .pc-form label { font-size: 11px; font-weight: 700; color: var(--text-muted); display: block; margin-bottom: 3px; }
        .pc-form .pa-in { width: 100%; }
        .pc-btns { display: flex; gap: 8px; margin-top: 10px; flex-wrap: wrap; }
        .pc-btns .oa-btn { flex: 1 1 120px; min-height: 40px; }
        .pc-badge { display: inline-block; min-width: 22px; padding: 1px 8px; border-radius: 999px; background: #EF4444; color: #fff; font-size: 12px; font-weight: 800; text-align: center; }
        @media (max-width: 420px) { .pc-form { grid-template-columns: 1fr; } }
      `}</style>

      <div className="pa-row" style={{ marginTop: 0, justifyContent: "space-between", alignItems: "center" }}>
        <b>Customer payment claims {waiting.length > 0 && <span className="pc-badge">{waiting.length}</span>}</b>
        <button className="oa-btn oa-btn-outline" onClick={load}>Refresh</button>
      </div>
      <div className="pa-muted">When a customer says &quot;I have paid&quot;, it appears here. Check the money reached your account, choose that account, then approve. A normal receipt is posted: it shows in the customer ledger, the portal and your bank.</div>

      {note && <div className="pa-card" style={{ marginTop: 10, marginBottom: 0, borderColor: note.ok ? "#10B981" : "#EF4444", color: note.ok ? "#047857" : "#B91C1C" }}>{note.text}</div>}

      {waiting.length === 0 ? <div className="pa-muted" style={{ padding: "14px 0 4px" }}>Nothing is waiting for approval.</div> : (
        <div className="pc-grid">
          {waiting.map(c => {
            const x = f(c); const disabled = busy === c.id
            return (
              <div className="pc-item" key={c.id}>
                <div className="pc-top">
                  <div style={{ minWidth: 0 }}><b>{c.customerName}</b><div className="pa-muted">{c.customerCode || "—"}</div></div>
                  <div className="pc-amt">{fmtMoney(c.amount)}</div>
                </div>
                <div className="pc-lines">
                  Paid {fmtD(c.paymentDate)} · {c.method === "cash" ? "Cash" : "Bank transfer"}
                  {c.paidTo && <><br />Paid to: {c.paidTo}</>}
                  {c.reference && <><br />Reference: {c.reference}</>}
                  {c.note && <><br />Note: {c.note}</>}
                  <br />{c.invoices.length === 0 ? "Advance payment (no invoice chosen)" : `Invoices: ${c.invoices.map(i => `${i.no} (${fmtMoney(i.outstanding)} due)`).join(", ")}`}
                </div>
                {c.status === "processing" && <div className="pc-lines" style={{ color: "#B45309" }}>Being approved right now…</div>}
                {!x.rejecting ? (
                  <>
                    <div className="pc-form">
                      <div className="full">
                        <label>Money received in</label>
                        <select className="pa-in" value={x.bank} onChange={e => set(c, { bank: e.target.value })}>
                          <option value="">Choose bank / cash account…</option>
                          {banks.map(b => <option key={b.id} value={b.id}>{b.name}{b.number ? ` · ${b.number}` : ""}</option>)}
                        </select>
                      </div>
                      <div>
                        <label>Amount received</label>
                        <input className="pa-in" inputMode="decimal" value={x.amount}
                          onChange={e => set(c, { amount: e.target.value.replace(/[^0-9.]/g, "") })}
                          onBlur={() => set(c, { amount: round2(x.amount).toFixed(2) })} />
                      </div>
                      <div>
                        <label>Receipt date</label>
                        <input className="pa-in" type="date" value={x.date} onChange={e => set(c, { date: e.target.value })} />
                      </div>
                    </div>
                    <div className="pc-btns">
                      <button className="oa-btn oa-btn-primary" disabled={disabled} onClick={() => approve(c)}>{disabled ? "Posting…" : "Approve and post receipt"}</button>
                      <button className="oa-btn oa-btn-outline" disabled={disabled} onClick={() => set(c, { rejecting: true })}>Reject</button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="pc-form">
                      <div className="full">
                        <label>Reason (the customer will see this)</label>
                        <input className="pa-in" value={x.reason} maxLength={300} onChange={e => set(c, { reason: e.target.value })} placeholder="for example: money not received" />
                      </div>
                    </div>
                    <div className="pc-btns">
                      <button className="oa-btn oa-btn-primary" disabled={disabled || x.reason.trim().length < 3} onClick={() => reject(c)}>{disabled ? "Saving…" : "Reject claim"}</button>
                      <button className="oa-btn oa-btn-outline" disabled={disabled} onClick={() => set(c, { rejecting: false })}>Back</button>
                    </div>
                  </>
                )}
              </div>
            )
          })}
        </div>
      )}

      {recent.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <button className="oa-btn oa-btn-outline" onClick={() => setShowRecent(v => !v)}>{showRecent ? "Hide" : "Show"} recent decisions ({recent.length})</button>
          {showRecent && recent.map(c => (
            <div className="pc-lines" key={c.id} style={{ borderBottom: "1px solid var(--border)", padding: "8px 0" }}>
              <b style={{ color: "inherit" }}>{c.customerName}</b> · {fmtMoney(c.approvedAmount ?? c.amount)} · {fmtD(c.paymentDate)} ·{" "}
              <b style={{ color: c.status === "approved" ? "#047857" : c.status === "rejected" ? "#B91C1C" : "#6B7280" }}>{c.status}</b>
              {c.receiptNo && <> · receipt {c.receiptNo}</>}{c.rejectReason && <> · {c.rejectReason}</>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
