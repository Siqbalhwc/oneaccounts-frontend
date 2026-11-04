// OneAccounts - Stage 2B patch (feature switch "analytic_tags", custom names, Settings changes)
// Run from the frontend folder:   node apply_fix.js
// Safe: every edit is checked first. If ANY anchor is not found exactly as expected,
// NOTHING is written and you are told which one failed.
const fs = require('fs')
const path = require('path')

const edits = []           // { file, find, replace, count }
const newFiles = []        // { file, content }
const E = (file, find, replace, count = 1) => edits.push({ file, find, replace, count })

// ---------------------------------------------------------------- labels.ts
E('src/lib/labels.ts',
`  return { ...DEFAULT_LABELS, ...(OVERRIDES[type] ?? {}) };
}`,
`  return { ...DEFAULT_LABELS, ...(OVERRIDES[type] ?? {}) };
}

/**
 * Plural of a company-chosen tag name (Branch -> Branches, Category -> Categories, Service -> Services).
 */
export function simplePlural(word: string): string {
  const w = (word || '').trim()
  if (!w) return w
  if (/[^aeiou]y$/i.test(w)) return w.slice(0, -1) + 'ies'
  if (/(s|x|z|ch|sh)$/i.test(w)) return w + 'es'
  return w + 's'
}

/**
 * For companies with the optional "analytic_tags" feature (Trading / Service):
 * replace the Location / Activity words with the company's own names.
 * Empty name = keep the default word.
 */
export function applyTagNames(
  base: Record<LabelKey, string>,
  locationName?: string | null,
  activityName?: string | null
): Record<LabelKey, string> {
  const out = { ...base }
  const loc = (locationName || '').trim()
  const act = (activityName || '').trim()
  if (loc) { out.location = loc; out.location_plural = simplePlural(loc) }
  if (act) { out.activity = act; out.activity_plural = simplePlural(act) }
  return out
}`)

// ---------------------------------------------------------------- feature code lists
E('src/contexts/PlanContext.tsx',
`  "recurring_billing",
]`,
`  "recurring_billing",
  "analytic_tags",
]`)

E('src/app/admin/page.tsx',
`"thermal_slip","secure_share_links","recurring_billing",`,
`"thermal_slip","secure_share_links","recurring_billing","analytic_tags",`)
E('src/app/admin/page.tsx',
`  recurring_billing: "Recurring Billing (invoices prepared on schedule)",`,
`  recurring_billing: "Recurring Billing (invoices prepared on schedule)",
  analytic_tags: "Location & Activity Tags (optional, for reports)",`)

E('src/app/dashboard/admin/features/page.tsx',
`  "material_management",
]`,
`  "material_management",
  "analytic_tags",
]`)
E('src/app/dashboard/admin/features/page.tsx',
`  material_management:  { label: "Material Management",`,
`  analytic_tags:        { label: "Location & Activity Tags",  desc: "Optional Location and Activity on invoice, bill and cash sale lines, with Profit & Loss by Location / Activity", icon: "📍" },
  material_management:  { label: "Material Management",`)

// ---------------------------------------------------------------- sidebar
E('src/hooks/useNavSections.ts',
`import { getLabel, type BusinessType } from "@/lib/labels"`,
`import { getLabel, simplePlural, type BusinessType } from "@/lib/labels"`)
E('src/hooks/useNavSections.ts',
`href: '/dashboard/settings' },`,
`href: '/dashboard/settings' },
    { label: 'Locations & Activities', icon: '📍', href: '/dashboard/settings/projects', feature: 'analytic_tags' },`)
