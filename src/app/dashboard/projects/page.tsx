"use client"

import { useState, useEffect, useRef } from "react"
import Cur from "@/components/Cur"
import { createBrowserClient } from "@supabase/ssr"
import { useRouter } from "next/navigation"
import { ArrowLeft, ArrowUpDown, ArrowUp, ArrowDown, FileText, Settings2 } from "lucide-react"
import { useCompany } from "@/contexts/CompanyContext"
import { getCompanyContact } from "@/lib/pdf/reportCommon"
import { useTheme } from "@/contexts/ThemeContext"
import { generateProjectPDF } from "@/lib/pdf/projectPDF"

type SortField = "name" | "status" | "approved" | "budget" | "actual" | "balance" | "donor"
type SortDir = "asc" | "desc"

// Format amount without "PKR" prefix
function fmt(n: number) {
  return n.toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export default function ProjectsPage() {
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  const router = useRouter()
  const { companyId: ctxCompanyId, companyName, companyTagline, logoUrl } = useCompany()
  const { theme: themeMode } = useTheme()

  const [projects, setProjects] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [showInactive, setShowInactive] = useState(false)

  const [visibleColumns, setVisibleColumns] = useState({
    budget: true,
    actual: true,
    balance: true,
  })
  const [showColumnPicker, setShowColumnPicker] = useState(false)
  const columnPickerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (columnPickerRef.current && !columnPickerRef.current.contains(e.target as Node)) {
        setShowColumnPicker(false)
      }
    }
    document.addEventListener("mousedown", handler)
    return () => document.removeEventListener("mousedown", handler)
  }, [])

  const [sortField, setSortField] = useState<SortField>("name")
  const [sortDir, setSortDir] = useState<SortDir>("asc")

  useEffect(() => {
    fetchProjects()
  }, [showInactive])

  const fetchProjects = async () => {
    setLoading(true)
    try {
      const res = await fetch("/api/projects")
      const data = await res.json()
      if (!Array.isArray(data)) { setLoading(false); return }

      const { data: { user } } = await supabase.auth.getUser()
      const companyId = (user?.app_metadata as any)?.company_id
      if (!companyId) { setLoading(false); return }

      // 1. Get all expense + fixed asset account IDs
      const { data: expenseAccounts } = await supabase
        .from("accounts")
        .select("id")
        .eq("company_id", companyId)
        .eq("type", "Expense")

      const { data: assetAccounts } = await supabase
        .from("accounts")
        .select("id")
        .eq("company_id", companyId)
        .eq("type", "Asset")
        .gte("code", "1400")
        .lte("code", "1499")

      const relevantIds = [
        ...(expenseAccounts || []).map(a => a.id),
        ...(assetAccounts || []).map(a => a.id),
      ]

      if (relevantIds.length === 0) {
        // No expense/fixed asset accounts – set actuals to 0
        const enriched = data.map((p: any) => ({ ...p, actualSpent: 0 }))
        const filtered = showInactive ? enriched : enriched.filter((p: any) => !p.deleted_at)
        setProjects(filtered)
        setLoading(false)
        return
      }

      // 2. Fetch journal lines ONLY for those accounts
      const { data: actualRows, error } = await supabase
        .from("journal_lines")
        .select("project_id, debit, credit")
        .eq("company_id", companyId)
        .in("account_id", relevantIds)
        .not("project_id", "is", null)

      let actualsMap: Record<number, number> = {}
      if (!error && actualRows) {
        for (const row of actualRows) {
          const pid = row.project_id
          const net = (row.debit || 0) - (row.credit || 0)
          actualsMap[pid] = (actualsMap[pid] || 0) + net
        }
      }

      const enriched = data.map((p: any) => ({
        ...p,
        actualSpent: actualsMap[p.id] || 0,
      }))

      const { data: statusRows } = await supabase
        .from("project_budget_status")
        .select("project_id, status")
        .eq("company_id", companyId)
      const statusMap: Record<number, string> = {}
      if (statusRows) {
        for (const row of statusRows) statusMap[row.project_id] = row.status
      }
      const withStatus = enriched.map((p: any) => ({
        ...p,
        budgetStatus: statusMap[p.id] || "no_budget",
      }))

      const filtered = showInactive ? withStatus : withStatus.filter((p: any) => !p.deleted_at)
      setProjects(filtered)
    } catch (e) {
      console.error(e)
    }
    setLoading(false)
  }

  const handleGeneratePDF = async (project: any) => {
    const res = await fetch(`/api/projects/report?projectId=${project.id}`)
    const reportData = await res.json()

    const contact = await getCompanyContact(ctxCompanyId)
    const pdfData = {
      companyName: companyName || "OneAccounts",
      ...contact,
      companyTagline: companyTagline || "",
      logoUrl: logoUrl || null,
      projectName: project.name,
      donorName: project.donors?.name || "—",
      projectStatus: project.deleted_at ? "Inactive" : "Active",
      budgetStatus: project.budgetStatus,
      totalBudgeted: project.totalBudget || 0,
      startDate: project.start_date,
      endDate: project.end_date,
      columns: reportData.columns || [],
      rows: reportData.rows || [],
      columnTotals: reportData.columnTotals || {},
      grandTotal: reportData.grandTotal || 0,
    }

    const doc = await generateProjectPDF(pdfData)
    doc.save(`Project_${project.name.replace(/\s+/g, '_')}.pdf`)
  }



  const toggleColumn = (col: keyof typeof visibleColumns) => {
    setVisibleColumns(prev => ({ ...prev, [col]: !prev[col] }))
  }

  const handleSort = (field: SortField) => {
    if (sortField === field) setSortDir(prev => (prev === "asc" ? "desc" : "asc"))
    else {
      setSortField(field)
      setSortDir("asc")
    }
  }
  const getSortIcon = (field: SortField) => {
    if (sortField !== field) return <ArrowUpDown size={12} style={{ opacity: 0.7 }} />
    return sortDir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />
  }

  const sorted = [...projects].sort((a, b) => {
    let valA: any, valB: any
    switch (sortField) {
      case "budget": valA = a.totalBudget || 0; valB = b.totalBudget || 0; break
      case "actual": valA = a.actualSpent || 0; valB = b.actualSpent || 0; break
      case "balance": valA = (a.totalBudget || 0) - (a.actualSpent || 0); valB = (b.totalBudget || 0) - (b.actualSpent || 0); break
      case "approved": valA = (a.budgetStatus || "").toLowerCase(); valB = (b.budgetStatus || "").toLowerCase(); break
      case "status": valA = a.deleted_at ? "inactive" : "active"; valB = b.deleted_at ? "inactive" : "active"; break
      case "donor": valA = (a.donors?.name || "").toLowerCase(); valB = (b.donors?.name || "").toLowerCase(); break
      default: valA = (a[sortField] || "").toString().toLowerCase(); valB = (b[sortField] || "").toString().toLowerCase()
    }
    if (valA < valB) return sortDir === "asc" ? -1 : 1
    if (valA > valB) return sortDir === "asc" ? 1 : -1
    return 0
  })

  const isLightStyle = themeMode === "light" || themeMode === "oneaccounts" || themeMode === "ledger"
  const rowLight = isLightStyle ? "#FFFFFF" : "#1E293B"
  const rowDark  = isLightStyle ? "#F8F9FC" : "#111827"

  // ── Shared table styles (consistent with customer page) ──
  const thStyle: React.CSSProperties = {
    padding: "12px 16px",
    background: "var(--card-hover)",
    borderBottom: "1px solid var(--border)",
    fontSize: 12,
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    color: "var(--text-muted)",
    whiteSpace: "nowrap",
    userSelect: "none",
  }
  const tdStyle: React.CSSProperties = {
    padding: "12px 16px",
    borderBottom: "1px solid var(--border)",
    fontSize: 13,
    verticalAlign: "middle",
    whiteSpace: "nowrap",
  }

  const SortTh = ({ field, children, style }: { field: SortField; children: React.ReactNode; style?: React.CSSProperties }) => (
    <th style={{ ...thStyle, ...style }}>
      <button
        onClick={() => handleSort(field)}
        style={{
          background: "none", border: "none", cursor: "pointer",
          font: "inherit", fontSize: 12, fontWeight: 700,
          textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--text-muted)",
          display: "inline-flex", alignItems: "center", gap: 4, padding: 0,
          whiteSpace: "nowrap",
        }}
      >
        {children} {getSortIcon(field)}
      </button>
    </th>
  )

  // Column widths (fixed, in pixels)
  const colWidths = {
    name: 200,
    donor: 200,
    status: 100,
    approved: 150,
    period: 170,
    budget: 160,
    actual: 160,
    balance: 160,
    pdf: 80,
    action: 50, // small extra column to match original grid's trailing empty cell
  }

  return (
    <div style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .page-header { display: flex; align-items: center; gap: 12px; margin-bottom: 24px; flex-wrap: wrap; }
        .page-title { font-size: 24px; font-weight: 800; color: var(--text); }
        .page-subtitle { font-size: 13px; color: var(--text-muted); }
        .btn { padding: 8px 16px; border-radius: 8px; border: 1.5px solid var(--border); font-weight: 600; font-size: 13px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; font-family: inherit; }
        .btn-outline { background: transparent; color: var(--text-muted); border-color: var(--border); }
        .btn-outline:hover { background: var(--card-hover); }
        .filter-bar { display: flex; align-items: center; gap: 12px; margin-bottom: 16px; flex-wrap: wrap; }
        .table-wrap {
          background: var(--card);
          border: 1px solid var(--border);
          border-radius: 12px;
          overflow: hidden;
          box-shadow: var(--shadow-sm);
        }
        .table-scroll {
          overflow-x: auto;
          -webkit-overflow-scrolling: touch;
          scrollbar-width: thin;
          scrollbar-color: var(--border) transparent;
        }
        .table-scroll::-webkit-scrollbar { height: 6px; }
        .table-scroll::-webkit-scrollbar-thumb { background: var(--border); border-radius: 3px; }
        .proj-table { width: 100%; border-collapse: collapse; min-width: 950px; }
        .proj-table tbody tr:last-child td { border-bottom: none; }
        .proj-table tbody tr:hover td { background: var(--card-hover); }
        .status-col { display: flex; justify-content: center; align-items: center; }
        .status-badge {
          display: inline-flex; align-items: center; gap: 4px;
          padding: 4px 10px; border-radius: 20px;
          font-size: 11px; font-weight: 600;
        }
        .status-active { background: #DCFCE7; color: #166534; }
        .status-inactive { background: #FEF2F2; color: #B91C1C; }
        .budget-status-badge {
          display: inline-flex; align-items: center; gap: 4px;
          padding: 4px 10px; border-radius: 20px;
          font-size: 11px; font-weight: 600;
        }
        .budget-status-approved { background: #DCFCE7; color: #166534; }
        .budget-status-pending_approval { background: #FEF3C7; color: #92400E; }
        .budget-status-draft { background: #E2E8F0; color: #475569; }
        .budget-status-no_budget { background: #F1F5F9; color: #94A3B8; }

        .column-picker {
          position: absolute;
          top: 100%;
          right: 0;
          background: var(--card);
          border: 1px solid var(--border);
          border-radius: 10px;
          padding: 8px;
          z-index: 50;
          box-shadow: 0 4px 12px rgba(0,0,0,0.15);
          display: flex;
          flex-direction: column;
          gap: 6px;
          min-width: 160px;
        }
        .column-picker label {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 13px;
          color: var(--text);
          cursor: pointer;
        }
      `}</style>

      <div className="page-header">
        <button className="btn btn-outline" onClick={() => router.push("/dashboard")}>
          <ArrowLeft size={16} />
        </button>
        <div style={{ flex: 1 }}>
          <h1 className="page-title">📁 Sites/Projects</h1>
          <p className="page-subtitle">All projects with budget, actual spending, and balance</p>
        </div>
      </div>

      <div className="filter-bar">
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--text-muted)", cursor: "pointer" }}>
          <input type="checkbox" checked={showInactive} onChange={e => setShowInactive(e.target.checked)} />
          Show inactive projects
        </label>

        <div style={{ marginLeft: "auto", position: "relative" }} ref={columnPickerRef}>
          <button className="btn btn-outline" onClick={() => setShowColumnPicker(!showColumnPicker)}>
            <Settings2 size={14} /> Columns
          </button>
          {showColumnPicker && (
            <div className="column-picker">
              <label>
                <input type="checkbox" checked={visibleColumns.budget} onChange={() => toggleColumn("budget")} />
                Budget
              </label>
              <label>
                <input type="checkbox" checked={visibleColumns.actual} onChange={() => toggleColumn("actual")} />
                Actual
              </label>
              <label>
                <input type="checkbox" checked={visibleColumns.balance} onChange={() => toggleColumn("balance")} />
                Balance
              </label>
            </div>
          )}
        </div>
      </div>

      {loading ? (
        <div style={{ textAlign: "center", padding: 40, color: "var(--text-muted)" }}>Loading projects…</div>
      ) : sorted.length === 0 ? (
        <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, padding: 40, textAlign: "center", color: "var(--text-muted)" }}>
          No projects found.
        </div>
      ) : (
        <div className="table-wrap">
          {/* Amount in PKR label */}
          <div style={{ textAlign: "right", padding: "8px 16px 0 16px", fontSize: 11, fontStyle: "italic", color: "var(--text-muted)" }}>
            Amount in <Cur />
          </div>
          <div className="table-scroll">
            <table className="proj-table">
              <colgroup>
                <col style={{ width: colWidths.name }} />
                <col style={{ width: colWidths.donor }} />
                <col style={{ width: colWidths.status }} />
                <col style={{ width: colWidths.period }} />
                <col style={{ width: colWidths.approved }} />
                {visibleColumns.budget && <col style={{ width: colWidths.budget }} />}
                {visibleColumns.actual && <col style={{ width: colWidths.actual }} />}
                {visibleColumns.balance && <col style={{ width: colWidths.balance }} />}
                <col style={{ width: colWidths.pdf }} />
                <col style={{ width: colWidths.action }} />
              </colgroup>
              <thead>
                <tr>
                  <SortTh field="name">Project Name</SortTh>
                  <SortTh field="donor">Donor</SortTh>
                  <th style={{ ...thStyle, textAlign: "center" }}>Status</th>
                  <th style={{ ...thStyle, textAlign: "center" }}>Project Period</th>
                  <SortTh field="approved" style={{ textAlign: "center" }}>Budget Status</SortTh>
                  {visibleColumns.budget && (
                    <SortTh field="budget" style={{ textAlign: "right" }}>Budget</SortTh>
                  )}
                  {visibleColumns.actual && (
                    <SortTh field="actual" style={{ textAlign: "right" }}>Actual</SortTh>
                  )}
                  {visibleColumns.balance && (
                    <SortTh field="balance" style={{ textAlign: "right" }}>Balance</SortTh>
                  )}
                  <th style={{ ...thStyle, textAlign: "center" }}>PDF</th>
                  <th style={thStyle}></th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((p, i) => {
                  const balance = (p.totalBudget || 0) - (p.actualSpent || 0)
                  return (
                    <tr key={p.id} style={{ background: i % 2 === 0 ? rowLight : rowDark }}>
                      <td style={{ ...tdStyle, fontWeight: 600, color: "var(--text)" }}>{p.name}</td>
                      <td style={{ ...tdStyle, fontSize: 13, color: "var(--text)" }}>{p.donors?.name || "—"}</td>
                      <td style={{ ...tdStyle, textAlign: "center" }}>
                        <span className={`status-badge ${p.deleted_at ? "status-inactive" : "status-active"}`}>
                          {p.deleted_at ? "Inactive" : "Active"}
                        </span>
                      </td>
                      <td style={{ ...tdStyle, textAlign: "center", fontSize: 12, color: "var(--text-muted)" }}>
                        {p.start_date ? new Date(p.start_date).toLocaleDateString("en-PK") : "-"} - {p.end_date ? new Date(p.end_date).toLocaleDateString("en-PK") : "-"}
                      </td>
                      <td style={{ ...tdStyle, textAlign: "center" }}>
                        <span
                          onClick={() => router.push(`/dashboard/settings/budgets?project=${p.id}`)}
                          className={`budget-status-badge budget-status-${p.budgetStatus}`}
                          style={{ cursor: "pointer" }}
                        >
                          {p.budgetStatus === "approved" ? "Approved"
                            : p.budgetStatus === "pending_approval" ? "Pending Approval"
                            : p.budgetStatus === "draft" ? "Draft"
                            : "Not Submitted"}
                        </span>
                      </td>
                      {visibleColumns.budget && (
                        <td style={{ ...tdStyle, textAlign: "right", fontWeight: 500 }}>{fmt(p.totalBudget || 0)}</td>
                      )}
                      {visibleColumns.actual && (
                        <td style={{ ...tdStyle, textAlign: "right" }}>{fmt(p.actualSpent || 0)}</td>
                      )}
                      {visibleColumns.balance && (
                        <td style={{
                          ...tdStyle,
                          textAlign: "right",
                          fontWeight: 600,
                          color: balance < 0 ? "#EF4444" : "#10B981"
                        }}>{fmt(balance)}</td>
                      )}
                      <td style={{ ...tdStyle, textAlign: "center" }}>
                        <button className="btn btn-outline" style={{ padding: "4px 8px" }} onClick={() => handleGeneratePDF(p)}>
                          <FileText size={12} /> PDF
                        </button>
                      </td>
                      <td style={tdStyle}></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
