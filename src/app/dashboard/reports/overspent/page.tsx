"use client"

import { sheetDates } from "@/lib/dates"
import { useState, useEffect } from "react"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
import { usePersistedState } from "@/hooks/useReportFilters"
import BackButton from "@/components/BackButton"
import { useRouter, useSearchParams } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import * as XLSX from "xlsx"
import { generateTableReportPDF } from "@/lib/pdf/tableReportPDF"
import { fetchCompanyContact } from "@/lib/pdf/reportCommon"
import { useCompany } from "@/contexts/CompanyContext"
import { fmtMoney } from "@/lib/money"
import { Download } from "lucide-react"
import DrillLink from "@/components/DrillLink"

export default function OverspentPage() {
  const { currency: baseCur } = useBaseCurrency()
  const router = useRouter()
  const searchParams = useSearchParams()
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const initialProject = searchParams.get("project") || ""
  const initialDonor = searchParams.get("donor") || ""

  const [companyId, setCompanyId] = useState("")
  const { companyId: ctxCompanyId, companyName, companyTagline, logoUrl } = useCompany()
  const [fiscalYear, setFiscalYear] = usePersistedState("fiscalYear", new Date().getFullYear())
  const [rows, setRows] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) setCompanyId(cid)
    })
  }, [])

  useEffect(() => {
    if (!companyId) return
    setLoading(true)
    supabase.rpc("dashboard_project_utilization", {
      p_company_id: companyId, p_fiscal_year: fiscalYear,
    }).then(({ data }) => {
      let filtered = (data || []).filter((p: any) => (p.actual || 0) > (p.budget || 0))

      if (initialProject) {
        filtered = filtered.filter((p: any) => String(p.project_id) === initialProject)
      }
      if (initialDonor) {
        filtered = filtered.filter((p: any) => String(p.donor_id) === initialDonor)
      }

      setRows(filtered.map((p: any) => ({
        project: p.project_name,
        projectId: p.project_id,
        donorId: p.donor_id,
        budget: p.budget || 0,
        actual: p.actual || 0,
        over: (p.actual || 0) - (p.budget || 0),
        pct: p.budget ? Math.round(((p.actual || 0) / p.budget) * 100) : 0,
      })))
      setLoading(false)
    })
  }, [companyId, fiscalYear, initialProject, initialDonor])

  const exportExcel = () => {
    const sheet = rows.map(r => ({
      Project: r.project, Budget: r.budget, Actual: r.actual,
      Overspent: r.over, "Util %": r.pct,
    }))
    const ws = XLSX.utils.json_to_sheet(sheet)
    sheetDates(ws)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, "Overspent")
    XLSX.writeFile(wb, `overspent_projects_${fiscalYear}.xlsx`)
  }

  const exportPDF = async () => {
    const contact = await fetchCompanyContact(supabase, ctxCompanyId)
    const doc = await generateTableReportPDF({
      companyName: companyName || "OneAccounts",
      companyTagline: companyTagline || "",
      logoUrl: logoUrl || null,
      ...contact,
      title: "Overspent Projects",
      subtitleLines: [`Fiscal Year: ${fiscalYear}`],
      head: ["Project", `Budget (${baseCur})`, `Actual (${baseCur})`, `Overspent (${baseCur})`, "Util %"],
      body: rows.map(r => [r.project, fmtMoney(r.budget), fmtMoney(r.actual), fmtMoney(r.over), `${r.pct}%`]),
      rightAlignCols: [1, 2, 3, 4],
    })
    doc.save(`overspent_projects_${fiscalYear}.pdf`)
  }

  const formatPKR = (v: number) =>
    v >= 1_000_000 ? `${baseCur} ${(v / 1_000_000).toFixed(1)}M` : v >= 1_000 ? `${baseCur} ${(v / 1_000).toFixed(0)}K` : `${baseCur} ${v.toLocaleString()}`

  return (
    <div style={{ padding: "20px 24px", background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .card { background: var(--card); border-radius: 12px; border: 1px solid var(--border); padding: 24px; box-shadow: var(--shadow-sm); }
        .table { width: 100%; border-collapse: collapse; }
        .table th { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted); text-align: left; padding: 12px 12px; border-bottom: 1px solid var(--border); }
        .table td { padding: 12px 12px; border-bottom: 1px solid var(--border); font-size: 13px; color: var(--text); }
        .filter-select { padding: 8px 12px; border: 1px solid var(--border); border-radius: 8px; font-size: 13px; background: var(--card); color: var(--text); outline: none; }
        .filter-select:focus { border-color: var(--primary); }
        .btn-back {
          background: transparent; border: 1px solid var(--border); color: var(--text-muted);
          padding: 6px 12px; border-radius: 8px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
          font-size: 13px; font-family: inherit; transition: background 0.15s;
        }
        .btn-back:hover { background: var(--card-hover); }
        .green-check { color: var(--primary); }
        @media (max-width: 640px) {
          .table th, .table td { padding: 8px 6px; font-size: 11px; }
        }
      `}</style>

      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
        <BackButton fallbackHref="/dashboard/reports" className="btn-back" label="Back" />
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>📊 Overspent Projects</h1>
          <p style={{ fontSize: 13, color: "var(--text-muted)", margin: 0 }}>Projects where actual spending exceeds budget</p>
        </div>
      </div>

      <div style={{ display: "flex", gap: 12, marginBottom: 16, flexWrap: "wrap", alignItems: "center" }}>
        <select className="filter-select" value={fiscalYear} onChange={e => setFiscalYear(Number(e.target.value))}>
          {[2024,2025,2026,2027].map(y => <option key={y} value={y}>{y}</option>)}
        </select>
        <div className="oa-export-group" style={{ marginLeft: "auto" }}>
          <button className="oa-btn oa-btn-outline" onClick={exportPDF}><Download size={14} /> PDF</button>
          <button className="oa-btn oa-btn-outline" onClick={exportExcel}><Download size={14} /> Excel</button>
        </div>
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        {loading ? (
          <p style={{ color: "var(--text-muted)" }}>Loading...</p>
        ) : rows.length === 0 ? (
          <div style={{ textAlign: "center", padding: 40 }}>
            <p className="green-check" style={{ fontSize: 48, margin: 0 }}>✓</p>
            <p style={{ color: "var(--text-muted)", marginTop: 8 }}>All projects are within budget – great job!</p>
          </div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Project</th>
                <th style={{ textAlign: "right" }}>Budget</th>
                <th style={{ textAlign: "right" }}>Actual</th>
                <th style={{ textAlign: "right" }}>Overspent</th>
                <th style={{ textAlign: "right" }}>Util %</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td style={{ fontWeight: 600 }}><DrillLink href={r.projectId ? `/dashboard/reports/spending-detail?project=${r.projectId}${r.donorId ? `&donor=${r.donorId}` : ""}&fy=${fiscalYear}` : undefined} title="Open the transactions">{r.project}</DrillLink></td>
                  <td style={{ textAlign: "right" }}>{formatPKR(r.budget)}</td>
                  <td style={{ textAlign: "right", fontWeight: 600, color: "var(--danger)" }}>{formatPKR(r.actual)}</td>
                  <td style={{ textAlign: "right", fontWeight: 600, color: "var(--danger)" }}>{formatPKR(r.over)}</td>
                  <td style={{ textAlign: "right", color: "var(--danger)" }}>{r.pct}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}