// Sales Orders Stage 3 - connects the invoice page and the Sales Returns list to the new return screen.
// Patches existing files (invoice page, return pages, breadcrumb) (all-or-nothing, safe to run twice). Backups: <file>.bak_so3
const fs = require("fs")
const path = require("path")

const patches = [
  { file: "src/app/dashboard/invoices/[id]/page.tsx",
    find: '<button className="oa-btn" onClick={() => setShowReturn(true)} title="Fully reverse this invoice"><Undo2 size={14} /> Return</button>',
    repl: '<button className="oa-btn" onClick={() => (hasFeature("sales_orders") ? router.push(`/dashboard/sales-returns/create?invoice=${invoice.id}`) : setShowReturn(true))} title={hasFeature("sales_orders") ? "Return items from this invoice" : "Fully reverse this invoice"}><Undo2 size={14} /> Return</button>',
    done: 'sales-returns/create?invoice=${invoice.id}' },
  { file: "src/app/dashboard/invoices/[id]/page.tsx",
    find: '  const [showReturn, setShowReturn] = useState(false)\n',
    repl: '  const [showReturn, setShowReturn] = useState(false)\n  // ?return=full opens the old full-return window (for invoices that cannot be returned item by item)\n  useEffect(() => {\n    if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("return") === "full") setShowReturn(true)\n  }, [])\n',
    done: 'get("return") === "full"' },
  { file: "src/app/dashboard/sales-returns/[id]/page.tsx",
    find: '      const fmt = (d?: string) =>',
    repl: '      const { data: stl } = await supabase.from("sales_return_settlements").select("applied_to_invoice, freed_to_advance").eq("return_id", ret.id).maybeSingle()\n      const fmt = (d?: string) =>',
    done: 'from("sales_return_settlements")' },
  { file: "src/app/dashboard/sales-returns/[id]/page.tsx",
    find: '        reason, settlement: null,',
    repl: '        reason, settlement: stl ? { appliedToInvoice: Number((stl as any).applied_to_invoice), movedToAdvance: Number((stl as any).freed_to_advance) } : null,',
    done: 'movedToAdvance: Number((stl as any)' },
  { file: "src/components/Breadcrumb.tsx",
    find: '  new:             { label: "New" },\n  edit:            { label: "Edit" },\n}',
    repl: '  "sales-orders":  { label: "Sales Orders",  module: "Sales" },\n  "sales-returns": { label: "Sales Returns", module: "Sales" },\n  create:          { label: "New Return" },\n  new:             { label: "New" },\n  edit:            { label: "Edit" },\n}',
    done: '"sales-orders":  { label: "Sales Orders"' },
  { file: "src/contexts/BreadcrumbContext.tsx",
    find: '  return /\\/(new|edit|apply-advance)$/.test(path)',
    repl: '  return /\\/(new|edit|create|apply-advance)$/.test(path)',
    done: 'new|edit|create|apply-advance' },
  { file: "src/app/dashboard/sales-returns/page.tsx",
    find: 'use Return</p>\n          </div>\n        </div>\n      </div>\n',
    repl: 'use Return</p>\n          </div>\n        </div>\n        {hasFeature("sales_orders") && (\n          <button className="oa-btn oa-btn-primary" onClick={() => router.push("/dashboard/sales-returns/create")}>New Return</button>\n        )}\n      </div>\n',
    done: 'sales-returns/create"' },
]

const root = process.cwd()
const plan = []
let failed = false
for (const p of patches) {
  const fp = path.join(root, p.file)
  if (!fs.existsSync(fp)) { console.log("MISSING FILE:", p.file, "- run this from the frontend folder"); failed = true; continue }
  const ex = plan.find(x => x.fp === fp)
  const raw = ex ? ex.raw : fs.readFileSync(fp, "utf8")
  const crlf = raw.includes("\r\n")
  const conv = (s) => (crlf ? s.replace(/\n/g, "\r\n") : s)
  const content = ex ? ex.out : raw
  if (content.includes(conv(p.done))) { console.log("already patched:", p.file, "-", p.done.slice(0, 40)); continue }
  const find = conv(p.find)
  const count = content.split(find).length - 1
  if (count !== 1) { console.log(`ANCHOR PROBLEM in ${p.file}: found ${count} times (need 1): ${JSON.stringify(p.find.slice(0, 70))}`); failed = true; continue }
  const out = content.replace(find, () => conv(p.repl))
  if (ex) ex.out = out; else plan.push({ fp, file: p.file, raw, out })
}
if (failed) { console.log("\nNOTHING WAS CHANGED. Send me this output."); process.exit(1) }
for (const x of plan) {
  fs.writeFileSync(x.fp + ".bak_so3", x.raw)
  fs.writeFileSync(x.fp, x.out)
  console.log("patched:", x.file)
}
console.log(plan.length ? "\nOK - " + plan.length + " file(s) patched." : "\nOK - nothing to do.")
