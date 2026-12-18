// apply_edit_details.js - adds the "Edit details" button + panel to the invoice page (Sales Order invoices only).
// Run from the frontend folder (the one with package.json):  node apply_edit_details.js
// ALL-OR-NOTHING: every expected text must be found exactly once, otherwise NOTHING is written.
// Backs up the page OUTSIDE the project. Safe to run twice.
const fs = require("fs"), path = require("path"), os = require("os")
const page = path.join("src", "app", "dashboard", "invoices", "[id]", "page.tsx")
const comp = path.join("src", "components", "EditInvoiceDetails.tsx")
const stop = m => { console.log("STOPPED, nothing was changed: " + m); process.exit(1) }
if (!fs.existsSync("package.json")) stop("run this from the frontend folder (the one with package.json).")
if (!fs.existsSync(page)) stop("invoice page not found: " + page)
if (!fs.existsSync(comp)) stop("component file missing: " + comp + " (unpack the zip into the frontend folder first).")
let src = fs.readFileSync(page, "utf8")
if (src.includes("EditInvoiceDetails")) { console.log("Already applied. Nothing to do."); process.exit(0) }
const eol = src.includes("\r\n") ? "\r\n" : "\n"
const N = s => s.replace(/\n/g, eol)
const edits = [
  [ 'import GatePassChip, { type GatePassData } from "@/components/GatePassChip"\n',
    'import GatePassChip, { type GatePassData } from "@/components/GatePassChip"\nimport EditInvoiceDetails from "@/components/EditInvoiceDetails"\n' ],
  [ '  const [showReturn, setShowReturn] = useState(false)\n',
    '  const [showReturn, setShowReturn] = useState(false)\n  const [showEditDetails, setShowEditDetails] = useState(false)\n  const [reloadKey, setReloadKey] = useState(0)\n  const canEditDetails = role === "admin" || role === "accountant"\n' ],
  [ '            debit: l.debit || 0, credit: l.credit || 0\n          })))\n        }\n      })\n  }, [companyId, invoiceId])\n',
    '            debit: l.debit || 0, credit: l.credit || 0\n          })))\n        }\n      })\n  }, [companyId, invoiceId, reloadKey])\n' ],
  [ '<Pencil size={14} /> Edit</button>}\n',
    '<Pencil size={14} /> Edit</button>}\n          {(invoice as any).so_id && canEditDetails && !(invoice as any).reversed_at && <button className="oa-btn" onClick={() => setShowEditDetails(true)} title="Change the invoice number, reference or notes"><Pencil size={14} /> Edit details</button>}\n' ],
  [ 'so it cannot be edited here.\n',
    'so its items and amounts cannot be edited. Use <b>Edit details</b> for the number, reference and notes.\n' ],
  [ '      {showReturn && invoice.company_id && (\n',
    '      {showEditDetails && companyId && (\n        <EditInvoiceDetails companyId={companyId} invoiceId={invoice.id} invoiceNo={invoice.invoice_no}\n          reference={(invoice as any).reference || ""} notes={invoice.notes || ""}\n          hasReturns={isReturned || Number((invoice as any).returned_amount || 0) > 0}\n          onClose={() => setShowEditDetails(false)} onSaved={() => { setShowEditDetails(false); setReloadKey(k => k + 1) }} />\n      )}\n      {showReturn && invoice.company_id && (\n' ],
]
let out = src
for (const [a, b] of edits) {
  const A = N(a), B = N(b)
  const n = out.split(A).length - 1
  if (n !== 1) stop("expected text found " + n + " times (need exactly 1): " + a.slice(0, 70).replace(/\n/g, " "))
  out = out.replace(A, () => B)
}
const bdir = path.join(os.homedir(), "oneaccounts_backups"); fs.mkdirSync(bdir, { recursive: true })
const bak = path.join(bdir, "invoice_page_" + Date.now() + ".tsx.bak"); fs.copyFileSync(page, bak)
fs.writeFileSync(page, out, "utf8")
if (!fs.readFileSync(page, "utf8").includes("EditInvoiceDetails")) { fs.copyFileSync(bak, page); stop("write check failed, original restored.") }
console.log("Done. Backup: " + bak)
console.log("Next: build/deploy as usual (git add -A, commit, push) and paste the Vercel build log.")
