// GROUP PORTAL - combined Profit & Loss and Balance Sheet (pure maths, no database).
// RULE (updated Dec 2026 with the signed-total and equity-split changes): the arithmetic here is a faithful copy of the logic on each company's OWN report pages
// (reports/profit-loss and reports/balance-sheet), so a company's column in the Group report
// always equals what that company sees on its own screen. Combined = the plain sum of columns.
// Accounts are matched across companies by account CODE.

export interface Col { id: string; name: string }
export type RowKind = 'section' | 'group' | 'line' | 'subtotal' | 'total' | 'grand' | 'percent' | 'check'
export interface ReportRow {
  kind: RowKind
  code?: string
  label: string
  values: number[]   // one value per company column, same order as `columns`
  total: number      // combined (sum of the columns)
}
export interface Report {
  kind: 'pl' | 'bs'
  columns: Col[]
  rows: ReportRow[]
  notes: string[]
  // Balance sheet only: assets - (liabilities + equity) per column, and combined
  difference?: number[]
  differenceTotal?: number
}
export interface PlInputRow { account_id?: number; code: string; name: string; type: string; net: number }
export interface BsInputRow { account_id?: number; code: string; name: string; type: string; category?: string | null; net: number }

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
const sum = (a: number[]) => r2(a.reduce((s, v) => s + v, 0))
const num = (v: any) => { const n = Number(v); return Number.isFinite(n) ? n : 0 }
const codeNum = (code: string) => { const n = parseFloat(code); return Number.isNaN(n) ? null : n }
const cmpCode = (a: string, b: string) => {
  const x = codeNum(a), y = codeNum(b)
  if (x !== null && y !== null && x !== y) return x - y
  return a < b ? -1 : a > b ? 1 : 0
}

// ───────────────────────── Profit & Loss ─────────────────────────
// Same code ranges as reports/profit-loss (the P&L function returns no category).
export function plCategory(code: string): 'Direct Expenses' | 'Operating Expenses' | 'Other' {
  const n = codeNum(code)
  if (n === null) return 'Other'
  if (n >= 5000 && n <= 5099) return 'Direct Expenses'
  if (n >= 5100 && n <= 5199) return 'Operating Expenses'
  return 'Other'
}

interface Acc { code: string; name: string; amount: number }

