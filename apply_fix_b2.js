// OneAccounts Batch B2 patcher (Receipts, Payments, Cash Sales lists) - all-or-nothing, safe to run twice.
const fs = require('fs'), path = require('path')
const root = process.cwd(), stamp = 'bak_batchB2'

function load(rel) {
  const p = path.join(root, rel)
  if (!fs.existsSync(p)) throw new Error('File not found: ' + rel)
  const raw = fs.readFileSync(p, 'utf8')
  return { p, rel, raw, crlf: raw.includes('\r\n'), text: raw.replace(/\r\n/g, '\n') }
}
const count = (t, s) => t.split(s).length - 1
function must(f, s, label) { const n = count(f.text, s); if (n !== 1) throw new Error(`${f.rel}: "${label}" found ${n} times (expected 1)`) }
function removeLine(f, line, label) { const L = f.text.split('\n'); const i = L.indexOf(line); if (i < 0 || L.lastIndexOf(line) !== i) throw new Error(`${f.rel}: line "${label}" not found exactly once`); L.splice(i, 1); f.text = L.join('\n') }
function replaceRegion(f, startFn, endLine, mustContain, repl) {
  const L = f.text.split('\n')
  const s = L.findIndex(startFn), e = L.indexOf(endLine)
  if (s < 0 || e < 0 || e <= s) throw new Error(f.rel + ': region boundaries not found')
  const body = L.slice(s, e + 1).join('\n')
  for (const need of mustContain) if (!body.includes(need)) throw new Error(f.rel + ': region is not what was expected (missing ' + need + ')')
  L.splice(s, e - s + 1, ...repl.replace(/\n$/, '').split('\n'))
  f.text = L.join('\n')
}
const isCustomersEffect = (L) => (l, i) => l === '  useEffect(() => {' && L[i + 1] === '    if (!companyId) return' && L[i + 2] === '    supabase'

const PAGER_ERR = '      {list.error && <div style={{ marginTop: 10, color: "#EF4444", fontSize: 13 }}>{list.error}</div>}\n'
const pagerJsx = '      <ListPager page={list.page} pageSize={list.pageSize} total={list.total} fetching={list.fetching}\n        onPage={list.setPage} onPageSize={list.setPageSize} />\n' + PAGER_ERR

