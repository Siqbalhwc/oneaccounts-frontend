// OneAccounts - Stage 2C patch (optional Location / Activity tags on Bill, Invoice, Customer, Supplier)
// Run from the frontend folder:   node apply_fix.js
// Safe: every edit is checked first. If ANY anchor is not found exactly as expected,
// NOTHING is written and you are told which one failed.
const fs = require('fs')
const path = require('path')

const edits = []           // { file, find, replace, count }
const newFiles = []        // { file, content }
const E = (file, find, replace, count = 1) => edits.push({ file, find, replace, count })

// =================================================================== BILL FORM
const BP = 'src/app/dashboard/bills/new/page.tsx'
E(BP,
`  const [businessType, setBusinessType] = useState("")
`,
`  const [businessType, setBusinessType] = useState("")
  const [tagNames, setTagNames] = useState<{ location: string; activity: string }>({ location: "", activity: "" })
`)
E(BP,
`  const isConstruction = businessType === "construction"
`,
`  const isConstruction = businessType === "construction"
  // Optional-tags mode: Trading / Service companies with the "analytic_tags" feature.
  // Location / Activity are optional, available on every line (also product lines), with no budget rules.
  const tagMode = hasFeature("analytic_tags") && businessType !== "" && !isNGO && !isConstruction
`)
E(BP,
`    location: getLabel(businessType as BusinessType, "location"),`,
`    location: tagMode && tagNames.location ? tagNames.location : getLabel(businessType as BusinessType, "location"),`)
E(BP,
`    activity: getLabel(businessType as BusinessType, "activity"),`,
`    activity: tagMode && tagNames.activity ? tagNames.activity : getLabel(businessType as BusinessType, "activity"),`)
E(BP,
`supabase.from("companies").select("business_type").eq("id", cid).single()`,
`supabase.from("companies").select("business_type, location_label, activity_label").eq("id", cid).single()`)
E(BP,
`.then(r => { if (r.data) setBusinessType(r.data.business_type || "") })`,
`.then(r => { if (r.data) { setBusinessType(r.data.business_type || ""); setTagNames({ location: (r.data as any).location_label || "", activity: (r.data as any).activity_label || "" }) } })`)
// columns / headers / grid also show in tag mode
E(BP, `isNGO || locations.length > 0`, `isNGO || tagMode || locations.length > 0`, 6)
E(BP, `isNGO || activities.length > 0`, `isNGO || tagMode || activities.length > 0`, 6)
// nothing mandatory in tag mode
E(BP, `if (showLoc && !item.location_id) {`, `if (showLoc && !tagMode && !item.location_id) {`, 2)
E(BP, `if (showAct && !item.activity_id) {`, `if (showAct && !tagMode && !item.activity_id) {`, 2)
// product lines get the pickers too in tag mode
E(BP,
`                          {(isNGO || tagMode || locations.length > 0) && (
                            item.product_id ? (`,
`                          {(isNGO || tagMode || locations.length > 0) && (
                            item.product_id && !tagMode ? (`)
E(BP,
`                          {(isNGO || tagMode || activities.length > 0) && (
                            item.product_id ? (`,
`                          {(isNGO || tagMode || activities.length > 0) && (
                            item.product_id && !tagMode ? (`)
// every Activity is available whatever the Location (no budgets here)
E(BP,
`  const getFilteredActivities = (locationId: string) => {
`,
`  const getFilteredActivities = (locationId: string) => {
    if (tagMode) return activities
`)
// no budget lookups in tag mode
E(BP,
`    locationId: number | null
  ) => {
`,
`    locationId: number | null
  ) => {
    if (tagMode) return null
`)
E(BP, `  }, [companyId, budgetInfo, supabase])`, `  }, [companyId, budgetInfo, supabase, tagMode])`)
// supplier default Location / Activity
E(BP,
`  const selectSupplier = (s: any) => {
`,
`  // Optional tags: fill the supplier's default Location / Activity on lines that have none yet
  const applySupplierTags = (s: any) => {
    if (!tagMode || !s) return
    const loc = s.default_location_id ? String(s.default_location_id) : ""
    const act = s.default_activity_id ? String(s.default_activity_id) : ""
    if (!loc && !act) return
    setItems(prev => prev.map((it: any) => ({ ...it, location_id: it.location_id || loc, activity_id: it.activity_id || act })))
  }

  const selectSupplier = (s: any) => {
`)
E(BP,
`    setSelectedSupplier(s)
    setSupplierSearch(s.name)
`,
`    setSelectedSupplier(s)
    applySupplierTags(s)
    setSupplierSearch(s.name)
`)
E(BP,
`                      setSelectedSupplier(record)
`,
`                      setSelectedSupplier(record)
                      applySupplierTags(record)
`)
E(BP,
`      unit_price: prod.cost_price,
      total: 0,
      location_id: "",
      activity_id: "",`,
`      unit_price: prod.cost_price,
      total: 0,
      location_id: tagMode && selectedSupplier?.default_location_id ? String(selectedSupplier.default_location_id) : "",
      activity_id: tagMode && selectedSupplier?.default_activity_id ? String(selectedSupplier.default_activity_id) : "",`)
