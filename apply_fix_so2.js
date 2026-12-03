// Sales Orders Stage 2 - lets the New Invoice screen make an invoice FROM a sales order.
// Patches ONE existing file: src/app/dashboard/invoices/new/page.tsx  (all-or-nothing, safe to run twice)
// Backup: src/app/dashboard/invoices/new/page.tsx.bak_so2
const fs = require("fs")
const path = require("path")
const FILE = "src/app/dashboard/invoices/new/page.tsx"

const patches = [
  { find: 'import DocCurrencyBox from "@/components/DocCurrencyBox"\n',
    repl: 'import DocCurrencyBox from "@/components/DocCurrencyBox"\nimport { useSoInvoice, soValidateItems } from "@/lib/useSoInvoice"\nimport { SoInvoiceGate, SoInvoiceBanner } from "@/components/SoInvoice"\n',
    done: 'from "@/lib/useSoInvoice"' },
  { find: '  const selectCustomer = (c: any) => {\n    setCustomerId(c.id)',
    repl: '  const selectCustomer = (c: any) => {\n    if (so.order) return   // the customer comes from the sales order\n    setCustomerId(c.id)',
    done: 'const selectCustomer = (c: any) => {\n    if (so.order) return' },
  { find: '  const clearCustomer = () => {\n    setCustomerId(null)',
    repl: '  const clearCustomer = () => {\n    if (so.order) return\n    setCustomerId(null)',
    done: 'const clearCustomer = () => {\n    if (so.order) return' },
  { find: '  const addProductItem = (prod: any) => {\n',
    repl: '  const addProductItem = (prod: any) => {\n    if (so.order) { setError("The items come from the sales order and cannot be added here."); return }\n',
    done: 'const addProductItem = (prod: any) => {\n    if (so.order)' },
  { find: '  const addManualItem = () => {\n',
    repl: '  const addManualItem = () => {\n    if (so.order) { setError("The items come from the sales order and cannot be added here."); return }\n',
    done: 'const addManualItem = () => {\n    if (so.order)' },
  { find: '  const hasStockErrors = Object.keys(stockErrors).length > 0\n',
    repl: `  const hasStockErrors = Object.keys(stockErrors).length > 0

  // Invoice made from a sales order (?so=ID): fills the customer and items from the order
  const so = useSoInvoice({
    soParam: searchParams.get("so"), editId, companyId, customers, supabase,
    onPrefill: (p) => {
      setCustomerId(p.customer.id)
      setSelectedCustomer(p.customer)
      setCustomerSearch(p.customer.name)
      setShowCustomerList(false)
      setItems(p.items)
      if (p.reference) setReference(p.reference)
      if (p.notes) setNotes(p.notes)
      if (p.wht) { setWhtCodeId(p.wht.codeId); setWhtRate(p.wht.rate); setWhtManual(false) }
    },
  })
`,
    done: 'const so = useSoInvoice(' },
  { find: '    if (items.length === 0) { setError("Add at least one item"); return }\n',
    repl: '    if (items.length === 0) { setError("Add at least one item"); return }\n    const soErr = soValidateItems(items, so.order)\n    if (soErr) { setError(soErr); return }\n',
    done: 'const soErr = soValidateItems' },
  { find: "        tax_amount: taxEnabled ? round2(i.tax_amount || 0) : 0,\n      }))\n      const { data, error: rpcError } = await supabase.rpc(invOpts.manualNo && manualNo.trim() ? 'create_invoice_with_number' : 'create_invoice_transaction', {",
    repl: "        tax_amount: taxEnabled ? round2(i.tax_amount || 0) : 0,\n        so_item_id: i.so_item_id || null,\n      }))\n      const { data, error: rpcError } = await supabase.rpc(so.order ? 'create_so_invoice_transaction' : (invOpts.manualNo && manualNo.trim() ? 'create_invoice_with_number' : 'create_invoice_transaction'), {",
    done: "so.order ? 'create_so_invoice_transaction'" },
  { find: "        ...(invOpts.manualNo && manualNo.trim() ? { p_invoice_no: manualNo.trim() } : {}),\n      })\n      if (rpcError) {",
    repl: "        ...(invOpts.manualNo && manualNo.trim() ? { p_invoice_no: manualNo.trim() } : {}),\n        ...(so.order ? { p_so_id: so.order.id, p_request_id: so.requestId } : {}),\n      })\n      if (rpcError) {",
    done: 'p_so_id: so.order.id' },
  { find: '        {error && <div className="oa-alert oa-alert-error">{error}</div>}\n',
    repl: '        <SoInvoiceBanner order={so.order} error={so.error} />\n        {error && <div className="oa-alert oa-alert-error">{error}</div>}\n',
    done: '<SoInvoiceBanner order={so.order}' },
  { find: '        if (bill.status === "Returned") { router.replace(`/dashboard/invoices/${bill.id}`); return }\n',
    repl: '        if (bill.status === "Returned") { router.replace(`/dashboard/invoices/${bill.id}`); return }\n        // An invoice made from a sales order is tied to the order: it cannot be edited (reverse it instead)\n        if (bill.so_id) { router.replace(`/dashboard/invoices/${bill.id}`); return }\n',
    done: 'if (bill.so_id) { router.replace' },
  { find: '      <NewInvoicePageContent />\n    </Suspense>',
    repl: '      <SoInvoiceGate>\n        <NewInvoicePageContent />\n      </SoInvoiceGate>\n    </Suspense>',
    done: '<SoInvoiceGate>' },
]

const fp = path.join(process.cwd(), FILE)
if (!fs.existsSync(fp)) { console.log("MISSING FILE:", FILE, "- run this from the frontend folder"); process.exit(1) }
const raw = fs.readFileSync(fp, "utf8")
const crlf = raw.includes("\r\n")
const conv = (s) => (crlf ? s.replace(/\n/g, "\r\n") : s)
let out = raw
let failed = false, changed = 0
for (const p of patches) {
  if (out.includes(conv(p.done))) { console.log("already patched:", p.done.split("\n")[0].slice(0, 60)); continue }
  const find = conv(p.find)
  const count = out.split(find).length - 1
  if (count !== 1) { console.log(`ANCHOR PROBLEM: found ${count} times (need 1): ${JSON.stringify(p.find.slice(0, 80))}`); failed = true; continue }
  out = out.replace(find, () => conv(p.repl)); changed++
}
if (failed) { console.log("\nNOTHING WAS CHANGED (a check failed). Send me this output."); process.exit(1) }
if (changed === 0) { console.log("\nOK - nothing to do."); process.exit(0) }
fs.writeFileSync(fp + ".bak_so2", raw)
fs.writeFileSync(fp, out)
console.log(`\npatched: ${FILE}  (${changed} change(s))\nOK`)
