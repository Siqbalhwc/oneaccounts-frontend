"use client"

import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"
import { useRouter } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { Download } from "lucide-react"
import { useRole } from "@/contexts/RoleContext"
import { usePlan } from "@/contexts/PlanContext"
import { generateTableReportPDF } from "@/lib/pdf/tableReportPDF"
import { fetchCompanyContact } from "@/lib/pdf/reportCommon"
import { useCompany } from "@/contexts/CompanyContext"

export default function AttendanceRegisterPage() {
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
  const [register, setRegister] = useState<any[]>([])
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
    setRegister([])

    // Fetch all attendance records for the company in this month
    const [y, m] = month.split("-").map(Number)
    const daysInMonth = new Date(y, m, 0).getDate()
    const startDate = month
    const endDate = `${y}-${String(m).padStart(2, "0")}-${daysInMonth}`

    const { data: records } = await supabase
      .from("attendance_records")
      .select("employee_id, date, raw_status, employees!inner(full_name, employee_code)")
      .eq("company_id", companyId)
      .gte("date", startDate)
      .lte("date", endDate)
      .order("date")

    if (!records || records.length === 0) {
      setError("No attendance records found for this month.")
      setLoading(false)
      return
    }

    // Group by employee
    const grouped: Record<number, { name: string; code: string; present: number; absent: number; leave: number; halfDay: number }> = {}
    for (const rec of records) {
      const emp = Array.isArray(rec.employees) ? rec.employees[0] : rec.employees
      const empId = rec.employee_id
      if (!grouped[empId]) {
        grouped[empId] = {
          name: emp?.full_name || "Unknown",
          code: emp?.employee_code || "N/A",
          present: 0,
          absent: 0,
          leave: 0,
          halfDay: 0,
        }
      }
      const status = rec.raw_status
      if (status === "present") grouped[empId].present++
      else if (status === "absent") grouped[empId].absent++
      else if (status === "leave") grouped[empId].leave++
      else if (status === "half_day") grouped[empId].halfDay++
    }

    setRegister(Object.values(grouped))
    setLoading(false)
  }

  useEffect(() => {
    if (month && companyId) fetchRegister()
  }, [month, companyId])

  const totalPresent = register.reduce((s, r) => s + r.present, 0)
  const totalAbsent = register.reduce((s, r) => s + r.absent, 0)
  const totalLeave = register.reduce((s, r) => s + r.leave, 0)
  const totalHalf = register.reduce((s, r) => s + r.halfDay, 0)

  const downloadPDF = async () => {
    if (register.length === 0) return
    const monthLabel = new Date(month + "T00:00:00").toLocaleDateString("en-PK", { month: "long", year: "numeric" })
    const contact = await fetchCompanyContact(supabase, ctxCompanyId)
    const rows: any[][] = register.map((r) => [r.code, r.name, String(r.present), String(r.absent), String(r.leave), String(r.halfDay)])
    rows.push(["TOTAL", "", String(totalPresent), String(totalAbsent), String(totalLeave), String(totalHalf)])
    const doc = await generateTableReportPDF({
      companyName: companyName || company?.name || "Company",
      companyTagline: companyTagline || "",
      logoUrl: logoUrl || null,
      ...contact,
      title: "Attendance Register",
      subtitleLines: [`Month: ${monthLabel}`],
      head: ["Code", "Employee", "Present", "Absent", "Leave", "Half Days"],
      body: rows,
      rightAlignCols: [2, 3, 4, 5],
      lastRowIsTotal: true,
    })
    doc.save(`Attendance_Register_${month}.pdf`)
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
        <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>📅 Attendance Register</h1>
      </div>

      <div className="card">
        <input type="month" className="input" value={month ? month.slice(0, 7) : ""} onChange={e => setMonth(e.target.value ? e.target.value + "-01" : "")} />
      </div>

      {error && <div style={{ color: "var(--danger)", fontSize: 13, marginBottom: 12 }}>{error}</div>}

      {register.length > 0 && (
        <div className="card">
          <table className="table">
            <thead>
              <tr>
                <th>Code</th>
                <th>Employee</th>
                <th>Present</th>
                <th>Absent</th>
                <th>Leave</th>
                <th>Half Days</th>
              </tr>
            </thead>
            <tbody>
              {register.map((r, idx) => (
                <tr key={idx}>
                  <td>{r.code}</td>
                  <td>{r.name}</td>
                  <td>{r.present}</td>
                  <td>{r.absent}</td>
                  <td>{r.leave}</td>
                  <td>{r.halfDay}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="totals">
            <div>Total Present: {totalPresent}</div>
            <div>Total Absent: {totalAbsent}</div>
            <div>Total Leave: {totalLeave}</div>
            <div>Total Half Days: {totalHalf}</div>
          </div>
          <button className="oa-btn oa-btn-outline" style={{ marginTop: 16 }} onClick={downloadPDF}><Download size={14} /> PDF</button>
        </div>
      )}
    </div>
  )
}