E(BP,
`      qty: 1,
      unit_price: 0,
      total: 0,
      location_id: "",
      activity_id: "",`,
`      qty: 1,
      unit_price: 0,
      total: 0,
      location_id: tagMode && selectedSupplier?.default_location_id ? String(selectedSupplier.default_location_id) : "",
      activity_id: tagMode && selectedSupplier?.default_activity_id ? String(selectedSupplier.default_activity_id) : "",`)

// =================================================================== INVOICE FORM
const IP = 'src/app/dashboard/invoices/new/page.tsx'
E(IP,
`import { round2, fmtMoney, fmtRate } from "@/lib/money"`,
`import { round2, fmtMoney, fmtRate } from "@/lib/money"
import { applyTagNames, getLabelSet, type BusinessType } from "@/lib/labels"`)
E(IP,
`  const [businessType, setBusinessType] = useState("")
`,
`  const [businessType, setBusinessType] = useState("")
  const [tagNames, setTagNames] = useState<{ location: string; activity: string }>({ location: "", activity: "" })
  const [locations, setLocations] = useState<any[]>([])
  const [activities, setActivities] = useState<any[]>([])
`)
E(IP,
`  const isNGO = businessType === "ngo"
`,
`  const isNGO = businessType === "ngo"
  // Optional-tags mode: Trading / Service companies with the "analytic_tags" feature
  const tagMode = hasFeature("analytic_tags") && businessType !== "" && businessType !== "ngo" && businessType !== "construction"
  const tagLabels = applyTagNames(getLabelSet(businessType as BusinessType), tagNames.location, tagNames.activity)
`)
E(IP,
`supabase.from("companies").select("business_type").eq("id", cid).single()`,
`supabase.from("companies").select("business_type, location_label, activity_label").eq("id", cid).single()`)
E(IP,
`.then(({ data }) => { if (data) setBusinessType(data.business_type || "") })`,
`.then(({ data }) => { if (data) { setBusinessType(data.business_type || ""); setTagNames({ location: (data as any).location_label || "", activity: (data as any).activity_label || "" }) } })
      supabase.from("locations").select("id, name").eq("company_id", cid).is("deleted_at", null).order("name")
        .then(r => r.data && setLocations(r.data))
      supabase.from("activities").select("id, name").eq("company_id", cid).is("deleted_at", null).order("name")
        .then(r => r.data && setActivities(r.data))`)
// new lines start with the customer's default tags
E(IP,
`      project_id: null,
      donor_id: null,
      tax_code_id: newTaxCodeId,`,
`      location_id: tagMode ? (selectedCustomer?.default_location_id ?? null) : null,
      activity_id: tagMode ? (selectedCustomer?.default_activity_id ?? null) : null,
      project_id: null,
      donor_id: null,
      tax_code_id: newTaxCodeId,`)
E(IP,
`      project_id: null,
      donor_id: null,
      tax_code_id: null,`,
`      location_id: tagMode ? (selectedCustomer?.default_location_id ?? null) : null,
      activity_id: tagMode ? (selectedCustomer?.default_activity_id ?? null) : null,
      project_id: null,
      donor_id: null,
      tax_code_id: null,`)
// editing an invoice loads its saved tags
E(IP,
`                project_id: item.project_id || null,
                donor_id: item.donor_id || null,
`,
`                location_id: item.location_id || null,
                activity_id: item.activity_id || null,
                project_id: item.project_id || null,
                donor_id: item.donor_id || null,
`)
// posting sends the tags to the kernel function (create and update)
E(IP,
`
          project_id: i.project_id || null,`,
`
          location_id: tagMode ? (i.location_id || null) : null,
          activity_id: tagMode ? (i.activity_id || null) : null,
          project_id: i.project_id || null,`)
