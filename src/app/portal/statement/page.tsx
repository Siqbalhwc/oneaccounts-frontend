"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowDownLeft, ArrowUpRight, Printer, Scale, Wallet } from "lucide-react"
import { fmtMoney } from "@/lib/money"
import { PortalMessage, PortalShell, fmtDate, usePortalHome } from "@/components/portal/portalClient"

type Line = { id: string; no: string; date: string; description: string; debit: number; credit: number; balance: number; isOpening: boolean; invoiceId: number | null }

export default function PortalStatementPage() {
  const router = useRouter()
  const { data, error, loading } = usePortalHome(true)
  const now = new Date()
  const [startDate, setStartDate] = useState(`${now.getFullYear()}-01-01`)
  const [endDate, setEndDate] = useState(now.toLocaleDateString("en-CA"))
  const [lines, setLines] = useState<Line[]>([])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState("")

  const load = useCallback(async () => {
    setBusy(true); setMsg("")
    try {
      const qs = new URLSearchParams({ startDate, endDate })
      const res = await fetch(`/api/portal/statement?${qs}`, { cache: "no-store" })
      const j = await res.json().catch(() => ({}))
      if (res.status === 401) { router.replace("/portal"); return }
      if (!res.ok) throw new Error(j?.error || "Could not load the statement.")
      setLines(j.lines || [])
    } catch (e: any) { setMsg(e?.message || "Could not load the statement.") }
    finally { setBusy(false) }
  }, [startDate, endDate, router])

  useEffect(() => { if (data) load() }, [data]) // eslint-disable-line react-hooks/exhaustive-deps

  const totals = useMemo(() => ({
    debit: lines.filter(l => !l.isOpening).reduce((s, l) => s + l.debit, 0),
    credit: lines.filter(l => !l.isOpening).reduce((s, l) => s + l.credit, 0),
  }), [lines])
  const opening = lines.length && lines[0].isOpening ? lines[0].balance : 0
  const closing = lines.length ? lines[lines.length - 1].balance : 0

  if (loading) return <PortalMessage text="Loading…" />
  if (error || !data) return <PortalMessage text={error || "Could not load."} error />

  return (
    <PortalShell data={data} active="statement" subtitle={`${data.customer.name} · ${fmtDate(startDate)} to ${fmtDate(endDate)}`}>
      <div className="pt-card pt-noprint">
        <div className="pt-dates">
          <div><label className="pt-lab" htmlFor="sd">From</label><input id="sd" className="pt-in" type="date" value={startDate} onChange={e => setStartDate(e.target.value)} /></div>
          <div><label className="pt-lab" htmlFor="ed">To</label><input id="ed" className="pt-in" type="date" value={endDate} onChange={e => setEndDate(e.target.value)} /></div>
          <div style={{ flex: "1 1 220px", display: "flex", gap: 10 }}>
            <button className="pt-btn" style={{ flex: 1 }} onClick={load} disabled={busy || !startDate || !endDate}>{busy ? "Loading…" : "Show"}</button>
            <button className="pt-btn ghost" onClick={() => window.print()} disabled={lines.length === 0}><Printer size={16} aria-hidden="true" /> Print</button>
          </div>
        </div>
        {msg && <div className="pt-err" role="alert">{msg}</div>}
      </div>

      <div className="pt-kpis">
        <div className="pt-kpi"><div className="ic"><Scale size={18} aria-hidden="true" /></div><div className="l">Opening balance</div><div className="v">{fmtMoney(opening)}</div></div>
        <div className="pt-kpi"><div className="ic gold"><ArrowUpRight size={18} aria-hidden="true" /></div><div className="l">Invoiced (debit)</div><div className="v">{fmtMoney(totals.debit)}</div></div>
        <div className="pt-kpi"><div className="ic ok"><ArrowDownLeft size={18} aria-hidden="true" /></div><div className="l">Paid (credit)</div><div className="v">{fmtMoney(totals.credit)}</div></div>
        <div className="pt-kpi"><div className="ic"><Wallet size={18} aria-hidden="true" /></div><div className="l">Closing balance</div><div className="v">{fmtMoney(closing)}</div></div>
      </div>

      <div className="pt-card">
        <div className="pt-h2row"><div><h2 className="pt-h2">Statement of account</h2><div className="pt-sub">{data.customer.name} · {fmtDate(startDate)} to {fmtDate(endDate)}</div></div></div>
        {lines.length === 0 && !busy ? (
          <div className="pt-empty">No entries in this period.</div>
        ) : (
          <>
            <div className="pt-tbl-wrap">
              <table className="pt-tbl">
                <thead><tr><th>Date</th><th>Ref</th><th>Description</th><th className="pt-num">Debit</th><th className="pt-num">Credit</th><th className="pt-num">Balance</th></tr></thead>
                <tbody>
                  {lines.map(l => (
                    <tr key={l.id} className={l.isOpening ? "pt-open" : ""}>
                      <td style={{ whiteSpace: "nowrap" }}>{fmtDate(l.date)}</td>
                      <td>{l.no || "—"}</td>
                      <td>{l.invoiceId ? <a className="pt-a" href={`/portal/invoice/${l.invoiceId}`}>{l.description}</a> : l.description}</td>
                      <td className="pt-num">{l.debit ? fmtMoney(l.debit) : ""}</td>
                      <td className="pt-num">{l.credit ? fmtMoney(l.credit) : ""}</td>
                      <td className="pt-num"><b>{fmtMoney(l.balance)}</b></td>
                    </tr>
                  ))}
                  <tr className="pt-total"><td colSpan={3}>Totals</td><td className="pt-num">{fmtMoney(totals.debit)}</td><td className="pt-num">{fmtMoney(totals.credit)}</td><td className="pt-num">{fmtMoney(closing)}</td></tr>
                </tbody>
              </table>
            </div>
            <div className="pt-cards">
              {lines.map(l => (
                <div className="pt-row" key={l.id} style={l.isOpening ? { background: "#F7F8FD" } : undefined}>
                  <div className="top">
                    <span><b>{fmtDate(l.date)}</b>{l.no && <span className="pt-muted"> · {l.no}</span>}
                      <div style={{ fontSize: 13, marginTop: 2 }}>{l.invoiceId ? <a className="pt-a" href={`/portal/invoice/${l.invoiceId}`}>{l.description}</a> : l.description}</div></span>
                    <span className="big">{fmtMoney(l.balance)}</span>
                  </div>
                  {!l.isOpening && (
                    <div className="sub"><span className={`pt-chip ${l.debit ? "warn" : "ok"}`}>{l.debit ? `Debit ${fmtMoney(l.debit)}` : `Credit ${fmtMoney(l.credit)}`}</span></div>
                  )}
                </div>
              ))}
              <div className="pt-row" style={{ background: "var(--soft)" }}><div className="top"><b>Closing balance</b><span className="big">{fmtMoney(closing)}</span></div></div>
            </div>
          </>
        )}
      </div>
    </PortalShell>
  )
}
