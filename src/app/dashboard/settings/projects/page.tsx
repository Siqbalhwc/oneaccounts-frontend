"use client"

import { sheetDates } from "@/lib/dates"
import { useState, useEffect } from "react"
import { createBrowserClient } from "@supabase/ssr"
import {
  Plus, Edit, Trash2, X, Upload, Search, ArrowUp, ArrowDown, ArrowUpDown,
  Save, CheckCircle2, AlertCircle, AlertTriangle, FolderKanban, Download,
} from "lucide-react"
import { useRole } from "@/contexts/RoleContext"
import * as XLSX from "xlsx"
import { getLabelSet, applyTagNames, type BusinessType } from "@/lib/labels"
import { usePlan } from "@/contexts/PlanContext"

interface Entity {
  id: number
  name: string
  is_active: boolean
  description?: string
  code?: string
  project_id?: number
  project_name?: string
  donor_id?: number | null
  donor_name?: string | null
}

async function getNextDonorCode(supabase: any, companyId: string, prefix: string): Promise<string> {
  const { data } = await supabase
    .from("donors")
    .select("code")
    .eq("company_id", companyId)
    .order("code", { ascending: false })
    .limit(50)

  let maxNum = 0
  if (data) {
    const re = new RegExp(`^${prefix}(\\d+)$`)
    for (const row of data) {
      const match = row.code?.match(re)
      if (match) {
        const n = parseInt(match[1], 10)
        if (!isNaN(n) && n > maxNum) maxNum = n
      }
    }
  }
  return `${prefix}${String(maxNum + 1).padStart(3, "0")}`
}