E('src/hooks/useNavSections.ts',
`function buildNavSections(businessType: string, isPlatformAdmin: boolean, isSuperAdmin: boolean): NavSection[] {`,
`function buildNavSections(businessType: string, isPlatformAdmin: boolean, isSuperAdmin: boolean, tagNames?: { location: string; activity: string }): NavSection[] {`)
E('src/hooks/useNavSections.ts',
`  const systemSection = navSections.find(s => s.section === 'SYSTEM')
  if (systemSection) {`,
`  const systemSection = navSections.find(s => s.section === 'SYSTEM')
  if (systemSection) {
    // Optional Location/Activity tags page: only for company types WITHOUT the NGO/Construction
    // tag section, shown with the company's own names (Location/Activity by default).
    const hasTagSection = businessType === 'ngo' || businessType === 'construction'
    systemSection.items = (systemSection.items || []).flatMap((item: NavItem) => {
      if (item.href !== '/dashboard/settings/projects') return [item]
      if (hasTagSection) return []
      const locPlural = simplePlural(tagNames?.location || 'Location')
      const actPlural = simplePlural(tagNames?.activity || 'Activity')
      return [{ ...item, label: locPlural + ' & ' + actPlural }]
    })
  }
  if (systemSection) {`)
E('src/hooks/useNavSections.ts',
`  const [isSuperAdmin, setIsSuperAdmin] = useState(false)
`,
`  const [isSuperAdmin, setIsSuperAdmin] = useState(false)
  const [tagNames, setTagNames] = useState<{ location: string; activity: string }>({ location: "", activity: "" })
`)
E('src/hooks/useNavSections.ts',
`                .select("business_type")`,
`                .select("business_type, location_label, activity_label")`)
E('src/hooks/useNavSections.ts',
`              if (!cancelled && data) setBusinessType(data.business_type || "")`,
`              if (!cancelled && data) {
                setBusinessType(data.business_type || "")
                setTagNames({ location: (data as any).location_label || "", activity: (data as any).activity_label || "" })
              }`)
E('src/hooks/useNavSections.ts',
`buildNavSections(businessType, isPlatformAdmin, isSuperAdmin)) {`,
`buildNavSections(businessType, isPlatformAdmin, isSuperAdmin, tagNames)) {`)

// ---------------------------------------------------------------- Settings > Locations & Activities page
const SP = 'src/app/dashboard/settings/projects/page.tsx'
E(SP,
`import { getLabelSet, type BusinessType } from "@/lib/labels"`,
`import { getLabelSet, applyTagNames, type BusinessType } from "@/lib/labels"
import { usePlan } from "@/contexts/PlanContext"`)
E(SP,
`  const { role, loading: roleLoading } = useRole()
`,
`  const { role, loading: roleLoading } = useRole()
  const { hasFeature, loading: planLoading } = usePlan()
`)
E(SP,
`  const [businessType, setBusinessType] = useState<string>("")
`,
`  const [businessType, setBusinessType] = useState<string>("")
  const [tagNames, setTagNames] = useState<{ location: string; activity: string }>({ location: "", activity: "" })
`)
E(SP,
`  const labels = getLabelSet(businessType as BusinessType)
`,
`  // Optional-tags mode: Trading / Service companies with the "analytic_tags" feature.
  // Only Locations and Activities, nothing mandatory, no Project / Donor. NGO and Construction are unchanged.
  const tagMode = hasFeature("analytic_tags") && businessType !== "" && businessType !== "ngo" && businessType !== "construction"
  const baseLabels = getLabelSet(businessType as BusinessType)
  const labels = tagMode ? applyTagNames(baseLabels, tagNames.location, tagNames.activity) : baseLabels
`)
E(SP,
`      supabase.from("companies").select("business_type").eq("id", cid).single()`,
`      supabase.from("companies").select("business_type, location_label, activity_label").eq("id", cid).single()`)
E(SP,
`if (data) setBusinessType(data.business_type || "") })`,
`if (data) { setBusinessType(data.business_type || ""); setTagNames({ location: (data as any).location_label || "", activity: (data as any).activity_label || "" }) } })`)
E(SP,
`        .select("id, name, is_active, project_id, projects!inner(name)")`,
`        .select(tagMode ? "id, name, is_active, project_id, projects(name)" : "id, name, is_active, project_id, projects!inner(name)")`)
E(SP,
`  useEffect(() => { fetchData() }, [companyId, activeTab, activityProjectFilter, locationProjectFilter])
`,
`  useEffect(() => { fetchData() }, [companyId, activeTab, activityProjectFilter, locationProjectFilter, tagMode])

  // Optional-tags mode has no Projects / Donors tab: start on Locations
  useEffect(() => {
    if (tagMode && (activeTab === "projects" || activeTab === "donors")) setActiveTab("locations")
  }, [tagMode, activeTab])
`)
E(SP,
`  if (roleLoading || !role) return`,
`  if (roleLoading || !role || planLoading) return`)
E(SP,
`    if (activeTab === "activities" && !formProjectId) {`,
`    if (activeTab === "activities" && !formProjectId && !tagMode) {`)
E(SP,
`(activeTab === "activities" && !formProjectId)}>`,
`(activeTab === "activities" && !formProjectId && !tagMode)}>`)
E(SP,
`  const tabs: { key: typeof activeTab; label: string }[] = [`,
`  const allTabs: { key: typeof activeTab; label: string }[] = [`)
E(SP,
`    { key: "donors", label: labels.donor_plural },
  ]
`,
`    { key: "donors", label: labels.donor_plural },
  ]
  const tabs = tagMode ? allTabs.filter(t => t.key === "locations" || t.key === "activities") : allTabs
`)
E(SP,
`<FolderKanban size={22} /> {labels.project_plural} &amp; {labels.activity_plural}</div>`,
`<FolderKanban size={22} /> {tagMode ? labels.location_plural : labels.project_plural} &amp; {labels.activity_plural}</div>`)
E(SP,
`            Manage {labels.project_plural.toLowerCase()}, {labels.location_plural.toLowerCase()}, {labels.activity_plural.toLowerCase()}, and {labels.donor_plural.toLowerCase()} for budgeting and tracking`,
`            {tagMode
              ? \`Manage your \${labels.location_plural.toLowerCase()} and \${labels.activity_plural.toLowerCase()}. They are optional tags: use them on invoices, bills and cash sales to report income and expenses by them.\`
              : \`Manage \${labels.project_plural.toLowerCase()}, \${labels.location_plural.toLowerCase()}, \${labels.activity_plural.toLowerCase()}, and \${labels.donor_plural.toLowerCase()} for budgeting and tracking\`}`)
