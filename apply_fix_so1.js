// Sales Orders Stage 1 - patches 5 existing files. All-or-nothing, safe to run twice.
// Backups: <file>.bak_so1
const fs = require("fs")
const path = require("path")

const patches = [
  {
    file: "src/contexts/PlanContext.tsx",
    find: '  "manual_invoice_no",\n]',
    repl: '  "manual_invoice_no",\n  "sales_orders",\n]',
    done: '"sales_orders",',
  },
  {
    file: "src/app/admin/page.tsx",
    find: '"manual_invoice_no",\n]',
    repl: '"manual_invoice_no","sales_orders",\n]',
    done: '"manual_invoice_no","sales_orders"',
  },
  {
    file: "src/app/admin/page.tsx",
    find: '  manual_invoice_no: "Allow manual invoice / bill number",\n}',
    repl: '  manual_invoice_no: "Allow manual invoice / bill number",\n  sales_orders: "Sales Orders (order, invoice and return in one connected flow; Trading)",\n}',
    done: 'sales_orders: "Sales Orders',
  },
  {
    file: "src/app/dashboard/admin/features/page.tsx",
    find: '  "analytic_tags",\n]',
    repl: '  "analytic_tags",\n  "sales_orders",\n]',
    done: '"sales_orders",',
  },
  {
    file: "src/app/dashboard/admin/features/page.tsx",
    find: '  material_management:  { label: "Material Management",',
    repl: '  sales_orders:         { label: "Sales Orders",              desc: "Sales order, then invoice, then return, each step linked to the one before (Trading)", icon: "\\u{1F4DD}" },\n  material_management:  { label: "Material Management",',
    done: 'sales_orders:         { label: "Sales Orders"',
  },
  {
    file: "src/hooks/useNavSections.ts",
    find: "    { label: 'Sales Invoices', icon:",
    repl: "    { label: 'Sales Orders',   icon: '\\u{1F4DD}', href: '/dashboard/sales-orders', feature: 'sales_orders' },\n    { label: 'Sales Invoices', icon:",
    done: "href: '/dashboard/sales-orders'",
  },
  {
    file: "src/app/api/audit-logs/route.ts",
    find: "'cash_purchases', 'purchase_orders']",
    repl: "'cash_purchases', 'purchase_orders', 'sales_orders']",
    done: "'sales_orders']",
  },
]

const root = process.cwd()
const plan = []
let failed = false

for (const p of patches) {
  const fp = path.join(root, p.file)
  if (!fs.existsSync(fp)) { console.log("MISSING FILE:", p.file); failed = true; continue }
  const raw = fs.readFileSync(fp, "utf8")
  const crlf = raw.includes("\r\n")
  const conv = (s) => (crlf ? s.replace(/\n/g, "\r\n") : s)
  const find = conv(p.find), repl = conv(p.repl)
  const content = plan.find(x => x.fp === fp)?.out ?? raw
  if (content.includes(conv(p.done))) { console.log("already patched:", p.file); continue }
  const count = content.split(find).length - 1
  if (count !== 1) { console.log(`ANCHOR PROBLEM in ${p.file}: found ${count} times (need exactly 1):`, JSON.stringify(p.find.slice(0, 60))); failed = true; continue }
  const out = content.replace(find, () => repl)
  const ex = plan.find(x => x.fp === fp)
  if (ex) ex.out = out; else plan.push({ fp, file: p.file, raw, out })
}

if (failed) { console.log("\nNOTHING WAS CHANGED (one or more checks failed). Send me this output."); process.exit(1) }

for (const x of plan) {
  fs.writeFileSync(x.fp + ".bak_so1", x.raw)
  fs.writeFileSync(x.fp, x.out)
  console.log("patched:", x.file)
}
console.log(plan.length ? "\nOK - " + plan.length + " file(s) patched." : "\nOK - nothing to do.")
