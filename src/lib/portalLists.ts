// GROUP PORTAL - shared shapes and pure helpers for the list reports (Stock, Customer balances, Vendor balances).
// The figures come from the database functions portal_stock_report and portal_party_balances (one call per company).
// Parties and products are NEVER merged across companies: every row keeps the company it belongs to.

export type ListKind = 'stock' | 'customer' | 'supplier'

export interface ListRow {
  key: string            // company id + row id, unique across the whole list
  companyId: string
  company: string
  code: string
  name: string
  category: string
  unit: string
  qty: number            // stock only
  cost: number           // stock only
  amount: number         // stock: value of the stock; parties: balance (customer: they owe us, vendor: we owe them)
}

export interface ListCompany {
  id: string
  name: string
  summary: Record<string, number>
  rows: ListRow[]
}

const num = (v: any): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const str = (v: any): string => (v === null || v === undefined ? '' : String(v))
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

export function normalizeStock(companyId: string, company: string, raw: any): ListCompany {
  const s = raw?.summary || {}
  const rows: ListRow[] = (Array.isArray(raw?.items) ? raw.items : []).map((x: any) => ({
    key: `${companyId}:${str(x?.id)}`, companyId, company,
    code: str(x?.code), name: str(x?.name), category: str(x?.category), unit: str(x?.unit),
    qty: num(x?.qty), cost: r2(num(x?.cost)), amount: r2(num(x?.value)),
  }))
  return {
    id: companyId, name: company,
    summary: {
      products: Math.round(num(s.products)), in_stock: Math.round(num(s.in_stock)), negative: Math.round(num(s.negative)),
      stock_value: r2(num(s.stock_value)), books_value: r2(num(s.books_value)), difference: r2(num(s.difference)),
    },
    rows,
  }
}

export function normalizeParties(companyId: string, company: string, raw: any): ListCompany {
  const s = raw?.summary || {}
  const rows: ListRow[] = (Array.isArray(raw?.parties) ? raw.parties : []).map((x: any) => ({
    key: `${companyId}:${str(x?.id)}`, companyId, company,
    code: str(x?.code), name: str(x?.name), category: '', unit: '', qty: 0, cost: 0, amount: r2(num(x?.balance)),
  }))
  return {
    id: companyId, name: company,
    summary: { net: r2(num(s.net)), owing: r2(num(s.owing)), credit: r2(num(s.credit)), parties: Math.round(num(s.parties)) },
    rows,
  }
}

// Sum one summary field over several companies (plain addition, rounded to 2 decimals).
export function sumField(list: ListCompany[], field: string): number {
  return r2(list.reduce((a, c) => a + (c.summary[field] || 0), 0))
}

export type SortKey = 'amount' | 'name'

// Search (name, code, category) + sort. Never changes the rows themselves.
export function filterRows(rows: ListRow[], search: string, sort: SortKey): ListRow[] {
  const q = search.trim().toLowerCase()
  let out = q
    ? rows.filter(r => `${r.name} ${r.code} ${r.category}`.toLowerCase().includes(q))
    : rows.slice()
  if (sort === 'name') {
    out = out.sort((a, b) => a.company.localeCompare(b.company) || a.name.localeCompare(b.name))
  }
  return out
}

export function isListKind(s: string | null): s is 'customer' | 'supplier' {
  return s === 'customer' || s === 'supplier'
}