E(SP,
`        {activeTab === "activities" && (
          <select className="filter-select"`,
`        {activeTab === "activities" && !tagMode && (
          <select className="filter-select"`)
E(SP,
`        {activeTab === "locations" && (
          <select className="filter-select"`,
`        {activeTab === "locations" && !tagMode && (
          <select className="filter-select"`)
E(SP,
`              <button className="pr-btn" onClick={() => { setImportType(`,
`              {!tagMode && <button className="pr-btn" onClick={() => { setImportType(`)
E(SP,
`<Upload size={16} /> Import</button>`,
`<Upload size={16} /> Import</button>}`)
E(SP,
`activeTab === "activities" ? "minmax(150px, 2fr) 120px 60px 60px 60px" :`,
`activeTab === "activities" ? (tagMode ? "minmax(150px, 2fr) 60px 60px 60px" : "minmax(150px, 2fr) 120px 60px 60px 60px") :`, 2)
E(SP,
`activeTab === "locations" ? "minmax(150px, 2fr) 120px 60px 60px 60px" :`,
`activeTab === "locations" ? (tagMode ? "minmax(150px, 2fr) 60px 60px 60px" : "minmax(150px, 2fr) 120px 60px 60px 60px") :`, 2)
E(SP,
`{activeTab === "activities" && <button className="sort-btn" onClick={() => handleSort("project")}>`,
`{activeTab === "activities" && !tagMode && <button className="sort-btn" onClick={() => handleSort("project")}>`)
E(SP,
`{activeTab === "locations" && <button className="sort-btn" onClick={() => handleSort("project")}>`,
`{activeTab === "locations" && !tagMode && <button className="sort-btn" onClick={() => handleSort("project")}>`)
E(SP,
`{activeTab === "activities" && <span>{item.project_name}</span>}`,
`{activeTab === "activities" && !tagMode && <span>{item.project_name}</span>}`)
E(SP,
`{activeTab === "locations" && <span style={{ color: item.project_name`,
`{activeTab === "locations" && !tagMode && <span style={{ color: item.project_name`)
E(SP,
`              {activeTab === "activities" && (
                <div>
                  <label className="pr-field-label">{labels.project} *</label>`,
`              {activeTab === "activities" && !tagMode && (
                <div>
                  <label className="pr-field-label">{labels.project} *</label>`)