export function buildProfitLoss(companies: { id: string; name: string; rows: PlInputRow[] }[]): Report {
  const columns: Col[] = companies.map(c => ({ id: c.id, name: c.name }))
  const n = companies.length
  const notes: string[] = []

  // per company: revenue / direct / operating / other accounts. Amounts are signed like the company page:
  // Revenue = credit - debit, Expense = debit - credit (net arrives as credit - debit), so a refund or contra account reduces the total.
  const per = companies.map(c => {
    const rev: Acc[] = [], direct: Acc[] = [], oper: Acc[] = [], other: Acc[] = []
    for (const r of c.rows) {
      const amount = r2(r.type === 'Expense' ? -num(r.net) : num(r.net))
      const a = { code: String(r.code), name: String(r.name), amount }
      if (r.type === 'Revenue') rev.push(a)
      else if (r.type === 'Expense') {
        const cat = plCategory(a.code)
        if (cat === 'Direct Expenses') direct.push(a)
        else if (cat === 'Operating Expenses') oper.push(a)
        else other.push(a)
      }
    }
    return { rev, direct, oper, other }
  })

  const nameSeen = new Map<string, string>()
  let mismatch = false
  const section = (pick: (p: typeof per[number]) => Acc[]) => {
    const byCode = new Map<string, { name: string; values: number[] }>()
    per.forEach((p, ci) => {
      for (const a of pick(p)) {
        let e = byCode.get(a.code)
        if (!e) { e = { name: a.name, values: new Array(n).fill(0) }; byCode.set(a.code, e) }
        e.values[ci] = r2(e.values[ci] + a.amount)
        const prev = nameSeen.get(a.code)
        if (prev === undefined) nameSeen.set(a.code, a.name)
        else if (prev.trim().toLowerCase() !== a.name.trim().toLowerCase()) {
          mismatch = true
          if (!e.name.toLowerCase().split(' / ').includes(a.name.trim().toLowerCase())) e.name = e.name + ' / ' + a.name.trim()
        }
      }
    })
    const lines = [...byCode.entries()]
      .filter(([, e]) => e.values.some(v => v !== 0))
      .sort((x, y) => cmpCode(x[0], y[0]))
      .map(([code, e]) => ({ code, name: e.name, values: e.values }))
    const totals = per.map((p, ci) => r2(pick(p).reduce((s, a) => s + a.amount, 0)))
    return { lines, totals }
  }

  const rev = section(p => p.rev)
  const dir = section(p => p.direct)
  const ope = section(p => p.oper)
  const oth = section(p => p.other)

  const gross = rev.totals.map((v, i) => r2(v - dir.totals[i]))
  const net = gross.map((v, i) => r2(v - ope.totals[i] - oth.totals[i]))
  const margin = net.map((v, i) => (rev.totals[i] !== 0 ? r2((v / rev.totals[i]) * 100) : 0))

  const rows: ReportRow[] = []
  const addBlock = (title: string, totalLabel: string, s: { lines: any[]; totals: number[] }, always: boolean) => {
    if (!always && s.lines.length === 0) return
    rows.push({ kind: 'section', label: title, values: new Array(n).fill(0), total: 0 })
    for (const l of s.lines) rows.push({ kind: 'line', code: l.code, label: l.name, values: l.values, total: sum(l.values) })
    rows.push({ kind: 'total', label: totalLabel, values: s.totals, total: sum(s.totals) })
  }
  addBlock('Income / Revenue', 'Total Revenue', rev, true)
  addBlock('Cost of Goods Sold / Direct Expenses', 'Total Direct Expenses', dir, false)
  rows.push({ kind: 'subtotal', label: 'Gross Profit', values: gross, total: sum(gross) })
  addBlock('Operating Expenses', 'Total Operating Expenses', ope, false)
  addBlock('Other Expenses', 'Total Other Expenses', oth, false)
  rows.push({ kind: 'grand', label: 'Net Profit / Loss', values: net, total: sum(net) })
  const totalRev = sum(rev.totals)
  rows.push({
    kind: 'percent', label: 'Net profit margin',
    values: margin, total: totalRev !== 0 ? r2((sum(net) / totalRev) * 100) : 0,
  })

  if (mismatch) notes.push('Accounts with the same code are added together even when their names differ between companies; the names are shown together (for example "Meezan Bank / HBL Bank").')
  return { kind: 'pl', columns, rows, notes }
}

// ───────────────────────── Balance Sheet ─────────────────────────
// Same code ranges / categories as reports/balance-sheet.
export function bsCategory(account: { code: string; category?: string | null }): string {
  if (account.category) return account.category
  const n = codeNum(account.code)
  if (n === null) return 'Other'
  if (n >= 1000 && n <= 1099) return 'Cash & Bank'
  if (n >= 1100 && n <= 1199) return 'Accounts Receivable'
  if (n >= 1200 && n <= 1299) return 'Inventory'
  if (n >= 1300 && n <= 1399) return 'Other Current Assets'
  if (n >= 1400 && n <= 1499) return 'Fixed Assets'
  if (n >= 1500 && n <= 1599) return 'Vehicles'
  if (n >= 2000 && n <= 2099) return 'Accounts Payable'
  if (n >= 2100 && n <= 2199) return 'Other Current Liabilities'
  if (n >= 3000 && n <= 3999) return 'Equity'
  return 'Other'
}
export const CURRENT_ASSET_CATS = ['Cash & Bank', 'Accounts Receivable', 'Inventory', 'Other Current Assets']
export const FIXED_ASSET_CATS = ['Fixed Assets', 'Vehicles']
export const LIABILITY_CATS = ['Accounts Payable', 'Other Current Liabilities']

