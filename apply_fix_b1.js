// OneAccounts Batch B1 patcher (Invoices + Bills lists) - all-or-nothing, safe to run twice.
const fs = require('fs'), path = require('path')
const root = process.cwd(), stamp = 'bak_batchB1'

function load(rel) {
  const p = path.join(root, rel)
  if (!fs.existsSync(p)) throw new Error('File not found: ' + rel)
  const raw = fs.readFileSync(p, 'utf8')
  return { p, rel, raw, crlf: raw.includes('\r\n'), text: raw.replace(/\r\n/g, '\n') }
}
function count(t, s) { return t.split(s).length - 1 }
function must(f, s, label) {
  const n = count(f.text, s)
  if (n !== 1) throw new Error(`${f.rel}: "${label}" found ${n} times (expected 1)`)
}

const CFG = [
  {
    rel: 'src/app/dashboard/invoices/page.tsx',
    docType: 'sale', first: '  const [invoices, setInvoices] = useState<any[]>([])',
    rows: 'invoices', map: 'customerMap', total: 'totalInvoices', ret: 'returnInvoice', setRet: 'setReturnInvoice',
    sortParty: 'customer', retAnchor: '      {returnInvoice && (',
    statusInit: 'searchParams.get("overdue") === "true" ? "__overdue" : (searchParams.get("status") || "all")',
    statusComment: '  // Status filter starts from a link (?status=Unpaid or ?overdue=true) but is now a visible dropdown\n',
  },
  {
    rel: 'src/app/dashboard/bills/page.tsx',
    docType: 'purchase', first: '  const [bills, setBills] = useState<any[]>([])',
    rows: 'bills', map: 'supplierMap', total: 'totalBills', ret: 'returnBill', setRet: 'setReturnBill',
    sortParty: 'supplier', retAnchor: '      {returnBill && (',
    statusInit: '"all"', statusComment: '',
  },
]

function block(c) {
  return `  const [${c.ret}, ${c.setRet}] = useState<any | null>(null)
  const [search, setSearch] = useState("")
  const [sortField, setSortField] = useState<SortField>("date")
  const [sortDir, setSortDir] = useState<SortDir>("desc")
${c.statusComment}  const [statusSel, setStatusSel] = useState<string>(${c.statusInit})
  const [datePreset, setDatePreset] = useState<DatePreset>("all")
  const [dateFrom, setDateFrom] = useState("")
  const [dateTo, setDateTo] = useState("")

  const todayISO = isoDate(new Date()) // local date (UTC would be a day behind early morning in Pakistan)
  const nowD = new Date()
  const rangeFrom = datePreset === "today" ? todayISO
    : datePreset === "this_month" ? isoDate(new Date(nowD.getFullYear(), nowD.getMonth(), 1))
    : datePreset === "last_month" ? isoDate(new Date(nowD.getFullYear(), nowD.getMonth() - 1, 1))
    : datePreset === "this_year" ? isoDate(new Date(nowD.getFullYear(), 0, 1))
    : datePreset === "custom" ? dateFrom : ""
  const rangeTo = datePreset === "today" ? todayISO
    : datePreset === "this_month" ? isoDate(new Date(nowD.getFullYear(), nowD.getMonth() + 1, 0))
    : datePreset === "last_month" ? isoDate(new Date(nowD.getFullYear(), nowD.getMonth(), 0))
    : datePreset === "this_year" ? isoDate(new Date(nowD.getFullYear(), 11, 31))
    : datePreset === "custom" ? dateTo : ""

  // One page at a time - search, dates, status, sorting and paging all run in the database
  const list = useDocList({
    supabase, docType: "${c.docType}", enabled: !!role && canView,
    search, from: rangeFrom, to: rangeTo, status: statusSel, today: todayISO,
    sort: sortField === "${c.sortParty}" ? "party" : sortField, dir: sortDir,
  })
  const ${c.rows} = list.rows
  const loading = list.loading
  // Name / phone of the parties on the current page (used by the rows and the WhatsApp buttons)
  const ${c.map} = useMemo(() => {
    const m: Record<number, { name: string; phone: string; code?: string }> = {}
    ${c.rows}.forEach((r: any) => { m[r.party_id] = { name: r.party_name || "", phone: r.party_phone || "", code: r.party_code || "" } })
    return m
  }, [${c.rows}])

  const summary = list.summary
  const statusCounts: Record<string, number> = summary?.status_counts || {}
  const overdueCount = summary?.overdue_count ?? 0
  const baseCount = summary?.base_count ?? 0
  const STATUS_ORDER = ["Unpaid", "Partial", "Partially Paid", "Paid", "Returned"]
  const statusOptions: string[] = Array.from(new Set<string>([
    ...Object.keys(statusCounts).filter(s => s !== "-"),
    ...(statusSel !== "all" && statusSel !== "__overdue" ? [statusSel] : []),
  ])).filter(s => s !== "Overdue").sort((a, b) => {
    const ia = STATUS_ORDER.indexOf(a), ib = STATUS_ORDER.indexOf(b)
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b)
  })

  const sortedFiltered = ${c.rows}
  const ${c.total} = list.total
  const totalAmount = summary?.sum_total ?? 0
  const unpaidCount = summary?.unpaid_count ?? 0
  const unpaidAmount = summary?.unpaid_amount ?? 0

`
}

const files = {}, results = []
try {
  for (const c of CFG) {
    const f = load(c.rel); files[c.rel] = f
    if (f.text.includes('useDocList(')) { results.push(c.rel + ': already patched'); continue }

    must(f, 'import { useState, useEffect } from "react"', 'react import')
    must(f, 'import DocAmount from "@/components/DocAmount"', 'DocAmount import')
    must(f, '          <option value="all">All statuses ({searchDateFiltered.length})</option>', 'status option')
    must(f, c.retAnchor, 'return modal anchor')

    const lines = f.text.split('\n')
    const s = lines.findIndex(l => l === c.first)
    const e = lines.findIndex(l => l === '  const handleSort = (field: SortField) => {')
    if (s < 0 || e < 0 || e <= s) throw new Error(c.rel + ': data block boundaries not found')
    const old = lines.slice(s, e).join('\n')
    for (const need of ['.from("invoices")', 'const sortedFiltered', 'const unpaidAmount'])
      if (!old.includes(need)) throw new Error(c.rel + ': data block is not what was expected (missing ' + need + ')')
    lines.splice(s, e - s, ...block(c).replace(/\n$/, '').split('\n'), '')
    f.text = lines.join('\n')

    f.text = f.text
      .replace('import { useState, useEffect } from "react"', 'import { useState, useEffect, useMemo } from "react"')
      .replace('import DocAmount from "@/components/DocAmount"',
        'import DocAmount from "@/components/DocAmount"\nimport ListPager from "@/components/ListPager"\nimport { useDocList } from "@/hooks/useDocList"')
      .replace('          <option value="all">All statuses ({searchDateFiltered.length})</option>',
               '          <option value="all">All statuses ({baseCount})</option>')
      .replace(c.retAnchor,
        '      <ListPager page={list.page} pageSize={list.pageSize} total={list.total} fetching={list.fetching}\n' +
        '        onPage={list.setPage} onPageSize={list.setPageSize} />\n' +
        (c.rel.includes('invoices')
          ? '      {list.error && <div style={{ marginTop: 10, color: "#EF4444", fontSize: 13 }}>{list.error}</div>}\n'
          : '      {list.error && <div style={{ marginTop: 10, color: "#EF4444", fontSize: 13 }}>{list.error}</div>}\n') +
        c.retAnchor)
    results.push(c.rel + ': patched')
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
