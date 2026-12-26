"use client"

import { showDate } from "@/lib/dates"
import { useState, useEffect } from "react"
import { usePersistedState } from "@/hooks/useReportFilters"
import { createBrowserClient } from "@supabase/ssr"
import { useRole } from "@/contexts/RoleContext"
import { useCompany } from "@/contexts/CompanyContext"
import { downloadExcel, outlineSheet, type OutlineLine } from "@/lib/excelExport"
import { useFold, FoldButton, FoldAllButtons } from "@/components/Fold"
import { Download, FileText, ClipboardList } from "lucide-react"
import { generateBudgetVsActualPDF } from "@/lib/pdf/budgetVsActualPDF"
import { fetchCompanyContact } from "@/lib/pdf/reportCommon"
import DrillLink from "@/components/DrillLink"

export default function BudgetVsActualReportPage() {
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  const { role, loading: roleLoading } = useRole()
  const canView = role === "admin" || role === "accountant"
  const { companyName, companyTagline, logoUrl } = useCompany()

  const [companyId, setCompanyId] = useState<string>("")
  const [businessType, setBusinessType] = useState<string>("")
  const [projects, setProjects] = useState<any[]>([])
  const [donors, setDonors] = useState<any[]>([])
  const [activities, setActivities] = useState<any[]>([])
  const [locations, setLocations] = useState<any[]>([])
  const [accounts, setAccounts] = useState<any[]>([])

  const [selectedProjectId, setSelectedProjectId] = usePersistedState<string>("selectedProjectId", "")
  const [selectedDonorId, setSelectedDonorId] = usePersistedState<string>("selectedDonorId", "")
  const [selectedActivityId, setSelectedActivityId] = usePersistedState<string>("selectedActivityId", "")
  const [selectedLocationId, setSelectedLocationId] = usePersistedState<string>("selectedLocationId", "")

  const [data, setData] = useState<Record<string, Record<string, Record<string, { budget: number; actual: number }>>>>({})
  const [loading, setLoading] = useState(false)
  const fold = useFold() // FOLD-EXPORT

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      const cid = (user?.app_metadata as any)?.company_id || '00000000-0000-0000-0000-000000000001'
      setCompanyId(cid)
      supabase.from("companies").select("business_type").eq("id", cid).single()
        .then(r => r.data && setBusinessType(r.data.business_type || ""))
      supabase.from("projects").select("id,name,start_date,end_date").eq("company_id", cid).is("deleted_at", null).order("name")
        .then(r => r.data && setProjects(r.data))
      supabase.from("donors").select("id,name").eq("company_id", cid).order("name")
        .then(r => r.data && setDonors(r.data))
      supabase.from("activities").select("id,name").eq("company_id", cid).order("name")
        .then(r => r.data && setActivities(r.data))
      supabase.from("locations").select("id,name").eq("company_id", cid).order("name")
        .then(r => r.data && setLocations(r.data))
      supabase.from("accounts").select("id,code,name").eq("company_id", cid).eq("type","Expense").order("code")
        .then(r => r.data && setAccounts(r.data))
    })
  }, [])

  const selectedProject = projects.find(p => p.id == selectedProjectId)

  useEffect(() => {
    if (!companyId || !selectedProjectId) { setData({}); setLoading(false); return }
    if (businessType === "ngo" && !selectedDonorId) { setData({}); setLoading(false); return }
    setLoading(true)

    const projectId = Number(selectedProjectId)
    const donorId = Number(selectedDonorId)
    const activityId = selectedActivityId ? Number(selectedActivityId) : undefined
    const locationId = selectedLocationId ? Number(selectedLocationId) : undefined

    // Budget validation was fixed to match by activity+account+location only
    // (lump-sum budget for the whole project life, not tied to fiscal_year).
    // This report matches that same logic - no fiscal_year filter here either,
    // so the numbers shown always agree with what the kernel actually validates.
    let budgetQuery = supabase.from("budgets")
      .select("*")
      .eq("company_id", companyId)
      .eq("project_id", projectId)
      .is("month", null)
    if (businessType === "ngo") budgetQuery = budgetQuery.eq("donor_id", donorId)
    if (activityId) budgetQuery = budgetQuery.eq("activity_id", activityId)
    if (locationId) budgetQuery = budgetQuery.eq("location_id", locationId)

    budgetQuery.then(({ data: budgetRows, error: budgetError }) => {
      if (budgetError) {
        console.error("Budget query error:", budgetError)
        setLoading(false)
        return
      }
      // Actual spending is also unbounded by calendar year - summed across
      // the project's entire life, matching the validation hook.
      let actualQuery = supabase.from("journal_lines")
        .select("account_id, activity_id, location_id, debit, credit")
        .eq("company_id", companyId)
        .eq("project_id", projectId)
      if (businessType === "ngo") actualQuery = actualQuery.eq("donor_id", donorId)
      if (activityId) actualQuery = actualQuery.eq("activity_id", activityId)
      if (locationId) actualQuery = actualQuery.eq("location_id", locationId)

      actualQuery.then(({ data: actualRows, error: actualError }) => {
        if (actualError) {
          console.error("Actual query error:", actualError)
          setLoading(false)
          return
        }
        const newData: Record<string, Record<string, Record<string, { budget: number; actual: number }>>> = {}
        budgetRows?.forEach((b: any) => {
          const { activity_id, location_id, account_id, budgeted_amount } = b
          if (!activity_id || !location_id || !account_id) return
          if (!newData[activity_id]) newData[activity_id] = {}
          if (!newData[activity_id][location_id]) newData[activity_id][location_id] = {}
          if (!newData[activity_id][location_id][account_id]) newData[activity_id][location_id][account_id] = { budget: 0, actual: 0 }
          newData[activity_id][location_id][account_id].budget += budgeted_amount || 0
        })
        actualRows?.forEach((line: any) => {
          const { account_id, activity_id, location_id, debit, credit } = line
          if (!activity_id || !location_id || !account_id) return
          const net = (debit || 0) - (credit || 0)
          if (!newData[activity_id]) newData[activity_id] = {}
          if (!newData[activity_id][location_id]) newData[activity_id][location_id] = {}
          if (!newData[activity_id][location_id][account_id]) newData[activity_id][location_id][account_id] = { budget: 0, actual: 0 }
          newData[activity_id][location_id][account_id].actual += net
        })
        setData(newData)
        setLoading(false)
      })
    })
  }, [companyId, selectedProjectId, selectedDonorId, selectedActivityId, selectedLocationId, businessType])

  const activityIds = Object.keys(data)
  let grandBudget = 0, grandActual = 0

  // FOLD-EXPORT: sheet 1 as on screen (activities fold with + / -), sheet 2 the flat list for filtering / pivot
  const handleExport = () => {
    const exportRows: any[] = []
    const lines: OutlineLine[] = []
    const amt = (n: number) => Math.round(n * 100) / 100
    let totalB = 0, totalA = 0
    activityIds.forEach(actId => {
      const actName = activities.find(a => a.id == actId)?.name || actId
      const locData = data[actId] || {}
      lines.push({ c: [String(actName)] })
      let subB = 0, subA = 0
      Object.keys(locData).forEach(locId => {
        const locName = locations.find(l => l.id == locId)?.name || locId
        const accData = locData[locId] || {}
        Object.keys(accData).forEach(accId => {
          const acc = accounts.find(a => a.id == accId)
          const { budget, actual } = accData[accId]
          exportRows.push({
            Activity: actName,
            Location: locName,
            "Account Code": acc?.code,
            "Account Name": acc?.name,
            Budget: budget,
            Actual: actual,
            Variance: budget - actual,
          })
          lines.push({ c: [`    ${locName}`, `${acc?.code || ""} - ${acc?.name || ""}`, amt(budget), amt(actual), amt(budget - actual)], level: 1, hidden: !fold.isOpen(actId) })
          subB += budget; subA += actual
        })
      })
      lines.push({ c: ["Sub Total", "", amt(subB), amt(subA), amt(subB - subA)] })
      totalB += subB; totalA += subA
    })
    lines.push({ c: ["Grand Total", "", amt(totalB), amt(totalA), amt(totalB - totalA)] })
    const flatCols = ["Activity", "Location", "Account Code", "Account Name", "Budget", "Actual", "Variance"]
    downloadExcel({
      fileBase: "budget_vs_actual_report",
      title: `${companyName || "OneAccounts"} - Budget vs Actual`,
      subtitle: [selectedProject?.name, donors.find(d => d.id == selectedDonorId)?.name].filter(Boolean).join("   |   "),
      sheets: [
        outlineSheet({ name: "Budget vs Actual", heads: ["Activity / Location", "Account", "Budget", "Actual", "Variance"], lines, textCols: 2 }),
        { name: "Data", rows: exportRows, value: (r, k) => r[k], cols: flatCols.map((k, i) => ({ key: k, label: k, kind: i < 4 ? "text" as const : "money" as const, total: i >= 4 })) },
      ],
    })
  }

  const handleExportPDF = async () => {
    const pdfRows: any[] = []
    let pdfGrandBudget = 0, pdfGrandActual = 0
    activityIds.forEach(actId => {
      const actName = activities.find(a => a.id == actId)?.name || actId
      const locData = data[actId] || {}
      pdfRows.push({ activity: actName, location: "", accountCode: "", accountName: "", budget: 0, actual: 0, isHeading: true })
      let actBudget = 0, actActual = 0
      Object.keys(locData).forEach(locId => {
        const locName = locations.find(l => l.id == locId)?.name || locId
        const accData = locData[locId] || {}
        Object.keys(accData).forEach(accId => {
          const acc = accounts.find(a => a.id == accId)
          const { budget, actual } = accData[accId]
          pdfRows.push({ activity: actName, location: locName, accountCode: acc?.code || "", accountName: acc?.name || "", budget, actual })
          actBudget += budget; actActual += actual
        })
      })
      pdfRows.push({ activity: actName, location: "", accountCode: "", accountName: "", budget: actBudget, actual: actActual, isSubtotal: true })
      pdfGrandBudget += actBudget; pdfGrandActual += actActual
    })
    pdfRows.push({ activity: "", location: "", accountCode: "", accountName: "", budget: pdfGrandBudget, actual: pdfGrandActual, isGrandTotal: true })

    const projectName = selectedProject?.name || ""
    const donorName = donors.find(d => d.id == selectedDonorId)?.name || ""

    const contact = await fetchCompanyContact(supabase, companyId)
    const doc = await generateBudgetVsActualPDF({
      companyName: companyName || "OneAccounts",
      companyTagline: companyTagline || "",
      ...contact,
      logoUrl: logoUrl || null,
      projectName,
      donorName,
      periodStart: selectedProject?.start_date,
      periodEnd: selectedProject?.end_date,
      rows: pdfRows,
    })
    doc.save(`Budget_vs_Actual_${projectName.replace(/\s+/g, '_')}.pdf`)
  }

  if (roleLoading || !role) return <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading...</div>
  if (!canView) return <div style={{ padding: 24, textAlign: "center", color: "var(--text)" }}><h2>Access Denied</h2></div>

  const thStyle: React.CSSProperties = {
    padding: "10px 12px",
    background: "var(--card-hover)",
    borderBottom: "2px solid var(--border)",
    fontSize: 11,
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    color: "var(--text-muted)",
    whiteSpace: "nowrap",
    textAlign: "center",
  }
  const tdStyle: React.CSSProperties = {
    padding: "8px 12px",
    borderBottom: "1px solid var(--border)",
    fontSize: 13,
    color: "var(--text)",
    textAlign: "center",
  }

  const fmtDate = (d?: string) => d ? showDate(d) : "-"

  return (
    <div style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .bva-filter-bar { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 16px; align-items: center; }
        .bva-select {
          padding: 8px 12px; border: 1px solid var(--border); border-radius: 8px; font-size: 13px;
          background: var(--card); color: var(--text);
        }
        .bva-table-wrap {
          background: var(--card); border: 1px solid var(--border); border-radius: 12px;
          overflow: hidden; box-shadow: var(--shadow-sm);
        }
        .bva-table { width: 100%; border-collapse: collapse; }
        .bva-table tbody tr:hover td { background: var(--card-hover); }
        .bva-table tbody tr:last-child td { border-bottom: none; }
        .bva-heading-row td { background: var(--card-hover); font-weight: 700; color: var(--text); }
        .bva-subtotal-row td { background: var(--card-hover); font-weight: 700; }
      `}</style>

      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 20 }}>
        <ClipboardList size={22} />
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0, color: "var(--text)" }}>Budget vs Actual Report</h1>
          <p style={{ fontSize: 13, color: "var(--text-muted)", margin: "2px 0 0 0" }}>
            Total budgeted amount vs actual spending for the full project period, by activity and location
          </p>
        </div>
      </div>

      <div className="bva-filter-bar">
        <select className="bva-select" value={selectedProjectId} onChange={e => setSelectedProjectId(e.target.value)}>
          <option value="">-- Select Project --</option>
          {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        {businessType === "ngo" && (
          <select className="bva-select" value={selectedDonorId} onChange={e => setSelectedDonorId(e.target.value)}>
            <option value="">-- Select Donor --</option>
            {donors.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        )}
        <select className="bva-select" value={selectedActivityId} onChange={e => setSelectedActivityId(e.target.value)}>
          <option value="">All Activities</option>
          {activities.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <select className="bva-select" value={selectedLocationId} onChange={e => setSelectedLocationId(e.target.value)}>
          <option value="">All Locations</option>
          {locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
        {selectedProject && (
          <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
            Project period: {fmtDate(selectedProject.start_date)} - {fmtDate(selectedProject.end_date)}
          </span>
        )}
        <div style={{ marginLeft: "auto" }}>
          <FoldAllButtons onUnfold={fold.unfoldAll} onFold={() => fold.foldAll(activityIds)} />
        </div>
        <div className="oa-export-group">
          <button className="oa-btn oa-btn-outline" onClick={handleExportPDF} disabled={!selectedProjectId}><Download size={14} /> PDF</button>
          <button className="oa-btn oa-btn-outline" onClick={handleExport} disabled={!selectedProjectId}><Download size={14} /> Excel</button>
        </div>
      </div>

      {!selectedProjectId ? (
        <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, padding: 40, textAlign: "center", color: "var(--text-muted)" }}>
          Please select a project.
        </div>
      ) : loading ? (
        <div style={{ textAlign: "center", padding: 40, color: "var(--text-muted)" }}>Loading...</div>
      ) : (
        <div className="bva-table-wrap">
          <table className="bva-table">
            <thead>
              <tr>
                <th style={{ ...thStyle, textAlign: "left" }}>Activity / Location</th>
                <th style={{ ...thStyle, textAlign: "left" }}>Account</th>
                <th style={thStyle}>Budget</th>
                <th style={thStyle}>Actual</th>
                <th style={thStyle}>Variance</th>
              </tr>
            </thead>
            <tbody>
              {activityIds.length === 0 ? (
                <tr><td colSpan={5} style={{ ...tdStyle, padding: 30, color: "var(--text-muted)" }}>No data found for selected filters.</td></tr>
              ) : (
                activityIds.map(actId => {
                  const actName = activities.find(a => a.id == actId)?.name || actId
                  const locData = data[actId] || {}
                  const locIds = Object.keys(locData)
                  let actBudget = 0, actActual = 0
                  const locRows = locIds.flatMap(locId => {
                    const locName = locations.find(l => l.id == locId)?.name || locId
                    return Object.keys(locData[locId]).map(accId => {
                      const acc = accounts.find(a => a.id == accId)
                      const { budget, actual } = locData[locId][accId]
                      actBudget += budget; actActual += actual
                      const variance = budget - actual
                      return (
                        <tr key={`${actId}_${locId}_${accId}`}>
                          <td style={{ ...tdStyle, textAlign: "left", color: "var(--text-muted)" }}>{locName}</td>
                          <td style={{ ...tdStyle, textAlign: "left", fontFamily: "monospace" }}>{acc?.code} - {acc?.name}</td>
                          <td style={tdStyle}>{budget.toLocaleString()}</td>
                          <td style={tdStyle}>
                            <DrillLink
                              href={`/dashboard/reports/spending-detail?project=${selectedProjectId}${businessType === "ngo" && selectedDonorId ? `&donor=${selectedDonorId}` : ""}&activity=${actId}&location=${locId}&account=${accId}&fy=all`}
                              title="Open the transactions behind this amount"
                            >{actual.toLocaleString()}</DrillLink>
                          </td>
                          <td style={{ ...tdStyle, fontWeight: 600, color: variance < 0 ? "var(--danger)" : variance > 0 ? "var(--success)" : "var(--text-muted)" }}>
                            {variance === 0 ? "-" : (variance > 0 ? "+" : "") + variance.toLocaleString()}
                          </td>
                        </tr>
                      )
                    })
                  })
                  grandBudget += actBudget
                  grandActual += actActual
                  const actVariance = actBudget - actActual
                  return (
                    <>
                      <tr className="bva-heading-row" key={`${actId}_heading`}>
                        <td style={{ ...tdStyle, textAlign: "left" }} colSpan={5}><FoldButton open={fold.isOpen(actId)} onToggle={() => fold.toggle(actId)} label={String(actName)} />{actName}</td>
                      </tr>
                      {fold.isOpen(actId) && locRows}
                      <tr className="bva-subtotal-row" key={`${actId}_subtotal`}>
                        <td style={{ ...tdStyle, textAlign: "left" }}>Sub Total</td>
                        <td style={tdStyle}></td>
                        <td style={tdStyle}>{actBudget.toLocaleString()}</td>
                        <td style={tdStyle}>{actActual.toLocaleString()}</td>
                        <td style={{ ...tdStyle, color: actVariance < 0 ? "var(--danger)" : actVariance > 0 ? "var(--success)" : "var(--text-muted)" }}>
                          {actVariance === 0 ? "-" : (actVariance > 0 ? "+" : "") + actVariance.toLocaleString()}
                        </td>
                      </tr>
                    </>
                  )
                })
              )}
            </tbody>
            {activityIds.length > 0 && (
              <tfoot>
                <tr style={{ background: "var(--primary)" }}>
                  <td style={{ ...tdStyle, textAlign: "left", color: "var(--primary-text)", fontWeight: 700, border: "none" }}>Grand Total</td>
                  <td style={{ border: "none" }}></td>
                  <td style={{ ...tdStyle, color: "var(--primary-text)", fontWeight: 700, border: "none" }}>{grandBudget.toLocaleString()}</td>
                  <td style={{ ...tdStyle, color: "var(--primary-text)", fontWeight: 700, border: "none" }}>{grandActual.toLocaleString()}</td>
                  <td style={{ ...tdStyle, color: "var(--primary-text)", fontWeight: 700, border: "none" }}>{(grandBudget - grandActual).toLocaleString()}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
    </div>
  )
}