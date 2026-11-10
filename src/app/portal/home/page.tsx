"use client"

import { fmtMoney } from "@/lib/money"
import { PortalMessage, PortalShell, fmtDate, usePortalHome } from "@/components/portal/portalClient"

export default function PortalHomePage() {
  const { data, error, loading, reload } = usePortalHome(false)
  if (loading) return <PortalMessage text="Loading your account…" />
  if (error || !data) return (
    <PortalMessage text={error || "Could not load."} error />
  )
  const items = data.items || []
  const b = data.buckets
  const owes = (data.balance ?? 0) > 0

  return (
    <PortalShell data={data} active="home">
      <div className="pt-card">
        <div className="pt-muted">{owes ? "Amount due" : (data.balance ?? 0) < 0 ? "Credit in your favour" : "Balance"}</div>
        <div className="pt-bal" style={{ color: owes ? "#b91c1c" : "#15803d" }}>{fmtMoney(Math.abs(data.balance ?? 0))}</div>
        <div className="pt-muted">Same figure your statement ends with.</div>
        <div className="pt-grid">
          <div className="pt-mini"><span className="pt-muted">Unpaid invoices &amp; items</span><b>{fmtMoney(data.unpaid)}</b></div>
          <div className="pt-mini"><span className="pt-muted">Other (advances, adjustments)</span><b>{fmtMoney(data.other)}</b></div>
        </div>
        {b && (
          <div className="pt-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))" }}>
            <div className="pt-mini"><span className="pt-muted">Not yet due</span><b>{fmtMoney(b.current)}</b></div>
            <div className="pt-mini"><span className="pt-muted">1–30 days late</span><b>{fmtMoney(b.d1_30)}</b></div>
            <div className="pt-mini"><span className="pt-muted">31–60 days</span><b>{fmtMoney(b.d31_60)}</b></div>
            <div className="pt-mini"><span className="pt-muted">61–90 days</span><b>{fmtMoney(b.d61_90)}</b></div>
            <div className="pt-mini"><span className="pt-muted">Over 90 days</span><b>{fmtMoney(b.d90)}</b></div>
          </div>
        )}
        <div style={{ marginTop: 14 }}><button className="pt-btn ghost pt-noprint" onClick={reload}>Refresh</button></div>
      </div>

      <div className="pt-card">
        <div className="pt-co" style={{ fontSize: 16 }}>Unpaid items</div>
        {items.length === 0 ? (
          <div className="pt-muted" style={{ padding: "12px 0" }}>Nothing is waiting for payment. Thank you!</div>
        ) : (
          <>
            <div className="pt-tbl-wrap" style={{ overflowX: "auto" }}>
              <table className="pt-tbl">
                <thead><tr><th>Document</th><th>Date</th><th>Due</th><th className="pt-num">Total</th><th className="pt-num">Paid</th><th className="pt-num">Outstanding</th></tr></thead>
                <tbody>
                  {items.map(i => (
                    <tr key={`${i.id}-${i.no}`}>
                      <td>{i.isInvoice ? <a className="pt-a" href={`/portal/invoice/${i.id}`}>{i.no}</a> : i.no}</td>
                      <td>{fmtDate(i.date)}</td>
                      <td>{fmtDate(i.dueDate)}{i.daysOverdue > 0 && <div className="pt-late">{i.daysOverdue} days late</div>}</td>
                      <td className="pt-num">{fmtMoney(i.total)}</td>
                      <td className="pt-num">{fmtMoney(i.paid)}</td>
                      <td className="pt-num"><b>{fmtMoney(i.outstanding)}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pt-cards">
              {items.map(i => (
                <div className="pt-row" key={`${i.id}-${i.no}`}>
                  <div className="top"><span>{i.isInvoice ? <a className="pt-a" href={`/portal/invoice/${i.id}`}>{i.no}</a> : <b>{i.no}</b>}</span><b className="pt-num">{fmtMoney(i.outstanding)}</b></div>
                  <div className="pt-muted">{fmtDate(i.date)} · due {fmtDate(i.dueDate)}{i.daysOverdue > 0 && <span className="pt-late"> · {i.daysOverdue} days late</span>}</div>
                  <div className="pt-muted">Total {fmtMoney(i.total)} · Paid {fmtMoney(i.paid)}</div>
                </div>
              ))}
            </div>
          </>
        )}
        <div style={{ marginTop: 12, display: "flex", gap: 8, flexWrap: "wrap" }}>
          <a className="pt-btn pt-noprint" style={{ display: "inline-block", textDecoration: "none" }} href="/portal/statement">View full statement</a>
          <a className="pt-btn ghost pt-noprint" style={{ display: "inline-block", textDecoration: "none" }} href="/portal/pay">I have paid</a>
        </div>
      </div>
    </PortalShell>
  )
}
