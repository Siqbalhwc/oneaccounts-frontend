"use client"

import { sheetDates } from "@/lib/dates"
import { useState, useEffect, Fragment, useMemo } from "react"
import { useSearchParams } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { useRole } from "@/contexts/RoleContext"
import * as XLSX from "xlsx"
import { Upload, Download, Edit, Send, CheckCircle, History, X, AlertTriangle } from "lucide-react"
import BudgetHistory from "@/components/BudgetHistory"
import { useCompany } from "@/contexts/CompanyContext"
import { generateBudgetVsActualPDF } from "@/lib/pdf/budgetVsActualPDF"
import { fetchCompanyContact } from "@/lib/pdf/reportCommon"
import jsPDF from "jspdf"
import autoTable from "jspdf-autotable"

export default function BudgetsPage() {
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  const { role, loading: roleLoading } = useRole()
  const { companyName, companyTagline, logoUrl } = useCompany()
  const canEdit = role === "admin" || role === "accountant"
  const canView = role === "admin" || role === "accountant"

  const searchParams = useSearchParams()
  const initialProject = searchParams.get("project") || ""
  const initialDonor = searchParams.get("donor") || ""
  const initialActivity = searchParams.get("activity") || ""

  const [companyId, setCompanyId] = useState<string>("")
  const [fiscalYear, setFiscalYear] = useState(new Date().getFullYear())
  const [businessType, setBusinessType] = useState<string>("")

  const [accounts, setAccounts] = useState<any[]>([])
  const [projects, setProjects] = useState<any[]>([])
  const [donors, setDonors] = useState<any[]>([])
  const [allLocations, setAllLocations] = useState<any[]>([]) // ✅ unfiltered master list
  const [allActivities, setAllActivities] = useState<any[]>([])

  const [selectedProjectId, setSelectedProjectId] = useState<string>(initialProject)
  const [selectedDonorId, setSelectedDonorId] = useState<string>(initialDonor)
  const [filterActivityId, setFilterActivityId] = useState<string>(initialActivity)
  const [filterLocationId, setFilterLocationId] = useState<string>("")

  const [viewMode, setViewMode] = useState<"gl" | "month">("gl")
  const [projectDuration, setProjectDuration] = useState<number>(12)

  const [projectStartDate, setProjectStartDate] = useState<string>("")
  const [projectEndDate, setProjectEndDate] = useState<string>("")

  const [data, setData] = useState<Record<string, Record<string, Record<string, { budget: number; actual: number }>>>>({})
  const [loading, setLoading] = useState(true)

  const [monthlyActuals, setMonthlyActuals] = useState<Record<string, Record<string, Record<number, number>>>>({})
  const [monthBudgetOverrides, setMonthBudgetOverrides] = useState<Record<string, Record<string, Record<string, Record<number, number | null>>>>>({})
  const [savedMonthlyBudgets, setSavedMonthlyBudgets] = useState<Record<string, Record<string, Record<string, Record<number, number>>>>>({})
  const [monthlySaving, setMonthlySaving] = useState(false)
  const [saving, setSaving] = useState(false)
  const [flash, setFlash] = useState<string>("")
  const [budgetImportFile, setBudgetImportFile] = useState<File | null>(null)
  const [importingBudget, setImportingBudget] = useState(false)

  const [editMode, setEditMode] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [budgetStatus, setBudgetStatus] = useState<string>("draft")
  const [rejectionReason, setRejectionReason] = useState<string>("")
  const [showRejectModal, setShowRejectModal] = useState(false)
  const [rejectComment, setRejectComment] = useState("")
  const [rejecting, setRejecting] = useState(false)
  const [monthlyVerified, setMonthlyVerified] = useState(false)

  // -- 1. Load master data --
  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      const cid = (user?.app_metadata as any)?.company_id || '00000000-0000-0000-0000-000000000001'
      setCompanyId(cid)
      supabase.from("companies").select("business_type").eq("id", cid).single()
        .then(r => r.data && setBusinessType(r.data.business_type || ""))

      supabase.from("accounts")
        .select("id, code, name, type")
        .eq("company_id", cid)
        .eq("type", "Asset")
        .gte("code", "1400")
        .lte("code", "1499")
        .order("code")
        .then(r => {
          const fixedAssets = r.data || []
          supabase.from("accounts")
            .select("id, code, name, type")
            .eq("company_id", cid)
            .eq("type", "Expense")
            .order("code")
            .then(r2 => {
              const expenses = r2.data || []
              setAccounts([...fixedAssets, ...expenses].sort((a, b) =>
                a.code.localeCompare(b.code, undefined, { numeric: true })
              ))
            })
        })

      supabase.from("projects")
        .select("id, name, donor_id, start_date, end_date")
        .eq("company_id", cid)
        .is("deleted_at", null)
        .order("name")
        .then(r => r.data && setProjects(r.data))

      supabase.from("donors").select("id, name").eq("company_id", cid).is("deleted_at", null).order("name")
        .then(r => r.data && setDonors(r.data))

      // ✅ Now also fetches project_id, so we can scope locations to a
      // Site (Construction) while leaving project_id = NULL locations
      // (NGO's existing flat list) visible everywhere as before.
      supabase.from("locations").select("id, name, project_id").eq("company_id", cid).is("deleted_at", null).order("name")
        .then(r => r.data && setAllLocations(r.data))
    })
  }, [])

  // -- 2. Activity detection --
  useEffect(() => {
    if (!initialActivity || !companyId) return
    supabase.from("activities").select("project_id").eq("id", initialActivity).single()
      .then(({ data }) => {
        if (data?.project_id) setSelectedProjectId(String(data.project_id))
      })
  }, [initialActivity, companyId])

  // -- 3. Activities of selected project --
  useEffect(() => {
    if (!companyId || !selectedProjectId) {
      if (!selectedDonorId) setAllActivities([])
      return
    }
    const fetchActivities = async () => {
      const { data: junctionRows } = await supabase
        .from("activity_projects")
        .select("activity_id")
        .eq("project_id", selectedProjectId)
      const junctionIds = junctionRows?.map((j: any) => j.activity_id) || []
      let allActivityIds = [...junctionIds]
      const { data: legacyActivities } = await supabase
        .from("activities")
        .select("id")
        .eq("company_id", companyId)
        .eq("project_id", selectedProjectId)
        .is("deleted_at", null)
      if (legacyActivities) {
        legacyActivities.forEach((a: any) => {
          if (!allActivityIds.includes(a.id)) allActivityIds.push(a.id)
        })
      }
      if (allActivityIds.length === 0) { setAllActivities([]); return }
      const { data: activities } = await supabase
        .from("activities")
        .select("id, name")
        .in("id", allActivityIds)
        .eq("company_id", companyId)
        .is("deleted_at", null)
        .order("name")
      setAllActivities(activities || [])
    }
    fetchActivities()
  }, [companyId, selectedProjectId])

  // -- 4. Donor auto-select --
  useEffect(() => {
    if (!selectedProjectId || businessType !== "ngo") return
    if (initialDonor) return
    const project = projects.find(p => p.id == selectedProjectId)
    if (project?.donor_id) {
      setSelectedDonorId(String(project.donor_id))
    } else {
      supabase.from("budgets").select("donor_id")
        .eq("company_id", companyId).eq("project_id", selectedProjectId)
        .is("month", null).is("deleted_at", null)
        .then(({ data: budgetRows }) => {
          if (!budgetRows) return
          const unique = [...new Set(budgetRows.map((b: any) => b.donor_id).filter(Boolean))]
          if (unique.length === 1) setSelectedDonorId(String(unique[0]))
        })
    }
  }, [selectedProjectId, projects, businessType, initialDonor, companyId])

  // ✅ -- 4b. Locations scoped to the selected Site --
  // A location with project_id = NULL is "global" and always shows
  // (this is how every existing NGO location behaves — zero change
  // for NGO). A location with project_id set only shows once that
  // specific Site is selected, so Construction sites with the same
  // zone names ("Floor 1", "Floor 2"...) never collide.
  const locations = useMemo(() => {
    if (!selectedProjectId) {
      return allLocations.filter(l => !l.project_id)
    }
    return allLocations.filter(l => !l.project_id || String(l.project_id) === String(selectedProjectId))
  }, [allLocations, selectedProjectId])

  // Reset a stale location filter if it no longer belongs to the newly selected project
  useEffect(() => {
    if (filterLocationId && !locations.some(l => String(l.id) === filterLocationId)) {
      setFilterLocationId("")
    }
  }, [locations])

  // -- Approval status fetch --
  useEffect(() => {
    if (!companyId || !selectedProjectId) { setBudgetStatus("draft"); return }
    async function fetchStatus() {
      try {
        // Fixed: selectedProjectId is a string from the dropdown, project_id
        // is an integer column - must convert or the match silently fails.
        // Also removed the fiscal_year filter: project_budget_status is one
        // row per project (matching the lump-sum budget model), not per
        // year, so filtering by "today's year" could miss the real row.
        const { data } = await supabase
          .from("project_budget_status")
          .select("status, rejection_reason, monthly_budget_verified")
          .eq("company_id", companyId)
          .eq("project_id", Number(selectedProjectId))
          .maybeSingle()
        setBudgetStatus(data?.status || "draft")
        setRejectionReason(data?.status === "draft" ? (data?.rejection_reason || "") : "")
        setMonthlyVerified(!!data?.monthly_budget_verified)
      } catch { setBudgetStatus("draft") }
    }
    fetchStatus()
  }, [companyId, selectedProjectId, fiscalYear])

  // -- Budget year follows the project (project-period budgeting) --
  // A project's budget is saved under ONE year tag. Always load and save under
  // that year, so a new calendar year never shows an empty budget or creates
  // a second set of rows that the database check would add up (double count).
  useEffect(() => {
    if (!companyId || !selectedProjectId) return
    let cancelled = false
    async function pickBudgetYear() {
      const { data: rows } = await supabase
        .from("budgets")
        .select("fiscal_year")
        .eq("company_id", companyId)
        .eq("project_id", Number(selectedProjectId))
        .is("month", null)
        .order("fiscal_year", { ascending: true })
        .limit(1)
      if (cancelled) return
      if (rows && rows.length > 0 && rows[0].fiscal_year) {
        setFiscalYear(Number(rows[0].fiscal_year))
        return
      }
      const project = projects.find(p => p.id == selectedProjectId)
      if (project?.start_date) {
        const y = new Date(project.start_date).getFullYear()
        if (!isNaN(y)) setFiscalYear(y)
      }
    }
    pickBudgetYear()
    return () => { cancelled = true }
  }, [companyId, selectedProjectId, projects])

  // -- Reset overrides --
  useEffect(() => {
    setMonthBudgetOverrides({})
    setEditMode(false)
  }, [selectedProjectId, selectedDonorId, fiscalYear])

  // -- Project dates & duration --
  useEffect(() => {
    if (!selectedProjectId) { setProjectStartDate(""); setProjectEndDate(""); return }
    const project = projects.find(p => p.id == selectedProjectId)
    if (!project) return
    setProjectStartDate(project.start_date || "")
    setProjectEndDate(project.end_date || "")
    if (project.start_date) {
      const start = new Date(project.start_date)
      if (isNaN(start.getTime())) return
      let end: Date
      if (project.end_date) {
        end = new Date(project.end_date)
        if (isNaN(end.getTime())) return
      } else {
        end = new Date(fiscalYear, 11, 31)
      }
      const months = (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth()) + 1
      if (months > 0) setProjectDuration(months)
    }
  }, [selectedProjectId, projects, fiscalYear])

  const saveProjectDates = async (field: "start_date" | "end_date", value: string) => {
    if (!selectedProjectId || !companyId) return
    if (field === "start_date") setProjectStartDate(value)
    else setProjectEndDate(value)
    await supabase
      .from("projects")
      .update({ [field]: value || null })
      .eq("id", selectedProjectId)
      .eq("company_id", companyId)
    setProjects(prev => prev.map(p => (p.id == selectedProjectId ? { ...p, [field]: value || null } : p)))
  }

  // -- 5. Load budgets + actuals (GL & month) --
  useEffect(() => {
    if (!companyId) { setData({}); setLoading(false); return }
    const canLoad = businessType !== "ngo" || selectedDonorId || selectedProjectId
    if (!canLoad) { setData({}); setLoading(false); return }
    setLoading(true)

    const baseParams = new URLSearchParams({ fiscalYear: String(fiscalYear) })
    if (selectedProjectId) baseParams.set("projectId", selectedProjectId)
    if (selectedDonorId) baseParams.set("donorId", selectedDonorId)
    if (filterLocationId) baseParams.set("locationId", filterLocationId)

    const glParams = new URLSearchParams(baseParams.toString())
    glParams.set("view", "gl")

    fetch(`/api/budgets/matrix?${glParams.toString()}`)
      .then(res => res.json())
      .then(glJson => {
        const newData: Record<string, Record<string, Record<string, { budget: number; actual: number }>>> = {}
        if (glJson.data) {
          glJson.data.forEach((row: any) => {
            if (!row.activity_id) return
            const actId = String(row.activity_id)
            const locId = String(row.location_id)
            const accId = String(row.account_id)
            if (!newData[actId]) newData[actId] = {}
            if (!newData[actId][locId]) newData[actId][locId] = {}
            newData[actId][locId][accId] = { budget: Number(row.budget) || 0, actual: Number(row.actual) || 0 }
          })
        }
        setData(newData)

        if (viewMode === "month") {
          const monthParams = new URLSearchParams(baseParams.toString())
          monthParams.set("view", "month")
          monthParams.set("duration", String(projectDuration))
          return fetch(`/api/budgets/matrix?${monthParams.toString()}`)
            .then(res => res.json())
            .then(monthJson => {
              const monthly: Record<string, Record<string, Record<number, number>>> = {}
              if (monthJson.data) {
                monthJson.data.forEach((row: any) => {
                  const actId = String(row.activity_id)
                  const locId = String(row.location_id)
                  const monthNum = row.month_num
                  if (!monthly[actId]) monthly[actId] = {}
                  if (!monthly[actId][locId]) monthly[actId][locId] = {}
                  monthly[actId][locId][monthNum] = Number(row.month_actual) || 0
                })
              }
              setMonthlyActuals(monthly)

              // Load real saved monthly budget rows (month IS NOT NULL) so we
              // know which rows already have a saved split vs. need the
              // default equal-split shown as a starting point.
              let savedQuery = supabase
                .from("budgets")
                .select("activity_id, location_id, account_id, month, budgeted_amount")
                .eq("company_id", companyId)
                .eq("project_id", Number(selectedProjectId))
                .eq("fiscal_year", fiscalYear)
                .not("month", "is", null)
              if (businessType === "ngo" && selectedDonorId) savedQuery = savedQuery.eq("donor_id", Number(selectedDonorId))
              savedQuery.then(({ data: savedRows }) => {
                // Kept separate per (activity, location, account) - each GL
                // line has its own independent monthly split, matching how
                // the GL view and validate_transaction_budget both work.
                const saved: Record<string, Record<string, Record<string, Record<number, number>>>> = {}
                if (savedRows) {
                  savedRows.forEach((row: any) => {
                    const actId = String(row.activity_id)
                    const locId = String(row.location_id)
                    const accId = String(row.account_id)
                    const monthNum = row.month
                    if (!saved[actId]) saved[actId] = {}
                    if (!saved[actId][locId]) saved[actId][locId] = {}
                    if (!saved[actId][locId][accId]) saved[actId][locId][accId] = {}
                    saved[actId][locId][accId][monthNum] = Number(row.budgeted_amount) || 0
                  })
                }
                setSavedMonthlyBudgets(saved)
                setLoading(false)
              })
            })
        } else {
          setLoading(false)
        }
      })
      .catch(() => setLoading(false))
  }, [companyId, fiscalYear, selectedProjectId, selectedDonorId, filterLocationId, businessType, viewMode, projectDuration])

  // -- Initial equal split for rows with no saved monthly data yet --
  // Runs once per (activity, location, account) that has an annual budget
  // but no existing monthly rows - splits equally, remainder on the last
  // month. Rows that already have saved monthly data are left untouched,
  // and this never overwrites a user's in-progress edits on re-render.
  useEffect(() => {
    if (viewMode !== "month") return
    setMonthBudgetOverrides(prev => {
      const next = { ...prev }
      for (const actId of Object.keys(data)) {
        for (const locId of Object.keys(data[actId])) {
          relevantAccounts.forEach(acc => {
            const accId = String(acc.id)
            const cell = data[actId]?.[locId]?.[accId]
            const annual = cell?.budget || 0
            if (annual === 0) return
            const hasSaved = !!savedMonthlyBudgets[actId]?.[locId]?.[accId]
            const hasOverride = !!next[actId]?.[locId]?.[accId]
            if (hasSaved || hasOverride) return
            const duration = projectDuration > 0 ? projectDuration : 1
            const base = Math.floor(annual / duration)
            const remainder = annual - base * duration
            if (!next[actId]) next[actId] = {}
            if (!next[actId][locId]) next[actId][locId] = {}
            if (!next[actId][locId][accId]) next[actId][locId][accId] = {}
            for (let i = 0; i < duration; i++) {
              const monthNum = i + 1
              next[actId][locId][accId][monthNum] = i === duration - 1 ? base + remainder : base
            }
          })
        }
      }
      return next
    })
  }, [data, viewMode, projectDuration, savedMonthlyBudgets])

  // -- Dynamic month labels --
  const projectMonths = useMemo(() => {
    const months: string[] = []
    if (!projectStartDate) return months
    const start = new Date(projectStartDate)
    if (isNaN(start.getTime())) return months
    for (let i = 0; i < projectDuration; i++) {
      const date = new Date(start.getFullYear(), start.getMonth() + i, 1)
      const monthName = date.toLocaleString("default", { month: "short" })
      const year = date.getFullYear()
      months.push(`${monthName} ${year}`)
    }
    return months
  }, [projectStartDate, projectDuration])

  const relevantAccounts = accounts

  const rowTotalBudget = (actId: string, locId: string) => {
    let total = 0
    relevantAccounts.forEach(acc => { const cell = data[actId]?.[locId]?.[String(acc.id)]; if (cell) total += cell.budget || 0 })
    return total
  }
  const rowTotalActual = (actId: string, locId: string) => {
    let total = 0
    relevantAccounts.forEach(acc => { const cell = data[actId]?.[locId]?.[String(acc.id)]; if (cell) total += cell.actual || 0 })
    return total
  }

  // Now keyed per (activity, location, account) - each GL line has its own
  // independent monthly split (confirmed: Staff Cost and Utilities are
  // separate budget lines, tracked separately in month view).
  const getMonthBudget = (actId: string, locId: string, accId: string, monthIdx: number) => {
    const monthNum = monthIdx + 1
    const override = monthBudgetOverrides[actId]?.[locId]?.[accId]?.[monthNum]
    if (override !== null && override !== undefined) return override
    const saved = savedMonthlyBudgets[actId]?.[locId]?.[accId]?.[monthNum]
    if (saved !== undefined) return saved
    const cell = data[actId]?.[locId]?.[accId]
    const annual = cell?.budget || 0
    const duration = projectDuration > 0 ? projectDuration : 12
    return Math.round(annual / duration)
  }

  const setMonthBudget = (actId: string, locId: string, accId: string, monthIdx: number, value: number) => {
    const monthNum = monthIdx + 1
    setMonthBudgetOverrides(prev => {
      const existingAct = prev[actId] || {}
      const existingLoc = existingAct[locId] || {}
      const existingAcc = existingLoc[accId] || {}
      return {
        ...prev,
        [actId]: {
          ...existingAct,
          [locId]: {
            ...existingLoc,
            [accId]: {
              ...existingAcc,
              [monthNum]: value,
            },
          },
        },
      }
    })
  }
  const monthRowTotal = (actId: string, locId: string, accId: string) => {
    let sum = 0
    for (let i = 0; i < projectDuration; i++) sum += getMonthBudget(actId, locId, accId, i)
    return sum
  }

  // A month is locked (read-only) once it's fully in the past relative to
  // today - only the current and future months can be edited.
  const isMonthLocked = (monthIdx: number) => {
    if (!projectStartDate) return false
    const start = new Date(projectStartDate)
    if (isNaN(start.getTime())) return false
    const monthDate = new Date(start.getFullYear(), start.getMonth() + monthIdx, 1)
    const now = new Date()
    const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1)
    return monthDate < currentMonthStart
  }

  // Variance for one (activity, location, account) row: annual budget minus
  // the sum of its monthly entries. Zero means fully allocated.
  const monthRowVariance = (actId: string, locId: string, accId: string) => {
    const cell = data[actId]?.[locId]?.[accId]
    const annual = cell?.budget || 0
    return annual - monthRowTotal(actId, locId, accId)
  }

  const updateCell = (accountId: string, activityId: string, locationId: string, amount: number) => {
    setData(prev => {
      const updated = { ...prev }
      if (!updated[activityId]) updated[activityId] = {}
      if (!updated[activityId][locationId]) updated[activityId][locationId] = {}
      const existing = updated[activityId][locationId][accountId] || { budget: 0, actual: 0 }
      updated[activityId][locationId] = { ...updated[activityId][locationId], [accountId]: { ...existing, budget: amount } }
      return updated
    })
  }

  const addLocationRow = (activityId: string, locationId: string) => {
    if (!locationId) return
    setData(prev => {
      const updated = { ...prev }
      if (!updated[activityId]) updated[activityId] = {}
      if (!updated[activityId][locationId]) updated[activityId][locationId] = {}
      return updated
    })
  }

  const handleSave = async () => {
    if (!companyId || !canEdit) return
    if (!selectedProjectId && !selectedDonorId) { setFlash("Please select a Project or Donor first."); return }
    setSaving(true); setFlash("")
    const uniqueKeys = new Set<string>()
    const rowsToInsert: any[] = []
    for (const activityId of Object.keys(data)) {
      for (const locationId of Object.keys(data[activityId])) {
        for (const accountId of Object.keys(data[activityId][locationId])) {
          const budget = data[activityId][locationId][accountId].budget
          const key = `${accountId}|${activityId}|${locationId}|${selectedDonorId || 'no-donor'}|${fiscalYear}`
          if (uniqueKeys.has(key)) continue
          uniqueKeys.add(key)
          rowsToInsert.push({ account_id: parseInt(accountId), activity_id: activityId, location_id: locationId, budgeted_amount: budget })
        }
      }
    }
    try {
      const res = await fetch('/api/budgets/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fiscalYear, projectId: selectedProjectId || null, donorId: selectedDonorId || null, rows: rowsToInsert }),
      })
      const result = await res.json()
      if (!result.success) { setFlash("Error: " + (result.error || "Failed")); setSaving(false); return }
      setFlash("Budget saved!")
      setSaving(false)
      setEditMode(false)
      setTimeout(() => setFlash(""), 4000)
    } catch (err: any) {
      setFlash("Error: " + err.message)
      setSaving(false)
    }
  }

  // Every (activity, location, account) row's monthly total must equal its
  // annual budget - no auto-fixing, the user resolves any difference.
  const getMonthlyMismatches = () => {
    const mismatches: { actId: string; locId: string; accId: string; diff: number }[] = []
    for (const actId of Object.keys(data)) {
      for (const locId of Object.keys(data[actId])) {
        relevantAccounts.forEach(acc => {
          const accId = String(acc.id)
          const cell = data[actId]?.[locId]?.[accId]
          const annual = cell?.budget || 0
          if (annual === 0) return
          const diff = monthRowVariance(actId, locId, accId)
          if (Math.abs(diff) > 0.01) mismatches.push({ actId, locId, accId, diff })
        })
      }
    }
    return mismatches
  }

  const handleSaveMonthly = async () => {
    if (!selectedProjectId || !canEdit) return
    const mismatches = getMonthlyMismatches()
    if (mismatches.length > 0) {
      setFlash(`Please allocate the full budget across months - ${mismatches.length} row(s) still have a difference.`)
      return
    }
    setMonthlySaving(true)
    setFlash("")
    const rows: any[] = []
    for (const actId of Object.keys(data)) {
      for (const locId of Object.keys(data[actId])) {
        relevantAccounts.forEach(acc => {
          const accId = String(acc.id)
          const cell = data[actId]?.[locId]?.[accId]
          if (!cell || (cell.budget || 0) === 0) return
          for (let i = 0; i < projectDuration; i++) {
            const amount = getMonthBudget(actId, locId, accId, i)
            rows.push({ activity_id: parseInt(actId), location_id: parseInt(locId), account_id: parseInt(accId), month: i + 1, budgeted_amount: amount })
          }
        })
      }
    }
    const annualTotals = Object.keys(data).flatMap(actId =>
      Object.keys(data[actId]).flatMap(locId =>
        relevantAccounts
          .filter(acc => (data[actId][locId]?.[String(acc.id)]?.budget || 0) > 0)
          .map(acc => ({
            activity_id: parseInt(actId),
            location_id: parseInt(locId),
            account_id: acc.id,
            annual_amount: data[actId][locId][String(acc.id)].budget,
          }))
      )
    )
    try {
      const res = await fetch('/api/budgets/monthly-save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: selectedProjectId, fiscalYear, donorId: selectedDonorId || null, rows, annualTotals }),
      })
      const result = await res.json()
      if (!result.success) { setFlash("Error: " + (result.error || "Failed")); setMonthlySaving(false); return }
      setMonthlyVerified(result.monthlyVerified !== false)
      setFlash(result.monthlyVerified === false ? "Monthly budget saved, but other budget lines still need a complete monthly split." : "Monthly budget confirmed and saved!")
      setTimeout(() => setFlash(""), 4000)
    } catch (err: any) {
      setFlash("Error: " + err.message)
    }
    setMonthlySaving(false)
  }

  const handleSubmitForApproval = async () => {
    if (!selectedProjectId || !canEdit) return
    try {
      const res = await fetch('/api/budgets/submit-for-approval', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: selectedProjectId, fiscalYear }),
      })
      const result = await res.json()
      if (!result.success) { setFlash("Error: " + (result.error || "Failed")); return }
      setBudgetStatus('pending_approval')
      setFlash("Budget sent for approval!")
      setTimeout(() => setFlash(""), 4000)
    } catch (err: any) { setFlash("Error: " + err.message) }
  }

  const handleApprove = async () => {
    if (!selectedProjectId || role !== 'admin') return
    try {
      const res = await fetch('/api/budgets/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: selectedProjectId, fiscalYear }),
      })
      const result = await res.json()
      if (!result.success) { setFlash("Error: " + (result.error || "Failed")); return }
      setBudgetStatus('approved')
      setFlash("Budget approved successfully!")
      setTimeout(() => setFlash(""), 4000)
    } catch (err: any) { setFlash("Error: " + err.message) }
  }
  const handleReject = async () => {
    if (!selectedProjectId || role !== 'admin' || !rejectComment.trim()) return
    setRejecting(true)
    try {
      const res = await fetch('/api/budgets/reject', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: selectedProjectId, fiscalYear, reason: rejectComment }),
      })
      const result = await res.json()
      if (!result.success) { setFlash("Error: " + (result.error || "Failed")); setRejecting(false); return }
      setBudgetStatus('draft')
      setRejectionReason(rejectComment)
      setShowRejectModal(false)
      setRejectComment("")
      setFlash("Budget rejected and returned to draft.")
      setTimeout(() => setFlash(""), 4000)
    } catch (err: any) { setFlash("Error: " + err.message) }
    setRejecting(false)
  }

  const exportExcel = () => {
    const rows: any[] = []
    for (const actId of Object.keys(data)) {
      for (const locId of Object.keys(data[actId])) {
        const actName = allActivities.find(a => a.id == actId)?.name || actId
        const locName = locations.find(l => l.id == locId)?.name || locId
        const row: any = { "Activity / Location": `${actName} - ${locName}` }
        let rowBudget = 0, rowActual = 0
        relevantAccounts.forEach(acc => {
          const cell = data[actId][locId]?.[acc.id] || { budget: 0, actual: 0 }
          row[`${acc.code} Budget`] = cell.budget
          row[`${acc.code} Actual`] = cell.actual
          row[`${acc.code} Var`] = cell.budget - cell.actual
          rowBudget += cell.budget
          rowActual += cell.actual
        })
        row["Total Budget"] = rowBudget
        row["Total Actual"] = rowActual
        row["Total Var"] = rowBudget - rowActual
        rows.push(row)
      }
    }
    const ws = XLSX.utils.json_to_sheet(rows)
    sheetDates(ws)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, "Budget vs Actual")
    XLSX.writeFile(wb, `budget_vs_actual_${fiscalYear}.xlsx`)
  }

  const exportPDF = async () => {
    const pdfRows: any[] = []
    let pdfGrandBudget = 0, pdfGrandActual = 0
    for (const actId of Object.keys(data)) {
      const actName = allActivities.find(a => a.id == actId)?.name || actId
      pdfRows.push({ activity: actName, location: "", accountCode: "", accountName: "", budget: 0, actual: 0, isHeading: true })
      let actBudget = 0, actActual = 0
      for (const locId of Object.keys(data[actId])) {
        const locName = locations.find(l => l.id == locId)?.name || locId
        relevantAccounts.forEach(acc => {
          const cell = data[actId][locId]?.[String(acc.id)]
          if (!cell || (cell.budget === 0 && cell.actual === 0)) return
          pdfRows.push({ activity: actName, location: locName, accountCode: acc.code, accountName: acc.name, budget: cell.budget, actual: cell.actual })
          actBudget += cell.budget; actActual += cell.actual
        })
      }
      pdfRows.push({ activity: actName, location: "", accountCode: "", accountName: "", budget: actBudget, actual: actActual, isSubtotal: true })
      pdfGrandBudget += actBudget; pdfGrandActual += actActual
    }
    pdfRows.push({ activity: "", location: "", accountCode: "", accountName: "", budget: pdfGrandBudget, actual: pdfGrandActual, isGrandTotal: true })

    const projectName = projects.find(p => p.id == selectedProjectId)?.name || ""
    const donorName = donors.find(d => d.id == selectedDonorId)?.name || ""

    const contact = await fetchCompanyContact(supabase, companyId)
    const doc = await generateBudgetVsActualPDF({
      companyName: companyName || "OneAccounts",
      companyTagline: companyTagline || "",
      ...contact,
      logoUrl: logoUrl || null,
      projectName,
      donorName,
      periodStart: projectStartDate,
      periodEnd: projectEndDate,
      rows: pdfRows,
    })
    doc.save(`Budget_vs_Actual_${projectName.replace(/\s+/g, '_')}.pdf`)
  }

  const handleBudgetImport = async () => {
    if (!budgetImportFile || !selectedProjectId || (businessType === "ngo" && !selectedDonorId)) {
      setFlash("Please select a project and donor (if NGO) before importing.")
      return
    }
    setImportingBudget(true)
    const reader = new FileReader()
    reader.onload = async (e) => {
      const data = e.target?.result
      const workbook = XLSX.read(data, { type: 'binary' })
      const sheet = workbook.Sheets[workbook.SheetNames[0]]
      const rows = XLSX.utils.sheet_to_json(sheet)
      let inserted = 0
      for (const row of rows as any[]) {
        const { Activity, Location, AccountCode, BudgetAmount } = row
        if (Activity && Location && AccountCode && BudgetAmount) {
          const { data: act } = await supabase
            .from("activities")
            .select("id, project_id")
            .eq("company_id", companyId)
            .ilike("name", Activity)
            .maybeSingle()
          if (!act) continue
          let isLinked = false
          if (act.project_id == selectedProjectId) isLinked = true
          else {
            const { data: junction } = await supabase
              .from("activity_projects")
              .select("id")
              .eq("activity_id", act.id)
              .eq("project_id", selectedProjectId)
              .maybeSingle()
            if (junction) isLinked = true
          }
          if (!isLinked) continue
          const { data: loc } = await supabase.from("locations").select("id").eq("company_id", companyId).ilike("name", Location).maybeSingle()
          const { data: acc } = await supabase.from("accounts").select("id").eq("company_id", companyId).eq("code", AccountCode).single()
          if (act && loc && acc) {
            await supabase.from("budgets").upsert({
              company_id: companyId, account_id: acc.id, project_id: selectedProjectId,
              activity_id: act.id, location_id: loc.id,
              donor_id: businessType === "ngo" ? selectedDonorId : null,
              fiscal_year: fiscalYear, month: null, budgeted_amount: parseFloat(BudgetAmount)
            }, { onConflict: "company_id,account_id,project_id,activity_id,location_id,donor_id,fiscal_year,month" })
            inserted++
          }
        }
      }
      setFlash(`Imported ${inserted} budget rows!`)
      setImportingBudget(false)
      setBudgetImportFile(null)
      window.location.reload()
    }
    reader.readAsBinaryString(budgetImportFile)
  }

  const displayActivities = filterActivityId ? allActivities.filter(a => a.id == filterActivityId) : allActivities

  let grandBudget = 0, grandActual = 0
  for (const actId of Object.keys(data)) for (const locId of Object.keys(data[actId])) {
    for (const accId of Object.keys(data[actId][locId])) {
      if (relevantAccounts.some(a => String(a.id) === accId)) {
        grandBudget += data[actId][locId][accId].budget || 0
        grandActual += data[actId][locId][accId].actual || 0
      }
    }
  }
  const grandVariance = grandBudget - grandActual

  const isApproved = budgetStatus === "approved"
  const isPendingApproval = budgetStatus === "pending_approval"
  const canEditBudget = isApproved ? (role === "admin") : canEdit

  if (roleLoading || !role) return <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading...</div>
  if (!canView) return <div style={{ padding: 24, textAlign: "center", color: "var(--text)" }}><h2>Access Denied</h2></div>

  return (
    <div style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .budget-shell { max-width: 100%; overflow-x: auto; }
        .filter-bar { display: flex; gap: 10px; margin: 16px 0; flex-wrap: wrap; align-items: center; }
        .filter-select {
          padding: 8px 12px; border: 1px solid var(--border); border-radius: 8px; font-size: 13px;
          background: var(--card); color: var(--text);
        }
        .table { border-collapse: collapse; width: 100%; font-size: 11px; background: var(--card); }
        .table th, .table td { border: 1px solid var(--border); padding: 4px 6px; text-align: center; color: var(--text); }
        .table th { background: var(--card-hover); color: var(--text-muted); }
        .act-header td { background: var(--card-hover); font-weight: 700; text-align: left; padding: 6px; color: var(--text); }
        .sub-header th { background: var(--card-hover); font-weight: 600; font-size: 9px; color: var(--text-muted); }
        .input-budget {
          width: 70px; text-align: right; border: 1px solid var(--border); border-radius: 4px;
          padding: 2px 4px; font-size: 10px; background: var(--bg); color: var(--text);
        }
        .total-row td { font-weight: 700; background: var(--card-hover); color: var(--text); }
        .btn-primary {
          display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 8px;
          font-size: 13px; font-weight: 600; cursor: pointer; border: none;
          background: var(--primary); color: var(--primary-text); transition: all 0.15s; white-space: nowrap;
        }
        .btn-primary:hover { background: var(--primary-hover); }
        .btn-outline {
          display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 8px;
          font-size: 13px; font-weight: 600; cursor: pointer; background: transparent;
          border: 1.5px solid var(--border); color: var(--text-muted); transition: all 0.15s; white-space: nowrap;
        }
        .btn-outline:hover { background: var(--card-hover); }
        .btn-sm { padding: 6px 12px; font-size: 12px; }
        h2, h1 { color: var(--text); }
        p { color: var(--text-muted); }
        input[type="number"]::-webkit-inner-spin-button, input[type="number"]::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
        input[type="number"] { -moz-appearance: textfield; }
        .message-bar {
          background: var(--card); border: 1px solid var(--border); padding: 10px 14px;
          border-radius: 8px; margin-bottom: 12px; font-size: 13px;
        }
        .message-bar.success { border-color: var(--success); color: var(--success); }
        .message-bar.error { border-color: var(--danger); color: var(--danger); }
        .warning-row td { background: #FFF5F5; color: var(--danger); font-size: 11px; font-weight: 500; text-align: left; }
        .tfoot td { background: var(--card-hover); font-weight: 700; }
        .heading-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
        .dates-row { display: flex; gap: 12px; align-items: center; margin-bottom: 12px; }
      `}</style>

      <div className="budget-shell">
        {/* ------- Row 1: Heading + Approve button (right) ------- */}
        <div className="heading-row">
          <div>
            <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>Budget vs Actuals</h1>
            <p style={{ fontSize: 13, marginTop: 2 }}>
              {businessType === "ngo"
                ? "Enter budgets per Project, Donor, Activity, and Location"
                : "Enter budgets per Project, Activity, and Location"}
            </p>
          </div>
          {/* Approve / Reject / Send for Approval button */}
          {viewMode === "gl" && selectedProjectId && canEditBudget && budgetStatus !== "approved" && (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
              <div style={{ display: "flex", gap: 8 }}>
                {budgetStatus === "draft" && (
                  <button
                    className="btn-outline"
                    onClick={handleSubmitForApproval}
                    disabled={!monthlyVerified}
                  >
                    <Send size={14} /> Send for Approval
                  </button>
                )}
                {isPendingApproval && role === "admin" && (
                  <>
                    <button className="btn-outline" onClick={() => setShowRejectModal(true)} style={{ color: "var(--danger)", borderColor: "var(--danger)" }}>
                      <X size={14} /> Reject
                    </button>
                    <button className="btn-primary" onClick={handleApprove}>
                      <CheckCircle size={14} /> Approve Budget
                    </button>
                  </>
                )}
              </div>
              {budgetStatus === "draft" && !monthlyVerified && (
                <span style={{ fontSize: 11, color: "var(--warning)", fontWeight: 600, maxWidth: 260, textAlign: "right" }}>
                  Please review and confirm the monthly budget split (View by: Month) before submitting for approval.
                </span>
              )}
            </div>
          )}
        </div>

        {/* ------- Row 2: Filters (Year, Project, Activities, Locations, GL/Month, Excel, PDF right-aligned) ------- */}
        <div className="filter-bar" style={{ justifyContent: "space-between" }}>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <select className="filter-select" value={fiscalYear} disabled title="A project's budget year is fixed when its budget is first saved" onChange={() => {}}>
              <option value={fiscalYear}>Budget year {fiscalYear}</option>
            </select>
            <select className="filter-select" value={selectedProjectId} onChange={e => { setSelectedProjectId(e.target.value); setFilterActivityId("") }}>
              <option value="">-- Select Project --</option>
              {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select className="filter-select" value={filterActivityId} onChange={e => setFilterActivityId(e.target.value)}>
              <option value="">All Activities</option>
              {allActivities.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
            {/* ✅ Now sourced from the project-scoped `locations` list, not
                the raw unfiltered master list — so once a project/site is
                selected, only that site's zones (plus any global/unlinked
                locations) show up here. */}
            <select className="filter-select" value={filterLocationId} onChange={e => setFilterLocationId(e.target.value)}>
              <option value="">All Locations</option>
              {locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <select
              className="filter-select"
              value={viewMode}
              onChange={e => {
                const newMode = e.target.value as "gl" | "month"
                if (newMode === "month" && editMode) {
                  setFlash("Please save the GL budget before switching to month view.")
                  return
                }
                setViewMode(newMode)
              }}
            >
              <option value="gl">View by: GL</option>
              <option value="month">View by: Month</option>
            </select>
            {viewMode === "month" && (
              <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                {projectDuration} month{projectDuration !== 1 ? "s" : ""}
              </span>
            )}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn-outline btn-sm" onClick={exportExcel}><Download size={14} /> Excel</button>
            <button className="btn-outline btn-sm" onClick={exportPDF}><Download size={14} /> PDF</button>
            {selectedProjectId && (
              <button className="btn-outline btn-sm" onClick={() => setShowHistory(v => !v)}>
                <History size={14} /> History
              </button>
            )}
          </div>
        </div>

        {/* ------- Row 3: Project dates + Edit button (right-aligned) ------- */}
        {selectedProjectId && (
          <div className="dates-row" style={{ justifyContent: "space-between" }}>
            <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <label style={{ fontSize: 12, color: "var(--text-muted)", whiteSpace: "nowrap" }}>Start Date:</label>
                <input type="date" className="filter-select" style={{ width: 140 }} value={projectStartDate} onChange={e => saveProjectDates("start_date", e.target.value)} />
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <label style={{ fontSize: 12, color: "var(--text-muted)", whiteSpace: "nowrap" }}>End Date:</label>
                <input type="date" className="filter-select" style={{ width: 140 }} value={projectEndDate} onChange={e => saveProjectDates("end_date", e.target.value)} />
              </div>
              {(projectStartDate || projectEndDate) && (
                <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  ({projectDuration} month{projectDuration !== 1 ? "s" : ""})
                </span>
              )}
              {isApproved && <span style={{ fontSize: 12, fontWeight: 600, color: "var(--success)" }}>✓ Approved</span>}
              {isPendingApproval && <span style={{ fontSize: 12, fontWeight: 600, color: "var(--warning)" }}>⏳ Pending Approval</span>}
              {!isApproved && !isPendingApproval && budgetStatus === "draft" && (
                <span style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)" }}>Draft</span>
              )}
            </div>
            {/* Edit Budget button - only when not editing and user can edit */}
            {!editMode && canEditBudget && (
              <button className="btn-outline" onClick={() => setEditMode(true)}>
                <Edit size={14} /> Edit Budget
              </button>
            )}
            {/* Locked message - shown when approved and current user is not admin */}
            {!editMode && !canEditBudget && isApproved && (
              <span style={{ fontSize: 12, color: "var(--text-muted)", fontStyle: "italic" }}>
                This budget is approved. Only an admin can edit it.
              </span>
            )}
          </div>
        )}

        {showHistory && selectedProjectId && (
          <div style={{
            background: "var(--card)", border: "1px solid var(--border)", borderRadius: 10,
            padding: "12px 16px", marginBottom: 16,
          }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text)", marginBottom: 8 }}>
              Budget Change History
            </div>
            <BudgetHistory
              recordId={`${selectedProjectId}_${fiscalYear}`}
              activities={allActivities}
              locations={locations}
              accounts={accounts}
            />
          </div>
        )}

        {budgetStatus === "draft" && rejectionReason && (
          <div className="message-bar error" style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
            <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>Budget was rejected:</strong> {rejectionReason}
            </div>
          </div>
        )}
        {flash && (
          <div className={`message-bar ${flash.startsWith("Error") || flash.startsWith("Please") ? "error" : "success"}`}>
            {flash}
          </div>
        )}

        {/* ------- Table content unchanged ------- */}
        {(!selectedProjectId && !selectedDonorId) ? (
          <div style={{ textAlign: "center", padding: 40, color: "var(--text-muted)" }}>
            {businessType === "ngo" ? "Please select Project and/or Donor to display the budget matrix." : "Please select a Project to display the budget matrix."}
          </div>
        ) : loading ? (
          <div style={{ textAlign: "center", padding: 40, color: "var(--text-muted)" }}>Loading budgets & actuals...</div>
        ) : displayActivities.length === 0 ? (
          <div style={{ textAlign: "center", padding: 40, color: "var(--text-muted)" }}>No Activities found for this project. Create them in Settings.</div>
        ) : viewMode === "gl" ? (
          // GL view table (same as before, unchanged)
          relevantAccounts.length === 0 ? (
            <div style={{ textAlign: "center", padding: 40, color: "var(--text-muted)" }}>No budget accounts found.</div>
          ) : (
            <>
              <table className="table">
                <thead>
                  <tr>
                    <th rowSpan={2} style={{ width: 120 }}>Activity / Location</th>
                    {relevantAccounts.map(acc => (
                      <th key={acc.id} colSpan={3} style={{ fontSize: 10 }}>{acc.code}<br/>{acc.name}</th>
                    ))}
                    <th colSpan={3} style={{ fontSize: 10 }}>TOTAL</th>
                  </tr>
                  <tr className="sub-header">
                    {relevantAccounts.map(acc => (
                      <Fragment key={acc.id}><th>Budget</th><th>Actual</th><th>Var</th></Fragment>
                    ))}
                    <th>Budget</th><th>Actual</th><th>Var</th>
                  </tr>
                </thead>
                <tbody>
                  {displayActivities.map(act => {
                    const actData = data[act.id] || {}
                    const locationsInAct = Object.keys(actData)
                    let actTotalBudget = 0, actTotalActual = 0
                    locationsInAct.forEach(lid => {
                      relevantAccounts.forEach(acc => {
                        const cell = actData[lid]?.[String(acc.id)]
                        if (cell) { actTotalBudget += cell.budget || 0; actTotalActual += cell.actual || 0 }
                      })
                    })
                    return (
                      <Fragment key={act.id}>
                        <tr className="act-header"><td colSpan={1 + relevantAccounts.length * 3 + 3}>{act.name}</td></tr>
                        {locationsInAct.map(lid => {
                          const loc = locations.find(l => l.id == lid)
                          let rowBudget = 0, rowActual = 0
                          return (
                            <tr key={lid}>
                              <td style={{ fontWeight: 600, textAlign: "left", paddingLeft: 16, color: "var(--text)" }}>{loc?.name || lid}</td>
                              {relevantAccounts.map(acc => {
                                const cell = actData[lid]?.[String(acc.id)] || { budget: 0, actual: 0 }
                                rowBudget += cell.budget
                                rowActual += cell.actual
                                const variance = cell.budget - cell.actual
                                return (
                                  <Fragment key={acc.id}>
                                    <td><input className="input-budget" type="number" min="0" step="100" value={cell.budget || ""} onChange={e => updateCell(String(acc.id), act.id, lid, Number(e.target.value))} disabled={!canEditBudget || !editMode} placeholder="0" /></td>
                                    <td style={{ fontSize: 10, color: "var(--text)" }}>{cell.actual.toLocaleString()}</td>
                                    <td style={{ fontSize: 10, fontWeight: 600, color: variance < 0 ? "var(--danger)" : variance > 0 ? "var(--success)" : "var(--text-muted)" }}>{variance === 0 ? "-" : (variance > 0 ? "+" : "") + variance.toLocaleString()}</td>
                                  </Fragment>
                                )
                              })}
                              <td style={{ fontWeight: 600 }}>{rowBudget.toLocaleString()}</td>
                              <td style={{ fontWeight: 600 }}>{rowActual.toLocaleString()}</td>
                              <td style={{ fontWeight: 600, color: (rowBudget - rowActual) < 0 ? "var(--danger)" : (rowBudget - rowActual) > 0 ? "var(--success)" : "var(--text-muted)" }}>{(rowBudget - rowActual) === 0 ? "-" : (rowBudget - rowActual > 0 ? "+" : "") + (rowBudget - rowActual).toLocaleString()}</td>
                            </tr>
                          )
                        })}
                        <tr>
                          <td>
                            {/* ✅ "+ Add Location" now offers only this project's
                                zones (plus global ones) — was previously every
                                location in the whole company. */}
                            <select style={{ width: "100%", padding: "2px 4px", fontSize: 10 }} value="" onChange={e => { if (e.target.value) addLocationRow(act.id, e.target.value) }}>
                              <option value="">+ Add Location</option>
                              {locations.filter(l => !locationsInAct.includes(l.id.toString())).map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                            </select>
                          </td>
                          <td colSpan={relevantAccounts.length * 3 + 3}></td>
                        </tr>
                        <tr className="total-row">
                          <td style={{ textAlign: "left", paddingLeft: 16 }}>Sub Total</td>
                          {relevantAccounts.map(acc => {
                            let sb = 0, sa = 0
                            locationsInAct.forEach(lid => {
                              const cell = actData[lid]?.[String(acc.id)]
                              if (cell) { sb += cell.budget || 0; sa += cell.actual || 0 }
                            })
                            const sv = sb - sa
                            return (
                              <Fragment key={acc.id}>
                                <td>{sb.toLocaleString()}</td><td>{sa.toLocaleString()}</td>
                                <td style={{ color: sv < 0 ? "var(--danger)" : sv > 0 ? "var(--success)" : "var(--text-muted)" }}>{sv === 0 ? "-" : (sv > 0 ? "+" : "") + sv.toLocaleString()}</td>
                              </Fragment>
                            )
                          })}
                          <td>{actTotalBudget.toLocaleString()}</td><td>{actTotalActual.toLocaleString()}</td>
                          <td style={{ color: (actTotalBudget - actTotalActual) < 0 ? "var(--danger)" : (actTotalBudget - actTotalActual) > 0 ? "var(--success)" : "var(--text-muted)" }}>{(actTotalBudget - actTotalActual) === 0 ? "-" : (actTotalBudget - actTotalActual > 0 ? "+" : "") + (actTotalBudget - actTotalActual).toLocaleString()}</td>
                        </tr>
                      </Fragment>
                    )
                  })}
                  <tr className="total-row" style={{ fontSize: 12 }}>
                    <td>GRAND TOTAL</td>
                    {relevantAccounts.map(acc => {
                      let gb = 0, ga = 0
                      for (const actId of Object.keys(data)) for (const locId of Object.keys(data[actId])) {
                        const cell = data[actId][locId]?.[String(acc.id)]
                        if (cell) { gb += cell.budget || 0; ga += cell.actual || 0 }
                      }
                      const gv = gb - ga
                      return (
                        <Fragment key={acc.id}>
                          <td>{gb.toLocaleString()}</td><td>{ga.toLocaleString()}</td>
                          <td style={{ color: gv < 0 ? "var(--danger)" : gv > 0 ? "var(--success)" : "var(--text-muted)" }}>{gv === 0 ? "-" : (gv > 0 ? "+" : "") + gv.toLocaleString()}</td>
                        </Fragment>
                      )
                    })}
                    <td>{grandBudget.toLocaleString()}</td><td>{grandActual.toLocaleString()}</td>
                    <td style={{ color: grandVariance < 0 ? "var(--danger)" : grandVariance > 0 ? "var(--success)" : "var(--text-muted)" }}>{grandVariance === 0 ? "-" : (grandVariance > 0 ? "+" : "") + grandVariance.toLocaleString()}</td>
                  </tr>
                </tbody>
              </table>
              <div style={{ display: 'flex', gap: 10, marginTop: 16 }}>
                {canEditBudget && editMode && (
                  <>
                    <button className="btn-primary" onClick={handleSave} disabled={saving}>{saving ? "Saving..." : "Save Budget"}</button>
                    <button className="btn-primary" onClick={() => document.getElementById('budget-file-input')?.click()}><Upload size={14} /> Import Budget</button>
                    <input id="budget-file-input" type="file" accept=".xlsx,.xls" style={{ display: 'none' }} onChange={e => setBudgetImportFile(e.target.files?.[0] || null)} />
                    {budgetImportFile && <button className="btn-primary" onClick={handleBudgetImport} disabled={importingBudget}>Start Import</button>}
                  </>
                )}
              </div>
            </>
          )
        ) : (
          // Month view - real load/save, per (activity, location, account) row
          relevantAccounts.length === 0 ? (
            <div style={{ textAlign: "center", padding: 40, color: "var(--text-muted)" }}>No budget accounts found.</div>
          ) : (
            <>
              <table className="table">
                <thead>
                  <tr>
                    <th style={{ width: 110 }}>Activity / Location</th>
                    <th style={{ width: 140 }}>Account</th>
                    {projectMonths.map((m, i) => (
                      <th key={i} style={{ fontSize: 9, opacity: isMonthLocked(i) ? 0.5 : 1 }}>
                        {m}{isMonthLocked(i) ? " (locked)" : ""}
                      </th>
                    ))}
                    <th style={{ fontSize: 10 }}>Annual</th>
                    <th style={{ fontSize: 10 }}>Variance</th>
                  </tr>
                </thead>
                <tbody>
                  {displayActivities.map(act => {
                    const actData = data[act.id] || {}
                    const locationsInAct = Object.keys(actData)
                    return (
                      <Fragment key={act.id}>
                        <tr className="act-header"><td colSpan={4 + projectDuration}>{act.name}</td></tr>
                        {locationsInAct.flatMap(lid => {
                          const loc = locations.find(l => l.id == lid)
                          return relevantAccounts
                            .filter(acc => (actData[lid]?.[String(acc.id)]?.budget || 0) > 0)
                            .map(acc => {
                              const accId = String(acc.id)
                              const annual = actData[lid]?.[accId]?.budget || 0
                              const monthTotal = monthRowTotal(act.id, lid, accId)
                              const variance = monthRowVariance(act.id, lid, accId)
                              return (
                                <tr key={`${lid}_${accId}`}>
                                  <td style={{ fontWeight: 600, textAlign: "left", paddingLeft: 16, color: "var(--text)" }}>{loc?.name || lid}</td>
                                  <td style={{ fontSize: 10, textAlign: "left", color: "var(--text-muted)" }}>{acc.code} - {acc.name}</td>
                                  {Array.from({ length: projectDuration }).map((_, i) => {
                                    const locked = isMonthLocked(i)
                                    return (
                                      <td key={i}>
                                        <input
                                          className="input-budget"
                                          type="number"
                                          min="0"
                                          step="100"
                                          value={getMonthBudget(act.id, lid, accId, i) || ""}
                                          onChange={e => setMonthBudget(act.id, lid, accId, i, Number(e.target.value))}
                                          disabled={!canEditBudget || !editMode || locked}
                                          placeholder="0"
                                          style={{ width: 60, opacity: locked ? 0.5 : 1 }}
                                        />
                                      </td>
                                    )
                                  })}
                                  <td style={{ fontWeight: 600 }}>{annual.toLocaleString()}</td>
                                  <td style={{ fontWeight: 600, color: variance === 0 ? "var(--success)" : "var(--danger)" }}>
                                    {variance === 0 ? "OK" : (variance > 0 ? "+" : "") + variance.toLocaleString()}
                                  </td>
                                </tr>
                              )
                            })
                        })}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
              {canEditBudget && editMode && (
                <div style={{ display: 'flex', gap: 10, marginTop: 16, alignItems: "center" }}>
                  <button className="btn-primary" onClick={handleSaveMonthly} disabled={monthlySaving}>
                    {monthlySaving ? "Saving..." : "Save Monthly Budget"}
                  </button>
                  {getMonthlyMismatches().length > 0 && (
                    <span style={{ fontSize: 12, color: "var(--danger)", fontWeight: 600 }}>
                      {getMonthlyMismatches().length} row(s) not fully allocated - resolve the variance before saving.
                    </span>
                  )}
                  {monthlyVerified && getMonthlyMismatches().length === 0 && (
                    <span style={{ fontSize: 12, color: "var(--success)", fontWeight: 600 }}>Monthly budget confirmed</span>
                  )}
                </div>
              )}
            </>
          )
        )}
      </div>

      {showRejectModal && (
        <div style={{
          position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 100,
          display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
        }}>
          <div style={{
            background: "var(--card)", border: "1px solid var(--border)", borderRadius: 14,
            width: "100%", maxWidth: 480, padding: 24,
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
              <AlertTriangle size={18} color="#EF4444" />
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "var(--text)" }}>Reject Budget</h3>
            </div>
            <p style={{ fontSize: 13, color: "var(--text-muted)", marginBottom: 12 }}>
              Please explain what needs correction. This will be shown to the person who submitted the budget.
            </p>
            <textarea
              value={rejectComment}
              onChange={e => setRejectComment(e.target.value)}
              placeholder="e.g. Islamabad Utilities budget seems too high, please review"
              rows={4}
              style={{
                width: "100%", padding: 10, borderRadius: 8, border: "1.5px solid var(--border)",
                background: "var(--bg)", color: "var(--text)", fontSize: 13, fontFamily: "inherit", resize: "vertical",
              }}
            />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
              <button className="btn-outline" onClick={() => { setShowRejectModal(false); setRejectComment("") }}>Cancel</button>
              <button
                className="btn-primary"
                style={{ background: "var(--danger-solid)" }}
                onClick={handleReject}
                disabled={!rejectComment.trim() || rejecting}
              >
                {rejecting ? "Rejecting..." : "Reject Budget"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
