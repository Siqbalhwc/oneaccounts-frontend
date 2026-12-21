"use client"

import { useState, useEffect } from "react"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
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

export default function PayslipPage() {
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
  const [employees, setEmployees] = useState<any[]>([])
  const [selectedEmployee, setSelectedEmployee] = useState<number | null>(null)
  const [month, setMonth] = useState("")
  const [runData, setRunData] = useState<any>(null)
  const [payslip, setPayslip] = useState<any>(null)
  const [company, setCompany] = useState<any>(null)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) {
        setCompanyId(cid)
        // Fetch employees
        supabase
          .from("employees")
          .select("id, employee_code, full_name")
          .eq("company_id", cid)
          .eq("status", "active")
          .order("full_name")
          .then(({ data }) => setEmployees(data || []))
        // Fetch company details for header
        supabase
          .from("companies")
          .select("name, logo_url")
          .eq("id", cid)
          .single()
          .then(({ data }) => setCompany(data || null))
      }
    })
  }, [])

  const fetchPayslip = async () => {
    if (!selectedEmployee || !month) return
    setLoading(true)
    setError("")
    setPayslip(null)

    // Find run for that month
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

    // Find run line for that employee
    const { data: line } = await supabase
      .from("payroll_run_lines")
      .select("*, employees!inner(full_name, employee_code, department_id, designation_id)")
      .eq("payroll_run_id", run.id)
      .eq("employee_id", selectedEmployee)
      .maybeSingle()

    if (!line) {
      setError("No payslip found for this employee in the selected month.")
      setLoading(false)
      return
    }

    setRunData(run)
    setPayslip(line)
    setLoading(false)
  }

  useEffect(() => {
    if (selectedEmployee && month) fetchPayslip()
  }, [selectedEmployee, month])

  const downloadPDF = async () => {
    if (!payslip) return
    const emp = payslip.employees
    const components = payslip.salary_structure_snapshot?.components || []
    const contact = await fetchCompanyContact(supabase, ctxCompanyId)
    const doc = await generateTableReportPDF({
      companyName: companyName || company?.name || "Company",
      companyTagline: companyTagline || "",
      logoUrl: logoUrl || null,
      ...contact,
      orientation: "portrait",
      title: "Payslip",
      subtitleLines: [
        `Employee: ${emp?.full_name} (${emp?.employee_code})`,
        `Month: ${new Date(runData.month + "T00:00:00").toLocaleDateString("en-PK", { month: "long", year: "numeric" })}`,
      ],
      head: ["Component", "Type", `Amount (${baseCur})`],
      body: components.map((c: any) => [c.name, c.type, fmtMoney(c.amount)]),
      rightAlignCols: [2],
      summary: [
        { label: "Gross Pay", value: fmtMoney(payslip.gross_amount) },
        { label: "Total Deductions", value: fmtMoney(payslip.total_deductions) },
        { label: "Net Pay", value: fmtMoney(payslip.net_amount), strong: true },
      ],
    })
    doc.save(`Payslip_${emp?.employee_code}_${month}.pdf`)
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
        .select, .input { width: 100%; height: 38px; border: 1.5px solid var(--border); border-radius: 8px; padding: 0 12px; font-size: 13px; background: var(--bg); color: var(--text); }
        .payslip { max-width: 400px; }
        .line { display: flex; justify-content: space-between; padding: 4px 0; border-bottom: 1px solid var(--border); }
        .total { font-weight: 700; border-top: 2px solid var(--text); margin-top: 8px; padding-top: 8px; }
      `}</style>

      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
        <BackButton fallbackHref="/dashboard/payroll/reports" className="oa-btn" />
        <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>🧾 Payslip</h1>
      </div>

      <div className="card" style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        <select className="select" style={{ width: 200 }} value={selectedEmployee ?? ""} onChange={e => setSelectedEmployee(e.target.value ? Number(e.target.value) : null)}>
          <option value="">Select employee…</option>
          {employees.map(emp => (
            <option key={emp.id} value={emp.id}>{emp.employee_code} — {emp.full_name}</option>
          ))}
        </select>
        <input type="month" className="input" style={{ width: 200 }} value={month ? month.slice(0, 7) : ""} onChange={e => setMonth(e.target.value ? e.target.value + "-01" : "")} />
      </div>

      {error && <div style={{ color: "var(--danger)", fontSize: 13, marginBottom: 12 }}>{error}</div>}

      {payslip && (
        <div className="card payslip">
          <div style={{ textAlign: "center", marginBottom: 12 }}>
            <h2>{company?.name || "Company"}</h2>
            <h3>Payslip</h3>
            <div>Employee: {payslip.employees?.full_name} ({payslip.employees?.employee_code})</div>
            <div>Month: {new Date(runData.month + "T00:00:00").toLocaleDateString("en-PK", { month: "long", year: "numeric" })}</div>
          </div>
          <div>
            {payslip.salary_structure_snapshot?.components?.map((c: any, i: number) => (
              <div key={i} className="line">
                <span>{c.name}</span>
                <span style={{ fontWeight: 600, color: c.type === "earning" ? "var(--success)" : "var(--danger)" }}>
                  {c.type === "earning" ? "+" : "-"} {c.amount.toLocaleString()}
                </span>
              </div>
            ))}
          </div>
          <div className="total line"><span>Gross Pay</span><span>{payslip.gross_amount.toLocaleString()}</span></div>
          <div className="line"><span>Deductions</span><span style={{ color: "var(--danger)" }}>{payslip.total_deductions.toLocaleString()}</span></div>
          <div className="total line" style={{ fontSize: 16 }}><span>Net Pay</span><span style={{ color: "var(--success)" }}>{payslip.net_amount.toLocaleString()}</span></div>
          <button className="oa-btn oa-btn-outline" style={{ marginTop: 16, width: "100%", justifyContent: "center" }} onClick={downloadPDF}><Download size={14} /> PDF</button>
        </div>
      )}
    </div>
  )
}