const files = {}, results = []
try {
  // ======================= RECEIPTS =======================
  let f = load('src/app/dashboard/receipts/page.tsx'); files[f.rel] = f
  if (f.text.includes('useServerList(')) results.push(f.rel + ': already patched')
  else {
    must(f, 'import { useState, useEffect } from "react"', 'react import')
    must(f, 'import { cashAmountText } from "@/lib/fcCash"', 'last import')
    must(f, '      {reverseTarget && (', 'reverse modal')
    must(f, "    setReceipts(prev => prev.map(r => r.id === rec.id ? { ...r, status: 'reversed' } : r))", 'reverse state update')
    removeLine(f, '  const [receipts, setReceipts] = useState<any[]>([])', 'receipts state')
    removeLine(f, '  const [loading, setLoading] = useState(true)', 'loading state')
    const hook =
`  // One page at a time - search, sorting and paging run in the database
  const list = useServerList({
    supabase, enabled: !!role && canView,
    pageFn: "get_cash_doc_page", summaryFn: "get_cash_doc_summary",
    filters: { p_kind: "receipt" }, search,
    sort: ({ receipt_no: "no", date: "date", customer: "party", amount: "amount", method: "method" } as Record<string, string>)[sortField] || "date",
    dir: sortDir,
  })
  const receipts = list.rows
  const loading = list.loading
  // Name / phone of the customers on the current page (rows and WhatsApp use it)
  const customerMap = useMemo(() => {
    const m: Record<number, { name: string; phone: string; country_code?: string; code?: string }> = {}
    receipts.forEach((r: any) => { m[r.party_id] = { name: r.party_name || "", phone: r.party_phone || "", country_code: r.party_country_code || undefined, code: r.party_code || "" } })
    return m
  }, [receipts])`
    const L = f.text.split('\n')
    const ci = L.indexOf('  const [customerMap, setCustomerMap] = useState<Record<number, { name: string; phone: string; country_code?: string }>>({})')
    if (ci < 0) throw new Error(f.rel + ': customerMap state line not found')
    L.splice(ci, 1, ...hook.split('\n')); f.text = L.join('\n')
    replaceRegion(f, (l, i, A) => l === '  useEffect(() => {' && A[i + 1] === '    if (!companyId) return' && A[i + 2] === '    supabase' && A[i + 3] === '      .from("customers")',
      "  const totalAmount = sortedFiltered.filter(r => r.status !== 'reversed').reduce((s, r) => s + (r.amount || 0), 0)",
      ['.from("customers")', '.from("receipts")', 'const totalReceipts'],
`  const sortedFiltered = receipts
  const totalReceipts = list.summary?.total ?? list.total
  const totalAmount = Number(list.summary?.sum_amount) || 0
`)
    f.text = f.text
      .replace('import { useState, useEffect } from "react"', 'import { useState, useEffect, useMemo } from "react"')
      .replace('import { cashAmountText } from "@/lib/fcCash"', 'import { cashAmountText } from "@/lib/fcCash"\nimport ListPager from "@/components/ListPager"\nimport { useServerList } from "@/hooks/useServerList"')
      .replace("    setReceipts(prev => prev.map(r => r.id === rec.id ? { ...r, status: 'reversed' } : r))", '    list.reload()')
      .replace('      {reverseTarget && (', pagerJsx + '      {reverseTarget && (')
    results.push(f.rel + ': patched')
  }

  // ======================= PAYMENTS =======================
  f = load('src/app/dashboard/payments/page.tsx'); files[f.rel] = f
  if (f.text.includes('useServerList(')) results.push(f.rel + ': already patched')
  else {
    must(f, 'import { useState, useEffect } from "react"', 'react import')
    must(f, 'import { cashAmountText } from "@/lib/fcCash"', 'last import')
    must(f, '      {reverseTarget && (', 'reverse modal')
    must(f, '    setReloadKey(k => k + 1)', 'reload call')
    removeLine(f, '  const [payments, setPayments] = useState<any[]>([])', 'payments state')
    removeLine(f, '  const [loading, setLoading] = useState(true)', 'loading state')
    const hook =
`  // One page at a time - search, sorting and paging run in the database
  const list = useServerList({
    supabase, enabled: !!role && canView,
    pageFn: "get_cash_doc_page", summaryFn: "get_cash_doc_summary",
    filters: { p_kind: "payment" }, search,
    sort: ({ payment_no: "no", payment_date: "date", supplier: "party", amount: "amount", payment_method: "method" } as Record<string, string>)[sortField] || "date",
    dir: sortDir,
  })
  const payments = list.rows
  const loading = list.loading
  // Name / phone of the suppliers on the current page (rows and WhatsApp use it)
  const supplierMap = useMemo(() => {
    const m: Record<number, { name: string; phone: string; code?: string }> = {}
    payments.forEach((r: any) => { m[r.party_id] = { name: r.party_name || "", phone: r.party_phone || "", code: r.party_code || "" } })
    return m
  }, [payments])`
    const L = f.text.split('\n')
    const ci = L.indexOf('  const [supplierMap, setSupplierMap] = useState<Record<number, { name: string; phone: string }>>({})')
    if (ci < 0) throw new Error(f.rel + ': supplierMap state line not found')
    L.splice(ci, 1, ...hook.split('\n')); f.text = L.join('\n')
    replaceRegion(f, (l, i, A) => l === '  useEffect(() => {' && A[i + 1] === '    if (!companyId) return' && A[i + 2] === '    supabase' && A[i + 3] === '      .from("suppliers")',
      "  const totalAmount = sortedFiltered.filter(p => p.status !== 'reversed').reduce((s, p) => s + (p.amount || 0), 0)",
      ['.from("suppliers")', '.from("payments")', 'const totalPayments'],
`  const sortedFiltered = payments
  const totalPayments = list.summary?.total ?? list.total
  const totalAmount = Number(list.summary?.sum_amount) || 0
`)
    f.text = f.text
      .replace('import { useState, useEffect } from "react"', 'import { useState, useEffect, useMemo } from "react"')
      .replace('import { cashAmountText } from "@/lib/fcCash"', 'import { cashAmountText } from "@/lib/fcCash"\nimport ListPager from "@/components/ListPager"\nimport { useServerList } from "@/hooks/useServerList"')
      .replace('    setReloadKey(k => k + 1)', '    list.reload()')
      .replace('      {reverseTarget && (', pagerJsx + '      {reverseTarget && (')
    results.push(f.rel + ': patched')
  }

  // ======================= CASH SALES =======================
  f = load('src/app/dashboard/cash-sales/page.tsx'); files[f.rel] = f
  if (f.text.includes('useServerList(')) results.push(f.rel + ': already patched')
  else {
    must(f, 'import { useState, useEffect } from "react"', 'react import')
    must(f, 'import CurrencyTag from "@/components/CurrencyTag"', 'CurrencyTag import')
    const more =
`      {!loading && remaining > 0 && (
        <div className="cs-more">
          <button className="oa-btn oa-btn-outline" onClick={() => setVisibleCount(c => c + PAGE_SIZE)}>
            Show more ({remaining} remaining)
          </button>
        </div>
      )}
`
    must(f, more, 'show more block')
    removeLine(f, '  const [sales, setSales] = useState<any[]>([])', 'sales state')
    removeLine(f, '  const [loading, setLoading] = useState(true)', 'loading state')
    removeLine(f, '  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)', 'visibleCount state')
    removeLine(f, '  const [customerMap, setCustomerMap] = useState<Record<number, { name: string; phone: string }>>({})', 'customerMap state')
    replaceRegion(f, (l, i, A) => l === '  useEffect(() => {' && A[i + 1] === '    if (!companyId) return' && A[i + 2] === '    supabase' && A[i + 3] === '      .from("customers")',
      '  const totalDue = activeSales.reduce((sum, s) => sum + saleFigures(s).due, 0)',
      ['.from("customers")', '.from("cash_sales")', 'const getRange', 'const totalSales', 'const netAmount'],
`  // Date range sent to the database
  const todayISO = isoDate(new Date())
  const getRange = (): { from: string; to: string } => {
    const now = new Date()
    if (datePreset === "today") return { from: todayISO, to: todayISO }
    if (datePreset === "this_month") {
      return { from: isoDate(new Date(now.getFullYear(), now.getMonth(), 1)), to: isoDate(new Date(now.getFullYear(), now.getMonth() + 1, 0)) }
    }
    if (datePreset === "last_month") {
      return { from: isoDate(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: isoDate(new Date(now.getFullYear(), now.getMonth(), 0)) }
    }
    if (datePreset === "custom") return { from: dateFrom, to: dateTo }
    return { from: "", to: "" }
  }
  const range = getRange()

  // One page at a time - search, dates, status, sorting and paging all run in the database
  const list = useServerList({
    supabase, enabled: !!role && canView,
    pageFn: "get_cash_sale_page", summaryFn: "get_cash_sale_summary",
    filters: { p_from: range.from || null, p_to: range.to || null, p_key: statusFilter === "all" ? null : statusFilter },
    search,
    sort: sortField === "customer" ? "party" : sortField, dir: sortDir,
  })
  const sales = list.rows
  const loading = list.loading
  // Name / phone of the customers on the current page (rows, WhatsApp and PDF use it)
  const customerMap = useMemo(() => {
    const m: Record<number, { name: string; phone: string; code?: string }> = {}
    sales.forEach((s: any) => { m[s.party_id] = { name: s.party_name || "", phone: s.party_phone || "", code: s.party_code || "" } })
    return m
  }, [sales])

  // "Today" card is independent of the filters above
  useEffect(() => {
    if (!role || !canView || !companyId) return
    supabase
      .from("cash_sales")
      .select("total, discount_amount, status")
      .eq("company_id", companyId)
      .eq("date", todayISO)
      .then(({ data }) => {
        const active = (data || []).filter((s: any) => s.status !== "returned")
        setTodayStats({
          count: active.length,
          amount: active.reduce((sum: number, s: any) => sum + ((s.total || 0) - (s.discount_amount || 0)), 0),
        })
      })
  }, [role, canView, companyId, sales])

  // Chip counts and cards come from the database summary (they cover every page, not just this one)
  const summary = list.summary
  const counts = { all: summary?.base_count ?? 0, paid: summary?.paid ?? 0, partial: summary?.partial ?? 0, returned: summary?.returned ?? 0 }
  const visibleRows = sales
  const totalSales = summary?.active_count ?? 0
  const netAmount = Number(summary?.net_amount) || 0
  const totalDue = Number(summary?.total_due) || 0
`)
    f.text = f.text
      .replace('import { useState, useEffect } from "react"', 'import { useState, useEffect, useMemo } from "react"')
      .replace('import CurrencyTag from "@/components/CurrencyTag"', 'import CurrencyTag from "@/components/CurrencyTag"\nimport ListPager from "@/components/ListPager"\nimport { useServerList } from "@/hooks/useServerList"')
      .replace(more, pagerJsx)
    results.push(f.rel + ': patched')
  }

  for (const rel of Object.keys(files)) {
    const x = files[rel]
    const out = x.crlf ? x.text.replace(/\n/g, '\r\n') : x.text
    if (out !== x.raw) { fs.writeFileSync(x.p + '.' + stamp, x.raw); fs.writeFileSync(x.p, out) }
  }
  console.log(results.join('\n')); console.log('OK')
} catch (err) {
  console.error('FAILED - nothing was changed.\n' + err.message); process.exit(1)
}