interface BsAcc { code: string; name: string; type: string; cat: string; display: number; net: number }

// fyProfit: profit of the fiscal year that contains the as-at date, per company (null = could not be read).
// With it, equity shows Prior years and Current year separately, exactly like the company's own Balance Sheet.
export function buildBalanceSheet(companies: { id: string; name: string; rows: BsInputRow[]; fyProfit?: number | null }[]): Report {
  const columns: Col[] = companies.map(c => ({ id: c.id, name: c.name }))
  const n = companies.length
  const notes: string[] = []

  // per company accounts with display value: assets = net, liabilities/equity = -net (as on the company page)
  const per = companies.map(c => c.rows.map(r => {
    const net = num(r.net)
    const type = String(r.type)
    return {
      code: String(r.code), name: String(r.name), type,
      cat: bsCategory({ code: String(r.code), category: r.category }),
      display: type === 'Asset' ? net : -net,
      net,
    } as BsAcc
  }))

  const names = new Map<string, string>()
  let mismatch = false

  // lines for a set of accounts picked per company
  const buildLines = (pick: (a: BsAcc) => boolean) => {
    const byCode = new Map<string, { name: string; values: number[] }>()
    per.forEach((accs, ci) => {
      for (const a of accs.filter(pick)) {
        let e = byCode.get(a.code)
        if (!e) { e = { name: a.name, values: new Array(n).fill(0) }; byCode.set(a.code, e) }
        e.values[ci] = r2(e.values[ci] + a.display)
        const prev = names.get(a.code)
        if (prev === undefined) names.set(a.code, a.name)
        else if (prev.trim().toLowerCase() !== a.name.trim().toLowerCase()) {
          mismatch = true
          if (!e.name.toLowerCase().split(' / ').includes(a.name.trim().toLowerCase())) e.name = e.name + ' / ' + a.name.trim()
        }
      }
    })
    return [...byCode.entries()]
      .filter(([, e]) => e.values.some(v => v !== 0))
      .sort((x, y) => cmpCode(x[0], y[0]))
      .map(([code, e]) => ({ code, name: e.name, values: e.values }))
  }
  const totalOf = (pick: (a: BsAcc) => boolean) => per.map(accs => r2(accs.filter(pick).reduce((s, a) => s + a.display, 0)))

  const isAsset = (a: BsAcc) => a.type === 'Asset'
  const isLiab = (a: BsAcc) => a.type === 'Liability'
  const rows: ReportRow[] = []
  const zero = () => new Array(n).fill(0)
  const addGroup = (title: string, pick: (a: BsAcc) => boolean) => {
    const lines = buildLines(pick)
    if (lines.length === 0) return
    const totals = totalOf(pick)
    rows.push({ kind: 'group', label: title, values: totals, total: sum(totals) })
    for (const l of lines) rows.push({ kind: 'line', code: l.code, label: l.name, values: l.values, total: sum(l.values) })
  }

  // ASSETS
  rows.push({ kind: 'section', label: 'Assets', values: zero(), total: 0 })
  for (const cat of CURRENT_ASSET_CATS) addGroup(cat, a => isAsset(a) && a.cat === cat)
  const curAssets = totalOf(a => isAsset(a) && CURRENT_ASSET_CATS.includes(a.cat))
  rows.push({ kind: 'subtotal', label: 'Total Current Assets', values: curAssets, total: sum(curAssets) })
  for (const cat of FIXED_ASSET_CATS) addGroup(cat, a => isAsset(a) && a.cat === cat)
  const fixedAssets = totalOf(a => isAsset(a) && FIXED_ASSET_CATS.includes(a.cat))
  rows.push({ kind: 'subtotal', label: 'Total Fixed Assets', values: fixedAssets, total: sum(fixedAssets) })
  const isOtherAsset = (a: BsAcc) => isAsset(a) && ![...CURRENT_ASSET_CATS, ...FIXED_ASSET_CATS].includes(a.cat)
  const otherAssets = totalOf(isOtherAsset)
  if (otherAssets.some(v => v !== 0) || buildLines(isOtherAsset).length > 0) {
    addGroup('Other Assets', isOtherAsset)
    rows.push({ kind: 'subtotal', label: 'Total Other Assets', values: otherAssets, total: sum(otherAssets) })
  }
  const totalAssets = curAssets.map((v, i) => r2(v + fixedAssets[i] + otherAssets[i]))
  rows.push({ kind: 'grand', label: 'TOTAL ASSETS', values: totalAssets, total: sum(totalAssets) })

  // LIABILITIES
  rows.push({ kind: 'section', label: 'Liabilities', values: zero(), total: 0 })
  for (const cat of LIABILITY_CATS) addGroup(cat, a => isLiab(a) && a.cat === cat)
  const curLiab = totalOf(a => isLiab(a) && LIABILITY_CATS.includes(a.cat))
  const isOtherLiab = (a: BsAcc) => isLiab(a) && !LIABILITY_CATS.includes(a.cat)
  const otherLiab = totalOf(isOtherLiab)
  if (otherLiab.some(v => v !== 0) || buildLines(isOtherLiab).length > 0) addGroup('Other Liabilities', isOtherLiab)
  const totalLiab = curLiab.map((v, i) => r2(v + otherLiab[i]))
  rows.push({ kind: 'subtotal', label: 'Total Liabilities', values: totalLiab, total: sum(totalLiab) })

  // EQUITY - every equity account (3100 only when it holds a balance) + profit to date.
  // Profit = credit - debit over all income and expense accounts (signed), split into prior years and the current year.
  rows.push({ kind: 'section', label: 'Equity', values: zero(), total: 0 })
  const isShownEquity = (a: BsAcc) => a.type === 'Equity' && (a.code !== '3100' || Math.abs(a.net) >= 0.005)
  for (const l of buildLines(isShownEquity)) rows.push({ kind: 'line', code: l.code, label: l.name, values: l.values, total: sum(l.values) })
  const equityAccounts = totalOf(a => a.type === 'Equity')
  const profitAll = per.map(accs => r2(-accs.filter(a => a.type === 'Revenue' || a.type === 'Expense').reduce((s, a) => s + a.net, 0)))
  const fyKnown = companies.every(c => typeof c.fyProfit === 'number')
  if (fyKnown) {
    const cur = companies.map(c => r2(c.fyProfit as number))
    const prior = profitAll.map((v, i) => r2(v - cur[i]))
    if (prior.some(v => Math.abs(v) >= 0.005)) rows.push({ kind: 'line', code: '', label: 'Prior Years Profit / (Loss)', values: prior, total: sum(prior) })
    rows.push({ kind: 'line', code: '', label: 'Current Year Profit / (Loss)', values: cur, total: sum(cur) })
  } else {
    rows.push({ kind: 'line', code: '', label: 'Retained Earnings & Net Profit (all periods)', values: profitAll, total: sum(profitAll) })
  }
  const totalEquity = equityAccounts.map((v, i) => r2(v + profitAll[i]))
  rows.push({ kind: 'subtotal', label: 'Total Equity', values: totalEquity, total: sum(totalEquity) })

  const totalLE = totalLiab.map((v, i) => r2(v + totalEquity[i]))
  rows.push({ kind: 'grand', label: 'TOTAL LIABILITIES & EQUITY', values: totalLE, total: sum(totalLE) })

  const difference = totalAssets.map((v, i) => r2(v - totalLE[i]))
  if (mismatch) notes.push('Accounts with the same code are added together even when their names differ between companies; the names are shown together (for example "Meezan Bank / HBL Bank").')
  return { kind: 'bs', columns, rows, notes, difference, differenceTotal: sum(difference) }
}

// A column is balanced when assets and liabilities+equity agree to the paisa (same rule as the company page).
export const isBalanced = (diff: number) => Math.abs(diff) < 0.005
