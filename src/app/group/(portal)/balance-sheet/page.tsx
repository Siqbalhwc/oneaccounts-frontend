"use client"

import { useEffect, useState, useCallback, useMemo } from "react"
import { Download, FileSpreadsheet, Printer, Landmark, ArrowDownLeft, ShieldCheck, AlertTriangle } from "lucide-react"
import { fmtMoney } from "@/lib/money"
import CurrencyTag from "@/components/CurrencyTag"
import { asOfFor, type AsOfKey } from "@/lib/portalPeriods"
import { exportReportExcel, exportReportPdf } from "@/lib/portalExport"
import { isBalanced, type Report } from "@/lib/portalReports"
import PageHead from "../PageHead"
import ReportTable from "../ReportTable"
import { CompanyFilter, AsOfFilter, type Avail } from "../Filters"

interface Payload { group_name: string; asOf: string; available: Avail[]; failed: string[]; report: Report }

const niceDate = (s: string) => new Date(s + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })

export default function GroupBalanceSheetPage() {
  const [preset, setPreset] = useState<AsOfKey>("today")
  const [custom, setCustom] = useState(asOfFor("today"))
  const [company, setCompany] = useState("all")
  const [data, setData] = useState<Payload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  const asOf = useMemo(() => (preset === "custom" ? custom : asOfFor(preset)), [preset, custom])

  const load = useCallback(async () => {
    if (!asOf) { setError("Choose a valid date."); setLoading(false); return }
    setLoading(true); setError("")
    const qs = new URLSearchParams({ company, asOf })
    const res = await fetch(`/api/group/reports/balance-sheet?${qs.toString()}`, { cache: "no-store" })
    if (res.status === 401) { window.location.href = "/group/login"; return }
    const json = await res.json().catch(() => ({}))
    if (!res.ok) { setError(json.error || "Could not load the report"); if (res.status === 403) setCompany("all") }
    else setData(json)
    setLoading(false)
  }, [company, asOf])

  useEffect(() => { load() }, [load])

  const report = data?.report
  const multi = (report?.columns.length ?? 0) > 1
  const pick = (label: string) => {
    const row = report?.rows.find(r => r.label === label)
    if (!row) return 0
    return multi ? row.total : row.values[0] ?? 0
  }
  const diff = report ? (multi ? report.differenceTotal ?? 0 : report.difference?.[0] ?? 0) : 0
  const allBalanced = report ? (report.difference || []).every(isBalanced) : true
  const meta = data ? {
    groupName: data.group_name, title: "Balance Sheet",
    subtitle: `As of ${niceDate(data.asOf)}`,
    fileBase: `Group-Balance-Sheet-${data.asOf}`,
  } : null

  return (
    <div>
      <PageHead
        title="Balance Sheet"
        subtitle={data ? <>As of {niceDate(data.asOf)} &middot; {multi ? "all selected companies combined" : report?.columns[0]?.name}</> : "Combined statement of financial position"}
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
        <AsOfFilter preset={preset} onPreset={setPreset} custom={custom} onCustom={setCustom} />
        <div className="note">Balances are cumulative up to the chosen date. Accounts are matched across companies by account code.</div>
      </div>

      {error && <div className="gp-msg gp-msg-err" style={{ marginBottom: 16 }}>{error}</div>}
      {data && data.failed.length > 0 && (
        <div className="gp-msg gp-msg-warn" style={{ marginBottom: 16 }}>Could not read: {data.failed.join(", ")}. The report leaves these out.</div>
      )}

      {loading && !data ? (
        <div style={{ display: "grid", gap: 14 }}>
          <div className="gp-skel" style={{ height: 96 }} /><div className="gp-skel" style={{ height: 360 }} />
        </div>
      ) : report ? (
        <div style={{ opacity: loading ? 0.6 : 1, transition: "opacity .2s" }}>
          <div className="gp-kpis">
            <div className="gp-kpi info"><div className="top"><span className="lbl">Total assets</span><span className="ico"><Landmark size={17} /></span></div><div className="val"><CurrencyTag /><span>{fmtMoney(pick("TOTAL ASSETS"))}</span></div></div>
            <div className="gp-kpi warn"><div className="top"><span className="lbl">Total liabilities</span><span className="ico"><ArrowDownLeft size={17} /></span></div><div className="val"><CurrencyTag /><span>{fmtMoney(pick("Total Liabilities"))}</span></div></div>
            <div className="gp-kpi ok"><div className="top"><span className="lbl">Total equity</span><span className="ico"><ShieldCheck size={17} /></span></div><div className="val"><CurrencyTag /><span className={pick("Total Equity") < 0 ? "gp-neg" : ""}>{fmtMoney(pick("Total Equity"))}</span></div></div>
            <div className={`gp-kpi ${allBalanced ? "ok" : "bad"}`}><div className="top"><span className="lbl">Balance check</span><span className="ico">{allBalanced ? <ShieldCheck size={17} /> : <AlertTriangle size={17} />}</span></div>
              <div className="val" style={{ fontSize: 18 }}>{allBalanced ? "Balanced" : `Difference ${fmtMoney(diff)}`}</div>
              <div className="sub">{allBalanced ? "assets = liabilities + equity" : "see the check row below"}</div></div>
          </div>
          <div className="gp-card" style={{ padding: 14 }}>
            <ReportTable report={report} />
          </div>
        </div>
      ) : null}
    </div>
  )
}
