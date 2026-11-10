"use client"

// Customer Portal - "I have paid": the customer tells the supplier about a payment.
// Nothing changes in the books until the supplier checks the money and approves it.

import { useCallback, useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { fmtMoney, round2 } from "@/lib/money"
import { PortalMessage, PortalShell, fmtDate, usePortalHome } from "@/components/portal/portalClient"

type Claim = {
  id: number; createdAt: string; paymentDate: string; amount: number; method: string; paidTo: string
  reference: string; note: string; status: string; rejectReason: string; approvedAmount: number | null
  receiptNo: string; invoiceNos: string
}

const STATUS: Record<string, { text: string; bg: string; fg: string }> = {
  pending:   { text: "Waiting for confirmation", bg: "#fef3c7", fg: "#92400e" },
  approved:  { text: "Confirmed",               bg: "#dcfce7", fg: "#166534" },
  rejected:  { text: "Not accepted",            bg: "#fee2e2", fg: "#991b1b" },
  cancelled: { text: "Cancelled",               bg: "#e2e8f0", fg: "#475569" },
}

const todayStr = () => new Date().toLocaleDateString("en-CA")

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
    <PortalShell data={data} active="pay">
      <style>{`
        .pt-chk { display: flex; gap: 10px; align-items: flex-start; padding: 10px 0; border-bottom: 1px solid #f1f5f9; cursor: pointer; }
        .pt-chk:last-child { border-bottom: 0; }
        .pt-chk input { width: 20px; height: 20px; margin-top: 2px; flex: none; }
        .pt-chk .grow { flex: 1; min-width: 0; display: flex; justify-content: space-between; gap: 8px; font-size: 13px; }
        .pt-chip { display: inline-block; font-size: 11px; font-weight: 700; padding: 3px 9px; border-radius: 999px; white-space: nowrap; }
        .pt-two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        @media (max-width: 520px) { .pt-two { grid-template-columns: 1fr; } }
      `}</style>

      <div className="pt-card">
        <div className="pt-co" style={{ fontSize: 16 }}>I have paid</div>
        <div className="pt-sub">Tell your supplier about a payment you made. Your account only changes after they confirm they received it.</div>
        <form onSubmit={submit}>
          {invoices.length > 0 && (
            <>
              <div className="pt-lab">Which invoices did you pay? (optional)</div>
              <div>
                {invoices.map(i => (
                  <label className="pt-chk" key={i.id}>
                    <input type="checkbox" checked={!!picked[i.id]} onChange={e => setPicked(p => ({ ...p, [i.id]: e.target.checked }))} />
                    <span className="grow">
                      <span><b>{i.no}</b><span className="pt-muted"> · due {fmtDate(i.dueDate)}{i.daysOverdue > 0 ? ` · ${i.daysOverdue} days late` : ""}</span></span>
                      <b className="pt-num">{fmtMoney(i.outstanding)}</b>
                    </span>
                  </label>
                ))}
              </div>
              <div className="pt-muted" style={{ marginTop: 6 }}>Leave all unticked if this is an advance payment.</div>
            </>
          )}

          <label className="pt-lab" htmlFor="pa">Amount you paid</label>
          <input id="pa" className="pt-in pt-num" style={{ textAlign: "left" }} inputMode="decimal" value={amount} placeholder="0.00"
            onChange={e => { setAmountTouched(true); setAmount(e.target.value.replace(/[^0-9.]/g, "")) }}
            onBlur={() => { if (amount) setAmount(round2(amount).toFixed(2)) }} />
          {amt > 0 && advance > 0 && <div className="pt-muted" style={{ marginTop: 4 }}>{fmtMoney(advance)} will be treated as an advance payment.</div>}

          <div className="pt-two">
            <div>
              <label className="pt-lab" htmlFor="pm">How did you pay?</label>
              <select id="pm" className="pt-in" value={method} onChange={e => setMethod(e.target.value as any)}>
                <option value="bank_transfer">Bank transfer</option>
                <option value="cash">Cash</option>
              </select>
            </div>
            <div>
              <label className="pt-lab" htmlFor="pd">Date paid</label>
              <input id="pd" className="pt-in" type="date" value={date} max={todayStr()} onChange={e => setDate(e.target.value)} />
            </div>
          </div>

          <label className="pt-lab" htmlFor="pt">Paid to (bank / person)</label>
          <input id="pt" className="pt-in" value={paidTo} maxLength={120} onChange={e => setPaidTo(e.target.value)} placeholder="for example HBL account, or the person you handed cash to" />
          <label className="pt-lab" htmlFor="pr">Reference / transaction number</label>
          <input id="pr" className="pt-in" value={reference} maxLength={80} onChange={e => setReference(e.target.value)} autoCapitalize="none" />
          <label className="pt-lab" htmlFor="pn">Note (optional)</label>
          <input id="pn" className="pt-in" value={note} maxLength={300} onChange={e => setNote(e.target.value)} />

          {msg && <div className={msg.ok ? "pt-ok" : "pt-err"} role="alert">{msg.text}</div>}
          <button className="pt-btn" style={{ width: "100%", marginTop: 16 }} disabled={busy || !(amt > 0)}>
            {busy ? "Sending…" : "Send payment message"}
          </button>
        </form>
      </div>

      <div className="pt-card">
        <div className="pt-co" style={{ fontSize: 16 }}>My payments</div>
        {cLoading ? <div className="pt-muted" style={{ padding: "12px 0" }}>Loading…</div> : claims.length === 0 ? (
          <div className="pt-muted" style={{ padding: "12px 0" }}>You have not sent any payment messages yet.</div>
        ) : claims.map(c => {
          const st = STATUS[c.status] || STATUS.pending
          return (
            <div className="pt-row" key={c.id}>
              <div className="top">
                <span><b className="pt-num">{fmtMoney(c.approvedAmount ?? c.amount)}</b> <span className="pt-muted">· {fmtDate(c.paymentDate)} · {c.method === "cash" ? "Cash" : "Bank transfer"}</span></span>
                <span className="pt-chip" style={{ background: st.bg, color: st.fg }}>{st.text}</span>
              </div>
              {c.invoiceNos && <div className="pt-muted">For: {c.invoiceNos}</div>}
              {(c.reference || c.paidTo) && <div className="pt-muted">{[c.paidTo, c.reference && `Ref ${c.reference}`].filter(Boolean).join(" · ")}</div>}
              {c.status === "approved" && c.receiptNo && <div className="pt-muted">Receipt {c.receiptNo}. It now shows in your statement.</div>}
              {c.status === "rejected" && c.rejectReason && <div className="pt-late" style={{ fontSize: 12, fontWeight: 500 }}>Reason: {c.rejectReason}</div>}
              {c.status === "pending" && (
                <div style={{ marginTop: 8 }}><button type="button" className="pt-link pt-noprint" onClick={() => cancel(c)}>Cancel</button></div>
              )}
            </div>
          )
        })}
      </div>
    </PortalShell>
  )
}
