"use client"

import { useEffect, useState, useCallback, useMemo } from "react"
import { Download, FileSpreadsheet, Printer, TrendingUp, Percent, Layers, Wallet } from "lucide-react"
import { fmtMoney } from "@/lib/money"
import CurrencyTag from "@/components/CurrencyTag"
import { rangeFor, type PresetKey } from "@/lib/portalPeriods"
import { exportReportExcel, exportReportPdf } from "@/lib/portalExport"
import type { Report } from "@/lib/portalReports"
import PageHead from "../PageHead"
import ReportTable from "../ReportTable"
import { CompanyFilter, PeriodFilter, type Avail } from "../Filters"

interface Payload { group_name: string; from: string; to: string; available: Avail[]; failed: string[]; report: Report }

const niceDate = (s: string) => new Date(s + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })

export default function GroupProfitLossPage() {
  const [preset, setPreset] = useState<PresetKey>("fiscal")
  const [custom, setCustom] = useState(rangeFor("thisYear"))
  const [company, setCompany] = useState("all")
  const [data, setData] = useState<Payload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  const range = useMemo(() => (preset === "custom" ? custom : rangeFor(preset)), [preset, custom])

  const load = useCallback(async () => {
    if (!range.from || !range.to || range.from > range.to) { setError("Choose a valid period."); setLoading(false); return }
    setLoading(true); setError("")
    const qs = new URLSearchParams({ company, from: range.from, to: range.to })
    const res = await fetch(`/api/group/reports/profit-loss?${qs.toString()}`, { cache: "no-store" })
    if (res.status === 401) { window.location.href = "/group/login"; return }
    const json = await res.json().catch(() => ({}))
    if (!res.ok) { setError(json.error || "Could not load the report"); if (res.status === 403) setCompany("all") }
    else setData(json)
    setLoading(false)
  }, [company, range.from, range.to])

  useEffect(() => { load() }, [load])

  const report = data?.report
  const multi = (report?.columns.length ?? 0) > 1
  const pick = (label: string) => {
    const row = report?.rows.find(r => r.label === label)
    if (!row) return 0
    return multi ? row.total : row.values[0] ?? 0
  }
  const meta = data ? {
    groupName: data.group_name, title: "Profit & Loss",
    subtitle: `${niceDate(data.from)} to ${niceDate(data.to)}`,
    fileBase: `Group-Profit-Loss-${data.from}-to-${data.to}`,
  } : null

  return (
    <div>
      <PageHead
        title="Profit & Loss"
        subtitle={data ? <>{niceDate(data.from)} to {niceDate(data.to)} &middot; {multi ? "all selected companies combined" : report?.columns[0]?.name}</> : "Combined income statement"}
        actions={report && meta ? (
          <>
            <button className="gp-btn gp-btn-secondary gp-btn-sm" onClick={() => exportReportPdf(report, meta)}><Download size={14} /> PDF</button>
            <button className="gp-btn gp-btn-secondary gp-btn-sm" onClick={() => exportReportExcel(report, meta)}><FileSpreadsheet size={14} /> Excel</button>
            <button className="gp-btn gp-btn-secondary gp-btn-sm" onClick={() => window.print()}><Printer size={14} /> Print</button>
          </>
        ) : null}
      />

      <div className="gp-card gp-filter gp-noprint" style={{ padding: 16 }}>
        <CompanyFilter available={data?.available || []} company={company} onChange={setCompany} />
        <PeriodFilter preset={preset} onPreset={setPreset} custom={custom} onCustom={setCustom} />
        <div className="note">Revenue and expenses are for the selected period. Accounts are matched across companies by account code.</div>
      </div>

      {error && <div className="gp-msg gp-msg-err" style={{ marginBottom: 16 }}>{error}</div>}
      {data && data.failed.length > 0 && (
        <div className="gp-msg gp-msg-warn" style={{ marginBottom: 16 }}>Could not read: {data.failed.join(", ")}. The report leaves these out.</div>
      )}

      {loading && !data ? (
        <div style={{ display: "grid", gap: 14 }}>
          <div className="gp-skel" style={{ height: 96 }} /><div className="gp-skel" style={{ height: 320 }} />
        </div>
      ) : report ? (
        <div style={{ opacity: loading ? 0.6 : 1, transition: "opacity .2s" }}>
          <div className="gp-kpis">
            <div className="gp-kpi info"><div className="top"><span className="lbl">Revenue</span><span className="ico"><TrendingUp size={17} /></span></div><div className="val"><CurrencyTag /><span>{fmtMoney(pick("Total Revenue"))}</span></div></div>
            <div className="gp-kpi link"><div className="top"><span className="lbl">Gross profit</span><span className="ico"><Layers size={17} /></span></div><div className="val"><CurrencyTag /><span className={pick("Gross Profit") < 0 ? "gp-neg" : ""}>{fmtMoney(pick("Gross Profit"))}</span></div></div>
            <div className={`gp-kpi ${pick("Net Profit / Loss") < 0 ? "bad" : "ok"}`}><div className="top"><span className="lbl">Net profit</span><span className="ico"><Wallet size={17} /></span></div><div className="val"><CurrencyTag /><span className={pick("Net Profit / Loss") < 0 ? "gp-neg" : ""}>{fmtMoney(pick("Net Profit / Loss"))}</span></div></div>
            <div className="gp-kpi warn"><div className="top"><span className="lbl">Net margin</span><span className="ico"><Percent size={17} /></span></div><div className="val">{pick("Net profit margin").toFixed(1)}%</div></div>
          </div>
          <div className="gp-card" style={{ padding: 14 }}>
            <ReportTable report={report} />
          </div>
        </div>
      ) : null}
    </div>
  )
}
