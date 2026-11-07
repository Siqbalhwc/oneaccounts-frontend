"use client"

import { useEffect, useState, useCallback, useMemo } from "react"
import Link from "next/link"
import { fmtMoney, fmtCompact } from "@/lib/money"
import CurrencyTag from "@/components/CurrencyTag"

interface Metrics {
  revenueTotal: number; expenseTotal: number; profit: number; cashBalance: number
  totalReceivables: number; totalPayables: number
  overdueInvoicesCount: number; overdueBillsCount: number
  monthlyProfit: { month: string; profit: number }[]
  topCustomers: { name: string; revenue: number; outstanding: number }[]
}
interface CompanyResult { company_id: string; company_name: string; ok: boolean; metrics: Metrics | null }
interface Payload {
  from: string; to: string
  available: { company_id: string; company_name: string }[]
  companies: CompanyResult[]
  combined: Metrics | null
}

// ---- periods (local-date safe: no toISOString, which can shift the day in Pakistan time) ----
const pad = (n: number) => String(n).padStart(2, "0")
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
type PresetKey = "last12" | "thisMonth" | "lastMonth" | "fiscal" | "thisYear" | "custom"
const PRESETS: { key: PresetKey; label: string }[] = [
  { key: "last12", label: "Last 12 months" },
  { key: "thisMonth", label: "This month" },
  { key: "lastMonth", label: "Last month" },
  { key: "fiscal", label: "This fiscal year (Jul-Jun)" },
  { key: "thisYear", label: "This calendar year" },
  { key: "custom", label: "Custom" },
]
function rangeFor(key: PresetKey): { from: string; to: string } {
  const t = new Date()
  const today = ymd(t)
  switch (key) {
    case "thisMonth": return { from: ymd(new Date(t.getFullYear(), t.getMonth(), 1)), to: today }
    case "lastMonth": return {
      from: ymd(new Date(t.getFullYear(), t.getMonth() - 1, 1)),
      to: ymd(new Date(t.getFullYear(), t.getMonth(), 0)),
    }
    case "fiscal": {
      const startYear = t.getMonth() >= 6 ? t.getFullYear() : t.getFullYear() - 1
      return { from: `${startYear}-07-01`, to: today }
    }
    case "thisYear": return { from: `${t.getFullYear()}-01-01`, to: today }
    default: return { from: ymd(new Date(t.getFullYear(), t.getMonth() - 11, 1)), to: today }
  }
}

function Money({ v }: { v: number }) {
  return <span className={v < 0 ? "gp-neg" : ""}>{fmtMoney(v)}</span>
}

// ---- simple monthly profit bars (no chart library) ----
function ProfitChart({ data }: { data: { month: string; profit: number }[] }) {
  if (data.length === 0) return <div className="gp-muted" style={{ fontSize: 13 }}>No months in this period.</div>
  const W = 720, H = 220, padL = 8, padR = 8, padT = 22, padB = 28
  const maxAbs = Math.max(1, ...data.map(d => Math.abs(d.profit)))
  const hasNeg = data.some(d => d.profit < 0)
  const hasPos = data.some(d => d.profit > 0)
  const innerH = H - padT - padB
  const zeroY = padT + (hasNeg && hasPos ? innerH / 2 : hasNeg ? 0 : innerH)
  const scale = (hasNeg && hasPos ? innerH / 2 : innerH) / maxAbs
  const slot = (W - padL - padR) / data.length
  const barW = Math.min(46, slot * 0.62)
  const showVals = data.length <= 13
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label="Monthly profit">
      <line x1={padL} x2={W - padR} y1={zeroY} y2={zeroY} style={{ stroke: "var(--border-strong, var(--border))" }} strokeWidth={1} />
      {data.map((d, i) => {
        const h = Math.abs(d.profit) * scale
        const x = padL + slot * i + (slot - barW) / 2
        const y = d.profit >= 0 ? zeroY - h : zeroY
        return (
          <g key={i}>
            <rect x={x} y={y} width={barW} height={Math.max(h, d.profit === 0 ? 0 : 1)} rx={3}
              style={{ fill: d.profit >= 0 ? "var(--success)" : "var(--danger)" }} />
            {showVals && (
              <text x={x + barW / 2} y={d.profit >= 0 ? y - 5 : y + h + 12} textAnchor="middle" fontSize={11}
                style={{ fill: "var(--text)" }}>{fmtCompact(d.profit)}</text>
            )}
            <text x={x + barW / 2} y={H - 8} textAnchor="middle" fontSize={11} style={{ fill: "var(--text-muted)" }}>{d.month}</text>
          </g>
        )
      })}
    </svg>
  )
}

