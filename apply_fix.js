// OneAccounts - Stage 2D patch (Profit & Loss by Location / Activity)
// Run from the frontend folder:   node apply_fix.js
// Safe: every edit is checked first. If ANY anchor is not found exactly as expected,
// NOTHING is written and you are told which one failed.
const fs = require('fs')
const path = require('path')

const edits = []           // { file, find, replace, count }
const newFiles = []        // { file, content }
const E = (file, find, replace, count = 1) => edits.push({ file, find, replace, count })

// ------------------------------------------------------------ API route: pass the new filters
const AR = 'src/app/api/profit-loss/route.ts'
E(AR,
`  const projectId = searchParams.get('projectId')
`,
`  const projectId = searchParams.get('projectId')
  const locationId = searchParams.get('locationId')
  const activityId = searchParams.get('activityId')
`)
E(AR,
`    p_project_id: projectId ? Number(projectId) : null,
  })`,
`    p_project_id: projectId ? Number(projectId) : null,
    p_location_id: locationId ? Number(locationId) : null,
    p_activity_id: activityId ? Number(activityId) : null,
  })`)

// ------------------------------------------------------------ PDF: show the filter under the period
const PF = 'src/lib/pdf/profitLossPDF.ts'
E(PF,
`  mode: "overall" | "compare"
`,
`  mode: "overall" | "compare"
  filterLabel?: string
`)
E(PF,
`  doc.text(\`From: \${data.startDate}  To: \${data.endDate}\`, PW - MR, LOGO_Y + 16, { align: "right" })
`,
`  doc.text(\`From: \${data.startDate}  To: \${data.endDate}\`, PW - MR, LOGO_Y + 16, { align: "right" })
  if (data.filterLabel) {
    doc.text(data.filterLabel, PW - MR, LOGO_Y + 20, { align: "right" })
  }
`)

// ------------------------------------------------------------ Profit & Loss page
const PP = 'src/app/dashboard/reports/profit-loss/page.tsx'
E(PP,
`import CurrencyTag from "@/components/CurrencyTag"
`,
`import CurrencyTag from "@/components/CurrencyTag"
import { usePlan } from "@/contexts/PlanContext"
import { applyTagNames, getLabelSet, simplePlural, type BusinessType } from "@/lib/labels"
`)
E(PP,
`  const [projects, setProjects] = useState<any[]>([])
`,
`  const [projectsRaw, setProjects] = useState<any[]>([])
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
`)
E(PP,
`      if (selectedProjectId) url += \`&projectId=\${encodeURIComponent(selectedProjectId)}\`
`,
`      if (selectedProjectId) url += \`&projectId=\${encodeURIComponent(selectedProjectId)}\`
      if (tagMode && !compareMode) {
        if (selectedLocationId) url += \`&locationId=\${encodeURIComponent(selectedLocationId)}\`
        if (selectedActivityId) url += \`&activityId=\${encodeURIComponent(selectedActivityId)}\`
      }
`)
E(PP,
`  }, [startDate, endDate, selectedProjectId])`,
`  }, [startDate, endDate, selectedProjectId, selectedLocationId, selectedActivityId, tagMode && compareMode, tagMode])`)
E(PP,
`  const revenueAccounts = accounts.filter(a => a.type === "Revenue")
`,
`  // Names + lists for the optional Location / Activity filters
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
        selectedLocationId ? \`\${tagLabels.location}: \${tagLocations.find(l => String(l.id) === selectedLocationId)?.name || ""}\` : "",
        selectedActivityId ? \`\${tagLabels.activity}: \${tagActivities.find(a => String(a.id) === selectedActivityId)?.name || ""}\` : "",
      ].filter(Boolean).join("   |   ")
    : ""

  const revenueAccounts = accounts.filter(a => a.type === "Revenue")
`)
// comparison by Location / Activity: totals come from the database (one call per tag, no row limit)
E(PP,
`      const { data: lines, error } = await supabase
        .from("journal_lines")`,
`      if (tagMode) {
        const dimParam = compareBy === "activity" ? "activityId" : "locationId"
        const perTag = await Promise.all(projects.map(async (p: any) => {
          try {
            const res = await fetch(\`/api/profit-loss?startDate=\${encodeURIComponent(startDate)}&endDate=\${encodeURIComponent(endDate)}&\${dimParam}=\${p.id}\`)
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

      const { data: lines, error } = await supabase
        .from("journal_lines")`)
