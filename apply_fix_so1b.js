// Stage 1B - adds a "PDF" (Credit Note) button to the existing Sales Return page.
// It works for EVERY company (no feature needed). All-or-nothing, safe to run twice.
// Backup: src/app/dashboard/sales-returns/[id]/page.tsx.bak_so1b
const fs = require("fs")
const path = require("path")

const HANDLER = `  const handleCreditNotePDF = async () => {
    if (!ret) return
    try {
      const { data: cu } = await supabase.from("customers")
        .select("name, code, phone, address, email, ntn, strn").eq("id", ret.party_id).maybeSingle()
      const fmt = (d?: string) => (d ? new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "")
      const lines = (ret.items || []).map((i: any) => ({
        description: i.description || i.product_name || "",
        qty: Number(i.qty || 0), unit_price: Number(i.unit_price || 0),
        tax_rate: Number(i.tax_rate || 0), tax_amount: Number(i.tax_amount || 0), total: Number(i.total || 0),
      }))
      const totalTax = lines.reduce((s: number, l: any) => s + l.tax_amount, 0)
      const note = String(ret.notes || "")
      const m = note.match(/Reason:\\s*(.*)$/)
      const reason = m ? m[1] : (note && !/^Return of Invoice/.test(note) ? note : null)
      const doc = await generateCreditNotePDF({
        companyName: companyName || "", companyAddress: "", companyPhone: "", companyEmail: "",
        companyTagline: companyTagline || "", logoUrl, hideLogo: invOpts.hideLogo,
        showNtnStrn: invOpts.showNtnStrn, companyNtn: invOpts.companyNtn, companyStrn: invOpts.companyStrn,
        creditNoteNo: ret.invoice_no, date: fmt(ret.date),
        originalInvoiceNo: ret.original_invoice_no || null,
        reference: ret.reference || null,
        customer: { name: (cu as any)?.name || ret.customer?.name || "", code: (cu as any)?.code, phone: (cu as any)?.phone, address: (cu as any)?.address, email: (cu as any)?.email, ntn: (cu as any)?.ntn, strn: (cu as any)?.strn },
        items: lines,
        subtotal: Number(ret.total) - totalTax, totalTax, total: Number(ret.total),
        reason, settlement: null,
      })
      doc.save("CreditNote_" + String(ret.invoice_no).replace(/\\//g, "-") + ".pdf")
    } catch (e: any) {
      window.alert(e?.message || "Could not create the credit note PDF")
    }
  }

`

const patches = [
  { file: "src/app/dashboard/sales-returns/[id]/page.tsx",
    find: 'import { Printer } from "lucide-react"',
    repl: 'import { Printer, FileText } from "lucide-react"',
    done: 'import { Printer, FileText } from "lucide-react"' },
  { file: "src/app/dashboard/sales-returns/[id]/page.tsx",
    find: 'import CurrencyTag from "@/components/CurrencyTag"\n',
    repl: 'import CurrencyTag from "@/components/CurrencyTag"\nimport { generateCreditNotePDF } from "@/lib/pdf/salesDocsPDF"\nimport { useInvoiceOptions } from "@/lib/useInvoiceOptions"\n',
    done: 'import { generateCreditNotePDF }' },
  { file: "src/app/dashboard/sales-returns/[id]/page.tsx",
    find: '  const { companyName, companyTagline, logoUrl } = useCompany()\n',
    repl: '  const { companyName, companyTagline, logoUrl } = useCompany()\n  const invOpts = useInvoiceOptions()\n',
    done: 'const invOpts = useInvoiceOptions()' },
  { file: "src/app/dashboard/sales-returns/[id]/page.tsx",
    find: '  const totalCredit = journalLines.reduce((s: number, l: JournalLine) => s + l.credit, 0)\n',
    repl: '  const totalCredit = journalLines.reduce((s: number, l: JournalLine) => s + l.credit, 0)\n\n' + HANDLER,
    done: 'const handleCreditNotePDF' },
  { file: "src/app/dashboard/sales-returns/[id]/page.tsx",
    find: '          <button className="oa-btn" onClick={() => window.print()}><Printer size={14} /> Print</button>\n',
    repl: '          <button className="oa-btn" onClick={handleCreditNotePDF}><FileText size={14} /> PDF</button>\n          <button className="oa-btn" onClick={() => window.print()}><Printer size={14} /> Print</button>\n',
    done: 'onClick={handleCreditNotePDF}' },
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
  const ex = plan.find(x => x.fp === fp)
  const content = ex ? ex.out : raw
  if (content.includes(conv(p.done))) { console.log("already patched:", p.file, "-", p.done.slice(0, 40)); continue }
  const find = conv(p.find)
  const count = content.split(find).length - 1
  if (count !== 1) { console.log(`ANCHOR PROBLEM in ${p.file}: found ${count} times (need 1):`, JSON.stringify(p.find.slice(0, 70))); failed = true; continue }
  const out = content.replace(find, () => conv(p.repl))
  if (ex) ex.out = out; else plan.push({ fp, file: p.file, raw, out })
}
if (failed) { console.log("\nNOTHING WAS CHANGED. Send me this output."); process.exit(1) }
for (const x of plan) {
  fs.writeFileSync(x.fp + ".bak_so1b", x.raw)
  fs.writeFileSync(x.fp, x.out)
  console.log("patched:", x.file)
}
console.log(plan.length ? "\nOK - " + plan.length + " file(s) patched." : "\nOK - nothing to do.")
