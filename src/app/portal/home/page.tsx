"use client"

import { AlertTriangle, CheckCircle2, Clock, FileText, Wallet } from "lucide-react"
import { fmtMoney } from "@/lib/money"
import { PortalMessage, PortalShell, fmtDate, usePortalHome, type PortalItem } from "@/components/portal/portalClient"

const BUCKETS = [
  { key: "current", label: "Not yet due", color: "#2DA66B" },
  { key: "d1_30", label: "1–30 days late", color: "#E8B13A" },
  { key: "d31_60", label: "31–60 days late", color: "#E8863A" },
  { key: "d61_90", label: "61–90 days late", color: "#DC5B3C" },
  { key: "d90", label: "Over 90 days late", color: "#B3261E" },
] as const

// whole days from today until the due date (negative = already late)
function daysUntil(iso: string | null): number | null {
  if (!iso) return null
  const due = new Date(String(iso).slice(0, 10) + "T00:00:00Z").getTime()
  const t = new Date(); const today = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate())
  return Math.round((due - today) / 86400000)
}

function statusOf(i: PortalItem): { cls: string; text: string } {
  if (!i.isInvoice && !i.dueDate) return { cls: "info", text: "Brought forward" }
  if (i.daysOverdue > 0) return { cls: "bad", text: `${i.daysOverdue} day${i.daysOverdue === 1 ? "" : "s"} late` }
  const d = daysUntil(i.dueDate)
  if (d !== null && d <= 7) return { cls: "warn", text: d <= 0 ? "Due today" : `Due in ${d} day${d === 1 ? "" : "s"}` }
  return { cls: "ok", text: "Not yet due" }
}

