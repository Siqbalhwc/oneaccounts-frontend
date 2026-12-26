"use client"

import { showDate } from "@/lib/dates"
import { useState, useEffect, useRef, useMemo } from "react"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
import Cur from "@/components/Cur"
import { useCompanyTime } from "@/hooks/useCompanyTime"
import { usePersistedState } from "@/hooks/useReportFilters"
import BackButton from "@/components/BackButton"
import { createBrowserClient } from "@supabase/ssr"
import { Download, Printer, Calendar, TrendingUp, TrendingDown } from "lucide-react"
import { useRouter, useSearchParams } from "next/navigation"
import { downloadExcel, outlineSheet, type OutlineLine } from "@/lib/excelExport"
import { useFold, FoldButton, FoldAllButtons } from "@/components/Fold"
import { generateProfitLossPDF } from "@/lib/pdf/profitLossPDF"
import { useCompany } from "@/contexts/CompanyContext"
import { getCompanyContact } from "@/lib/pdf/reportCommon"
import { useTheme } from "@/contexts/ThemeContext"
import CurrencyTag from "@/components/CurrencyTag"
import { usePlan } from "@/contexts/PlanContext"
import { applyTagNames, getLabelSet, simplePlural, type BusinessType } from "@/lib/labels"
import { round2 } from "@/lib/money"
import ReportDateBar from "@/components/ReportDateBar"
import ReportStyles from "@/components/ReportStyles"
import { useFiscalStartMonth } from "@/hooks/useFiscalStartMonth"
import { fiscalYearStartForDate, formatDisplayDate, comparisonRange, type CompareMode } from "@/lib/reportPeriod"
import { ledgerHref } from "@/lib/reportDrill"

function getCategory(account: any): string {
  if (account.category) return account.category
  const num = parseFloat(account.code)
  if (isNaN(num)) return "Other"
  if (num >= 5000 && num <= 5099) return "Direct Expenses"
  if (num >= 5100 && num <= 5199) return "Operating Expenses"
  return "Other"
}

// Negative amounts are shown in brackets, the accounting convention: (1,250.00)
function fmt(n: number) {
  const f = Math.abs(n).toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return n < -0.004 ? `(${f})` : f
}
const amtColor = (n: number) => (n < -0.004 ? "var(--danger)" : "var(--text)")
// Revenue and Expense both arrive as credit - debit. Show each one the way it normally reads:
// Revenue = credit - debit, Expense = debit - credit (a refund or contra account becomes a minus, never a plus).
const signedAmount = (type: string, net: number) => (type === "Expense" ? -net : net)

// One amount, and (when a comparison is on) previous / change / % change next to it
function AmtCols({ cur, prev, show, onPrev, size = 13, weight = 500 }: {
  cur: number; prev: number; show: boolean; onPrev?: () => void; size?: number; weight?: number
}) {
  const chg = round2(cur - prev)
  const pct = Math.abs(prev) >= 0.005 ? (chg / Math.abs(prev)) * 100 : null
  return (
    <span className="amt-group">
      <span className="amt-cur" style={{ fontSize: size, fontWeight: weight, color: amtColor(cur) }}>{fmt(cur)}</span>
      {show && (
        <>
          <span className="amt-prev" style={{ fontSize: size }}>
            {onPrev && Math.abs(prev) >= 0.005
              ? <span className="rpt-drill" role="link" tabIndex={0} title="Open the transactions of the previous period"
                  onClick={e => { e.stopPropagation(); onPrev() }}
                  onKeyDown={e => { if (e.key === "Enter") { e.stopPropagation(); onPrev() } }}>{fmt(prev)}</span>
              : fmt(prev)}
          </span>
          <span className="amt-chg" style={{ fontSize: size, color: amtColor(chg) }}>{fmt(chg)}</span>
          <span className="amt-pct">{pct === null ? "–" : `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`}</span>
        </>
      )}
    </span>
  )
}
function fmtOrDash(n: number) { return n === 0 ? "–" : fmt(n) }