E(SP,
`              {activeTab === "locations" && (
                <div>
                  <label className="pr-field-label">{labels.project} (optional)</label>`,
`              {activeTab === "locations" && !tagMode && (
                <div>
                  <label className="pr-field-label">{labels.project} (optional)</label>`)

// ---------------------------------------------------------------- Company settings: rename tags
const CP = 'src/app/dashboard/settings/company/page.tsx'
E(CP,
`import { Upload, Save } from "lucide-react"`,
`import { Upload, Save } from "lucide-react"
import { usePlan } from "@/contexts/PlanContext"`)
E(CP,
`  const fileInputRef = useRef<HTMLInputElement>(null)
`,
`  const fileInputRef = useRef<HTMLInputElement>(null)
  const { hasFeature } = usePlan()
  const [tagBusinessType, setTagBusinessType] = useState("")
  const [tagLoc, setTagLoc] = useState("")
  const [tagAct, setTagAct] = useState("")
  const [tagMsg, setTagMsg] = useState("")
  const [tagSaving, setTagSaving] = useState(false)
  const showTagNames = hasFeature("analytic_tags") && tagBusinessType !== "" && tagBusinessType !== "ngo" && tagBusinessType !== "construction"
`)
E(CP,
`  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {`,
`  // Names of the optional Location / Activity tags (only for companies with the tags feature)
  useEffect(() => {
    if (!companyId) return
    supabase.from("companies").select("business_type, location_label, activity_label").eq("id", companyId).single()
      .then(({ data }) => {
        if (!data) return
        setTagBusinessType((data as any).business_type || "")
        setTagLoc((data as any).location_label || "")
        setTagAct((data as any).activity_label || "")
      })
  }, [companyId])

  const saveTagNames = async () => {
    setTagSaving(true)
    setTagMsg("")
    try {
      const res = await fetch("/api/company/tag-labels", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ location_label: tagLoc, activity_label: tagAct }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) { setTagMsg("Error: " + (json.error || "could not save")); setTagSaving(false); return }
      setTagMsg("Saved. Reloading...")
      setTimeout(() => window.location.reload(), 1000)
    } catch (e: any) {
      setTagMsg("Error: " + (e?.message || "could not save"))
    }
    setTagSaving(false)
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {`)
E(CP,
`          {/* ✅ Fiscal Year Start Month – NEW FIELD */}`,
`          {showTagNames && (
            <div style={{ marginBottom: 20, padding: 14, border: "1px solid var(--border)", borderRadius: 10 }}>
              <label className="inv-label">Names of your report tags</label>
              <p style={{ fontSize: 11, color: "var(--text-muted)", margin: "0 0 10px" }}>
                Choose the words you want to see on invoices, bills and reports. Leave empty to keep "Location" and "Activity".
              </p>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 12 }}>
                <div>
                  <label className="inv-label">"Location" is called</label>
                  <input className="inv-input" value={tagLoc} maxLength={30} placeholder="Location" onChange={e => setTagLoc(e.target.value)} />
                </div>
                <div>
                  <label className="inv-label">"Activity" is called</label>
                  <input className="inv-input" value={tagAct} maxLength={30} placeholder="Activity" onChange={e => setTagAct(e.target.value)} />
                </div>
              </div>
              <button type="button" onClick={saveTagNames} disabled={tagSaving}
                style={{ padding: "8px 16px", borderRadius: 8, border: "1.5px solid var(--primary)", background: "var(--primary)", color: "var(--primary-text)", fontWeight: 600, cursor: "pointer", fontSize: 13 }}>
                {tagSaving ? "Saving..." : "Save names"}
              </button>
              {tagMsg && <span style={{ marginLeft: 10, fontSize: 12, color: "var(--text-muted)" }}>{tagMsg}</span>}
            </div>
          )}

          {/* ✅ Fiscal Year Start Month – NEW FIELD */}`)