export default function PortalHomePage() {
  const { data, error, loading, reload } = usePortalHome(false)
  if (loading) return <PortalMessage text="Loading your account…" />
  if (error || !data) return <PortalMessage text={error || "Could not load."} error />

  const items = (data.items || []).filter(i => i.outstanding !== 0)
  const b = data.buckets
  const balance = data.balance ?? 0
  const owes = balance > 0
  const overdue = b ? b.d1_30 + b.d31_60 + b.d61_90 + b.d90 : 0
  const bucketTotal = b ? BUCKETS.reduce((s, x) => s + Math.max(0, b[x.key]), 0) : 0
  const first = (data.customer.name || "").trim().split(/\s+/)[0] || "there"

  return (
    <PortalShell data={data} active="home" title={`Welcome, ${first}`} subtitle="Here is where your account stands today.">
      <section className="pt-hero" aria-label="Balance">
        <div className="kick">{owes ? "Amount due" : balance < 0 ? "Credit in your favour" : "Account balance"}</div>
        <div className="amt">{fmtMoney(Math.abs(balance))}</div>
        <div className="note">
          {owes
            ? (overdue > 0 ? `${fmtMoney(overdue)} of this is overdue.` : "Nothing is overdue. Thank you!")
            : balance < 0 ? "You have paid more than you owe. It will be adjusted against your next invoices." : "You are all settled up."}
          {" "}Same figure your statement ends with.
        </div>
        <div className="acts pt-noprint">
          <a className="pt-btn gold" href="/portal/pay"><Wallet size={18} aria-hidden="true" /> I have paid</a>
          <a className="pt-btn light" href="/portal/statement"><FileText size={18} aria-hidden="true" /> View statement</a>
        </div>
      </section>

      <div className="pt-kpis">
        <div className="pt-kpi"><div className="ic"><FileText size={18} aria-hidden="true" /></div><div className="l">Unpaid invoices &amp; items</div><div className="v">{fmtMoney(data.unpaid)}</div></div>
        <div className="pt-kpi"><div className={`ic ${overdue > 0 ? "bad" : "ok"}`}><AlertTriangle size={18} aria-hidden="true" /></div><div className="l">Overdue</div><div className="v" style={{ color: overdue > 0 ? "#B42318" : undefined }}>{fmtMoney(overdue)}</div></div>
        <div className="pt-kpi"><div className="ic gold"><Clock size={18} aria-hidden="true" /></div><div className="l">Not yet due</div><div className="v">{fmtMoney(b?.current ?? 0)}</div></div>
        <div className="pt-kpi"><div className="ic"><Wallet size={18} aria-hidden="true" /></div><div className="l">Other (advances, adjustments)</div><div className="v">{fmtMoney(data.other)}</div></div>
      </div>

      <div className="pt-cols">
        {b && (
          <div className="pt-card">
            <h2 className="pt-h2">How old are your unpaid items?</h2>
            <div className="pt-sub" style={{ marginBottom: 14 }}>The sooner they are paid, the better.</div>
            <div className="pt-bar" role="img" aria-label="Unpaid items by age">
              {bucketTotal > 0
                ? BUCKETS.map(x => Math.max(0, b[x.key]) > 0 && <i key={x.key} style={{ width: `${(Math.max(0, b[x.key]) / bucketTotal) * 100}%`, background: x.color }} />)
                : <i style={{ width: "100%", background: "#2DA66B" }} />}
            </div>
            <div className="pt-legend">
              {BUCKETS.map(x => (
                <div key={x.key}><span className="dot" style={{ background: x.color }} /><span>{x.label}<b>{fmtMoney(b[x.key])}</b></span></div>
              ))}
            </div>
          </div>
        )}
        <div className="pt-card">
          <div className="pt-h2row">
            <div><h2 className="pt-h2">Unpaid items</h2><div className="pt-sub">{items.length} open</div></div>
            <button className="pt-btn ghost sm pt-noprint" onClick={reload}>Refresh</button>
          </div>
          {items.length === 0 ? (
            <div className="pt-empty"><div className="big"><CheckCircle2 size={26} aria-hidden="true" /></div>Nothing is waiting for payment. Thank you!</div>
          ) : (
            <>
              <div className="pt-tbl-wrap">
                <table className="pt-tbl">
                  <thead><tr><th>Document</th><th className="nw">Date</th><th className="nw">Due</th><th>Status</th><th className="pt-num">Total</th><th className="pt-num">Paid</th><th className="pt-num nw">Outstanding</th><th /></tr></thead>
                  <tbody>
                    {items.map(i => { const s = statusOf(i); return (
                      <tr key={`${i.id}-${i.no}`}>
                        <td>{i.isInvoice ? <a className="pt-a" href={`/portal/invoice/${i.id}`}>{i.no}</a> : <b>{i.no}</b>}</td>
                        <td className="nw">{fmtDate(i.date)}</td>
                        <td className="nw">{fmtDate(i.dueDate)}</td>
                        <td><span className={`pt-chip ${s.cls}`}>{s.text}</span></td>
                        <td className="pt-num">{fmtMoney(i.total)}</td>
                        <td className="pt-num">{fmtMoney(i.paid)}</td>
                        <td className="pt-num"><b>{fmtMoney(i.outstanding)}</b></td>
                        <td className="pt-num">{i.isInvoice && <a className="pt-link" href={`/portal/pay?invoice=${i.id}`}>I paid this</a>}</td>
                      </tr>
                    ) })}
                  </tbody>
                </table>
              </div>
              <div className="pt-cards">
                {items.map(i => { const s = statusOf(i); return (
                  <div className="pt-row" key={`${i.id}-${i.no}`}>
                    <div className="top">
                      <span>{i.isInvoice ? <a className="pt-a" href={`/portal/invoice/${i.id}`}>{i.no}</a> : <b>{i.no}</b>}<div className="pt-muted">{fmtDate(i.date)} · due {fmtDate(i.dueDate)}</div></span>
                      <span className="big">{fmtMoney(i.outstanding)}</span>
                    </div>
                    <div className="sub">
                      <span className={`pt-chip ${s.cls}`}>{s.text}</span>
                      <span className="pt-muted">Total {fmtMoney(i.total)} · Paid {fmtMoney(i.paid)}</span>
                    </div>
                    {i.isInvoice && <div style={{ marginTop: 10 }}><a className="pt-btn ghost sm block pt-noprint" href={`/portal/pay?invoice=${i.id}`}>I paid this</a></div>}
                  </div>
                ) })}
              </div>
            </>
          )}
        </div>

      </div>
    </PortalShell>
  )
}
