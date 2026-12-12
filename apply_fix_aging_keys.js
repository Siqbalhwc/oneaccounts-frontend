// Aging screens: give every line its own key so two "Unapplied Advance" lines (one per payment/receipt) do not clash.
// All-or-nothing: checks both anchors first, makes a backup of each file, safe to run twice.
const fs = require("fs")
const path = require("path")
const root = process.cwd()
const edits = [
  { file: "src/app/dashboard/reports/ap-aging/page.tsx",
    from: '<div key={inv.invoiceNo} className="ap-invoice-row">',
    to:   '<div key={String(inv.invoiceId) + "-" + inv.invoiceNo} className="ap-invoice-row">' },
  { file: "src/app/dashboard/reports/ar-aging/page.tsx",
    from: '<div key={inv.invoiceNo} className="ar-invoice-row">',
    to:   '<div key={String(inv.invoiceId) + "-" + inv.invoiceNo} className="ar-invoice-row">' },
]
const plan = []
for (const e of edits) {
  const p = path.join(root, e.file)
  if (!fs.existsSync(p)) { console.log("STOPPED: file not found: " + e.file + " (run this from the frontend folder). Nothing changed."); process.exit(1) }
  const txt = fs.readFileSync(p, "utf8")
  const nFrom = txt.split(e.from).length - 1
  const nTo = txt.split(e.to).length - 1
  if (nTo === 1 && nFrom === 0) { console.log("Already applied: " + e.file); continue }
  if (nFrom !== 1) { console.log("STOPPED: expected 1 place to change in " + e.file + " but found " + nFrom + ". Nothing changed."); process.exit(1) }
  plan.push({ p, txt, e })
}
const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 12)
for (const x of plan) {
  fs.writeFileSync(x.p + ".bak_" + stamp, x.txt)
  fs.writeFileSync(x.p, x.txt.replace(x.e.from, x.e.to))
  console.log("Updated: " + x.e.file)
}
console.log("Done.")
