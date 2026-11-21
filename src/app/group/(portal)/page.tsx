"use client"

import { useEffect, useState, useCallback, useMemo } from "react"
import Link from "next/link"
import { TrendingUp, TrendingDown, Wallet, Landmark, ArrowDownLeft, ArrowUpRight, AlertTriangle, Receipt, Building2 } from "lucide-react"
import { fmtMoney } from "@/lib/money"
import CurrencyTag from "@/components/CurrencyTag"
import { rangeFor, type PresetKey } from "@/lib/portalPeriods"
import PageHead from "./PageHead"
import { CompanyFilter, PeriodFilter, type Avail } from "./Filters"
import { ProfitChart, CompareChart } from "./charts"

interface Metrics {
  revenueTotal: number; expenseTotal: number; profit: number; cashBalance: number
  totalReceivables: number; totalPayables: number
  overdueInvoicesCount: number; overdueBillsCount: number
  monthlyProfit: { month: string; profit: number }[]
  topCustomers: { name: string; revenue: number; outstanding: number }[]
}
interface CompanyResult { company_id: string; company_name: string; ok: boolean; metrics: Metrics | null }
interface Payload { from: string; to: string; available: Avail[]; companies: CompanyResult[]; combined: Metrics | null }

const niceDate = (s: string) => new Date(s + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })

function Money({ v }: { v: number }) {
  return <span className={v < 0 ? "gp-neg" : ""}>{fmtMoney(v)}</span>
}

function Kpi({ cls, label, Icon, children, sub }: { cls: string; label: string; Icon: any; children: React.ReactNode; sub?: string }) {
  return (
    <div className={`gp-kpi ${cls}`}>
      <div className="top"><span className="lbl">{label}</span><span className="ico"><Icon size={17} /></span></div>
      <div className="val">{children}</div>
      {sub && <div className="sub">{sub}</div>}
    </div>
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
      <div>
        <PageHead title="Dashboard" subtitle="Combined view of your connected companies" />
        <div className="gp-card" style={{ textAlign: "center", padding: 40 }}>
          <div className="gp-brand" style={{ width: 52, height: 52, borderRadius: 14, margin: "0 auto 14px" }}><Building2 size={26} /></div>
          <h2 className="gp-h2" style={{ fontSize: 17 }}>No company connected yet</h2>
          <p className="gp-muted" style={{ fontSize: 13, margin: "0 auto 18px", maxWidth: 420 }}>
            Connect a company with a code from its admin, and its figures will appear here.
          </p>
          <Link href="/group/companies" className="gp-btn gp-btn-primary">Connect a company</Link>
        </div>
      </div>
    )
  }

  return (
    <div>
      <PageHead
        title="Dashboard"
        subtitle={data ? <>{niceDate(data.from)} to {niceDate(data.to)} &middot; {multi ? `${shown.length} companies combined` : shown[0]?.company_name || ""}</> : "Combined view of your connected companies"}
      />

      <div className="gp-card gp-filter" style={{ padding: 16 }}>
        <CompanyFilter available={available} company={company} onChange={setCompany} />
        <PeriodFilter preset={preset} onPreset={setPreset} custom={custom} onCustom={setCustom} />
        <div className="note">Cash, receivables and payables are current balances (receivables and payables come from the customer and vendor ledgers); revenue and expenses are for the selected period.</div>
      </div>

      {error && <div className="gp-msg gp-msg-err" style={{ marginBottom: 16 }}>{error}</div>}
      {failed.length > 0 && (
        <div className="gp-msg gp-msg-warn" style={{ marginBottom: 16 }}>
          Could not read: {failed.map(f => f.company_name).join(", ")}. The totals below leave these out.
        </div>
      )}

      {loading && !data ? (
        <div style={{ display: "grid", gap: 14 }}>
          <div className="gp-kpis">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="gp-skel" style={{ height: 96 }} />)}</div>
          <div className="gp-skel" style={{ height: 260 }} />
        </div>
      ) : view ? (
        <div style={{ opacity: loading ? 0.6 : 1, transition: "opacity .2s" }}>
          <div className="gp-kpis">
            <Kpi cls="info" label="Revenue" Icon={TrendingUp} sub="for the period"><CurrencyTag /><Money v={view.revenueTotal} /></Kpi>
            <Kpi cls="warn" label="Expenses" Icon={TrendingDown} sub="for the period"><CurrencyTag /><Money v={view.expenseTotal} /></Kpi>
            <Kpi cls={view.profit < 0 ? "bad" : "ok"} label="Profit" Icon={Wallet} sub="revenue minus expenses"><CurrencyTag /><Money v={view.profit} /></Kpi>
            <Kpi cls="link" label="Cash & Bank" Icon={Landmark} sub="current balance"><CurrencyTag /><Money v={view.cashBalance} /></Kpi>
            <Kpi cls="ok" label="Receivables" Icon={ArrowDownLeft} sub="customers owe"><CurrencyTag /><Money v={view.totalReceivables} /></Kpi>
            <Kpi cls="warn" label="Payables" Icon={ArrowUpRight} sub="owed to suppliers"><CurrencyTag /><Money v={view.totalPayables} /></Kpi>
            <Kpi cls={view.overdueInvoicesCount > 0 ? "bad" : "ok"} label="Overdue invoices" Icon={AlertTriangle} sub="unpaid or part-paid, past due">{view.overdueInvoicesCount}</Kpi>
            <Kpi cls={view.overdueBillsCount > 0 ? "bad" : "ok"} label="Overdue bills" Icon={Receipt} sub="unpaid or part-paid, past due">{view.overdueBillsCount}</Kpi>
          </div>

          {multi && (
            <div className="gp-card">
              <h2 className="gp-h2">Company comparison <span className="gp-muted" style={{ fontWeight: 500, fontSize: 12 }}>PKR</span></h2>
              <CompareChart items={shown.map(c => ({
                name: c.company_name, revenue: (c.metrics as Metrics).revenueTotal,
                expenses: (c.metrics as Metrics).expenseTotal, profit: (c.metrics as Metrics).profit,
              }))} />
              <div className="gp-scroll" style={{ marginTop: 16 }}>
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

          <div className="gp-card">
            <h2 className="gp-h2">Monthly profit{multi ? " (all companies together)" : ""} <span className="gp-muted" style={{ fontWeight: 500, fontSize: 12 }}>PKR</span></h2>
            <ProfitChart data={view.monthlyProfit} />
          </div>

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
        </div>
      ) : null}
    </div>
  )
}
