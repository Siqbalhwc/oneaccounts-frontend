"use client"

import { sheetDates } from "@/lib/dates"
import { useState, useEffect } from "react"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
import { usePersistedState } from "@/hooks/useReportFilters"
import BackButton from "@/components/BackButton"
import { useRouter } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import * as XLSX from "xlsx"
import { generateTableReportPDF } from "@/lib/pdf/tableReportPDF"
import { fetchCompanyContact } from "@/lib/pdf/reportCommon"
import { useCompany } from "@/contexts/CompanyContext"
import { fmtMoney } from "@/lib/money"
import { Download } from "lucide-react"

export default function RemainingFundsPage() {
  const { currency: baseCur } = useBaseCurrency()
  const router = useRouter()
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const [companyId, setCompanyId] = useState("")
  const { companyId: ctxCompanyId, companyName, companyTagline, logoUrl } = useCompany()
  const [fiscalYear, setFiscalYear] = useState(new Date().getFullYear())
  const [rows, setRows] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [projects, setProjects] = useState<any[]>([])
  const [selectedProjectId, setSelectedProjectId] = usePersistedState("selectedProjectId", "")

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) {
        setCompanyId(cid)
        supabase.from("projects").select("id, name").eq("company_id", cid).order("name").then(r => r.data && setProjects(r.data))
      }
    })
  }, [])

  useEffect(() => {
    if (!companyId) return
    setLoading(true)
    supabase.rpc("dashboard_project_utilization", {
      p_company_id: companyId, p_fiscal_year: fiscalYear,
    }).then(({ data }) => {
      setRows((data || []).filter((p: any) => selectedProjectId ? p.project_id == selectedProjectId : true)
        .map((p: any) => ({
          project: p.project_name,
          budget: p.budget || 0, actual: p.actual || 0,
          remaining: (p.budget || 0) - (p.actual || 0),
          pct: p.budget ? Math.round(((p.actual || 0) / p.budget) * 100) : 0,
        })))
      setLoading(false)
    })
  }, [companyId, fiscalYear, selectedProjectId])

  const exportExcel = () => {
    const sheet = rows.map(r => ({
      Project: r.project, Budget: r.budget, Actual: r.actual,
      Remaining: r.remaining, "Util %": r.pct,
    }))
    const ws = XLSX.utils.json_to_sheet(sheet)
    sheetDates(ws)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, "Remaining Funds")
    XLSX.writeFile(wb, `remaining_funds_${fiscalYear}.xlsx`)
  }

  const exportPDF = async () => {
    const contact = await fetchCompanyContact(supabase, ctxCompanyId)
    const doc = await generateTableReportPDF({
      companyName: companyName || "OneAccounts",
      companyTagline: companyTagline || "",
      logoUrl: logoUrl || null,
      ...contact,
      title: "Remaining Funds",
      subtitleLines: [`Fiscal Year: ${fiscalYear}`],
      head: ["Project", `Budget (${baseCur})`, `Actual (${baseCur})`, `Remaining (${baseCur})`, "Util %"],
      body: rows.map(r => [r.project, fmtMoney(r.budget), fmtMoney(r.actual), fmtMoney(r.remaining), `${r.pct}%`]),
      rightAlignCols: [1, 2, 3, 4],
    })
    doc.save(`remaining_funds_${fiscalYear}.pdf`)
  }

  const formatPKR = (v: number) =>
    v >= 1_000_000 ? `${baseCur} ${(v / 1_000_000).toFixed(1)}M` : v >= 1_000 ? `${baseCur} ${(v / 1_000).toFixed(0)}K` : `${baseCur} ${v.toLocaleString()}`

  return (
    <div style={{ padding: "20px 24px", fontFamily: "Segoe UI, system-ui, sans-serif", background: "#f0f4f8", minHeight: "100vh" }}>
      <style>{`
        .card { background: white; border-radius: 24px; border: 1px solid var(--border); padding: 24px; box-shadow: 0 1px 3px rgba(0,0,0,0.04); }
        .table th { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-soft); text-align: left; padding: 10px 12px; border-bottom: 1px solid var(--border); }
        .table td { padding: 10px 12px; border-bottom: 1px solid var(--border); font-size: 13px; }
        .filter-select { padding: 8px 12px; border: 1px solid var(--border); border-radius: 8px; font-size: 13px; background: white; box-sizing: border-box; }
      `}</style>
      <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 24 }}>
        <BackButton fallbackHref="/dashboard/reports" className="" label="Back" style={{ background: "none", border: "none", cursor: "pointer" }} />
        <div>
          <h2 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>Remaining Funds</h2>
          <p style={{ fontSize: 14, color: "var(--text-muted)", margin: 0 }}>Budget vs Actual with remaining balance per project</p>
        </div>
      </div>
      <div style={{ display: "flex", gap: 12, marginBottom: 20, flexWrap: "wrap", alignItems: "center" }}>
        <select className="filter-select" value={fiscalYear} onChange={e => setFiscalYear(Number(e.target.value))}>
          {[2024,2025,2026,2027].map(y => <option key={y} value={y}>{y}</option>)}
        </select>
        <select className="filter-select" value={selectedProjectId} onChange={e => setSelectedProjectId(e.target.value)}>
          <option value="">All Projects</option>
          {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <div className="oa-export-group" style={{ marginLeft: "auto" }}>
          <button className="oa-btn oa-btn-outline" onClick={exportPDF}><Download size={14} /> PDF</button>
          <button className="oa-btn oa-btn-outline" onClick={exportExcel}><Download size={14} /> Excel</button>
        </div>
      </div>
      <div className="card" style={{ overflowX: "auto" }}>
        {loading ? <p>Loading...</p> : rows.length === 0 ? <p style={{ color: "var(--text-soft)", textAlign: "center", padding: 40 }}>No data found.</p> : (
          <table className="table" style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th>Project</th><th>Budget</th><th>Actual</th><th>Remaining</th><th>Util %</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td style={{ fontWeight: 600 }}>{r.project}</td>
                  <td style={{ textAlign: "right" }}>{formatPKR(r.budget)}</td>
                  <td style={{ textAlign: "right", fontWeight: 600 }}>{formatPKR(r.actual)}</td>
                  <td style={{ textAlign: "right", fontWeight: 600, color: r.remaining < 0 ? "var(--danger)" : "var(--success)" }}>{formatPKR(r.remaining)}</td>
                  <td style={{ textAlign: "right" }}>{r.pct}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