E(PP,
`  }, [compareMode, accounts, projects, startDate, endDate])`,
`  }, [compareMode, accounts, projects, startDate, endDate, tagMode, compareBy])`)
// drill-down to the ledger has no Location / Activity filter, so it is switched off while one is on
E(PP,
`  const navigateToTrialBalance = (type: string, category?: string) => {
`,
`  const navigateToTrialBalance = (type: string, category?: string) => {
    if (tagMode && (selectedLocationId || selectedActivityId)) return
`)
E(PP,
`  const openTrialForAccount = (account: any) => {
`,
`  const openTrialForAccount = (account: any) => {
    if (tagMode && (selectedLocationId || selectedActivityId)) return
`)
// filter bar
E(PP,
`        <select className="project-select" style={{ width: 180 }} value={selectedProjectId} onChange={e => setSelectedProjectId(e.target.value)}>
          <option value="">All Projects</option>
          {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>`,
`        {!tagMode && (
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
        )}`)
E(PP,
`          Compare Projects
        </label>`,
`          {tagMode ? "Compare by" : "Compare Projects"}
        </label>
        {tagMode && compareMode && (
          <select className="project-select" style={{ width: 150 }} value={compareBy} onChange={e => setCompareBy(e.target.value as "location" | "activity")}>
            <option value="location">{tagLabels.location}</option>
            <option value="activity">{tagLabels.activity}</option>
          </select>
        )}`)
E(PP,
`          <button className="oa-btn oa-btn-outline" onClick={handleExportExcel}><Download size={14} /> Excel</button>
        </div>
      </div>
`,
`          <button className="oa-btn oa-btn-outline" onClick={handleExportExcel}><Download size={14} /> Excel</button>
        </div>
      </div>
      {tagFilterLabel && (
        <div style={{ fontSize: 11, color: "var(--text-muted)", margin: "6px 0 10px" }}>
          Showing only: {tagFilterLabel}. Click-through to the ledger is switched off while a filter is on.
        </div>
      )}
`)
// compare-view texts
E(PP,
`>Loading project comparison…</div>`,
`>{tagMode ? "Loading comparison…" : "Loading project comparison…"}</div>`)
E(PP,
`>No projects found. Please create projects first.</div>`,
`>{tagMode ? \`No \${simplePlural(compareBy === "activity" ? tagLabels.activity : tagLabels.location).toLowerCase()} found. Add them from the sidebar first.\` : "No projects found. Please create projects first."}</div>`)
E(PP,
`Tag invoices, bills, or journal entries with a project to see data here.`,
`{tagMode ? "Tag invoice, bill or cash sale lines to see data here." : "Tag invoices, bills, or journal entries with a project to see data here."}`)
// exports show the filter
E(PP,
`        mode: "overall" as const,
`,
`        mode: "overall" as const,
        filterLabel: tagFilterLabel,
`)
E(PP,
`        mode: "compare" as const,
`,
`        mode: "compare" as const,
        filterLabel: tagMode ? \`By \${compareBy === "activity" ? tagLabels.activity : tagLabels.location}\` : "",
`)
E(PP,
`        [period],
        [""],
        ["Account", "Amount (PKR)"],`,
`        [period + (tagFilterLabel ? "   |   " + tagFilterLabel : "")],
        [""],
        ["Account", "Amount (PKR)"],`)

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