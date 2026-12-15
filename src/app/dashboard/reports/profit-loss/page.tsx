"use client"

import { useState, useEffect, useRef } from "react"
import { usePersistedState } from "@/hooks/useReportFilters"
import BackButton from "@/components/BackButton"
import { createBrowserClient } from "@supabase/ssr"
import { Download, Printer, Calendar, TrendingUp, TrendingDown } from "lucide-react"
import { useRouter } from "next/navigation"
import { downloadExcel, outlineSheet, type OutlineLine } from "@/lib/excelExport"
import { useFold, FoldButton, FoldAllButtons } from "@/components/Fold"
import { generateProfitLossPDF } from "@/lib/pdf/profitLossPDF"
import { useCompany } from "@/contexts/CompanyContext"
import { getCompanyContact } from "@/lib/pdf/reportCommon"
import { useTheme } from "@/contexts/ThemeContext"
import CurrencyTag from "@/components/CurrencyTag"
import { usePlan } from "@/contexts/PlanContext"
import { applyTagNames, getLabelSet, simplePlural, type BusinessType } from "@/lib/labels"

function getCategory(account: any): string {
  if (account.category) return account.category
  const num = parseFloat(account.code)
  if (isNaN(num)) return "Other"
  if (num >= 5000 && num <= 5099) return "Direct Expenses"
  if (num >= 5100 && num <= 5199) return "Operating Expenses"
  return "Other"
}

function fmt(n: number) { return Math.abs(n).toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }
function fmtOrDash(n: number) { return n === 0 ? "–" : fmt(n) }