export default function ProjectsPage() {
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  const { role, loading: roleLoading } = useRole()
  const { hasFeature, loading: planLoading } = usePlan()
  const canEdit = role === "admin" || role === "accountant"
  const canView = role === "admin" || role === "accountant"

  const [activeTab, setActiveTab] = useState<"projects" | "locations" | "activities" | "donors">("projects")
  const [items, setItems] = useState<Entity[]>([])
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [editingItem, setEditingItem] = useState<Entity | null>(null)
  const [deleteId, setDeleteId] = useState<number | null>(null)
  const [flash, setFlash] = useState("")
  const [formName, setFormName] = useState("")
  const [formDesc, setFormDesc] = useState("")
  const [formCode, setFormCode] = useState("")
  const [formActive, setFormActive] = useState(true)
  const [formProjectId, setFormProjectId] = useState<number | null>(null)   // single project
  const [formDonorId, setFormDonorId] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [companyId, setCompanyId] = useState<string>("")
  const [businessType, setBusinessType] = useState<string>("")
  const [tagNames, setTagNames] = useState<{ location: string; activity: string }>({ location: "", activity: "" })
  const [projects, setProjects] = useState<any[]>([])
  const [locations, setLocations] = useState<any[]>([])
  const [donors, setDonors] = useState<any[]>([])

  const [search, setSearch] = useState("")
  const [sortField, setSortField] = useState<string>("name")
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc")

  const [activityProjectFilter, setActivityProjectFilter] = useState<string>("")
  const [locationProjectFilter, setLocationProjectFilter] = useState<string>("")

  const [showImportModal, setShowImportModal] = useState(false)
  const [importType, setImportType] = useState<"donor" | "project" | "location" | "activity">("donor")
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importing, setImporting] = useState(false)
  const [importErrors, setImportErrors] = useState<string[]>([])

  // ── Dynamic labels, driven by business_type (NGO: Donor/Project/Activity/Location,
  // Construction: Investor/Site/Cost Code/Site Zone, etc.) ──
  // Optional-tags mode: Trading / Service companies with the "analytic_tags" feature.
  // Only Locations and Activities, nothing mandatory, no Project / Donor. NGO and Construction are unchanged.
  const tagMode = hasFeature("analytic_tags") && businessType !== "" && businessType !== "ngo" && businessType !== "construction"
  const baseLabels = getLabelSet(businessType as BusinessType)
  const labels = tagMode ? applyTagNames(baseLabels, tagNames.location, tagNames.activity) : baseLabels
  const donorCodePrefix = businessType === "construction" ? "INV-" : "DON-"

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      const cid = (user?.app_metadata as any)?.company_id || '00000000-0000-0000-0000-000000000001'
      setCompanyId(cid)

      supabase.from("companies").select("business_type, location_label, activity_label").eq("id", cid).single()
        .then(({ data }) => { if (data) { setBusinessType(data.business_type || ""); setTagNames({ location: (data as any).location_label || "", activity: (data as any).activity_label || "" }) } })

      supabase.from("projects").select("id,name").eq("company_id", cid).order("name")
        .then(r => r.data && setProjects(r.data))
      supabase.from("locations").select("id,name").eq("company_id", cid).order("name")
        .then(r => r.data && setLocations(r.data))
      supabase.from("donors").select("id,name").eq("company_id", cid).order("name")
        .then(r => r.data && setDonors(r.data))
    })
  }, [])

  const fetchData = async () => {
    if (!companyId) return
    setLoading(true)
    if (activeTab === "projects") {
      const { data } = await supabase
        .from("projects")
        .select("*, donors(name)")
        .eq("company_id", companyId)
        .is("deleted_at", null)
        .order("name")
      if (data) setItems(data.map((p: any) => ({ ...p, donor_id: p.donor_id, donor_name: p.donors?.name || null })))
      else setItems([])
    } else if (activeTab === "locations") {
      let query = supabase
        .from("locations")
        .select("*, projects(name)")
        .eq("company_id", companyId)
        .is("deleted_at", null)
      if (locationProjectFilter) {
        query = query.eq("project_id", Number(locationProjectFilter))
      }
      const { data } = await query.order("name")
      if (data) setItems(data.map((l: any) => ({ ...l, project_name: l.projects?.name || null })))
      else setItems([])
    } else if (activeTab === "donors") {
      const { data } = await supabase.from("donors").select("*").eq("company_id", companyId).is("deleted_at", null).order("name")
      setItems(data || [])
    } else { // activities - now uses single project_id directly
      let query = supabase
        .from("activities")
        .select(tagMode ? "id, name, is_active, project_id, projects(name)" : "id, name, is_active, project_id, projects!inner(name)")
        .eq("company_id", companyId)
        .is("deleted_at", null)

      if (activityProjectFilter) {
        query = query.eq("project_id", Number(activityProjectFilter))
      }

      const { data: activities, error } = await query.order("name")

      if (error || !activities) {
        setItems([])
        setLoading(false)
        return
      }

      const enriched = activities.map((a: any) => ({
        id: a.id,
        name: a.name,
        is_active: a.is_active,
        project_id: a.project_id,
        project_name: a.projects?.name || "-",
      }))

      setItems(enriched)
    }
    setLoading(false)
  }

  useEffect(() => { fetchData() }, [companyId, activeTab, activityProjectFilter, locationProjectFilter, tagMode])

  // Optional-tags mode has no Projects / Donors tab: start on Locations
  useEffect(() => {
    if (tagMode && (activeTab === "projects" || activeTab === "donors")) setActiveTab("locations")
  }, [tagMode, activeTab])

  if (!companyId) return <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)" }}>Loading...</div>
  if (roleLoading || !role || planLoading) return <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading...</div>
  if (!canView) return <div style={{ padding: 24, textAlign: "center", color: "var(--text)" }}><h2>Access Denied</h2></div>

  const filtered = search.trim()
    ? items.filter(item => {
        const name = item.name.toLowerCase()
        const code = (item.code || "").toLowerCase()
        const desc = (item.description || "").toLowerCase()
        const s = search.toLowerCase()
        return name.includes(s) || code.includes(s) || desc.includes(s)
      })
    : items

  const sorted = [...filtered].sort((a, b) => {
    let valA: any, valB: any
    switch (sortField) {
      case "name": valA = a.name.toLowerCase(); valB = b.name.toLowerCase(); break
      case "code": valA = (a.code || "").toLowerCase(); valB = (b.code || "").toLowerCase(); break
      case "description": valA = (a.description || "").toLowerCase(); valB = (b.description || "").toLowerCase(); break
      case "active": valA = a.is_active ? 1 : 0; valB = b.is_active ? 1 : 0; break
      case "project": valA = (a.project_name || "").toLowerCase(); valB = (b.project_name || "").toLowerCase(); break
      case "donor": valA = (a.donor_name || "").toLowerCase(); valB = (b.donor_name || "").toLowerCase(); break
      default: return 0
    }
    if (valA < valB) return sortDir === "asc" ? -1 : 1
    if (valA > valB) return sortDir === "asc" ? 1 : -1
    return 0
  })

  const handleSort = (field: string) => {
    if (sortField === field) setSortDir(prev => prev === "asc" ? "desc" : "asc")
    else { setSortField(field); setSortDir("asc") }
  }

  const getSortIcon = (field: string) => {
    if (sortField !== field) return <ArrowUpDown size={12} />
    return sortDir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />
  }

  const openNew = () => {
    setEditingItem(null)
    setFormName("")
    setFormDesc("")
    setFormCode("")
    setFormActive(true)
    setFormProjectId(null)
    setFormDonorId(null)
    setShowModal(true)
  }

  const openEdit = (item: Entity) => {
    setEditingItem(item)
    setFormName(item.name)
    setFormDesc((item as any).description || "")
    setFormCode((item as any).code || "")
    setFormActive(item.is_active)
    setFormDonorId((item as any).donor_id || null)
    setFormProjectId((item as any).project_id || null)   // single project
    setShowModal(true)
  }

  const handleSave = async () => {
    if (!formName.trim() || !companyId) return
    if (activeTab === "activities" && !formProjectId && !tagMode) {
      setFlash(`Please select a ${labels.project.toLowerCase()} for the ${labels.activity.toLowerCase()}.`)
      return
    }
    setSaving(true)

    const table = activeTab === "projects" ? "projects" : activeTab === "locations" ? "locations" : activeTab === "activities" ? "activities" : "donors"
    let payload: any = {
      company_id: companyId,
      name: formName.trim(),
      is_active: formActive,
    }
    if (activeTab === "projects") {
      payload.description = formDesc.trim()
      payload.donor_id = formDonorId
    } else if (activeTab === "donors") {
      payload.code = formCode.trim() ? formCode.trim() : await getNextDonorCode(supabase, companyId, donorCodePrefix)
    } else if (activeTab === "activities") {
      payload.project_id = formProjectId
    } else if (activeTab === "locations") {
      payload.project_id = formProjectId
    }

    if (editingItem) {
      await supabase.from(table).update(payload).eq("id", editingItem.id).eq("company_id", companyId)
      setFlash("Updated successfully.")
    } else {
      const { data: inserted, error } = await supabase.from(table).insert(payload).select("id").single()
      if (error) { setFlash("Error: " + error.message); setSaving(false); return }
      setFlash("Created successfully.")
    }

    setSaving(false)
    setShowModal(false)
    fetchData()
    // Also refresh dropdown lookup lists so a newly created donor/project/location
    // shows up immediately in other tabs' Add/Edit pickers without a hard refresh.
    supabase.from("projects").select("id,name").eq("company_id", companyId).order("name")
      .then(r => r.data && setProjects(r.data))
    supabase.from("locations").select("id,name").eq("company_id", companyId).order("name")
      .then(r => r.data && setLocations(r.data))
    supabase.from("donors").select("id,name").eq("company_id", companyId).order("name")
      .then(r => r.data && setDonors(r.data))
    setTimeout(() => setFlash(""), 3000)
  }

  const handleDelete = async () => {
    if (!deleteId || !companyId) return
    const table = activeTab === "projects" ? "projects" : activeTab === "locations" ? "locations" : activeTab === "activities" ? "activities" : "donors"
    await supabase.from(table).update({ deleted_at: new Date().toISOString() }).eq("id", deleteId).eq("company_id", companyId)
    setDeleteId(null)
    setFlash("Deleted.")
    fetchData()
    setTimeout(() => setFlash(""), 3000)
  }

  const downloadTemplate = () => {
    let rows: any[] = []
    let filename = ""
    if (importType === "donor") {
      rows = [{ Name: "Example Donor", Code: "" }]
      filename = "donor_import_template.xlsx"
    } else if (importType === "project") {
      rows = [{ Name: "Example Project", Description: "", DonorName: "Example Donor" }]
      filename = "project_import_template.xlsx"
    } else if (importType === "activity") {
      rows = [{ Name: "Example Activity", ProjectName: "Example Project" }]
      filename = "activity_import_template.xlsx"
    } else {
      rows = [{ Name: "Example Location", ProjectName: "" }]
      filename = "location_import_template.xlsx"
    }
    const ws = XLSX.utils.json_to_sheet(rows)
    sheetDates(ws)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, "Template")
    XLSX.writeFile(wb, filename)
  }

  const readExcelRows = (file: File): Promise<any[]> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = (e) => {
        try {
          const data = e.target?.result
          const workbook = XLSX.read(data, { type: "binary" })
          const sheet = workbook.Sheets[workbook.SheetNames[0]]
          const rows = XLSX.utils.sheet_to_json(sheet)
          resolve(rows as any[])
        } catch (err) {
          reject(err)
        }
      }
      reader.onerror = () => reject(new Error("Could not read the file. Please make sure it's a valid Excel file."))
      reader.readAsBinaryString(file)
    })
  }

  const handleImport = async () => {
    if (!importFile || !companyId) return
    setImporting(true)
    setImportErrors([])
    setFlash("")

    let rows: any[]
    try {
      rows = await readExcelRows(importFile)
    } catch (err: any) {
      setImportErrors([err.message || "Could not read the file."])
      setImporting(false)
      return
    }

    if (!rows || rows.length === 0) {
      setImportErrors(["The file has no rows to import."])
      setImporting(false)
      return
    }

    if (importType === "donor") {
      await handleImportDonors(rows)
    } else if (importType === "project") {
      await handleImportProjects(rows)
    } else if (importType === "activity") {
      await handleImportActivities(rows)
    } else if (importType === "location") {
      await handleImportLocations(rows)
    } else {
      setImportErrors([`Import for ${importType} is not built yet.`])
    }

    setImporting(false)
  }

  const handleImportDonors = async (rows: any[]) => {
    // Validate every row first - all-or-nothing, nothing is created until
    // the whole file is confirmed valid.
    const errors: string[] = []
    const cleanRows: { name: string; code: string }[] = []
    const seenNames = new Set<string>()

    rows.forEach((row: any, idx: number) => {
      const rowNum = idx + 2 // account for header row, 1-indexed
      const name = String(row.Name || row.name || "").trim()
      const code = String(row.Code || row.code || "").trim()
      if (!name) {
        errors.push(`Row ${rowNum}: Name is required.`)
        return
      }
      const key = name.toLowerCase()
      if (seenNames.has(key)) {
        errors.push(`Row ${rowNum}: Donor "${name}" appears more than once in this file.`)
        return
      }
      seenNames.add(key)
      cleanRows.push({ name, code })
    })

    if (errors.length > 0) {
      setImportErrors(errors)
      return
    }

    // Check which donors already exist (case-insensitive) so we can report
    // "already exists" without creating a duplicate.
    const { data: existingDonors } = await supabase
      .from("donors")
      .select("id, name")
      .eq("company_id", companyId)
      .is("deleted_at", null)

    const existingByName = new Map<string, any>()
    ;(existingDonors || []).forEach((d: any) => existingByName.set(d.name.trim().toLowerCase(), d))

    const toCreate = cleanRows.filter(r => !existingByName.has(r.name.toLowerCase()))
    const alreadyExisting = cleanRows.filter(r => existingByName.has(r.name.toLowerCase()))

    if (toCreate.length > 0) {
      const payload = await Promise.all(toCreate.map(async r => ({
        company_id: companyId,
        name: r.name,
        code: r.code || await getNextDonorCode(supabase, companyId, donorCodePrefix),
        is_active: true,
      })))
      const { error } = await supabase.from("donors").insert(payload)
      if (error) {
        setImportErrors([`Import failed: ${error.message}`])
        return
      }
    }

    const messages: string[] = []
    if (toCreate.length > 0) messages.push(`${toCreate.length} new donor(s) created.`)
    if (alreadyExisting.length > 0) {
      messages.push(`${alreadyExisting.length} donor(s) already existed and were skipped: ${alreadyExisting.map(r => r.name).join(", ")}.`)
    }
    setFlash(messages.join(" "))
    setShowImportModal(false)
    setImportFile(null)
    fetchData()
    setTimeout(() => setFlash(""), 6000)
  }

  const handleImportProjects = async (rows: any[]) => {
    const errors: string[] = []
    const cleanRows: { name: string; description: string; donorName: string }[] = []
    const seenNames = new Set<string>()

    rows.forEach((row: any, idx: number) => {
      const rowNum = idx + 2
      const name = String(row.Name || row.name || "").trim()
      const description = String(row.Description || row.description || "").trim()
      const donorName = String(row.DonorName || row.donorName || row["Donor Name"] || "").trim()
      if (!name) {
        errors.push(`Row ${rowNum}: Name is required.`)
        return
      }
      if (!donorName) {
        errors.push(`Row ${rowNum}: ${labels.donor} name is required.`)
        return
      }
      const key = name.toLowerCase()
      if (seenNames.has(key)) {
        errors.push(`Row ${rowNum}: Project "${name}" appears more than once in this file.`)
        return
      }
      seenNames.add(key)
      cleanRows.push({ name, description, donorName })
    })

    if (errors.length > 0) {
      setImportErrors(errors)
      return
    }

    // Look up existing donors and projects (case-insensitive) once, up front.
    const { data: existingDonors } = await supabase
      .from("donors")
      .select("id, name")
      .eq("company_id", companyId)
      .is("deleted_at", null)
    const { data: existingProjects } = await supabase
      .from("projects")
      .select("id, name")
      .eq("company_id", companyId)
      .is("deleted_at", null)

    const donorByName = new Map<string, any>()
    ;(existingDonors || []).forEach((d: any) => donorByName.set(d.name.trim().toLowerCase(), d))
    const projectByName = new Map<string, any>()
    ;(existingProjects || []).forEach((p: any) => projectByName.set(p.name.trim().toLowerCase(), p))

    // Create any missing donors first (donors referenced by name that don't exist yet).
    const donorNamesNeeded = [...new Set(cleanRows.map(r => r.donorName.toLowerCase()))]
    const donorNamesToCreate = donorNamesNeeded.filter(n => !donorByName.has(n))
    if (donorNamesToCreate.length > 0) {
      const originalCaseNames = donorNamesToCreate.map(lower =>
        cleanRows.find(r => r.donorName.toLowerCase() === lower)!.donorName
      )
      const donorPayload = await Promise.all(originalCaseNames.map(async name => ({
        company_id: companyId,
        name,
        code: await getNextDonorCode(supabase, companyId, donorCodePrefix),
        is_active: true,
      })))
      const { data: createdDonors, error: donorError } = await supabase.from("donors").insert(donorPayload).select("id, name")
      if (donorError) {
        setImportErrors([`Import failed while creating ${labels.donor.toLowerCase()}s: ${donorError.message}`])
        return
      }
      ;(createdDonors || []).forEach((d: any) => donorByName.set(d.name.trim().toLowerCase(), d))
    }

    const toCreate = cleanRows.filter(r => !projectByName.has(r.name.toLowerCase()))
    const alreadyExisting = cleanRows.filter(r => projectByName.has(r.name.toLowerCase()))

    if (toCreate.length > 0) {
      const payload = toCreate.map(r => ({
        company_id: companyId,
        name: r.name,
        description: r.description,
        donor_id: donorByName.get(r.donorName.toLowerCase())?.id || null,
        is_active: true,
      }))
      const { error } = await supabase.from("projects").insert(payload)
      if (error) {
        setImportErrors([`Import failed: ${error.message}`])
        return
      }
    }

    const messages: string[] = []
    if (donorNamesToCreate.length > 0) messages.push(`${donorNamesToCreate.length} new ${labels.donor.toLowerCase()}(s) created.`)
    if (toCreate.length > 0) messages.push(`${toCreate.length} new ${labels.project.toLowerCase()}(s) created.`)
    if (alreadyExisting.length > 0) {
      messages.push(`${alreadyExisting.length} ${labels.project.toLowerCase()}(s) already existed and were skipped: ${alreadyExisting.map(r => r.name).join(", ")}.`)
    }
    setFlash(messages.join(" "))
    setShowImportModal(false)
    setImportFile(null)
    fetchData()
    setTimeout(() => setFlash(""), 6000)
  }

  const handleImportActivities = async (rows: any[]) => {
    const errors: string[] = []
    const cleanRows: { name: string; projectName: string }[] = []
    const seenKeys = new Set<string>()

    rows.forEach((row: any, idx: number) => {
      const rowNum = idx + 2
      const name = String(row.Name || row.name || "").trim()
      const projectName = String(row.ProjectName || row.projectName || row["Project Name"] || "").trim()
      if (!name) {
        errors.push(`Row ${rowNum}: Name is required.`)
        return
      }
      if (!projectName) {
        errors.push(`Row ${rowNum}: ${labels.project} name is required.`)
        return
      }
      const key = `${name.toLowerCase()}|${projectName.toLowerCase()}`
      if (seenKeys.has(key)) {
        errors.push(`Row ${rowNum}: Activity "${name}" under project "${projectName}" appears more than once in this file.`)
        return
      }
      seenKeys.add(key)
      cleanRows.push({ name, projectName })
    })

    if (errors.length > 0) {
      setImportErrors(errors)
      return
    }

    const { data: existingProjects } = await supabase
      .from("projects")
      .select("id, name")
      .eq("company_id", companyId)
      .is("deleted_at", null)
    const projectByName = new Map<string, any>()
    ;(existingProjects || []).forEach((p: any) => projectByName.set(p.name.trim().toLowerCase(), p))

    const missingProjectErrors: string[] = []
    cleanRows.forEach(r => {
      if (!projectByName.has(r.projectName.toLowerCase())) {
        missingProjectErrors.push(`${labels.project} "${r.projectName}" (needed for activity "${r.name}") does not exist. Please import it first.`)
      }
    })
    if (missingProjectErrors.length > 0) {
      setImportErrors([...new Set(missingProjectErrors)])
      return
    }

    const { data: existingActivities } = await supabase
      .from("activities")
      .select("id, name, project_id")
      .eq("company_id", companyId)
      .is("deleted_at", null)
    const activityKey = new Set<string>()
    ;(existingActivities || []).forEach((a: any) => activityKey.add(`${a.name.trim().toLowerCase()}|${a.project_id}`))

    const toCreate = cleanRows.filter(r => {
      const projectId = projectByName.get(r.projectName.toLowerCase())?.id
      return !activityKey.has(`${r.name.toLowerCase()}|${projectId}`)
    })
    const alreadyExisting = cleanRows.filter(r => {
      const projectId = projectByName.get(r.projectName.toLowerCase())?.id
      return activityKey.has(`${r.name.toLowerCase()}|${projectId}`)
    })

    if (toCreate.length > 0) {
      const payload = toCreate.map(r => ({
        company_id: companyId,
        name: r.name,
        project_id: projectByName.get(r.projectName.toLowerCase())?.id,
        is_active: true,
      }))
      const { error } = await supabase.from("activities").insert(payload)
      if (error) {
        setImportErrors([`Import failed: ${error.message}`])
        return
      }
    }

    const messages: string[] = []
    if (toCreate.length > 0) messages.push(`${toCreate.length} new ${labels.activity.toLowerCase()}(s) created.`)
    if (alreadyExisting.length > 0) {
      messages.push(`${alreadyExisting.length} ${labels.activity.toLowerCase()}(s) already existed and were skipped: ${alreadyExisting.map(r => `${r.name} (${r.projectName})`).join(", ")}.`)
    }
    setFlash(messages.join(" "))
    setShowImportModal(false)
    setImportFile(null)
    fetchData()
    setTimeout(() => setFlash(""), 6000)
  }

  const handleImportLocations = async (rows: any[]) => {
    const errors: string[] = []
    const cleanRows: { name: string; projectName: string }[] = []
    const seenKeys = new Set<string>()

    rows.forEach((row: any, idx: number) => {
      const rowNum = idx + 2
      const name = String(row.Name || row.name || "").trim()
      const projectName = String(row.ProjectName || row.projectName || row["Project Name"] || "").trim()
      if (!name) {
        errors.push(`Row ${rowNum}: Name is required.`)
        return
      }
      // Global locations (no project) are keyed separately from per-project
      // ones, so the same location name can exist globally and under a project.
      const key = `${name.toLowerCase()}|${projectName.toLowerCase()}`
      if (seenKeys.has(key)) {
        errors.push(`Row ${rowNum}: Location "${name}"${projectName ? ` under project "${projectName}"` : " (global)"} appears more than once in this file.`)
        return
      }
      seenKeys.add(key)
      cleanRows.push({ name, projectName })
    })

    if (errors.length > 0) {
      setImportErrors(errors)
      return
    }

    const { data: existingProjects } = await supabase
      .from("projects")
      .select("id, name")
      .eq("company_id", companyId)
      .is("deleted_at", null)
    const projectByName = new Map<string, any>()
    ;(existingProjects || []).forEach((p: any) => projectByName.set(p.name.trim().toLowerCase(), p))

    const missingProjectErrors: string[] = []
    cleanRows.forEach(r => {
      if (r.projectName && !projectByName.has(r.projectName.toLowerCase())) {
        missingProjectErrors.push(`${labels.project} "${r.projectName}" (needed for location "${r.name}") does not exist. Please import it first.`)
      }
    })
    if (missingProjectErrors.length > 0) {
      setImportErrors([...new Set(missingProjectErrors)])
      return
    }

    const { data: existingLocations } = await supabase
      .from("locations")
      .select("id, name, project_id")
      .eq("company_id", companyId)
      .is("deleted_at", null)
    const locationKey = new Set<string>()
    ;(existingLocations || []).forEach((l: any) => locationKey.add(`${l.name.trim().toLowerCase()}|${l.project_id ?? ""}`))

    const toCreate = cleanRows.filter(r => {
      const projectId = r.projectName ? projectByName.get(r.projectName.toLowerCase())?.id : null
      return !locationKey.has(`${r.name.toLowerCase()}|${projectId ?? ""}`)
    })
    const alreadyExisting = cleanRows.filter(r => {
      const projectId = r.projectName ? projectByName.get(r.projectName.toLowerCase())?.id : null
      return locationKey.has(`${r.name.toLowerCase()}|${projectId ?? ""}`)
    })

    if (toCreate.length > 0) {
      const payload = toCreate.map(r => ({
        company_id: companyId,
        name: r.name,
        project_id: r.projectName ? (projectByName.get(r.projectName.toLowerCase())?.id ?? null) : null,
        is_active: true,
      }))
      const { error } = await supabase.from("locations").insert(payload)
      if (error) {
        setImportErrors([`Import failed: ${error.message}`])
        return
      }
    }

    const messages: string[] = []
    if (toCreate.length > 0) messages.push(`${toCreate.length} new ${labels.location.toLowerCase()}(s) created.`)
    if (alreadyExisting.length > 0) {
      messages.push(`${alreadyExisting.length} ${labels.location.toLowerCase()}(s) already existed and were skipped: ${alreadyExisting.map(r => r.projectName ? `${r.name} (${r.projectName})` : `${r.name} (global)`).join(", ")}.`)
    }
    setFlash(messages.join(" "))
    setShowImportModal(false)
    setImportFile(null)
    fetchData()
    setTimeout(() => setFlash(""), 6000)
  }

  // ── Tab definitions + singular/plural label lookups, all driven by
  // the business-type label config rather than string-slicing hacks
  // (the old code did `.slice(0,-1)` on "Activities" which produced
  // the typo "Activitie" — fixed by using explicit singular labels) ──
  const allTabs: { key: typeof activeTab; label: string }[] = [
    { key: "projects", label: labels.project_plural },
    { key: "locations", label: labels.location_plural },
    { key: "activities", label: labels.activity_plural },
    { key: "donors", label: labels.donor_plural },
  ]
  const tabs = tagMode ? allTabs.filter(t => t.key === "locations" || t.key === "activities") : allTabs

  const getEntityLabelPlural = () => {
    switch (activeTab) {
      case "projects": return labels.project_plural
      case "locations": return labels.location_plural
      case "activities": return labels.activity_plural
      case "donors": return labels.donor_plural
    }
  }

  const getEntityLabelSingular = () => {
    switch (activeTab) {
      case "projects": return labels.project
      case "locations": return labels.location
      case "activities": return labels.activity
      case "donors": return labels.donor
    }
  }

  return (
    <div className="page-wrap" style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .pr-header { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; margin-bottom: 20px; }
        .pr-title { font-size: 22px; font-weight: 800; color: var(--text); display: flex; align-items: center; gap: 10px; }
        .pr-subtitle { font-size: 13px; color: var(--text-muted); margin-top: 2px; }
        .pr-btn { display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; border-radius: 8px; font-size: 13px; font-weight: 600; cursor: pointer; border: 1.5px solid var(--border); font-family: inherit; background: transparent; color: var(--text-muted); }
        .pr-btn:hover { background: var(--card-hover); }
        .pr-btn-primary { background: var(--primary); color: var(--primary-text); border-color: var(--primary); }
        .pr-btn-primary:hover { background: var(--primary-hover); }
        .pr-tabs { display: flex; gap: 8px; margin-bottom: 20px; flex-wrap: wrap; }
        .pr-tab { padding: 8px 16px; border-radius: 8px; font-size: 13px; font-weight: 600; cursor: pointer; border: 1.5px solid var(--border); background: transparent; color: var(--text-muted); }
        .pr-tab.active { background: var(--primary); color: var(--primary-text); border-color: var(--primary); }
        .pr-table { background: var(--card); border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
        .pr-table-header {
          display: grid;
          padding: 12px 16px;
          background: var(--bg-soft);
          border-bottom: 1px solid var(--border);
          font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted); align-items: center;
        }
        .pr-table-row {
          display: grid;
          padding: 10px 16px;
          border-bottom: 1px solid var(--border); align-items: center; font-size: 13px; color: var(--text);
        }
        .pr-table-row:hover { background: var(--card-hover); }
        .pr-icon-btn { background: none; border: none; cursor: pointer; padding: 6px; border-radius: 6px; color: var(--text-muted); display: inline-flex; }
        .pr-icon-btn:hover { background: var(--card-hover); color: var(--text); }
        .pr-icon-btn.danger:hover { background: var(--danger-bg); color: var(--danger); }
        .pr-empty { padding: 40px; text-align: center; color: var(--text-muted); }
        .filter-row { margin-bottom: 16px; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
        .filter-select { height: 38px; padding: 0 10px; border: 1.5px solid var(--border); border-radius: 8px; font-size: 13px; background: var(--card); color: var(--text); cursor: pointer; }
        @media (max-width: 640px) { .page-wrap { padding: 12px !important; } }
        .search-box { position: relative; flex: 1 1 260px; max-width: 360px; min-width: 200px; }
        .search-input { height: 38px; border: 1.5px solid var(--border); border-radius: 8px; padding: 0 12px 0 36px; font-size: 13px; width: 100%; background: var(--card); color: var(--text); outline: none; }
        .search-input:focus { border-color: var(--primary); }
        .sort-btn { background: none; border: none; cursor: pointer; font: inherit; color: var(--text-muted); display: inline-flex; align-items: center; gap: 4px; padding: 0; font-weight: 700; text-transform: uppercase; font-size: 11px; letter-spacing: 0.04em; }
        .sort-btn:hover { color: var(--primary); }
        .pr-modal-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.5); z-index: 100; display: flex; align-items: center; justify-content: center; padding: 20px; }
        .pr-modal { background: var(--card); border: 1px solid var(--border); border-radius: 14px; width: 100%; max-width: 500px; max-height: 90vh; overflow-y: auto; color: var(--text); }
        .pr-modal-header { padding: 20px 24px; border-bottom: 1px solid var(--border); display: flex; justify-content: space-between; align-items: center; }
        .pr-modal-title { font-size: 18px; font-weight: 700; color: var(--text); display: flex; align-items: center; gap: 8px; }
        .pr-modal-body { padding: 20px 24px; display: flex; flex-direction: column; gap: 14px; }
        .pr-field-label { font-size: 11px; font-weight: 600; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.05em; }
        .pr-field-input { width: 100%; height: 40px; border: 1.5px solid var(--border); border-radius: 9px; padding: 0 14px; font-size: 13px; font-family: inherit; background: var(--bg); color: var(--text); outline: none; }
        .pr-field-input:focus { border-color: var(--primary); }
        .pr-modal-footer { padding: 16px 24px; border-top: 1px solid var(--border); display: flex; justify-content: flex-end; gap: 8px; }
        .pr-flash { display: flex; align-items: center; gap: 8px; padding: 10px 16px; border-radius: 8px; margin-bottom: 16px; font-size: 13px; }
      `}</style>

      <div className="oa-list-header">
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0, display: "flex", alignItems: "center", gap: 10 }}><FolderKanban size={22} /> {tagMode ? labels.location_plural : labels.project_plural} &amp; {labels.activity_plural}</h1>
          <p style={{ fontSize: 13, color: "var(--text-muted)", margin: 0 }}>
            {tagMode
              ? `Manage your ${labels.location_plural.toLowerCase()} and ${labels.activity_plural.toLowerCase()}. They are optional tags: use them on invoices, bills and cash sales to report income and expenses by them.`
              : `Manage ${labels.project_plural.toLowerCase()}, ${labels.location_plural.toLowerCase()}, ${labels.activity_plural.toLowerCase()}, and ${labels.donor_plural.toLowerCase()} for budgeting and tracking`}
          </p>
        </div>
        <div className="oa-list-actions">
          {canEdit && (
            <>
              {!tagMode && <button className="oa-btn" onClick={() => { setImportType(activeTab === "projects" ? "project" : activeTab === "locations" ? "location" : activeTab === "activities" ? "activity" : "donor"); setImportErrors([]); setImportFile(null); setShowImportModal(true) }}><Upload size={16} /> Import</button>}
              <button className="oa-btn oa-btn-primary" onClick={openNew}><Plus size={16} /> Add {getEntityLabelSingular()}</button>
            </>
          )}
        </div>
      </div>

      <div className="pr-tabs">
        {tabs.map(t => (
          <button key={t.key} className={`pr-tab ${activeTab === t.key ? "active" : ""}`} onClick={() => setActiveTab(t.key)}>
            {t.label}
          </button>
        ))}
      </div>

      <div className="filter-row">
        {activeTab === "activities" && !tagMode && (
          <select className="filter-select" value={activityProjectFilter} onChange={e => setActivityProjectFilter(e.target.value)}>
            <option value="">All {labels.project_plural}</option>
            {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        {activeTab === "locations" && !tagMode && (
          <select className="filter-select" value={locationProjectFilter} onChange={e => setLocationProjectFilter(e.target.value)}>
            <option value="">All {labels.project_plural}</option>
            {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        <div className="search-box">
          <Search size={14} style={{ position: "absolute", left: 12, top: 10, color: "var(--text-muted)" }} />
          <input className="search-input" placeholder={`Search ${getEntityLabelPlural()?.toLowerCase()}...`} value={search} onChange={e => setSearch(e.target.value)} />
        </div>
      </div>

      {flash && (
        <div className="pr-flash" style={{
          background: "var(--card)",
          border: `1px solid ${flash.startsWith("Error") ? "var(--danger)" : "var(--success)"}`,
          color: flash.startsWith("Error") ? "var(--danger)" : "var(--success)",
        }}>
          {flash.startsWith("Error") ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />}
          {flash}
        </div>
      )}

      <div className="pr-table">
        <div className="pr-table-header ledger-header" style={{
          gridTemplateColumns:
            activeTab === "activities" ? (tagMode ? "minmax(150px, 2fr) 60px 60px 60px" : "minmax(150px, 2fr) 120px 60px 60px 60px") :
            activeTab === "donors" ? "minmax(150px, 2fr) 80px 60px 60px 60px" :
            activeTab === "projects" ? "minmax(150px, 2fr) 120px 100px 60px 60px 60px" :
            activeTab === "locations" ? (tagMode ? "minmax(150px, 2fr) 60px 60px 60px" : "minmax(150px, 2fr) 120px 60px 60px 60px") :
            "minmax(150px, 2fr) 100px 60px 60px"
        }}>
          <button className="sort-btn" onClick={() => handleSort("name")}>Name {getSortIcon("name")}</button>
          {activeTab === "activities" && !tagMode && <button className="sort-btn" onClick={() => handleSort("project")}>{labels.project} {getSortIcon("project")}</button>}
          {activeTab === "locations" && !tagMode && <button className="sort-btn" onClick={() => handleSort("project")}>{labels.project} {getSortIcon("project")}</button>}
          {activeTab === "projects" && <button className="sort-btn" onClick={() => handleSort("description")}>Description {getSortIcon("description")}</button>}
          {activeTab === "projects" && <button className="sort-btn" onClick={() => handleSort("donor")}>{labels.donor} {getSortIcon("donor")}</button>}
          {activeTab === "donors" && <button className="sort-btn" onClick={() => handleSort("code")}>Code {getSortIcon("code")}</button>}
          <button className="sort-btn" onClick={() => handleSort("active")}>Active {getSortIcon("active")}</button>
          <span></span>
          <span></span>
        </div>

        {loading ? (
          <div className="pr-empty">Loading...</div>
        ) : sorted.length === 0 ? (
          <div className="pr-empty">{search ? "No matching records found." : `No ${getEntityLabelPlural()?.toLowerCase()} found.`}</div>
        ) : (
          sorted.map((item) => (
            <div key={item.id} className="pr-table-row" style={{
              gridTemplateColumns:
                activeTab === "activities" ? (tagMode ? "minmax(150px, 2fr) 60px 60px 60px" : "minmax(150px, 2fr) 120px 60px 60px 60px") :
                activeTab === "donors" ? "minmax(150px, 2fr) 80px 60px 60px 60px" :
                activeTab === "projects" ? "minmax(150px, 2fr) 120px 100px 60px 60px 60px" :
                activeTab === "locations" ? (tagMode ? "minmax(150px, 2fr) 60px 60px 60px" : "minmax(150px, 2fr) 120px 60px 60px 60px") :
                "minmax(150px, 2fr) 100px 60px 60px"
            }}>
              <span style={{ fontWeight: 600 }}>{item.name}{item.description ? <span style={{ fontSize: 11, color: "var(--text-muted)", marginLeft: 8 }}>({item.description})</span> : ""}</span>
              {activeTab === "activities" && !tagMode && <span>{item.project_name}</span>}
              {activeTab === "locations" && !tagMode && <span style={{ color: item.project_name ? "var(--text)" : "var(--text-muted)" }}>{item.project_name || "— (all)"}</span>}
              {activeTab === "projects" && <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{(item as any).description || "-"}</span>}
              {activeTab === "projects" && <span style={{ color: "var(--primary)" }}>{item.donor_name || "-"}</span>}
              {activeTab === "donors" && <span style={{ fontFamily: "monospace", fontSize: 12 }}>{(item as any).code || "-"}</span>}
              <span>{item.is_active ? <CheckCircle2 size={15} color="#10B981" /> : <span style={{ color: "var(--text-muted)" }}>—</span>}</span>
              <button className="pr-icon-btn" onClick={() => openEdit(item)}><Edit size={14} /></button>
              <button className="pr-icon-btn danger" onClick={() => setDeleteId(item.id)}><Trash2 size={14} /></button>
            </div>
          ))
        )}
      </div>

      {/* Add/Edit Modal */}
      {showModal && canEdit && (
        <div className="pr-modal-overlay" onClick={() => setShowModal(false)}>
          <div className="pr-modal" onClick={e => e.stopPropagation()}>
            <div className="pr-modal-header">
              <div className="pr-modal-title">
                {editingItem ? <Edit size={17} /> : <Plus size={17} />}
                {editingItem ? "Edit" : "Add"} {getEntityLabelSingular()}
              </div>
              <button className="pr-icon-btn" onClick={() => setShowModal(false)}><X size={18} /></button>
            </div>
            <div className="pr-modal-body">
              <div>
                <label className="pr-field-label">Name *</label>
                <input className="pr-field-input" value={formName} onChange={e => setFormName(e.target.value)} placeholder="Enter name" />
              </div>
              {activeTab === "projects" && (
                <>
                  <div>
                    <label className="pr-field-label">Description (optional)</label>
                    <input className="pr-field-input" value={formDesc} onChange={e => setFormDesc(e.target.value)} placeholder="Brief description" />
                  </div>
                  {businessType !== 'construction' && (
                    <div>
                      <label className="pr-field-label">{labels.donor}</label>
                      <select className="pr-field-input" value={formDonorId ?? ""} onChange={e => setFormDonorId(e.target.value ? Number(e.target.value) : null)}>
                        <option value="">— Select {labels.donor} —</option>
                        {donors.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                      </select>
                    </div>
                  )}
                </>
              )}
              {activeTab === "donors" && (
                <div>
                  <label className="pr-field-label">Code (optional)</label>
                  <input className="pr-field-input" value={formCode} onChange={e => setFormCode(e.target.value)} placeholder={`e.g., ${donorCodePrefix}001 — leave blank for auto code`} />
                </div>
              )}
              {activeTab === "activities" && !tagMode && (
                <div>
                  <label className="pr-field-label">{labels.project} *</label>
                  <select
                    className="pr-field-input"
                    value={formProjectId ?? ""}
                    onChange={e => setFormProjectId(e.target.value ? Number(e.target.value) : null)}
                  >
                    <option value="">— Select {labels.project} —</option>
                    {projects.map(p => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
              )}
              {activeTab === "locations" && !tagMode && (
                <div>
                  <label className="pr-field-label">{labels.project} (optional)</label>
                  <select
                    className="pr-field-input"
                    value={formProjectId ?? ""}
                    onChange={e => setFormProjectId(e.target.value ? Number(e.target.value) : null)}
                  >
                    <option value="">— All {labels.project_plural} (global) —</option>
                    {projects.map(p => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                  <p style={{ fontSize: 10, color: "var(--text-muted)", marginTop: 4 }}>
                    Link this {labels.location.toLowerCase()} to one {labels.project.toLowerCase()} to keep zones separate across sites. Leave blank to make it available everywhere.
                  </p>
                </div>
              )}
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input type="checkbox" checked={formActive} onChange={e => setFormActive(e.target.checked)} />
                <span style={{ fontSize: 13 }}>Active</span>
              </div>
            </div>
            <div className="pr-modal-footer">
              <button className="pr-btn" onClick={() => setShowModal(false)}>Cancel</button>
              <button className="pr-btn pr-btn-primary" onClick={handleSave} disabled={saving || !formName.trim() || (activeTab === "activities" && !formProjectId && !tagMode)}>
                <Save size={14} /> {saving ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      {deleteId && canEdit && (
        <div className="pr-modal-overlay">
          <div className="pr-modal" style={{ maxWidth: 400 }}>
            <div className="pr-modal-header"><div className="pr-modal-title" style={{ color: "var(--text)" }}><AlertTriangle size={17} color="var(--danger)" /> Delete?</div></div>
            <div className="pr-modal-body" style={{ textAlign: "center" }}><p style={{ color: "var(--danger)" }}>This cannot be undone.</p></div>
            <div className="pr-modal-footer" style={{ justifyContent: "center" }}>
              <button className="pr-btn" onClick={() => setDeleteId(null)}>Cancel</button>
              <button className="pr-btn pr-btn-primary" style={{ background: "var(--danger-solid)", borderColor: "var(--danger)" }} onClick={handleDelete}>Delete</button>
            </div>
          </div>
        </div>
      )}

      {/* Import Modal */}
      {showImportModal && (
        <div className="pr-modal-overlay" onClick={() => setShowImportModal(false)}>
          <div className="pr-modal" onClick={e => e.stopPropagation()}>
            <div className="pr-modal-header">
              <h3 style={{ color: "var(--text)" }}>Import {labels[importType]}</h3>
              <button className="pr-icon-btn" onClick={() => setShowImportModal(false)}><X size={18} /></button>
            </div>
            <div className="pr-modal-body">
              <div>
                <label className="pr-field-label">Type</label>
                <select className="pr-field-input" value={importType} onChange={e => { setImportType(e.target.value as any); setImportErrors([]) }}>
                  <option value="donor">{labels.donor}</option>
                  <option value="project">{labels.project}</option>
                  <option value="location">{labels.location}</option>
                  <option value="activity">{labels.activity}</option>
                </select>
              </div>
              <div>
                <button type="button" className="pr-btn" onClick={downloadTemplate} style={{ width: "100%", justifyContent: "center" }}>
                  <Download size={14} /> Download {labels[importType]} Template
                </button>
              </div>
              <div>
                <label className="pr-field-label">Excel File (*.xlsx, *.xls)</label>
                <input type="file" accept=".xlsx, .xls" onChange={e => { setImportFile(e.target.files ? e.target.files[0] : null); setImportErrors([]) }} style={{ padding: "8px 0" }} />
                <p style={{ fontSize: 10, color: "var(--text-muted)", marginTop: 4 }}>
                  {importType === "donor" && "Columns: Name, Code (optional)"}
                  {importType === "project" && `Columns: Name, Description (optional), DonorName`}
                  {importType === "location" && "Columns: Name, ProjectName (optional - blank means available everywhere)"}
                  {importType === "activity" && `Columns: Name, ProjectName`}
                </p>
              </div>
              {importErrors.length > 0 && (
                <div style={{
                  background: "var(--danger-bg)", border: "1px solid var(--danger-border)", borderRadius: 8,
                  padding: "10px 12px", maxHeight: 180, overflowY: "auto",
                }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: "var(--danger)", marginBottom: 6 }}>
                    Nothing was imported. Please fix the following and try again:
                  </div>
                  {importErrors.map((err, i) => (
                    <div key={i} style={{ fontSize: 11, color: "var(--danger)", marginBottom: 2 }}>- {err}</div>
                  ))}
                </div>
              )}
            </div>
            <div className="pr-modal-footer">
              <button className="pr-btn" onClick={() => setShowImportModal(false)}>Cancel</button>
              <button className="pr-btn pr-btn-primary" onClick={handleImport} disabled={!importFile || importing}>
                {importing ? "Importing..." : "Import"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
