"use client"

import { useState, useEffect } from "react"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
import Cur from "@/components/Cur"
import BackButton from "@/components/BackButton"
import { useRouter } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { Download } from "lucide-react"
import { useRole } from "@/contexts/RoleContext"
import { usePlan } from "@/contexts/PlanContext"
import { generateTableReportPDF } from "@/lib/pdf/tableReportPDF"
import { fetchCompanyContact } from "@/lib/pdf/reportCommon"
import { useCompany } from "@/contexts/CompanyContext"
import { fmtMoney } from "@/lib/money"

export default function PayrollRegisterPage() {
  const { currency: baseCur } = useBaseCurrency()
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  const router = useRouter()
  const { role } = useRole()
  const { hasFeature, loading: planLoading } = usePlan()
  const canView = role === "admin" || role === "accountant"

  const [companyId, setCompanyId] = useState("")
  const { companyId: ctxCompanyId, companyName, companyTagline, logoUrl } = useCompany()
  const [month, setMonth] = useState("")
  const [runLines, setRunLines] = useState<any[]>([])
  const [company, setCompany] = useState<any>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) {
        setCompanyId(cid)
        supabase
          .from("companies")
          .select("name, logo_url")
          .eq("id", cid)
          .single()
          .then(({ data }) => setCompany(data || null))
      }
    })
  }, [])

  const fetchRegister = async () => {
    if (!month || !companyId) return
    setLoading(true)
    setError("")
    setRunLines([])

    // Find run for the month
    const { data: run } = await supabase
      .from("payroll_runs")
      .select("id, month")
      .eq("company_id", companyId)
      .eq("month", month)
      .neq("status", "reversed")
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle()

    if (!run) {
      setError("No payroll run found for this month.")
      setLoading(false)
      return
    }

    // Fetch all run lines for that run with employee details
    const { data: lines } = await supabase
      .from("payroll_run_lines")
      .select("*, employees!inner(full_name, employee_code)")
      .eq("payroll_run_id", run.id)
      .order("id")

    if (!lines || lines.length === 0) {
      setError("No employees found in this payroll run.")
    } else {
      setRunLines(lines)
    }

    setLoading(false)
  }

  useEffect(() => {
    if (month && companyId) fetchRegister()
  }, [month, companyId])

  const totals = runLines.reduce(
    (acc, line) => ({
      gross: acc.gross + (line.gross_amount || 0),
      deductions: acc.deductions + (line.total_deductions || 0),
      net: acc.net + (line.net_amount || 0),
    }),
    { gross: 0, deductions: 0, net: 0 }
  )

  const downloadPDF = async () => {
    if (runLines.length === 0) return
    const monthLabel = new Date(month + "T00:00:00").toLocaleDateString("en-PK", { month: "long", year: "numeric" })
    const contact = await fetchCompanyContact(supabase, ctxCompanyId)
    const rows = runLines.map((line) => [
      line.employees?.employee_code || "N/A",
      line.employees?.full_name || "Unknown",
      fmtMoney(line.gross_amount), fmtMoney(line.total_deductions), fmtMoney(line.net_amount),
    ])
    rows.push(["TOTAL", "", fmtMoney(totals.gross), fmtMoney(totals.deductions), fmtMoney(totals.net)])
    const doc = await generateTableReportPDF({
      companyName: companyName || company?.name || "Company",
      companyTagline: companyTagline || "",
      logoUrl: logoUrl || null,
      ...contact,
      title: "Payroll Register",
      subtitleLines: [`Month: ${monthLabel}`],
      head: ["Code", "Employee", `Gross (${baseCur})`, `Deductions (${baseCur})`, `Net (${baseCur})`],
      body: rows,
      rightAlignCols: [2, 3, 4],
      lastRowIsTotal: true,
    })
    doc.save(`Payroll_Register_${month}.pdf`)
  }

  if (planLoading) {
    return <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)" }}>Loading…</div>
  }

  if (!hasFeature("payroll")) {
    return (
      <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)", background: "var(--bg)", minHeight: "100vh" }}>
        <h2>Payroll feature is not enabled.</h2>
        <p>Enable it in the Feature Manager.</p>
      </div>
    )
  }

  if (!role) return <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)" }}>Loading…</div>
  if (!canView) return <div style={{ padding: 24, textAlign: "center", color: "var(--text)" }}><h2>Access Denied</h2></div>

  return (
    <div style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 20px; margin-bottom: 16px; box-shadow: var(--shadow-sm); }
        .input { width: 200px; height: 38px; border: 1.5px solid var(--border); border-radius: 8px; padding: 0 12px; font-size: 13px; background: var(--bg); color: var(--text); }
        .table { width: 100%; border-collapse: collapse; }
        .table th, .table td { padding: 10px 14px; border-bottom: 1px solid var(--border); text-align: left; font-size: 13px; }
        .table th { background: var(--card-hover); font-weight: 700; font-size: 11px; text-transform: uppercase; color: var(--text-muted); }
        .totals { margin-top: 16px; font-weight: 700; }
      `}</style>

      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
        <BackButton fallbackHref="/dashboard/payroll/reports" className="oa-btn" />
        <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>📋 Payroll Register</h1>
      </div>

      <div className="card">
        <input type="month" className="input" value={month ? month.slice(0, 7) : ""} onChange={e => setMonth(e.target.value ? e.target.value + "-01" : "")} />
      </div>

      {error && <div style={{ color: "var(--danger)", fontSize: 13, marginBottom: 12 }}>{error}</div>}

      {runLines.length > 0 && (
        <div className="card">
          <table className="table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Employee</th>
                <th>Gross</th>
                <th>Deductions</th>
                <th>Net</th>
              </tr>
            </thead>
            <tbody>
              {runLines.map((line) => (
                <tr key={line.id}>
                  <td>{line.employees?.employee_code}</td>
                  <td>{line.employees?.full_name}</td>
                  <td>{Number(line.gross_amount).toLocaleString()}</td>
                  <td>{Number(line.total_deductions).toLocaleString()}</td>
                  <td>{Number(line.net_amount).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="totals">
            <div>Total Gross: <Cur /> {totals.gross.toLocaleString()}</div>
            <div>Total Deductions: <Cur /> {totals.deductions.toLocaleString()}</div>
            <div>Total Net: <Cur /> {totals.net.toLocaleString()}</div>
          </div>
          <button className="oa-btn oa-btn-outline" style={{ marginTop: 16 }} onClick={downloadPDF}><Download size={14} /> PDF</button>
        </div>
      )}
    </div>
  )
}