export default function GroupDashboardPage() {
  const [preset, setPreset] = useState<PresetKey>("last12")
  const [custom, setCustom] = useState(rangeFor("thisYear"))
  const [company, setCompany] = useState<string>("all")
  const [data, setData] = useState<Payload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  const range = useMemo(() => (preset === "custom" ? custom : rangeFor(preset)), [preset, custom])

  const load = useCallback(async () => {
    if (!range.from || !range.to || range.from > range.to) { setError("Choose a valid period."); setLoading(false); return }
    setLoading(true); setError("")
    const qs = new URLSearchParams({ company, from: range.from, to: range.to })
    const res = await fetch(`/api/group/dashboard?${qs.toString()}`, { cache: "no-store" })
    if (res.status === 401) { window.location.href = "/group/login"; return }
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      setError(json.error || "Could not load the dashboard")
      if (res.status === 403) setCompany("all")
    } else {
      setData(json)
    }
    setLoading(false)
  }, [company, range.from, range.to])

  useEffect(() => { load() }, [load])

  const available = data?.available || []
  const shown = (data?.companies || []).filter(c => c.ok && c.metrics)
  const failed = (data?.companies || []).filter(c => !c.ok)
  const view: Metrics | null = data?.combined || null
  const multi = shown.length > 1

  const rows: { label: string; get: (m: Metrics) => number; money: boolean }[] = [
    { label: "Revenue", get: m => m.revenueTotal, money: true },
    { label: "Expenses", get: m => m.expenseTotal, money: true },
    { label: "Profit", get: m => m.profit, money: true },
    { label: "Cash & Bank", get: m => m.cashBalance, money: true },
    { label: "Receivables", get: m => m.totalReceivables, money: true },
    { label: "Payables", get: m => m.totalPayables, money: true },
    { label: "Overdue invoices", get: m => m.overdueInvoicesCount, money: false },
    { label: "Overdue bills", get: m => m.overdueBillsCount, money: false },
  ]

  const customers = shown
    .flatMap(c => (c.metrics as Metrics).topCustomers.map(t => ({ ...t, company: c.company_name })))
    .sort((a, b) => b.outstanding - a.outstanding)
    .slice(0, 10)

  if (!loading && data && available.length === 0) {
    return (
      <div className="gp-card">
        <h2 className="gp-h2">No company connected yet</h2>
        <p className="gp-muted" style={{ fontSize: 13, margin: "0 0 14px" }}>
          Connect a company with a code from its admin, and its figures will appear here.
        </p>
        <Link href="/group/companies" className="gp-btn gp-btn-primary">Connect a company</Link>
      </div>
    )
  }

  return (
    <div style={{ opacity: loading && data ? 0.6 : 1, transition: "opacity .2s" }}>
      {/* controls */}
      <div className="gp-card" style={{ padding: 16 }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12, alignItems: "center" }}>
          <span className="gp-muted" style={{ fontSize: 12, fontWeight: 700, marginRight: 4 }}>COMPANY</span>
          <button className={`gp-chip ${company === "all" ? "active" : ""}`} onClick={() => setCompany("all")}>All companies</button>
          {available.map(c => (
            <button key={c.company_id} className={`gp-chip ${company === c.company_id ? "active" : ""}`}
              onClick={() => setCompany(c.company_id)}>{c.company_name}</button>
          ))}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <span className="gp-muted" style={{ fontSize: 12, fontWeight: 700, marginRight: 4 }}>PERIOD</span>
          {PRESETS.map(p => (
            <button key={p.key} className={`gp-chip ${preset === p.key ? "active" : ""}`} onClick={() => setPreset(p.key)}>{p.label}</button>
          ))}
          {preset === "custom" && (
            <>
              <input className="gp-input" type="date" value={custom.from} onChange={e => setCustom({ ...custom, from: e.target.value })} />
              <span className="gp-muted">to</span>
              <input className="gp-input" type="date" value={custom.to} onChange={e => setCustom({ ...custom, to: e.target.value })} />
            </>
          )}
        </div>
        {data && (
          <div className="gp-muted" style={{ fontSize: 12, marginTop: 10 }}>
            Showing {data.from} to {data.to}. Cash, receivables and payables are current balances; revenue and expenses are for the period.
          </div>
        )}
      </div>

      {error && <div className="gp-msg gp-msg-err" style={{ marginBottom: 16 }}>{error}</div>}
      {failed.length > 0 && (
        <div className="gp-msg gp-msg-warn" style={{ marginBottom: 16 }}>
          Could not read: {failed.map(f => f.company_name).join(", ")}. The totals below leave these out.
        </div>
      )}

      {loading && !data ? (
        <div className="gp-muted" style={{ fontSize: 13 }}>Loading...</div>
      ) : view ? (
        <>
          {/* KPI cards */}
          <div className="gp-kpis">
            <div className="gp-kpi"><div className="lbl">Revenue</div><div className="val"><CurrencyTag /><Money v={view.revenueTotal} /></div><div className="sub">for the period</div></div>
            <div className="gp-kpi"><div className="lbl">Expenses</div><div className="val"><CurrencyTag /><Money v={view.expenseTotal} /></div><div className="sub">for the period</div></div>
            <div className="gp-kpi"><div className="lbl">Profit</div><div className="val"><CurrencyTag /><Money v={view.profit} /></div><div className="sub">revenue minus expenses</div></div>
            <div className="gp-kpi"><div className="lbl">Cash &amp; Bank</div><div className="val"><CurrencyTag /><Money v={view.cashBalance} /></div><div className="sub">current balance</div></div>
            <div className="gp-kpi"><div className="lbl">Receivables</div><div className="val"><CurrencyTag /><Money v={view.totalReceivables} /></div><div className="sub">customers owe</div></div>
            <div className="gp-kpi"><div className="lbl">Payables</div><div className="val"><CurrencyTag /><Money v={view.totalPayables} /></div><div className="sub">owed to suppliers</div></div>
            <div className="gp-kpi"><div className="lbl">Overdue invoices</div><div className="val">{view.overdueInvoicesCount}</div><div className="sub">unpaid, past due</div></div>
            <div className="gp-kpi"><div className="lbl">Overdue bills</div><div className="val">{view.overdueBillsCount}</div><div className="sub">unpaid, past due</div></div>
          </div>

          {/* company comparison */}
          {multi && (
            <div className="gp-card">
              <h2 className="gp-h2">Company comparison</h2>
              <div className="gp-scroll">
                <table className="gp-table">
                  <thead>
                    <tr>
                      <th>Amounts in PKR</th>
                      {shown.map(c => <th key={c.company_id} className="num">{c.company_name}</th>)}
                      <th className="num">Combined</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(r => (
                      <tr key={r.label}>
                        <td>{r.label}</td>
                        {shown.map(c => {
                          const v = r.get(c.metrics as Metrics)
                          return <td key={c.company_id} className="num">{r.money ? <Money v={v} /> : v}</td>
                        })}
                        <td className="num" style={{ fontWeight: 700 }}>{r.money ? <Money v={r.get(view)} /> : r.get(view)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* monthly profit */}
          <div className="gp-card">
            <h2 className="gp-h2">Monthly profit{multi ? " (all companies together)" : ""} <span className="gp-muted" style={{ fontWeight: 500, fontSize: 12 }}>PKR</span></h2>
            <ProfitChart data={view.monthlyProfit} />
          </div>

          {/* top customers */}
          <div className="gp-card">
            <h2 className="gp-h2">Customers with the highest balance due</h2>
            {customers.length === 0 ? (
              <div className="gp-muted" style={{ fontSize: 13 }}>No customer balances.</div>
            ) : (
              <div className="gp-scroll">
                <table className="gp-table">
                  <thead>
                    <tr><th>Company</th><th>Customer</th><th className="num">Revenue (PKR)</th><th className="num">Outstanding (PKR)</th></tr>
                  </thead>
                  <tbody>
                    {customers.map((c, i) => (
                      <tr key={i}>
                        <td>{c.company}</td><td>{c.name}</td>
                        <td className="num"><Money v={c.revenue} /></td>
                        <td className="num"><Money v={c.outstanding} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="gp-muted" style={{ fontSize: 12, marginTop: 10 }}>
              Customers are never merged between companies, even if the same name appears in both.
            </div>
          </div>
        </>
      ) : null}
    </div>
  )
}