export default function ProfitLossPage() {
  const { currency: baseCur } = useBaseCurrency()
  const router = useRouter()
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  const [accounts, setAccounts] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const hasLoadedOnce = useRef(false)

  const searchParams = useSearchParams()
  const fy = useFiscalStartMonth()
  const { today } = useCompanyTime()
  const defaultStart = `${today().slice(0, 4)}-01-01`
  const [startDate, setStartDate] = usePersistedState("startDate", searchParams.get("startDate") || defaultStart)
  const [endDate, setEndDate] = usePersistedState("endDate", searchParams.get("endDate") || today())
  const [loadError, setLoadError] = useState("")
  const badRange = !!startDate && !!endDate && startDate > endDate

  // First visit with no saved dates: start the period at the company's fiscal year start
  const fyApplied = useRef(false)
  useEffect(() => {
    if (!fy.ready || fyApplied.current) return
    fyApplied.current = true
    if (searchParams.get("startDate")) return
    if (startDate === defaultStart) {
      const fs = fiscalYearStartForDate(fy.startMonth, today())
      if (fs !== startDate) setStartDate(fs)
    }
  }, [fy.ready])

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
  const headerBg = "var(--report-band)"
  const rowLight = "var(--card)"
  const rowDark  = "var(--bg-soft)"
  const textMuted = "var(--text-muted)"
  const reportTextColor = "var(--text)"
  const reportMutedColor = "var(--text-muted)"

  // ── Fetch accounts (overall or filtered by project) ──
  const fetchAccounts = async () => {
    if (badRange) return
    setLoading(true)
    setLoadError("")
    try {
      let url = `/api/profit-loss?startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}`
      if (selectedProjectId) url += `&projectId=${encodeURIComponent(selectedProjectId)}`
      if (tagMode && !compareMode) {
        if (selectedLocationId) url += `&locationId=${encodeURIComponent(selectedLocationId)}`
        if (selectedActivityId) url += `&activityId=${encodeURIComponent(selectedActivityId)}`
      }

      const res = await fetch(url)
      if (!res.ok) {
        const raw = await res.text()
        let msg = raw
        try { msg = JSON.parse(raw).error || raw } catch { /* plain text */ }
        throw new Error(msg || "The report could not be loaded")
      }
      const json = await res.json()
      const mapped = (json || []).map((row: any) => ({
        id: row.account_id,
        code: row.code,
        name: row.name,
        type: row.type,
        category: row.category || getCategory({ code: row.code }),
        // signed, in the way the account normally reads (see signedAmount)
        balance: round2(signedAmount(row.type, Number(row.net))),
      }))
      setAccounts(mapped)
    } catch (e: any) {
      console.error(e)
      setAccounts([])
      setLoadError(e?.message || "The report could not be loaded")
    } finally {
      setLoading(false)
      hasLoadedOnce.current = true
    }
  }

  // ── Fetch projects (MUST include company_id for isolation) ──
  const fetchProjects = async () => {
    const cid = ctxCompanyId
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
    if (!fy.ready) return // wait for the fiscal-year default so the report loads once
    fetchAccounts()
  }, [startDate, endDate, selectedProjectId, selectedLocationId, selectedActivityId, tagMode && compareMode, tagMode, fy.ready])

  useEffect(() => { fetchProjects() }, [ctxCompanyId])

  // ── Comparison with an earlier period ──
  const [cmpMode, setCmpMode] = usePersistedState<CompareMode>("cmpMode", "none")
  const cmpOn = cmpMode !== "none" && !compareMode && !badRange
  const prevRange = useMemo<[string, string] | null>(
    () => (cmpMode === "none" || badRange || !startDate || !endDate ? null : comparisonRange(startDate, endDate, cmpMode)),
    [cmpMode, badRange, startDate, endDate]
  )
  const [prevMap, setPrevMap] = useState<Record<string, number>>({})
  const [prevError, setPrevError] = useState("")
  useEffect(() => {
    if (!cmpOn || !prevRange || !fy.ready) { setPrevMap({}); setPrevError(""); return }
    let cancelled = false
    ;(async () => {
      try {
        let url = `/api/profit-loss?startDate=${encodeURIComponent(prevRange[0])}&endDate=${encodeURIComponent(prevRange[1])}`
        if (selectedProjectId) url += `&projectId=${encodeURIComponent(selectedProjectId)}`
        if (tagMode) {
          if (selectedLocationId) url += `&locationId=${encodeURIComponent(selectedLocationId)}`
          if (selectedActivityId) url += `&activityId=${encodeURIComponent(selectedActivityId)}`
        }
        const res = await fetch(url)
        if (!res.ok) throw new Error("The comparison period could not be loaded")
        const json = await res.json()
        const m: Record<string, number> = {}
        ;(json || []).forEach((r: any) => { m[String(r.account_id)] = round2(signedAmount(r.type, Number(r.net))) })
        if (!cancelled) { setPrevMap(m); setPrevError("") }
      } catch (e: any) {
        if (!cancelled) { setPrevMap({}); setPrevError(e?.message || "The comparison period could not be loaded") }
      }
    })()
    return () => { cancelled = true }
  }, [cmpOn, prevRange?.[0], prevRange?.[1], selectedProjectId, selectedLocationId, selectedActivityId, tagMode, fy.ready])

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

  const totalRevenue = revenueAccounts.reduce((s, a) => s + (a.balance || 0), 0)
  const totalDirect = directExpenses.reduce((s, a) => s + (a.balance || 0), 0)
  const totalOpEx = operatingExpenses.reduce((s, a) => s + (a.balance || 0), 0)
  const totalOther = otherExpenses.reduce((s, a) => s + (a.balance || 0), 0)
  const totalExpenses = totalDirect + totalOpEx + totalOther
  const grossProfit = totalRevenue - totalDirect
  const netProfit = grossProfit - totalOpEx - totalOther
  const margin = totalRevenue !== 0 ? ((netProfit / totalRevenue) * 100).toFixed(1) : "0.0"
  const prevOf = (a: any) => prevMap[String(a.id)] ?? 0
  const sumPrev = (list: any[]) => round2(list.reduce((t, a) => t + prevOf(a), 0))
  const prevRev = sumPrev(revenueAccounts), prevDirect = sumPrev(directExpenses), prevOpEx = sumPrev(operatingExpenses), prevOther = sumPrev(otherExpenses)
  const prevGross = round2(prevRev - prevDirect)
  const prevExpenses = round2(prevDirect + prevOpEx + prevOther)
  const prevNet = round2(prevGross - prevOpEx - prevOther)
  const pctText = (cur: number, prev: number) => (Math.abs(prev) < 0.005 ? "–" : `${cur - prev >= 0 ? "+" : ""}${(((cur - prev) / Math.abs(prev)) * 100).toFixed(1)}%`)
  const grossMargin = totalRevenue !== 0 ? ((grossProfit / totalRevenue) * 100).toFixed(1) : "0.0"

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
            const displayTotal = (a.balance || 0)
            const tagAmounts: Record<string, number> = {}
            let allocatedTotal = 0
            projects.forEach((p: any) => {
              const displayAmt = round2(signedAmount(a.type, byAccount[a.id]?.[String(p.id)] || 0))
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
              unallocated: round2(displayTotal - allocatedTotal),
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
          const displayTotal = round2(signedAmount(a.type, signedTotal))
          const projAmounts: Record<string, number> = {}
          let allocatedTotal = 0
          projects.forEach(p => {
            const amt = accountProject[a.id]?.[p.id] || 0
            const displayAmt = round2(signedAmount(a.type, amt))
            projAmounts[p.id] = displayAmt
            allocatedTotal += displayAmt
          })
          const unallocated = round2(displayTotal - allocatedTotal)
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

  // ── Drill-down: every figure opens the ledger of its account, filtered exactly like the figure ──
  const tagArgs = () => ({
    projectId: selectedProjectId || undefined,
    locationId: tagMode && !compareMode ? selectedLocationId || undefined : undefined,
    activityId: tagMode && !compareMode ? selectedActivityId || undefined : undefined,
  })

  // A total (section, Gross Profit, Net Profit): opens every transaction of its accounts, filtered like the figure
  const openSection = (title: string, list: any[], range?: [string, string]) => {
    const ids = list.map(a => a.id).filter(Boolean)
    if (ids.length === 0) return
    router.push(ledgerHref({ accountIds: ids.slice(0, 400), title, startDate: range ? range[0] : startDate, endDate: range ? range[1] : endDate, periodOnly: true, ...tagArgs() }))
  }

  const openTrialForAccount = (account: any, previous = false) => {
    if (!account?.id) return
    const r: [string, string] = previous && prevRange ? prevRange : [startDate, endDate]
    router.push(ledgerHref({ accountId: account.id, startDate: r[0], endDate: r[1], periodOnly: true, ...tagArgs() }))
  }

  // Comparison view: a cell opens the ledger of that account for that column ("" = the whole row, "none" = untagged)
  const openCompareCell = (row: any, value: string) => {
    const kind = tagMode ? compareBy : "project"
    router.push(ledgerHref({
      accountId: row.id, startDate, endDate, periodOnly: true,
      projectId: kind === "project" && value ? value : undefined,
      locationId: kind === "location" && value ? value : undefined,
      activityId: kind === "activity" && value ? value : undefined,
    }))
  }
  const openMultiCell = (filter: (r: any) => boolean, value: string) => {
    const sel = compareRows.filter(filter)
    if (sel.length === 0) return
    const kind = tagMode ? compareBy : "project"
    const sample = sel[0]
    const title = sel.length > 1 && sel.some(r => r.type !== sample.type) ? "Selected accounts"
      : sample.type === "Revenue" ? "Income / Revenue" : sample.category === "Other" ? "Other Expenses" : sample.category
    router.push(ledgerHref({
      accountIds: sel.map(r => r.id).slice(0, 400), title, startDate, endDate, periodOnly: true,
      projectId: kind === "project" && value ? value : undefined,
      locationId: kind === "location" && value ? value : undefined,
      activityId: kind === "activity" && value ? value : undefined,
    }))
  }
  const multiCell = (filter: (r: any) => boolean, amount: number, value: string) =>
    Math.abs(amount) < 0.005
      ? fmt(amount)
      : <span className="rpt-drill" role="link" tabIndex={0} title="Open all transactions in this total"
          onClick={() => openMultiCell(filter, value)}
          onKeyDown={e => { if (e.key === "Enter") openMultiCell(filter, value) }}>{fmt(amount)}</span>
  const drillCell = (row: any, amount: number, value: string) =>
    Math.abs(amount) < 0.005
      ? "–"
      : <span className="rpt-drill" role="link" tabIndex={0} title="Open the transactions behind this figure"
          onClick={() => openCompareCell(row, value)}
          onKeyDown={e => { if (e.key === "Enter") openCompareCell(row, value) }}>{fmt(amount)}</span>

  // FOLD-EXPORT: sections folded on screen come out folded in Excel (press + there to open them)
  const handleExportExcel = () => {
    const lines: OutlineLine[] = []
    const amt = (n: number) => Math.round((n || 0) * 100) / 100
    let heads = ["Account", `Amount (${baseCur})`]

    if (!compareMode) {
      const xc = (cur: number, prev: number): number[] | any[] => cmpOn
        ? [amt(cur), amt(prev), amt(cur - prev), Math.abs(prev) < 0.005 ? "" : Math.round(((cur - prev) / Math.abs(prev)) * 1000) / 10]
        : [amt(cur)]
      if (cmpOn && prevRange) heads = ["Account", `Current (${baseCur})`, `Previous ${prevRange[0]} to ${prevRange[1]} (${baseCur})`, `Change (${baseCur})`, "Change %"]
      const addSection = (key: string, heading: string, totalLabel: string, list: any[], total: number) => {
        lines.push({ c: [heading] })
        list.forEach(a => lines.push({ c: [`    ${a.code} – ${a.name}`, ...xc((a.balance || 0), prevOf(a))], level: 1, hidden: !fold.isOpen(key) }))
        lines.push({ c: [totalLabel, ...xc(total, sumPrev(list))] })
      }
      addSection("revenue", "Income / Revenue", "Total Revenue", revenueAccounts, totalRevenue)
      if (directExpenses.length > 0) addSection("direct", "Cost of Goods Sold / Direct Expenses", "Total Direct Expenses", directExpenses, totalDirect)
      lines.push({ c: ["Gross Profit", ...xc(grossProfit, prevGross)] })
      if (operatingExpenses.length > 0) addSection("operating", "Operating Expenses", "Total Operating Expenses", operatingExpenses, totalOpEx)
      if (otherExpenses.length > 0) addSection("other", "Other Expenses", "Total Other Expenses", otherExpenses, totalOther)
      lines.push({ c: ["Net Profit / Loss", ...xc(netProfit, prevNet)] })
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
      subtitle: `From ${showDate(startDate)} to ${showDate(endDate)}` + (tagFilterLabel ? "   |   " + tagFilterLabel : ""),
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
        revenueAccounts: revenueAccounts.map(a => ({ code: a.code, name: a.name, amount: (a.balance || 0) })),
        directExpenses: directExpenses.map(a => ({ code: a.code, name: a.name, amount: (a.balance || 0) })),
        operatingExpenses: operatingExpenses.map(a => ({ code: a.code, name: a.name, amount: (a.balance || 0) })),
        otherExpenses: otherExpenses.map(a => ({ code: a.code, name: a.name, amount: (a.balance || 0) })),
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
      <ReportStyles />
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
        .subtotal-row { display: flex; justify-content: space-between; align-items: center; padding: 12px 12px; font-weight: 700; font-size: 14px; border-top: 2px solid var(--border-strong); background: var(--bg-soft); color: var(--text); font-variant-numeric: tabular-nums; }
        .rpt-click { cursor: pointer; }
        .rpt-click:hover { background: var(--card-hover); }
        .kpi-delta { font-size: 11px; color: var(--text-muted); margin-top: 4px; font-variant-numeric: tabular-nums; }
        .amt-group { display: inline-flex; justify-content: flex-end; font-variant-numeric: tabular-nums; }
        .amt-cur { min-width: 130px; text-align: right; }
        .amt-prev { min-width: 130px; text-align: right; color: var(--text-muted); }
        .amt-chg { min-width: 120px; text-align: right; }
        .amt-pct { min-width: 70px; text-align: right; color: var(--text-muted); font-size: 12px; }
        .cmp-head { display: flex; align-items: flex-end; padding: 0 12px; margin-bottom: 4px; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted); }
        .cmp-head small { font-weight: 500; text-transform: none; letter-spacing: 0; }
        .gross-row { margin: 0 32px 16px; display: flex; justify-content: space-between; align-items: center; padding: 14px 12px; border-radius: 8px; font-weight: 800; font-size: 15px; background: var(--card); color: var(--text); border: 1.5px solid var(--border-strong); }
        .net-row { border: 1px solid var(--border-strong); border-radius: 10px; padding: 16px 20px; display: flex; justify-content: space-between; align-items: center; margin: 0 32px 24px; }

        /* compare table */
        .compare-wrap { padding: 0 32px 32px; overflow-x: auto; }
        .compare-table { width: 100%; border-collapse: collapse; }
        .compare-table th { background: ${headerBg}; color: var(--report-band-text); padding: 10px 12px; font-size: 11px; font-weight: 700; text-transform: uppercase; text-align: right; white-space: nowrap; }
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
          .gross-row { margin-left: 16px; margin-right: 16px; }
          .amt-chg, .amt-pct { display: none; }
          .amt-cur, .amt-prev { min-width: 96px; }
          .net-row { margin-left: 16px; margin-right: 16px; }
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
          <div className="report-period" style={{ color: reportMutedColor }}>From {formatDisplayDate(startDate)} to {formatDisplayDate(endDate)} · Amounts in <Cur />{loading && hasLoadedOnce.current && <span style={{ marginLeft: 8, fontStyle: "italic" }}>Updating...</span>}</div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="kpi-row">
        <div className="kpi-card rpt-click" title="Open all income transactions" onClick={() => openSection("Total Income", revenueAccounts)}>
          <div className="kpi-label">Total Income</div>
          <div className="kpi-value" style={{ color: "var(--success)" }}><CurrencyTag size={12} />{fmt(totalRevenue)}</div>
          {cmpOn && <div className="kpi-delta">Previous {fmt(prevRev)} &middot; {pctText(totalRevenue, prevRev)}</div>}
        </div>
        <div className="kpi-card rpt-click" title="Open all expense transactions" onClick={() => openSection("Total Expenses", expenseAccounts)}>
          <div className="kpi-label">Total Expenses</div>
          <div className="kpi-value" style={{ color: "var(--danger)" }}><CurrencyTag size={12} />{fmt(totalExpenses)}</div>
          {cmpOn && <div className="kpi-delta">Previous {fmt(prevExpenses)} &middot; {pctText(totalExpenses, prevExpenses)}</div>}
        </div>
        <div className="kpi-card rpt-click" title="Open all transactions behind the net result" onClick={() => openSection("Net Profit / Loss", [...revenueAccounts, ...expenseAccounts])}>
          <div className="kpi-label">Net Profit / Loss</div>
          <div className="kpi-value" style={{ color: netProfit >= 0 ? "var(--success)" : "var(--danger)" }}>
            <CurrencyTag size={12} />{fmt(netProfit)}
          </div>
          {cmpOn && <div className="kpi-delta">Previous {fmt(prevNet)} &middot; {pctText(netProfit, prevNet)}</div>}
        </div>
      </div>

      {/* Filters */}
      <div className="filter-bar">
        <ReportDateBar mode="range" start={startDate} end={endDate} startMonth={fy.startMonth} today={today()} onChange={(a, b) => { setStartDate(a); setEndDate(b) }} />
        {!compareMode && (
          <select className="project-select" style={{ width: 200 }} value={cmpMode} onChange={e => setCmpMode(e.target.value as CompareMode)} aria-label="Compare with an earlier period">
            <option value="none">No comparison</option>
            <option value="prev">vs Previous period</option>
            <option value="lastyear">vs Same period last year</option>
          </select>
        )}
        {!tagMode && projectsRaw.length > 0 && (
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
        {(tagMode || projectsRaw.length > 0) && (
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "var(--text-muted)", cursor: "pointer" }}>
          <input type="checkbox" checked={compareMode} onChange={e => setCompareMode(e.target.checked)} />
          {tagMode ? "Compare by" : "Compare Projects"}
        </label>
        )}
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
          <button className="oa-btn oa-btn-outline" onClick={() => window.print()}><Printer size={14} /> Print</button>
          <button className="oa-btn oa-btn-outline" onClick={handleExportPDF}><Download size={14} /> PDF</button>
          <button className="oa-btn oa-btn-outline" onClick={handleExportExcel}><Download size={14} /> Excel</button>
        </div>
      </div>
      {cmpOn && prevRange && (
        <div style={{ fontSize: 12, color: prevError ? "var(--danger)" : "var(--text-muted)", margin: "0 32px 10px" }}>
          {prevError ? prevError : <>Compared with {formatDisplayDate(prevRange[0])} to {formatDisplayDate(prevRange[1])} ({cmpMode === "lastyear" ? "same period last year" : "previous period"}).</>}
        </div>
      )}
      {tagFilterLabel && (
        <div style={{ fontSize: 11, color: "var(--text-muted)", margin: "6px 0 10px" }}>
          Showing only: {tagFilterLabel}. Click any account to see the transactions behind its figure.
        </div>
      )}

      {loadError && (
        <div className="rpt-error" role="alert">
          <span>The report could not be loaded: {loadError}</span>
          <button className="oa-btn oa-btn-outline" onClick={fetchAccounts}>Retry</button>
        </div>
      )}

      {/* Report Body */}
      {!compareMode ? (
        <>
          {cmpOn && prevRange && (
            <div className="section cmp-head">
              <span style={{ flex: 1 }} />
              <span className="amt-group">
                <span className="amt-cur">Current<br /><small>{formatDisplayDate(startDate)} – {formatDisplayDate(endDate)}</small></span>
                <span className="amt-prev">Previous<br /><small>{formatDisplayDate(prevRange[0])} – {formatDisplayDate(prevRange[1])}</small></span>
                <span className="amt-chg">Change</span>
                <span className="amt-pct">%</span>
              </span>
            </div>
          )}
          <div className="section">
            <div className="section-head" onClick={() => openSection("Income / Revenue", revenueAccounts)}>
              <FoldButton open={fold.isOpen("revenue")} onToggle={() => fold.toggle("revenue")} label="Income / Revenue" />
              <div style={{ width: 4, height: 16, borderRadius: 2, background: "var(--success-solid)" }} />
              <span className="section-title-text">Income / Revenue</span>
            </div>
            {fold.isOpen("revenue") && revenueAccounts.map((a, i) => (
              <div key={a.id} className="account-row" title="Open the transactions behind this figure" style={{ background: i % 2 === 0 ? rowLight : rowDark, color: "var(--text)" }} onClick={() => openTrialForAccount(a)}>
                <span style={{ fontSize: 12, color: textMuted, minWidth: 50 }}>{a.code}</span>
                <span style={{ fontSize: 13, flex: 1, paddingLeft: 8 }}>{a.name}</span>
                <AmtCols cur={a.balance || 0} prev={prevOf(a)} show={cmpOn} onPrev={() => openTrialForAccount(a, true)} />
              </div>
            ))}
            <div className="subtotal-row rpt-click" title="Open all transactions in this total" onClick={() => openSection("Total Revenue", revenueAccounts)}>
              <span>Total Revenue</span>
              <AmtCols cur={totalRevenue} prev={prevRev} show={cmpOn} size={14} weight={700} />
            </div>
          </div>

          {directExpenses.length > 0 && (
            <div className="section">
              <div className="section-head" onClick={() => openSection("Cost of Goods Sold / Direct Expenses", directExpenses)}>
                <FoldButton open={fold.isOpen("direct")} onToggle={() => fold.toggle("direct")} label="Cost of Goods Sold / Direct Expenses" />
                <div style={{ width: 4, height: 16, borderRadius: 2, background: "var(--danger-solid)" }} />
                <span className="section-title-text">Cost of Goods Sold / Direct Expenses</span>
              </div>
              {fold.isOpen("direct") && directExpenses.map((a, i) => (
                <div key={a.id} className="account-row" title="Open the transactions behind this figure" style={{ background: i % 2 === 0 ? rowLight : rowDark, color: "var(--text)" }} onClick={() => openTrialForAccount(a)}>
                  <span style={{ fontSize: 12, color: textMuted, minWidth: 50 }}>{a.code}</span>
                  <span style={{ fontSize: 13, flex: 1, paddingLeft: 8 }}>{a.name}</span>
                  <AmtCols cur={a.balance || 0} prev={prevOf(a)} show={cmpOn} onPrev={() => openTrialForAccount(a, true)} />
                </div>
              ))}
              <div className="subtotal-row rpt-click" title="Open all transactions in this total" onClick={() => openSection("Total Direct Expenses", directExpenses)}>
                <span>Total Direct Expenses</span>
                <AmtCols cur={totalDirect} prev={prevDirect} show={cmpOn} size={14} weight={700} />
              </div>
            </div>
          )}

          <div className="gross-row rpt-click" title="Open all transactions in Gross Profit" onClick={() => openSection("Gross Profit", [...revenueAccounts, ...directExpenses])}>
            <span>Gross Profit <span style={{ fontWeight: 500, fontSize: 12, color: "var(--text-muted)", marginLeft: 8 }}>Gross margin {grossMargin}%</span></span>
            <AmtCols cur={grossProfit} prev={prevGross} show={cmpOn} size={15} weight={800} />
          </div>

          {operatingExpenses.length > 0 && (
            <div className="section">
              <div className="section-head" onClick={() => openSection("Operating Expenses", operatingExpenses)}>
                <FoldButton open={fold.isOpen("operating")} onToggle={() => fold.toggle("operating")} label="Operating Expenses" />
                <div style={{ width: 4, height: 16, borderRadius: 2, background: "var(--warning)" }} />
                <span className="section-title-text">Operating Expenses</span>
              </div>
              {fold.isOpen("operating") && operatingExpenses.map((a, i) => (
                <div key={a.id} className="account-row" title="Open the transactions behind this figure" style={{ background: i % 2 === 0 ? rowLight : rowDark, color: "var(--text)" }} onClick={() => openTrialForAccount(a)}>
                  <span style={{ fontSize: 12, color: textMuted, minWidth: 50 }}>{a.code}</span>
                  <span style={{ fontSize: 13, flex: 1, paddingLeft: 8 }}>{a.name}</span>
                  <AmtCols cur={a.balance || 0} prev={prevOf(a)} show={cmpOn} onPrev={() => openTrialForAccount(a, true)} />
                </div>
              ))}
              <div className="subtotal-row rpt-click" title="Open all transactions in this total" onClick={() => openSection("Total Operating Expenses", operatingExpenses)}>
                <span>Total Operating Expenses</span>
                <AmtCols cur={totalOpEx} prev={prevOpEx} show={cmpOn} size={14} weight={700} />
              </div>
            </div>
          )}

          {otherExpenses.length > 0 && (
            <div className="section">
              <div className="section-head" onClick={() => openSection("Other Expenses", otherExpenses)}>
                <FoldButton open={fold.isOpen("other")} onToggle={() => fold.toggle("other")} label="Other Expenses" />
                <div style={{ width: 4, height: 16, borderRadius: 2, background: "var(--info-solid)" }} />
                <span className="section-title-text">Other Expenses</span>
              </div>
              {fold.isOpen("other") && otherExpenses.map((a, i) => (
                <div key={a.id} className="account-row" title="Open the transactions behind this figure" style={{ background: i % 2 === 0 ? rowLight : rowDark, color: "var(--text)" }} onClick={() => openTrialForAccount(a)}>
                  <span style={{ fontSize: 12, color: textMuted, minWidth: 50 }}>{a.code}</span>
                  <span style={{ fontSize: 13, flex: 1, paddingLeft: 8 }}>{a.name}</span>
                  <AmtCols cur={a.balance || 0} prev={prevOf(a)} show={cmpOn} onPrev={() => openTrialForAccount(a, true)} />
                </div>
              ))}
              <div className="subtotal-row rpt-click" title="Open all transactions in this total" onClick={() => openSection("Total Other Expenses", otherExpenses)}>
                <span>Total Other Expenses</span>
                <AmtCols cur={totalOther} prev={prevOther} show={cmpOn} size={14} weight={700} />
              </div>
            </div>
          )}

          <div className="net-row" style={{ background: headerBg, color: "var(--report-band-text)" }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 800 }}>{netProfit >= 0 ? "Net Profit" : "Net Loss"}</div>
              <div style={{ fontSize: 12, opacity: 0.8 }}>Margin: {margin}%</div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: 28, fontWeight: 800 }}>
                <CurrencyTag size={14} />
                <span role="link" tabIndex={0} title="Open all transactions behind the net result" style={{ cursor: "pointer", textDecoration: "underline dotted", textUnderlineOffset: 4 }}
                  onClick={() => openSection("Net Profit / Loss", [...revenueAccounts, ...expenseAccounts])}
                  onKeyDown={e => { if (e.key === "Enter") openSection("Net Profit / Loss", [...revenueAccounts, ...expenseAccounts]) }}>{fmt(netProfit)}</span>
              </div>
              {cmpOn && <div style={{ fontSize: 12, opacity: 0.9 }}>Previous {fmt(prevNet)} &middot; change {fmt(netProfit - prevNet)} ({pctText(netProfit, prevNet)})</div>}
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
                    <th key={p.id}>{p.name}<br /><span style={{ fontSize: 9, fontWeight: 400 }}>(<Cur />)</span></th>
                  ))}
                  <th>Unallocated<br /><span style={{ fontSize: 9, fontWeight: 400 }}>(<Cur />)</span></th>
                  <th>Total<br /><span style={{ fontSize: 9, fontWeight: 400 }}>(<Cur />)</span></th>
                </tr>
              </thead>
              <tbody>
                {/* Revenue */}
                <tr className="section-head">
                  <td className="td-account"><FoldButton open={fold.isOpen("revenue")} onToggle={() => fold.toggle("revenue")} label="Income / Revenue" />Income / Revenue</td>
                  {projects.map(p => <td key={p.id} />)}
                  <td /><td />
                </tr>
                {fold.isOpen("revenue") && compareRows.filter(r => r.type === "Revenue").map(row => (
                  <tr key={row.id} style={{ background: compareRows.indexOf(row) % 2 === 0 ? rowLight : rowDark }}>
                    <td className="td-account">{row.code} – {row.name}</td>
                    {projects.map(p => (
                      <td key={p.id}>{drillCell(row, row.projectAmounts[p.id] || 0, String(p.id))}</td>
                    ))}
                    <td>{drillCell(row, row.unallocated, "none")}</td>
                    <td style={{ fontWeight: 600 }}>{drillCell(row, row.total, "")}</td>
                  </tr>
                ))}
                <tr className="subtotal">
                  <td className="td-account">Total Revenue</td>
                  {projects.map(p => (
                    <td key={p.id}>{multiCell(r => r.type === "Revenue", projSubtotal(r => r.type === "Revenue", p.id), String(p.id))}</td>
                  ))}
                  <td>{multiCell(r => r.type === "Revenue", projUnallocatedSubtotal(r => r.type === "Revenue"), "none")}</td>
                  <td>{multiCell(r => r.type === "Revenue", projTotal(r => r.type === "Revenue"), "")}</td>
                </tr>

                {/* Direct Expenses */}
                <tr className="section-head">
                  <td className="td-account"><FoldButton open={fold.isOpen("direct")} onToggle={() => fold.toggle("direct")} label="Cost of Goods Sold / Direct Expenses" />Cost of Goods Sold / Direct Expenses</td>
                  {projects.map(p => <td key={p.id} />)}
                  <td /><td />
                </tr>
                {fold.isOpen("direct") && compareRows.filter(r => r.category === "Direct Expenses").map(row => (
                  <tr key={row.id} style={{ background: compareRows.indexOf(row) % 2 === 0 ? rowLight : rowDark }}>
                    <td className="td-account">{row.code} – {row.name}</td>
                    {projects.map(p => (
                      <td key={p.id}>{drillCell(row, row.projectAmounts[p.id] || 0, String(p.id))}</td>
                    ))}
                    <td>{drillCell(row, row.unallocated, "none")}</td>
                    <td style={{ fontWeight: 600 }}>{drillCell(row, row.total, "")}</td>
                  </tr>
                ))}
                <tr className="subtotal">
                  <td className="td-account">Total Direct Expenses</td>
                  {projects.map(p => (
                    <td key={p.id}>{multiCell(r => r.category === "Direct Expenses", projSubtotal(r => r.category === "Direct Expenses", p.id), String(p.id))}</td>
                  ))}
                  <td>{multiCell(r => r.category === "Direct Expenses", projUnallocatedSubtotal(r => r.category === "Direct Expenses"), "none")}</td>
                  <td>{multiCell(r => r.category === "Direct Expenses", projTotal(r => r.category === "Direct Expenses"), "")}</td>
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
                        {multiCell(r => r.type === "Revenue" || r.category === "Direct Expenses", gp, String(p.id))}
                      </td>
                    )
                  })}
                  <td style={{ fontWeight: 700 }}>
                    {(() => {
                      const uRev = projUnallocatedSubtotal(r => r.type === "Revenue")
                      const uDir = projUnallocatedSubtotal(r => r.category === "Direct Expenses")
                      const uGP = uRev - uDir
                      return <span style={{ color: uGP >= 0 ? "var(--success)" : "var(--danger)" }}>{multiCell(r => r.type === "Revenue" || r.category === "Direct Expenses", uGP, "none")}</span>
                    })()}
                  </td>
                  <td style={{ color: grossProfit >= 0 ? "var(--success)" : "var(--danger)" }}>
                    {multiCell(r => r.type === "Revenue" || r.category === "Direct Expenses", grossProfit, "")}
                  </td>
                </tr>

                {/* Operating Expenses */}
                <tr className="section-head">
                  <td className="td-account"><FoldButton open={fold.isOpen("operating")} onToggle={() => fold.toggle("operating")} label="Operating Expenses" />Operating Expenses</td>
                  {projects.map(p => <td key={p.id} />)}
                  <td /><td />
                </tr>
                {fold.isOpen("operating") && compareRows.filter(r => r.category === "Operating Expenses").map(row => (
                  <tr key={row.id} style={{ background: compareRows.indexOf(row) % 2 === 0 ? rowLight : rowDark }}>
                    <td className="td-account">{row.code} – {row.name}</td>
                    {projects.map(p => (
                      <td key={p.id}>{drillCell(row, row.projectAmounts[p.id] || 0, String(p.id))}</td>
                    ))}
                    <td>{drillCell(row, row.unallocated, "none")}</td>
                    <td style={{ fontWeight: 600 }}>{drillCell(row, row.total, "")}</td>
                  </tr>
                ))}
                <tr className="subtotal">
                  <td className="td-account">Total Operating Expenses</td>
                  {projects.map(p => (
                    <td key={p.id}>{multiCell(r => r.category === "Operating Expenses", projSubtotal(r => r.category === "Operating Expenses", p.id), String(p.id))}</td>
                  ))}
                  <td>{multiCell(r => r.category === "Operating Expenses", projUnallocatedSubtotal(r => r.category === "Operating Expenses"), "none")}</td>
                  <td>{multiCell(r => r.category === "Operating Expenses", projTotal(r => r.category === "Operating Expenses"), "")}</td>
                </tr>

                {/* Other Expenses */}
                <tr className="section-head">
                  <td className="td-account"><FoldButton open={fold.isOpen("other")} onToggle={() => fold.toggle("other")} label="Other Expenses" />Other Expenses</td>
                  {projects.map(p => <td key={p.id} />)}
                  <td /><td />
                </tr>
                {fold.isOpen("other") && compareRows.filter(r => r.category === "Other" && r.type === "Expense").map(row => (
                  <tr key={row.id} style={{ background: compareRows.indexOf(row) % 2 === 0 ? rowLight : rowDark }}>
                    <td className="td-account">{row.code} – {row.name}</td>
                    {projects.map(p => (
                      <td key={p.id}>{drillCell(row, row.projectAmounts[p.id] || 0, String(p.id))}</td>
                    ))}
                    <td>{drillCell(row, row.unallocated, "none")}</td>
                    <td style={{ fontWeight: 600 }}>{drillCell(row, row.total, "")}</td>
                  </tr>
                ))}
                <tr className="subtotal">
                  <td className="td-account">Total Other Expenses</td>
                  {projects.map(p => (
                    <td key={p.id}>{multiCell(r => r.category === "Other" && r.type === "Expense", projSubtotal(r => r.category === "Other" && r.type === "Expense", p.id), String(p.id))}</td>
                  ))}
                  <td>{multiCell(r => r.category === "Other" && r.type === "Expense", projUnallocatedSubtotal(r => r.category === "Other" && r.type === "Expense"), "none")}</td>
                  <td>{multiCell(r => r.category === "Other" && r.type === "Expense", projTotal(r => r.category === "Other" && r.type === "Expense"), "")}</td>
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
                        {multiCell(r => r.type === "Revenue" || r.type === "Expense", net, String(p.id))}
                      </td>
                    )
                  })}
                  <td style={{ fontWeight: 700 }}>
                    {(() => {
                      const uRev = projUnallocatedSubtotal(r => r.type === "Revenue")
                      const uExp = projUnallocatedSubtotal(r => r.type === "Expense")
                      const uNet = uRev - uExp
                      return <span style={{ color: uNet >= 0 ? "var(--success)" : "var(--danger)" }}>{multiCell(r => r.type === "Revenue" || r.type === "Expense", uNet, "none")}</span>
                    })()}
                  </td>
                  <td style={{ color: netProfit >= 0 ? "var(--success)" : "var(--danger)" }}>
                    {multiCell(r => r.type === "Revenue" || r.type === "Expense", netProfit, "")}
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