E(IP,
`
        project_id: i.project_id || null,`,
`
        location_id: tagMode ? (i.location_id || null) : null,
        activity_id: tagMode ? (i.activity_id || null) : null,
        project_id: i.project_id || null,`)
// customer default Location / Activity + line tag helper
E(IP,
`  const selectCustomer = (c: any) => {
`,
`  // Optional tags: fill the customer's default Location / Activity on lines that have none yet
  const applyCustomerTags = (c: any) => {
    if (!tagMode || !c) return
    const loc = c.default_location_id ?? null
    const act = c.default_activity_id ?? null
    if (loc === null && act === null) return
    setItems(prev => prev.map((it: any) => ({ ...it, location_id: it.location_id ?? loc, activity_id: it.activity_id ?? act })))
  }

  const updateItemTag = (idx: number, field: "location_id" | "activity_id", value: number | null) => {
    setItems(prev => prev.map((it: any, i: number) => (i === idx ? { ...it, [field]: value } : it)))
  }

  const selectCustomer = (c: any) => {
`)
E(IP,
`    setSelectedCustomer(c)
    setCustomerSearch(c.name)
`,
`    setSelectedCustomer(c)
    applyCustomerTags(c)
    setCustomerSearch(c.name)
`)
E(IP,
`                      setSelectedCustomer(record)
`,
`                      setSelectedCustomer(record)
                      applyCustomerTags(record)
`)
// the small Location / Activity row under every line
E(IP,
`                      </Fragment>
                        )
                      })}`,
`                        {tagMode && (
                          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: "2px 8px 8px 8px" }}>
                            <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{tagLabels.location}</span>
                            <div style={{ flex: "1 1 150px", maxWidth: 240, minWidth: 140 }}>
                              <EntityPicker
                                entityType="location"
                                value={locations.find((l: any) => l.id == item.location_id) || null}
                                onChange={(record) => updateItemTag(idx, "location_id", record ? Number(record.id) : null)}
                                placeholder="—"
                                compact
                                allowCreate={false}
                              />
                            </div>
                            <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{tagLabels.activity}</span>
                            <div style={{ flex: "1 1 150px", maxWidth: 240, minWidth: 140 }}>
                              <EntityPicker
                                entityType="activity"
                                value={activities.find((a: any) => a.id == item.activity_id) || null}
                                onChange={(record) => updateItemTag(idx, "activity_id", record ? Number(record.id) : null)}
                                placeholder="—"
                                compact
                                allowCreate={false}
                              />
                            </div>
                          </div>
                        )}
                      </Fragment>
                        )
                      })}`)

// =================================================================== CUSTOMER FORM
const CF = 'src/app/dashboard/customers/new/page.tsx'
E(CF,
`import { Plus, CheckCircle } from "lucide-react"`,
`import { Plus, CheckCircle } from "lucide-react"
import { usePlan } from "@/contexts/PlanContext"`)
E(CF,
`  const [paymentTerms, setPaymentTerms] = useState("Net 15")
`,
`  const [paymentTerms, setPaymentTerms] = useState("Net 15")
  // Optional tags (Trading / Service companies with the "analytic_tags" feature)
  const { hasFeature } = usePlan()
  const [tagBusinessType, setTagBusinessType] = useState("")
  const [tagNames, setTagNames] = useState<{ location: string; activity: string }>({ location: "", activity: "" })
  const [tagLocations, setTagLocations] = useState<any[]>([])
  const [tagActivities, setTagActivities] = useState<any[]>([])
  const [defaultLocationId, setDefaultLocationId] = useState<number | null>(null)
  const [defaultActivityId, setDefaultActivityId] = useState<number | null>(null)
  const tagMode = hasFeature("analytic_tags") && tagBusinessType !== "" && tagBusinessType !== "ngo" && tagBusinessType !== "construction"
`)
E(CF,
`      setCompanyId(cid)
`,
`      setCompanyId(cid)

      supabase.from("companies").select("business_type, location_label, activity_label").eq("id", cid).single()
        .then(({ data }) => {
          if (!data) return
          setTagBusinessType((data as any).business_type || "")
          setTagNames({ location: (data as any).location_label || "", activity: (data as any).activity_label || "" })
        })
      supabase.from("locations").select("id, name").eq("company_id", cid).is("deleted_at", null).order("name")
        .then(r => r.data && setTagLocations(r.data))
      supabase.from("activities").select("id, name").eq("company_id", cid).is("deleted_at", null).order("name")
        .then(r => r.data && setTagActivities(r.data))
`)
E(CF,
`          setPaymentTerms(customer.payment_terms || "Net 15")
`,
`          setPaymentTerms(customer.payment_terms || "Net 15")
          setDefaultLocationId((customer as any).default_location_id ?? null)
          setDefaultActivityId((customer as any).default_activity_id ?? null)
`)
E(CF,
`            opening_balance: balance,
          }),`,
`            opening_balance: balance,
            ...(tagMode ? { default_location_id: defaultLocationId, default_activity_id: defaultActivityId } : {}),
          }),`)
