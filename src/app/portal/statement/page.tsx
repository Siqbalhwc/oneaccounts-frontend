"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { fmtMoney } from "@/lib/money"
import { PortalMessage, PortalShell, fmtDate, usePortalHome } from "@/components/portal/portalClient"
import { useRouter } from "next/navigation"

type Line = { id: string; no: string; date: string; description: string; debit: number; credit: number; balance: number; isOpening: boolean; invoiceId: number | null }

export default function PortalStatementPage() {
  const router = useRouter()
  const { data, error, loading } = usePortalHome(true)
  const now = new Date()
  const [startDate, setStartDate] = useState(`${now.getFullYear()}-01-01`)
  const [endDate, setEndDate] = useState(now.toISOString().slice(0, 10))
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
  const closing = lines.length ? lines[lines.length - 1].balance : 0

  if (loading) return <PortalMessage text="Loading…" />
  if (error || !data) return <PortalMessage text={error || "Could not load."} error />

  return (
    <PortalShell data={data} active="statement">
      <div className="pt-card pt-noprint">
        <div className="pt-dates">
          <div><label className="pt-lab" style={{ marginTop: 0 }} htmlFor="sd">From</label><input id="sd" className="pt-in" type="date" value={startDate} onChange={e => setStartDate(e.target.value)} /></div>
          <div><label className="pt-lab" style={{ marginTop: 0 }} htmlFor="ed">To</label><input id="ed" className="pt-in" type="date" value={endDate} onChange={e => setEndDate(e.target.value)} /></div>
          <div style={{ flex: "0 0 auto", display: "flex", gap: 8 }}>
            <button className="pt-btn" onClick={load} disabled={busy || !startDate || !endDate}>{busy ? "Loading…" : "Show"}</button>
            <button className="pt-btn ghost" onClick={() => window.print()} disabled={lines.length === 0}>Print</button>
          </div>
        </div>
        {msg && <div className="pt-err" role="alert">{msg}</div>}
      </div>

      <div className="pt-card">
        <div className="pt-co" style={{ fontSize: 16 }}>Statement of account</div>
        <div className="pt-sub">{data.customer.name} · {fmtDate(startDate)} to {fmtDate(endDate)}</div>
        {lines.length === 0 && !busy ? (
          <div className="pt-muted" style={{ padding: "14px 0" }}>No entries in this period.</div>
        ) : (
          <>
            <div className="pt-tbl-wrap" style={{ overflowX: "auto", marginTop: 8 }}>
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
                  <tr className="pt-open"><td colSpan={3}>Totals</td><td className="pt-num">{fmtMoney(totals.debit)}</td><td className="pt-num">{fmtMoney(totals.credit)}</td><td className="pt-num">{fmtMoney(closing)}</td></tr>
                </tbody>
              </table>
            </div>
            <div className="pt-cards">
              {lines.map(l => (
                <div className="pt-row" key={l.id}>
                  <div className="top"><span><b>{fmtDate(l.date)}</b> {l.no && <span className="pt-muted">· {l.no}</span>}</span><b className="pt-num">{fmtMoney(l.balance)}</b></div>
                  <div style={{ fontSize: 13 }}>{l.invoiceId ? <a className="pt-a" href={`/portal/invoice/${l.invoiceId}`}>{l.description}</a> : l.description}</div>
                  {!l.isOpening && <div className="pt-muted">{l.debit ? `Debit ${fmtMoney(l.debit)}` : `Credit ${fmtMoney(l.credit)}`}</div>}
                </div>
              ))}
              <div className="pt-row"><div className="top"><b>Closing balance</b><b className="pt-num">{fmtMoney(closing)}</b></div></div>
            </div>
          </>
        )}
      </div>
    </PortalShell>
  )
}