// ---------------------------------------------------------------- new API route
newFiles.push({ file: 'src/app/api/company/tag-labels/route.ts', content:
`import { NextRequest, NextResponse } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { resolveBudgetActor } from '@/lib/budgetServer'
import { logDataChange } from '@/lib/audit'

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

// Saves the company's own names for the optional Location / Activity tags.
// Admin only. Only companies that have the "analytic_tags" feature switched on.
export async function PUT(request: NextRequest) {
  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll() },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options))
        },
      },
    }
  )

  const { data: { user }, error: userError } = await supabase.auth.getUser()
  if (userError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { actor, response } = await resolveBudgetActor(user, supabaseAdmin)
  if (!actor) return response!
  if (actor.role !== 'admin') {
    return NextResponse.json({ error: 'Only an admin can change these names' }, { status: 403 })
  }

  const body = await request.json().catch(() => null)
  const clean = (v: any) => {
    const s = typeof v === 'string' ? v.trim().replace(/\\s+/g, ' ') : ''
    return s === '' ? null : s.slice(0, 30)
  }
  const location_label = clean(body?.location_label)
  const activity_label = clean(body?.activity_label)

  // the company must really have the feature (and not be NGO / Construction)
  const { data: company } = await supabaseAdmin
    .from('companies').select('business_type, location_label, activity_label').eq('id', actor.companyId).single()
  if (!company) return NextResponse.json({ error: 'Company not found' }, { status: 404 })
  if (company.business_type === 'ngo' || company.business_type === 'construction') {
    return NextResponse.json({ error: 'Not available for this company type' }, { status: 400 })
  }
  const { data: cf } = await supabaseAdmin
    .from('company_features').select('enabled, features!inner(code)')
    .eq('company_id', actor.companyId).eq('features.code', 'analytic_tags').maybeSingle()
  if (!cf?.enabled) return NextResponse.json({ error: 'This feature is not enabled for your company' }, { status: 403 })

  const { error } = await supabaseAdmin
    .from('companies').update({ location_label, activity_label }).eq('id', actor.companyId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  await logDataChange(
    'companies', actor.companyId, 'UPDATE',
    { location_label: company.location_label, activity_label: company.activity_label },
    { location_label, activity_label }
  )

  return NextResponse.json({ success: true, location_label, activity_label })
}
` })

// ================================================================= engine
const root = process.cwd()
if (!fs.existsSync(path.join(root, 'src', 'lib', 'labels.ts'))) {
  console.error('Run this from the frontend folder (the one that contains src\\lib\\labels.ts).')
  process.exit(1)
}
const byFile = {}
for (const e of edits) (byFile[e.file] = byFile[e.file] || []).push(e)

const out = {}   // file -> new text, with the original line ending style
let failed = 0
for (const [file, list] of Object.entries(byFile)) {
  const full = path.join(root, file)
  if (!fs.existsSync(full)) { console.error('MISSING FILE: ' + file); failed++; continue }
  const raw = fs.readFileSync(full, 'utf8')
  const crlf = raw.includes('\r\n')
  let text = raw.replace(/\r\n/g, '\n')
  for (const e of list) {
    const n = text.split(e.find).length - 1
    if (n !== e.count) {
      console.error('ANCHOR PROBLEM in ' + file + ': expected ' + e.count + ' match(es), found ' + n + ' for:\n   ' + e.find.split('\n')[0].trim().slice(0, 100))
      failed++
      continue
    }
    text = text.split(e.find).join(e.replace)
  }
  out[file] = crlf ? text.replace(/\n/g, '\r\n') : text
}
for (const f of newFiles) {
  if (fs.existsSync(path.join(root, f.file))) { console.error('FILE ALREADY EXISTS: ' + f.file + ' (not overwritten)'); failed++ }
}
if (failed) { console.error('\nNOTHING WAS CHANGED. ' + failed + ' problem(s) above. Send me this output.'); process.exit(1) }

for (const [file, text] of Object.entries(out)) {
  fs.writeFileSync(path.join(root, file), text, 'utf8')
  console.log('patched  ' + file)
}
for (const f of newFiles) {
  const full = path.join(root, f.file)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, f.content, 'utf8')
  console.log('created  ' + f.file)
}
console.log('\nDONE. ' + Object.keys(out).length + ' files patched, ' + newFiles.length + ' created.')