E(CF,
`        payment_terms: paymentTerms,
        created_by: userEmail,`,
`        payment_terms: paymentTerms,
        ...(tagMode ? { default_location_id: defaultLocationId, default_activity_id: defaultActivityId } : {}),
        created_by: userEmail,`)
E(CF,
`                  {PAYMENT_TERMS.map(term => <option key={term} value={term}>{term}</option>)}
                </select>
              </div>
            </div>
`,
`                  {PAYMENT_TERMS.map(term => <option key={term} value={term}>{term}</option>)}
                </select>
              </div>
            </div>
            {tagMode && (
              <div className="inline-group" style={{ marginTop: 12 }}>
                <div>
                  <label className="label">Default {tagNames.location || "Location"}</label>
                  <select className="select" value={defaultLocationId ?? ""} onChange={e => setDefaultLocationId(e.target.value ? Number(e.target.value) : null)}>
                    <option value="">— None —</option>
                    {tagLocations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label">Default {tagNames.activity || "Activity"}</label>
                  <select className="select" value={defaultActivityId ?? ""} onChange={e => setDefaultActivityId(e.target.value ? Number(e.target.value) : null)}>
                    <option value="">— None —</option>
                    {tagActivities.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </div>
              </div>
            )}
`)
// customer update goes through the API route
const CR = 'src/app/api/customers/route.ts'
E(CR,
`const { id, code, name, phone, email, address, country_code, payment_terms, opening_balance } = await request.json()`,
`const { id, code, name, phone, email, address, country_code, payment_terms, opening_balance, default_location_id, default_activity_id } = await request.json()`)
E(CR,
`      payment_terms,
      opening_balance: newOpeningBalance,
    })`,
`      payment_terms,
      opening_balance: newOpeningBalance,
      ...(default_location_id !== undefined ? { default_location_id } : {}),
      ...(default_activity_id !== undefined ? { default_activity_id } : {}),
    })`)

// =================================================================== SUPPLIER FORM
const SF = 'src/app/dashboard/suppliers/new/page.tsx'
E(SF,
`import { Plus, CheckCircle } from "lucide-react"`,
`import { Plus, CheckCircle } from "lucide-react"
import { usePlan } from "@/contexts/PlanContext"`)
E(SF,
`  const [locations, setLocations] = useState<any[]>([])
`,
`  const [locations, setLocations] = useState<any[]>([])
  // Optional tags (Trading / Service companies with the "analytic_tags" feature): no Project, own names
  const { hasFeature } = usePlan()
  const [tagBusinessType, setTagBusinessType] = useState("")
  const [tagNames, setTagNames] = useState<{ location: string; activity: string }>({ location: "", activity: "" })
  const tagMode = hasFeature("analytic_tags") && tagBusinessType !== "" && tagBusinessType !== "ngo" && tagBusinessType !== "construction"
  const locName = tagMode && tagNames.location ? tagNames.location : "Location"
  const actName = tagMode && tagNames.activity ? tagNames.activity : "Activity"
`)
E(SF,
`      // Dependencies
`,
`      supabase.from("companies").select("business_type, location_label, activity_label").eq("id", cid).single()
        .then(({ data }) => {
          if (!data) return
          setTagBusinessType((data as any).business_type || "")
          setTagNames({ location: (data as any).location_label || "", activity: (data as any).activity_label || "" })
        })

      // Dependencies
`)
E(SF,
`              <div>
                <label className="label">Default Project</label>`,
`              {!tagMode && <div>
                <label className="label">Default Project</label>`)
E(SF,
`                  {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Default Location</label>`,
`                  {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </div>}
              <div>
                <label className="label">Default {locName}</label>`)
E(SF,
`<label className="label">Default Activity</label>`,
`<label className="label">Default {actName}</label>`)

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