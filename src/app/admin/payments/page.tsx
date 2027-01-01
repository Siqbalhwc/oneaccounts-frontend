"use client"
import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { fmtLongDate } from "@/lib/access"

const line = "1px solid var(--border, #e2e8f0)"
const btn = (bg: string, fg = "#fff"): React.CSSProperties => ({ minHeight: 40, padding: "0 18px", borderRadius: 8, border: bg === "transparent" ? line : "none", background: bg, color: fg, fontWeight: 700, fontSize: 13, cursor: "pointer" })
const field: React.CSSProperties = { minHeight: 40, padding: "0 10px", borderRadius: 8, border: line, background: "transparent", color: "inherit", fontSize: 13 }
const fmt = (n: number) => Number(n).toLocaleString("en-US")

function Card({ p, done }: { p: any; done: (msg: string) => void }) {
  const [until, setUntil] = useState<string>(p.proposed_until)
  const [note, setNote] = useState("")
  const [lift, setLift] = useState(false)
  const [busy, setBusy] = useState(false)
  const short = p.expected != null && Number(p.amount) < p.expected - 1

  async function review(action: "approve" | "reject" | "handled") {
    setBusy(true)
    const res = await fetch("/api/super-admin/payments/review", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: p.id, action, accessUntil: until, note, liftSuspension: lift }) })
    const d = await res.json().catch(() => ({}))
    setBusy(false)
    done(res.ok ? `${p.company_name}: ${action === "approve" ? "approved" : action === "reject" ? "rejected" : "closed, account unchanged"}.` : d.error || "Something went wrong.")
  }

  return (
    <article style={{ border: line, borderRadius: 12, padding: 16, background: "var(--card, #fff)" }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 12 }}>
        <div>
          <div style={{ fontWeight: 800, fontSize: 16 }}>{p.company_name}</div>
          <div style={{ fontSize: 13, opacity: 0.7 }}>{p.reference} · sent {fmtLongDate(String(p.created_at).slice(0, 10))}</div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontWeight: 800, fontSize: 18 }}>{p.currency} {fmt(p.amount)}</div>
          {p.expected != null && <div style={{ fontSize: 12, fontWeight: 700, color: short ? "#dc2626" : "#16a34a" }}>{short ? "Short: expected " : "Expected "}{fmt(p.expected)}</div>}
        </div>
      </div>
      <div style={{ fontSize: 13, margin: "12px 0", lineHeight: 1.7 }}>
        Plan <b>{p.plan_code || "unchanged"}</b> · <b>{String(p.period || "").replace("_", " ")}</b> · extra users <b>{p.additional_users || 0}</b><br />
        Add-ons: <b>{p.pack_names.length ? p.pack_names.join(", ") : "none"}</b><br />
        Current end date: <b>{p.current_until ? fmtLongDate(p.current_until) : "not set"}</b>
        {p.receipt_url && <> · <a href={p.receipt_url} target="_blank" rel="noopener noreferrer">View receipt</a></>}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
        <label style={{ fontSize: 13 }}>New end date <input type="date" style={field} value={until} onChange={e => setUntil(e.target.value)} /></label>
        {p.suspended && <label style={{ fontSize: 13 }}><input type="checkbox" checked={lift} onChange={e => setLift(e.target.checked)} /> Lift suspension</label>}
        <button disabled={busy} style={btn("var(--primary, #0d9488)")} onClick={() => review("approve")}>{busy ? "Saving..." : "Approve"}</button>
        <button disabled={busy} style={btn("transparent", "inherit")} onClick={() => review("handled")}>Already activated</button>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 10 }}>
        <input style={{ ...field, flex: 1, minWidth: 200 }} placeholder="Reason, if rejecting" value={note} onChange={e => setNote(e.target.value)} />
        <button disabled={busy} style={btn("transparent", "#dc2626")} onClick={() => review("reject")}>Reject</button>
      </div>
    </article>
  )
}

export default function PaymentsReview() {
  const [rows, setRows] = useState<any[] | null>(null)
  const [msg, setMsg] = useState("")
  const load = useCallback(() => {
    fetch("/api/super-admin/payments/review").then(async r => {
      const d = await r.json().catch(() => ({}))
      if (!r.ok) setMsg(d.error || "Could not load payments.")
      setRows(d.rows || [])
    }).catch(() => { setMsg("Could not load payments."); setRows([]) })
  }, [])
  useEffect(load, [load])
  const pending = (rows || []).filter(r => r.status === "pending")
  const reviewed = (rows || []).filter(r => r.status !== "pending")

  return (
    <main style={{ maxWidth: 820, margin: "0 auto", padding: 16, color: "var(--text, #0f172a)" }}>
      <Link href="/admin" style={{ fontSize: 13 }}>&larr; Super Admin</Link>
      <h1 style={{ fontSize: 22, fontWeight: 800, margin: "8px 0 16px" }}>Payment approvals {rows && `(${pending.length})`}</h1>
      {msg && <div role="status" style={{ border: line, borderRadius: 8, padding: 10, marginBottom: 12, fontSize: 13 }}>{msg}</div>}
      {!rows ? <p>Loading...</p> : !pending.length ? <p style={{ opacity: 0.7 }}>No payments are waiting.</p> : (
        <div style={{ display: "grid", gap: 12 }}>
          {pending.map(p => <Card key={p.id} p={p} done={m => { setMsg(m); load() }} />)}
        </div>
      )}
      {reviewed.length > 0 && <>
        <h2 style={{ fontSize: 15, fontWeight: 700, margin: "24px 0 8px" }}>Reviewed</h2>
        {reviewed.map(p => (
          <div key={p.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, borderTop: line, padding: "8px 0", fontSize: 13 }}>
            <span>{p.company_name} · {p.reference}</span><span>{p.currency} {fmt(p.amount)} · <b>{p.status}</b></span>
          </div>
        ))}
      </>}
    </main>
  )
}
