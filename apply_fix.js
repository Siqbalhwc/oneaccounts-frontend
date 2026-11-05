// OneAccounts - Stage 2C-3 patch (optional Location / Activity tags on the Cash Sale form)
// Run from the frontend folder:   node apply_fix.js
// Safe: every edit is checked first. If ANY anchor is not found exactly as expected,
// NOTHING is written and you are told which one failed.
const fs = require('fs')
const path = require('path')

const edits = []           // { file, find, replace, count }
const newFiles = []        // { file, content }
const E = (file, find, replace, count = 1) => edits.push({ file, find, replace, count })

const CS = 'src/app/dashboard/cash-sales/new/page.tsx'
E(CS,
`import CurrencyTag from "@/components/CurrencyTag"`,
`import CurrencyTag from "@/components/CurrencyTag"
import { usePlan } from "@/contexts/PlanContext"
import { applyTagNames, getLabelSet, type BusinessType } from "@/lib/labels"`)
E(CS,
`  const [items, setItems] = useState<any[]>([])
`,
`  const [items, setItems] = useState<any[]>([])
  // Optional tags (Trading / Service companies with the "analytic_tags" feature)
  const { hasFeature } = usePlan()
  const [businessType, setBusinessType] = useState("")
  const [tagNames, setTagNames] = useState<{ location: string; activity: string }>({ location: "", activity: "" })
  const [locations, setLocations] = useState<any[]>([])
  const [activities, setActivities] = useState<any[]>([])
  const tagMode = hasFeature("analytic_tags") && businessType !== "" && businessType !== "ngo" && businessType !== "construction"
  const tagLabels = applyTagNames(getLabelSet(businessType as BusinessType), tagNames.location, tagNames.activity)
`)
E(CS,
`      setCompanyId(cid)
`,
`      setCompanyId(cid)
      supabase.from("companies").select("business_type, location_label, activity_label").eq("id", cid).single()
        .then(({ data }) => {
          if (!data) return
          setBusinessType((data as any).business_type || "")
          setTagNames({ location: (data as any).location_label || "", activity: (data as any).activity_label || "" })
        })
      supabase.from("locations").select("id, name").eq("company_id", cid).is("deleted_at", null).order("name")
        .then(r => r.data && setLocations(r.data))
      supabase.from("activities").select("id, name").eq("company_id", cid).is("deleted_at", null).order("name")
        .then(r => r.data && setActivities(r.data))
`)
// editing a sale loads its saved tags
E(CS,
`              unit: prod?.unit || "PCS",
            }`,
`              unit: prod?.unit || "PCS",
              location_id: item.location_id || null,
              activity_id: item.activity_id || null,
            }`)
// helpers + new lines start with the customer's default tags
E(CS,
`  const addProductItem = (prod: any) => {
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

  const addProductItem = (prod: any) => {
`)
E(CS,
`      available: prod.qty_on_hand || 0,
      unit: prod.unit || "PCS",
    }])`,
`      available: prod.qty_on_hand || 0,
      unit: prod.unit || "PCS",
      location_id: tagMode ? (selectedCustomer?.default_location_id ?? null) : null,
      activity_id: tagMode ? (selectedCustomer?.default_activity_id ?? null) : null,
    }])`)
E(CS,
`      available: undefined,
      unit: "",
    }])`,
`      available: undefined,
      unit: "",
      location_id: tagMode ? (selectedCustomer?.default_location_id ?? null) : null,
      activity_id: tagMode ? (selectedCustomer?.default_activity_id ?? null) : null,
    }])`)
// posting sends the tags (create and update)
E(CS,
`        unit_price: i.unit_price,
      }))`,
`        unit_price: i.unit_price,
        location_id: tagMode ? (i.location_id || null) : null,
        activity_id: tagMode ? (i.activity_id || null) : null,
      }))`)
E(CS,
`if (record) { setCustomerId(Number(record.id)); setSelectedCustomer(record) }`,
`if (record) { setCustomerId(Number(record.id)); setSelectedCustomer(record); applyCustomerTags(record) }`)
// the small Location / Activity row under every line
E(CS,
`                  {stockErrors[idx] && <div style={{ fontSize: 11, color: "#EF4444", marginTop: -4, marginBottom: 8 }}>{stockErrors[idx]}</div>}
`,
`                  {stockErrors[idx] && <div style={{ fontSize: 11, color: "#EF4444", marginTop: -4, marginBottom: 8 }}>{stockErrors[idx]}</div>}
                  {tagMode && (
                    <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: "0 4px 8px 4px" }}>
                      <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{tagLabels.location}</span>
                      <div style={{ flex: "1 1 140px", maxWidth: 230, minWidth: 130 }}>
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
                      <div style={{ flex: "1 1 140px", maxWidth: 230, minWidth: 130 }}>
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
`)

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