export default function ProfitLossPage() {
  const router = useRouter()
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  const [accounts, setAccounts] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const hasLoadedOnce = useRef(false)

  const now = new Date()
  const [startDate, setStartDate] = usePersistedState("startDate", `${now.getFullYear()}-01-01`)
  const [endDate, setEndDate] = usePersistedState("endDate", now.toISOString().split("T")[0])

  const [projectsRaw, setProjects] = useState<any[]>([])
  // Optional tags (Trading / Service companies with the "analytic_tags" feature)
  const { hasFeature } = usePlan()
  const [tagBusinessType, setTagBusinessType] = useState("")
  const [tagNames, setTagNames] = useState<{ location: string; activity: string }>({ location: "", activity: "" })
  const [tagLocations, setTagLocations] = useState<any[]>([])
  const [tagActivities, setTagActivities] = useState<any[]>([])
  const [selectedLocationId, setSelectedLocationId] = useState("")
  const [selectedActivityId, setSelectedActivityId] = useState("")
  const [compareBy, setCompareBy] = useState<"location" | "activity">("location")
  const tagMode = hasFeature("analytic_tags") && tagBusinessType !== "" && tagBusinessType !== "ngo" && tagBusinessType !== "construction"
  const tagLabels = applyTagNames(getLabelSet(tagBusinessType as BusinessType), tagNames.location, tagNames.activity)
  // In tag mode the comparison columns are the Locations (or Activities) instead of Projects
  const projects = tagMode ? (compareBy === "activity" ? tagActivities : tagLocations) : projectsRaw
  const [selectedProjectId, setSelectedProjectId] = usePersistedState<string>("selectedProjectId", "")
  const [compareMode, setCompareMode] = useState(false)
  const fold = useFold() // FOLD-EXPORT

  const [compareRows, setCompareRows] = useState<any[]>([])
  const [compareLoading, setCompareLoading] = useState(false)

  const { companyId: ctxCompanyId, companyName, companyTagline, logoUrl } = useCompany()
  const { theme: themeMode } = useTheme()
  const isDarkTheme = themeMode === "dark"
  const isOneAccounts = themeMode === "oneaccounts"
  const isLightStyle = themeMode === "light" || isOneAccounts || themeMode === "ledger"
  const headerBg = isOneAccounts ? "#07085B" : (isDarkTheme ? "#000000" : "#07085B")
  const rowLight = isLightStyle ? "#FFFFFF" : "#1E293B"
  const rowDark  = isLightStyle ? "#F8F9FC" : "#111827"
  const textMuted = isLightStyle ? "#64748B" : "#94A3B8"
  const reportTextColor = isOneAccounts ? "#1E293B" : "var(--text)"
  const reportMutedColor = isOneAccounts ? "#64748B" : "var(--text-muted)"

  // ── Fetch accounts (overall or filtered by project) ──
  const fetchAccounts = async () => {
    setLoading(true)
    try {
      let url = `/api/profit-loss?startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}`
      if (selectedProjectId) url += `&projectId=${encodeURIComponent(selectedProjectId)}`
      if (tagMode && !compareMode) {
        if (selectedLocationId) url += `&locationId=${encodeURIComponent(selectedLocationId)}`
        if (selectedActivityId) url += `&activityId=${encodeURIComponent(selectedActivityId)}`
      }

      const res = await fetch(url)
      if (!res.ok) throw new Error(await res.text())
      const json = await res.json()
      const mapped = (json || []).map((row: any) => ({
        id: row.account_id,
        code: row.code,
        name: row.name,
        type: row.type,
        category: row.category || getCategory({ code: row.code }),
        balance: Number(row.net),
      }))
      setAccounts(mapped)
    } catch (e) {
      console.error(e)
    } finally {
      setLoading(false)
      hasLoadedOnce.current = true
    }
  }

  // ── Fetch projects (MUST include company_id for isolation) ──
  const fetchProjects = async () => {
    const { data: { user } } = await supabase.auth.getUser()
    const cid = (user?.app_metadata as any)?.company_id
    if (!cid) return
    const { data } = await supabase
      .from("projects")
      .select("id, name")
      .eq("company_id", cid)          // ✅ critical fix
      .is("deleted_at", null)
      .order("name")
    if (data) setProjects(data)
  }

  useEffect(() => {
    fetchAccounts()
    fetchProjects()
  }, [startDate, endDate, selectedProjectId, selectedLocationId, selectedActivityId, tagMode && compareMode, tagMode])

  // Names + lists for the optional Location / Activity filters
  useEffect(() => {
    if (!ctxCompanyId) return
    supabase.from("companies").select("business_type, location_label, activity_label").eq("id", ctxCompanyId).single()
      .then(({ data }) => {
        if (!data) return
        setTagBusinessType((data as any).business_type || "")
        setTagNames({ location: (data as any).location_label || "", activity: (data as any).activity_label || "" })
      })
    supabase.from("locations").select("id, name").eq("company_id", ctxCompanyId).is("deleted_at", null).order("name")
      .then(r => r.data && setTagLocations(r.data))
    supabase.from("activities").select("id, name").eq("company_id", ctxCompanyId).is("deleted_at", null).order("name")
      .then(r => r.data && setTagActivities(r.data))
  }, [ctxCompanyId])

  const tagFilterLabel = tagMode && !compareMode
    ? [
        selectedLocationId ? `${tagLabels.location}: ${tagLocations.find(l => String(l.id) === selectedLocationId)?.name || ""}` : "",
        selectedActivityId ? `${tagLabels.activity}: ${tagActivities.find(a => String(a.id) === selectedActivityId)?.name || ""}` : "",
      ].filter(Boolean).join("   |   ")
    : ""

  const revenueAccounts = accounts.filter(a => a.type === "Revenue")
  const expenseAccounts = accounts.filter(a => a.type === "Expense")
  const directExpenses = expenseAccounts.filter(a => getCategory(a) === "Direct Expenses")
  const operatingExpenses = expenseAccounts.filter(a => getCategory(a) === "Operating Expenses")
  const otherExpenses = expenseAccounts.filter(a => !["Direct Expenses", "Operating Expenses"].includes(getCategory(a)))

  const totalRevenue = revenueAccounts.reduce((s, a) => s + Math.abs(a.balance || 0), 0)
  const totalDirect = directExpenses.reduce((s, a) => s + Math.abs(a.balance || 0), 0)
  const totalOpEx = operatingExpenses.reduce((s, a) => s + Math.abs(a.balance || 0), 0)
  const totalOther = otherExpenses.reduce((s, a) => s + Math.abs(a.balance || 0), 0)
  const totalExpenses = totalDirect + totalOpEx + totalOther
  const grossProfit = totalRevenue - totalDirect
  const netProfit = grossProfit - totalOpEx - totalOther
  const margin = totalRevenue !== 0 ? ((netProfit / totalRevenue) * 100).toFixed(1) : "0.0"

  // ── Project comparison (load only when projects are ready) ──
  useEffect(() => {
    if (!compareMode || accounts.length === 0 || projects.length === 0) {
      setCompareRows([])
      setCompareLoading(false)
      return
    }
    setCompareLoading(true)

    const fetchCompare = async () => {
      const revenueIds = accounts.filter(a => a.type === "Revenue").map(a => a.id)
      const expenseIds = accounts.filter(a => a.type === "Expense").map(a => a.id)
      const allRelIds = [...revenueIds, ...expenseIds]

      if (tagMode) {
        const dimParam = compareBy === "activity" ? "activityId" : "locationId"
        const perTag = await Promise.all(projects.map(async (p: any) => {
          try {
            const res = await fetch(`/api/profit-loss?startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}&${dimParam}=${p.id}`)
            return res.ok ? await res.json() : []
          } catch { return [] }
        }))
        const byAccount: Record<number, Record<string, number>> = {}
        perTag.forEach((rowsForTag: any[], i: number) => {
          const tagId = String(projects[i].id)
          ;(rowsForTag || []).forEach((r: any) => {
            if (!byAccount[r.account_id]) byAccount[r.account_id] = {}
            byAccount[r.account_id][tagId] = Number(r.net) || 0
          })
        })
        const tagRows = accounts
          .filter(a => a.type === "Revenue" || a.type === "Expense")
          .map(a => {
            const displayTotal = Math.abs(a.balance || 0)
            const tagAmounts: Record<string, number> = {}
            let allocatedTotal = 0
            projects.forEach((p: any) => {
              const displayAmt = Math.abs(byAccount[a.id]?.[String(p.id)] || 0)
              tagAmounts[p.id] = displayAmt
              allocatedTotal += displayAmt
            })
            return {
              id: a.id,
              code: a.code,
              name: a.name,
              type: a.type,
              category: getCategory(a),
              total: displayTotal,
              projectAmounts: tagAmounts,
              unallocated: Math.max(0, displayTotal - allocatedTotal),
            }
          })
        setCompareRows(tagRows)
        setCompareLoading(false)
        return
      }

      const { data: lines, error } = await supabase.rpc("get_pl_compare_by_project", { p_start: startDate, p_end: endDate })

      if (error) { setCompareRows([]); setCompareLoading(false); return }

      const accountTotals: Record<number, number> = {}
      const accountProject: Record<number, Record<string, number>> = {}

      if (lines) {
        ;(lines as any[]).forEach((l: any) => {
          const net = Number(l.net) || 0
          accountTotals[l.account_id] = (accountTotals[l.account_id] || 0) + net
          if (!accountProject[l.account_id]) accountProject[l.account_id] = {}
          const pid = l.project_id || "unallocated"
          accountProject[l.account_id][pid] = (accountProject[l.account_id][pid] || 0) + net
        })
      }

      const rows = accounts
        .filter(a => a.type === "Revenue" || a.type === "Expense")
        .map(a => {
          const signedTotal = accountTotals[a.id] || 0
          const displayTotal = Math.abs(signedTotal)
          const projAmounts: Record<string, number> = {}
          let allocatedTotal = 0
          projects.forEach(p => {
            const amt = accountProject[a.id]?.[p.id] || 0
            const displayAmt = Math.abs(amt)
            projAmounts[p.id] = displayAmt
            allocatedTotal += displayAmt
          })
          const unallocated = Math.max(0, displayTotal - allocatedTotal)
          return {
            id: a.id,
            code: a.code,
            name: a.name,
            type: a.type,
            category: getCategory(a),
            total: displayTotal,
            projectAmounts: projAmounts,
            unallocated,
          }
        })

      setCompareRows(rows)
      setCompareLoading(false)
    }

    fetchCompare()
  }, [compareMode, accounts, projects, startDate, endDate, tagMode, compareBy])

  const navigateToTrialBalance = (type: string, category?: string) => {
    if (tagMode && (selectedLocationId || selectedActivityId)) return
    const params = new URLSearchParams()
    params.set("type", type)
    if (category) params.set("category", category)
    if (selectedProjectId) params.set("project", selectedProjectId)
    if (startDate) params.set("startDate", startDate)
    if (endDate) params.set("endDate", endDate)
    router.push(`/dashboard/reports/trial-balance?${params.toString()}`)
  }

  const openTrialForAccount = (account: any) => {
    if (tagMode && (selectedLocationId || selectedActivityId)) return
    // No project filter: go straight to the account's ledger (the ledger has no project filter)
    if (!selectedProjectId && account?.id) {
      const lp = new URLSearchParams()
      lp.set("accountId", String(account.id))
      if (startDate) lp.set("startDate", startDate)
      if (endDate) lp.set("endDate", endDate)
      router.push(`/dashboard/reports/ledger?${lp.toString()}`)
      return
    }
    if (account.type === "Revenue") navigateToTrialBalance("Revenue")
    else navigateToTrialBalance("Expense", getCategory(account))
  }

  // FOLD-EXPORT: sections folded on screen come out folded in Excel (press + there to open them)
  const handleExportExcel = () => {
    const lines: OutlineLine[] = []
    const amt = (n: number) => Math.round((n || 0) * 100) / 100
    let heads = ["Account", "Amount (PKR)"]

    if (!compareMode) {
      const addSection = (key: string, heading: string, totalLabel: string, list: any[], total: number) => {
        lines.push({ c: [heading] })
        list.forEach(a => lines.push({ c: [`    ${a.code} – ${a.name}`, amt(Math.abs(a.balance || 0))], level: 1, hidden: !fold.isOpen(key) }))
        lines.push({ c: [totalLabel, amt(total)] })
      }
      addSection("revenue", "Income / Revenue", "Total Revenue", revenueAccounts, totalRevenue)
      if (directExpenses.length > 0) addSection("direct", "Cost of Goods Sold / Direct Expenses", "Total Direct Expenses", directExpenses, totalDirect)
      lines.push({ c: ["Gross Profit", amt(grossProfit)] })
      if (operatingExpenses.length > 0) addSection("operating", "Operating Expenses", "Total Operating Expenses", operatingExpenses, totalOpEx)
      if (otherExpenses.length > 0) addSection("other", "Other Expenses", "Total Other Expenses", otherExpenses, totalOther)
      lines.push({ c: ["Net Profit / Loss", amt(netProfit)] })
    } else {
      heads = ["Account", ...projects.map(p => p.name), "Unallocated", "Total"]
      const sumRow = (label: string, filter: (r: any) => boolean) => ({
        c: [label, ...projects.map(p => amt(projSubtotal(filter, p.id))), amt(projUnallocatedSubtotal(filter)), amt(projTotal(filter))],
      })
      const addSection = (key: string, heading: string, totalLabel: string, filter: (r: any) => boolean) => {
        lines.push({ c: [heading] })
        compareRows.filter(filter).forEach(row => lines.push({
          c: [`    ${row.code} – ${row.name}`, ...projects.map(p => amt(row.projectAmounts[p.id] || 0)), amt(row.unallocated), amt(row.total)],
          level: 1, hidden: !fold.isOpen(key),
        }))
        lines.push(sumRow(totalLabel, filter))
      }
      const profitRow = (label: string, costs: (r: any) => boolean, total: number) => {
        const isRev = (r: any) => r.type === "Revenue"
        return { c: [label,
          ...projects.map(p => amt(projSubtotal(isRev, p.id) - projSubtotal(costs, p.id))),
          amt(projUnallocatedSubtotal(isRev) - projUnallocatedSubtotal(costs)), amt(total)] }
      }
      addSection("revenue", "Income / Revenue", "Total Revenue", r => r.type === "Revenue")
      if (directExpenses.length > 0) addSection("direct", "Cost of Goods Sold / Direct Expenses", "Total Direct Expenses", r => r.category === "Direct Expenses")
      lines.push(profitRow("Gross Profit", r => r.category === "Direct Expenses", grossProfit))
      if (operatingExpenses.length > 0) addSection("operating", "Operating Expenses", "Total Operating Expenses", r => r.category === "Operating Expenses")
      if (otherExpenses.length > 0) addSection("other", "Other Expenses", "Total Other Expenses", r => r.category === "Other" && r.type === "Expense")
      lines.push(profitRow("Net Profit / Loss", r => r.type === "Expense", netProfit))
    }

    downloadExcel({
      fileBase: `Profit_Loss_${compareMode ? "Compare_" : ""}${startDate}_to_${endDate}`,
      title: `${companyName || "OneAccounts"} - Profit & Loss Statement`,
      subtitle: `From ${startDate} to ${endDate}` + (tagFilterLabel ? "   |   " + tagFilterLabel : ""),
      sheets: [outlineSheet({ name: "Profit & Loss", heads, lines })],
    })
  }

  const handleExportPDF = async () => {
    if (compareMode) {
      const contact = await getCompanyContact(ctxCompanyId)
      const pdfData = {
        companyName: companyName || "OneAccounts",
        ...contact,
        companyTagline: companyTagline || "",
        logoUrl: logoUrl || null,
        startDate,
        endDate,
        mode: "compare" as const,
        filterLabel: tagMode ? `By ${compareBy === "activity" ? tagLabels.activity : tagLabels.location}` : "",
        projects,
        compareRows,
        compareGrossProfit: grossProfit,
        compareNetProfit: netProfit,
      }
      const doc = await generateProfitLossPDF(pdfData)
      doc.save(`Profit_Loss_Compare_${startDate}_to_${endDate}.pdf`)
    } else {
      const contact = await getCompanyContact(ctxCompanyId)
      const pdfData = {
        companyName: companyName || "OneAccounts",
        ...contact,
        companyTagline: companyTagline || "",
        logoUrl: logoUrl || null,
        startDate,
        endDate,
        mode: "overall" as const,
        filterLabel: tagFilterLabel,
        revenueAccounts: revenueAccounts.map(a => ({ code: a.code, name: a.name, amount: Math.abs(a.balance || 0) })),
        directExpenses: directExpenses.map(a => ({ code: a.code, name: a.name, amount: Math.abs(a.balance || 0) })),
        operatingExpenses: operatingExpenses.map(a => ({ code: a.code, name: a.name, amount: Math.abs(a.balance || 0) })),
        otherExpenses: otherExpenses.map(a => ({ code: a.code, name: a.name, amount: Math.abs(a.balance || 0) })),
        grossProfit,
        netProfit,
        totalRevenue,
        totalDirect,
        totalOpEx,
        totalOther,
      }
      const doc = await generateProfitLossPDF(pdfData)
      doc.save(`Profit_Loss_${startDate}_to_${endDate}.pdf`)
    }
  }

  if (loading && !hasLoadedOnce.current) return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100vh", background: "var(--bg)", color: "var(--text-muted)", fontFamily: "'Inter', sans-serif", gap: 12 }}>
      <div style={{ width: 20, height: 20, border: "2px solid var(--primary)", borderTopColor: "transparent", borderRadius: "50%", animation: "spin 0.7s linear infinite" }} />
      Loading financial data…
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  )

  const projSubtotal = (filter: (r: any) => boolean, pid: string) =>
    compareRows.filter(filter).reduce((s, r) => s + (r.projectAmounts[pid] || 0), 0)
  const projUnallocatedSubtotal = (filter: (r: any) => boolean) =>
    compareRows.filter(filter).reduce((s, r) => s + r.unallocated, 0)
  const projTotal = (filter: (r: any) => boolean) =>
    compareRows.filter(filter).reduce((s, r) => s + r.total, 0)

  return (
    <div style={{ background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        * { box-sizing: border-box; }
        .report-header {
          background: var(--card); border-bottom: 1px solid var(--border);
          padding: 20px 32px; display: flex; align-items: center;
          justify-content: space-between; flex-wrap: wrap; gap: 16px;
        }
        .report-header-left { display: flex; align-items: center; gap: 14px; }
        .report-logo { width: 34px; height: 34px; border-radius: 9px; object-fit: contain; }
        .report-company-name { font-size: 16px; font-weight: 700; }
        .report-company-tagline { font-size: 11px; }
        .report-header-right { text-align: right; }
        .report-title { font-size: 24px; font-weight: 800; }
        .report-period { font-size: 12px; }

        .kpi-row { display: flex; gap: 16px; padding: 24px 32px; flex-wrap: wrap; }
        .kpi-card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 18px 24px; flex: 1; min-width: 180px; box-shadow: var(--shadow-sm); }
        .kpi-label { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: var(--text-muted); margin-bottom: 6px; }
        .kpi-value { font-size: 26px; font-weight: 800; }

        .filter-bar { display: flex; align-items: center; gap: 12px; padding: 0 32px 20px; flex-wrap: wrap; }
        .date-input, .project-select { height: 34px; border: 1.5px solid var(--border); border-radius: 8px; padding: 0 10px; font-size: 12px; background: var(--card); color: var(--text); outline: none; font-family: inherit; width: 140px; }
        .date-input:focus, .project-select:focus { border-color: var(--primary); }

        .section { margin: 0 32px 16px; }
        .section-head { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; padding: 8px 0; cursor: pointer; }
        .section-head:hover .section-title-text { color: var(--primary); }
        .section-title-text { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: var(--text-muted); transition: color 0.15s; }
        .account-row { display: flex; justify-content: space-between; align-items: center; padding: 10px 12px; border-bottom: 1px solid var(--border); cursor: pointer; transition: background 0.1s; }
        .account-row:hover { background: var(--card-hover); }
        .subtotal-row { display: flex; justify-content: space-between; align-items: center; padding: 12px 12px; font-weight: 700; font-size: 14px; border-top: 2px solid var(--border); }
        .net-row { background: var(--card-hover); border: 1px solid var(--primary); border-radius: 10px; padding: 16px 20px; display: flex; justify-content: space-between; align-items: center; margin: 0 32px 24px; }

        /* compare table */
        .compare-wrap { padding: 0 32px 32px; overflow-x: auto; }
        .compare-table { width: 100%; border-collapse: collapse; }
        .compare-table th { background: ${headerBg}; color: white; padding: 10px 12px; font-size: 11px; font-weight: 700; text-transform: uppercase; text-align: right; white-space: nowrap; }
        .compare-table th.col-account { text-align: left; padding-right: 4px; }
        .compare-table th.col-account + th { padding-left: 4px; }
        .compare-table td { padding: 8px 12px; border-bottom: 1px solid var(--border); font-size: 13px; text-align: right; white-space: nowrap; }
        .compare-table td.td-account { text-align: left; font-weight: 500; white-space: nowrap; padding-right: 4px; }
        .compare-table td.td-account + td { padding-left: 4px; }

        .compare-table tr.section-head td { font-weight: 700; font-size: 11px; text-transform: uppercase; padding-top: 18px; padding-bottom: 6px; border-bottom: 1px solid var(--border); white-space: nowrap; }
        .compare-table tr.subtotal td { font-weight: 700; font-size: 13px; border-top: 1px solid var(--border); border-bottom: 1px solid var(--border); }
        .compare-table tr.bold td { font-weight: 700; font-size: 13px; border-top: 2px solid var(--border-strong); border-bottom: 2px solid var(--border-strong); }

        @media (max-width: 900px) {
          .kpi-row { flex-direction: column; }
          .report-header, .kpi-row, .filter-bar, .section, .net-row, .compare-wrap { padding-left: 16px; padding-right: 16px; }
        }
      `}</style>

      {/* Report Header */}
      <div className="report-header">
        <div className="report-header-left">
          <BackButton fallbackHref="/dashboard/reports" />
          {logoUrl ? (
            <img src={logoUrl} alt={companyName} className="report-logo" width={34} height={34} />
          ) : (
            <div style={{ width: 34, height: 34, borderRadius: 9, background: "var(--primary)", display: "flex", alignItems: "center", justifyContent: "center", color: "white", fontWeight: 700 }}>
              {(companyName || "O")[0]}
            </div>
          )}
          <div>
            <div className="report-company-name" style={{ color: reportTextColor }}>{companyName || "OneAccounts"}</div>
            <div className="report-company-tagline" style={{ color: reportMutedColor }}>{companyTagline || ""}</div>
          </div>
        </div>
        <div className="report-header-right">
          <div className="report-title" style={{ color: reportTextColor }}>Profit &amp; Loss</div>
          <div className="report-period" style={{ color: reportMutedColor }}>From {startDate} to {endDate} · Amounts in PKR{loading && hasLoadedOnce.current && <span style={{ marginLeft: 8, fontStyle: "italic" }}>Updating...</span>}</div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="kpi-row">
        <div className="kpi-card">
          <div className="kpi-label">Total Income</div>
          <div className="kpi-value" style={{ color: "var(--success)" }}><CurrencyTag size={12} />{fmt(totalRevenue)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Total Expenses</div>
          <div className="kpi-value" style={{ color: "var(--danger)" }}><CurrencyTag size={12} />{fmt(totalExpenses)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Net Profit / Loss</div>
          <div className="kpi-value" style={{ color: netProfit >= 0 ? "var(--success)" : "var(--danger)" }}>
            {netProfit < 0 ? "-" : ""}<CurrencyTag size={12} />{fmt(netProfit)}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="filter-bar">
        <Calendar size={13} color="var(--text-muted)" />
        <input type="date" className="date-input" value={startDate} onChange={e => setStartDate(e.target.value)} />
        <span style={{ color: "var(--text-muted)", fontSize: 12 }}>to</span>
        <input type="date" className="date-input" value={endDate} onChange={e => setEndDate(e.target.value)} />
        {!tagMode && (
          <select className="project-select" style={{ width: 180 }} value={selectedProjectId} onChange={e => setSelectedProjectId(e.target.value)}>
            <option value="">All Projects</option>
            {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        {tagMode && !compareMode && (
          <>
            <select className="project-select" style={{ width: 170 }} value={selectedLocationId} onChange={e => setSelectedLocationId(e.target.value)}>
              <option value="">All {simplePlural(tagLabels.location)}</option>
              {tagLocations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <select className="project-select" style={{ width: 170 }} value={selectedActivityId} onChange={e => setSelectedActivityId(e.target.value)}>
              <option value="">All {simplePlural(tagLabels.activity)}</option>
              {tagActivities.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </>
        )}
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--text-muted)", cursor: "pointer" }}>
          <input type="checkbox" checked={compareMode} onChange={e => setCompareMode(e.target.checked)} />
          {tagMode ? "Compare by" : "Compare Projects"}
        </label>
        {tagMode && compareMode && (
          <select className="project-select" style={{ width: 150 }} value={compareBy} onChange={e => setCompareBy(e.target.value as "location" | "activity")}>
            <option value="location">{tagLabels.location}</option>
            <option value="activity">{tagLabels.activity}</option>
          </select>
        )}
        <div style={{ marginLeft: "auto" }}>
          <FoldAllButtons onUnfold={fold.unfoldAll} onFold={() => fold.foldAll(["revenue", "direct", "operating", "other"])} />
        </div>
        <div className="oa-export-group">
          <button className="oa-btn oa-btn-outline" onClick={handleExportPDF}><Download size={14} /> PDF</button>
          <button className="oa-btn oa-btn-outline" onClick={handleExportExcel}><Download size={14} /> Excel</button>
        </div>
      </div>
      {tagFilterLabel && (
        <div style={{ fontSize: 11, color: "var(--text-muted)", margin: "6px 0 10px" }}>
          Showing only: {tagFilterLabel}. Click-through to the ledger is switched off while a filter is on.
        </div>
      )}

      {/* Report Body */}
      {!compareMode ? (
        <>
          <div className="section">
            <div className="section-head" onClick={() => navigateToTrialBalance("Revenue")}>
              <FoldButton open={fold.isOpen("revenue")} onToggle={() => fold.toggle("revenue")} label="Income / Revenue" />
              <div style={{ width: 4, height: 16, borderRadius: 2, background: "var(--success-solid)" }} />
              <span className="section-title-text">Income / Revenue</span>
            </div>
            {fold.isOpen("revenue") && revenueAccounts.map((a, i) => (
              <div key={a.id} className="account-row" style={{ background: i % 2 === 0 ? rowLight : rowDark, color: isOneAccounts ? "var(--text)" : "inherit" }} onClick={() => openTrialForAccount(a)}>
                <span style={{ fontSize: 12, color: textMuted, minWidth: 50 }}>{a.code}</span>
                <span style={{ fontSize: 13, flex: 1, paddingLeft: 8 }}>{a.name}</span>
                <span style={{ fontSize: 13, fontWeight: 500, color: "var(--success)" }}>{fmt(a.balance || 0)}</span>
              </div>
            ))}
            <div className="subtotal-row" style={{ background: headerBg, color: "white" }}>
              <span>Total Revenue</span>
              <span>{fmt(totalRevenue)}</span>
            </div>
          </div>

          {directExpenses.length > 0 && (
            <div className="section">
              <div className="section-head" onClick={() => navigateToTrialBalance("Expense", "Direct Expenses")}>
                <FoldButton open={fold.isOpen("direct")} onToggle={() => fold.toggle("direct")} label="Cost of Goods Sold / Direct Expenses" />
                <div style={{ width: 4, height: 16, borderRadius: 2, background: "var(--danger-solid)" }} />
                <span className="section-title-text">Cost of Goods Sold / Direct Expenses</span>
              </div>
              {fold.isOpen("direct") && directExpenses.map((a, i) => (
                <div key={a.id} className="account-row" style={{ background: i % 2 === 0 ? rowLight : rowDark, color: isOneAccounts ? "var(--text)" : "inherit" }} onClick={() => openTrialForAccount(a)}>
                  <span style={{ fontSize: 12, color: textMuted, minWidth: 50 }}>{a.code}</span>
                  <span style={{ fontSize: 13, flex: 1, paddingLeft: 8 }}>{a.name}</span>
                  <span style={{ fontSize: 13, fontWeight: 500, color: "var(--danger)" }}>{fmt(a.balance || 0)}</span>
                </div>
              ))}
              <div className="subtotal-row" style={{ background: headerBg, color: "white" }}>
                <span>Total Direct Expenses</span>
                <span>{fmt(totalDirect)}</span>
              </div>
            </div>
          )}

          <div style={{ margin: "0 32px 16px", display: "flex", justifyContent: "space-between", padding: "14px 12px", background: headerBg, color: "white", borderRadius: 8, fontWeight: 700 }}>
            <span>Gross Profit</span>
            <span>{grossProfit < 0 ? "-" : ""}{fmt(grossProfit)}</span>
          </div>

          {operatingExpenses.length > 0 && (
            <div className="section">
              <div className="section-head" onClick={() => navigateToTrialBalance("Expense", "Operating Expenses")}>
                <FoldButton open={fold.isOpen("operating")} onToggle={() => fold.toggle("operating")} label="Operating Expenses" />
                <div style={{ width: 4, height: 16, borderRadius: 2, background: "#F59E0B" }} />
                <span className="section-title-text">Operating Expenses</span>
              </div>
              {fold.isOpen("operating") && operatingExpenses.map((a, i) => (
                <div key={a.id} className="account-row" style={{ background: i % 2 === 0 ? rowLight : rowDark, color: isOneAccounts ? "var(--text)" : "inherit" }} onClick={() => openTrialForAccount(a)}>
                  <span style={{ fontSize: 12, color: textMuted, minWidth: 50 }}>{a.code}</span>
                  <span style={{ fontSize: 13, flex: 1, paddingLeft: 8 }}>{a.name}</span>
                  <span style={{ fontSize: 13, fontWeight: 500, color: "var(--warning)" }}>{fmt(a.balance || 0)}</span>
                </div>
              ))}
              <div className="subtotal-row" style={{ background: headerBg, color: "white" }}>
                <span>Total Operating Expenses</span>
                <span>{fmt(totalOpEx)}</span>
              </div>
            </div>
          )}

          {otherExpenses.length > 0 && (
            <div className="section">
              <div className="section-head" onClick={() => navigateToTrialBalance("Expense")}>
                <FoldButton open={fold.isOpen("other")} onToggle={() => fold.toggle("other")} label="Other Expenses" />
                <div style={{ width: 4, height: 16, borderRadius: 2, background: "#8B5CF6" }} />
                <span className="section-title-text">Other Expenses</span>
              </div>
              {fold.isOpen("other") && otherExpenses.map((a, i) => (
                <div key={a.id} className="account-row" style={{ background: i % 2 === 0 ? rowLight : rowDark, color: isOneAccounts ? "var(--text)" : "inherit" }} onClick={() => openTrialForAccount(a)}>
                  <span style={{ fontSize: 12, color: textMuted, minWidth: 50 }}>{a.code}</span>
                  <span style={{ fontSize: 13, flex: 1, paddingLeft: 8 }}>{a.name}</span>
                  <span style={{ fontSize: 13, fontWeight: 500, color: "#8B5CF6" }}>{fmt(a.balance || 0)}</span>
                </div>
              ))}
              <div className="subtotal-row" style={{ background: headerBg, color: "white" }}>
                <span>Total Other Expenses</span>
                <span>{fmt(totalOther)}</span>
              </div>
            </div>
          )}

          <div className="net-row" style={{ background: headerBg, color: "white" }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 800 }}>{netProfit >= 0 ? "Net Profit" : "Net Loss"}</div>
              <div style={{ fontSize: 12, opacity: 0.8 }}>Margin: {margin}%</div>
            </div>
            <div style={{ fontSize: 28, fontWeight: 800 }}>
              {netProfit < 0 ? "-" : ""}<CurrencyTag size={14} />{fmt(netProfit)}
            </div>
          </div>
        </>
      ) : (
        /* ── PROJECT COMPARISON VIEW ── */
        <div className="compare-wrap">
          {compareLoading ? (
            <div style={{ textAlign: "center", padding: 40, color: "var(--text-muted)" }}>{tagMode ? "Loading comparison…" : "Loading project comparison…"}</div>
          ) : projects.length === 0 ? (
            <div style={{ textAlign: "center", padding: 40, color: "var(--text-muted)" }}>{tagMode ? `No ${simplePlural(compareBy === "activity" ? tagLabels.activity : tagLabels.location).toLowerCase()} found. Add them from the sidebar first.` : "No projects found. Please create projects first."}</div>
          ) : compareRows.length === 0 ? (
            <div style={{ textAlign: "center", padding: 40, color: "var(--text-muted)" }}>
              No transactions found for this period.<br />
              <span style={{ fontSize: 12 }}>💡 {tagMode ? "Tag invoice, bill or cash sale lines to see data here." : "Tag invoices, bills, or journal entries with a project to see data here."}</span>
            </div>
          ) : (
            <table className="compare-table">
              <thead>
                <tr>
                  <th className="col-account">Account</th>
                  {projects.map(p => (
                    <th key={p.id}>{p.name}<br /><span style={{ fontSize: 9, fontWeight: 400 }}>(PKR)</span></th>
                  ))}
                  <th>Unallocated<br /><span style={{ fontSize: 9, fontWeight: 400 }}>(PKR)</span></th>
                  <th>Total<br /><span style={{ fontSize: 9, fontWeight: 400 }}>(PKR)</span></th>
                </tr>
              </thead>
              <tbody>
                {/* Revenue */}
                <tr className="section-head">
                  <td className="td-account" style={{ color: "var(--success)" }}><FoldButton open={fold.isOpen("revenue")} onToggle={() => fold.toggle("revenue")} label="Income / Revenue" />Income / Revenue</td>
                  {projects.map(p => <td key={p.id} />)}
                  <td /><td />
                </tr>
                {fold.isOpen("revenue") && compareRows.filter(r => r.type === "Revenue").map(row => (
                  <tr key={row.id} style={{ background: compareRows.indexOf(row) % 2 === 0 ? rowLight : rowDark }}>
                    <td className="td-account">{row.code} – {row.name}</td>
                    {projects.map(p => (
                      <td key={p.id} style={{ color: "var(--success)" }}>{fmtOrDash(row.projectAmounts[p.id] || 0)}</td>
                    ))}
                    <td style={{ color: "var(--success)" }}>{fmtOrDash(row.unallocated)}</td>
                    <td style={{ fontWeight: 600, color: "var(--success)" }}>{fmtOrDash(row.total)}</td>
                  </tr>
                ))}
                <tr className="subtotal">
                  <td className="td-account" style={{ color: "var(--success)" }}>Total Revenue</td>
                  {projects.map(p => (
                    <td key={p.id} style={{ color: "var(--success)" }}>{fmt(projSubtotal(r => r.type === "Revenue", p.id))}</td>
                  ))}
                  <td style={{ color: "var(--success)" }}>{fmt(projUnallocatedSubtotal(r => r.type === "Revenue"))}</td>
                  <td style={{ color: "var(--success)" }}>{fmt(projTotal(r => r.type === "Revenue"))}</td>
                </tr>

                {/* Direct Expenses */}
                <tr className="section-head">
                  <td className="td-account" style={{ color: "var(--danger)" }}><FoldButton open={fold.isOpen("direct")} onToggle={() => fold.toggle("direct")} label="Cost of Goods Sold / Direct Expenses" />Cost of Goods Sold / Direct Expenses</td>
                  {projects.map(p => <td key={p.id} />)}
                  <td /><td />
                </tr>
                {fold.isOpen("direct") && compareRows.filter(r => r.category === "Direct Expenses").map(row => (
                  <tr key={row.id} style={{ background: compareRows.indexOf(row) % 2 === 0 ? rowLight : rowDark }}>
                    <td className="td-account">{row.code} – {row.name}</td>
                    {projects.map(p => (
                      <td key={p.id} style={{ color: "var(--danger)" }}>{fmtOrDash(row.projectAmounts[p.id] || 0)}</td>
                    ))}
                    <td style={{ color: "var(--danger)" }}>{fmtOrDash(row.unallocated)}</td>
                    <td style={{ fontWeight: 600, color: "var(--danger)" }}>{fmtOrDash(row.total)}</td>
                  </tr>
                ))}
                <tr className="subtotal">
                  <td className="td-account" style={{ color: "var(--danger)" }}>Total Direct Expenses</td>
                  {projects.map(p => (
                    <td key={p.id} style={{ color: "var(--danger)" }}>{fmt(projSubtotal(r => r.category === "Direct Expenses", p.id))}</td>
                  ))}
                  <td style={{ color: "var(--danger)" }}>{fmt(projUnallocatedSubtotal(r => r.category === "Direct Expenses"))}</td>
                  <td style={{ color: "var(--danger)" }}>{fmt(projTotal(r => r.category === "Direct Expenses"))}</td>
                </tr>

                {/* Gross Profit */}
                <tr className="bold">
                  <td className="td-account">Gross Profit</td>
                  {projects.map(p => {
                    const rev = projSubtotal(r => r.type === "Revenue", p.id)
                    const dir = projSubtotal(r => r.category === "Direct Expenses", p.id)
                    const gp = rev - dir
                    return (
                      <td key={p.id} style={{ color: gp >= 0 ? "var(--success)" : "var(--danger)" }}>
                        {gp < 0 ? "-" : ""}{fmt(Math.abs(gp))}
                      </td>
                    )
                  })}
                  <td style={{ fontWeight: 700 }}>
                    {(() => {
                      const uRev = projUnallocatedSubtotal(r => r.type === "Revenue")
                      const uDir = projUnallocatedSubtotal(r => r.category === "Direct Expenses")
                      const uGP = uRev - uDir
                      return <span style={{ color: uGP >= 0 ? "var(--success)" : "var(--danger)" }}>{uGP < 0 ? "-" : ""}{fmt(Math.abs(uGP))}</span>
                    })()}
                  </td>
                  <td style={{ color: grossProfit >= 0 ? "var(--success)" : "var(--danger)" }}>
                    {grossProfit < 0 ? "-" : ""}{fmt(Math.abs(grossProfit))}
                  </td>
                </tr>

                {/* Operating Expenses */}
                <tr className="section-head">
                  <td className="td-account" style={{ color: "var(--warning)" }}><FoldButton open={fold.isOpen("operating")} onToggle={() => fold.toggle("operating")} label="Operating Expenses" />Operating Expenses</td>
                  {projects.map(p => <td key={p.id} />)}
                  <td /><td />
                </tr>
                {fold.isOpen("operating") && compareRows.filter(r => r.category === "Operating Expenses").map(row => (
                  <tr key={row.id} style={{ background: compareRows.indexOf(row) % 2 === 0 ? rowLight : rowDark }}>
                    <td className="td-account">{row.code} – {row.name}</td>
                    {projects.map(p => (
                      <td key={p.id} style={{ color: "var(--warning)" }}>{fmtOrDash(row.projectAmounts[p.id] || 0)}</td>
                    ))}
                    <td style={{ color: "var(--warning)" }}>{fmtOrDash(row.unallocated)}</td>
                    <td style={{ fontWeight: 600, color: "var(--warning)" }}>{fmtOrDash(row.total)}</td>
                  </tr>
                ))}
                <tr className="subtotal">
                  <td className="td-account" style={{ color: "var(--warning)" }}>Total Operating Expenses</td>
                  {projects.map(p => (
                    <td key={p.id} style={{ color: "var(--warning)" }}>{fmt(projSubtotal(r => r.category === "Operating Expenses", p.id))}</td>
                  ))}
                  <td style={{ color: "var(--warning)" }}>{fmt(projUnallocatedSubtotal(r => r.category === "Operating Expenses"))}</td>
                  <td style={{ color: "var(--warning)" }}>{fmt(projTotal(r => r.category === "Operating Expenses"))}</td>
                </tr>

                {/* Other Expenses */}
                <tr className="section-head">
                  <td className="td-account" style={{ color: "#8B5CF6" }}><FoldButton open={fold.isOpen("other")} onToggle={() => fold.toggle("other")} label="Other Expenses" />Other Expenses</td>
                  {projects.map(p => <td key={p.id} />)}
                  <td /><td />
                </tr>
                {fold.isOpen("other") && compareRows.filter(r => r.category === "Other" && r.type === "Expense").map(row => (
                  <tr key={row.id} style={{ background: compareRows.indexOf(row) % 2 === 0 ? rowLight : rowDark }}>
                    <td className="td-account">{row.code} – {row.name}</td>
                    {projects.map(p => (
                      <td key={p.id} style={{ color: "#8B5CF6" }}>{fmtOrDash(row.projectAmounts[p.id] || 0)}</td>
                    ))}
                    <td style={{ color: "#8B5CF6" }}>{fmtOrDash(row.unallocated)}</td>
                    <td style={{ fontWeight: 600, color: "#8B5CF6" }}>{fmtOrDash(row.total)}</td>
                  </tr>
                ))}
                <tr className="subtotal">
                  <td className="td-account" style={{ color: "#8B5CF6" }}>Total Other Expenses</td>
                  {projects.map(p => (
                    <td key={p.id} style={{ color: "#8B5CF6" }}>{fmt(projSubtotal(r => r.category === "Other" && r.type === "Expense", p.id))}</td>
                  ))}
                  <td style={{ color: "#8B5CF6" }}>{fmt(projUnallocatedSubtotal(r => r.category === "Other" && r.type === "Expense"))}</td>
                  <td style={{ color: "#8B5CF6" }}>{fmt(projTotal(r => r.category === "Other" && r.type === "Expense"))}</td>
                </tr>

                {/* Net Profit */}
                <tr className="bold">
                  <td className="td-account">Net Profit / Loss</td>
                  {projects.map(p => {
                    const rev = projSubtotal(r => r.type === "Revenue", p.id)
                    const exp = projSubtotal(r => r.type === "Expense", p.id)
                    const net = rev - exp
                    return (
                      <td key={p.id} style={{ color: net >= 0 ? "var(--success)" : "var(--danger)" }}>
                        {net < 0 ? "-" : ""}{fmt(Math.abs(net))}
                      </td>
                    )
                  })}
                  <td style={{ fontWeight: 700 }}>
                    {(() => {
                      const uRev = projUnallocatedSubtotal(r => r.type === "Revenue")
                      const uExp = projUnallocatedSubtotal(r => r.type === "Expense")
                      const uNet = uRev - uExp
                      return <span style={{ color: uNet >= 0 ? "var(--success)" : "var(--danger)" }}>{uNet < 0 ? "-" : ""}{fmt(Math.abs(uNet))}</span>
                    })()}
                  </td>
                  <td style={{ color: netProfit >= 0 ? "var(--success)" : "var(--danger)" }}>
                    {netProfit < 0 ? "-" : ""}{fmt(Math.abs(netProfit))}
                  </td>
                </tr>
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  )
}