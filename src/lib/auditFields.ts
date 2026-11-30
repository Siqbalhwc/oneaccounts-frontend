// Which changes are worth showing in "Change History".
// Rule: only changes a person made on that record's own form are shown.
// System-maintained fields (running balances, stock quantity, timestamps) are ignored,
// so posting an invoice or bill no longer appears on the customer / vendor / product form.

const ALWAYS_HIDDEN = new Set([
  'id', 'company_id', 'created_by', 'updated_by', 'deleted_by', 'created_at', 'updated_at',
])

// Technical-looking names that ARE meaningful to a person (archive / soft delete)
const SHOWN_EXCEPTIONS = new Set(['archived_at', 'deleted_at'])

// Fields the system maintains by itself, per table
const SYSTEM_FIELDS: Record<string, string[]> = {
  customers: ['balance'],
  suppliers: ['balance'],
  products: ['qty_on_hand'],
  accounts: ['balance'],
}

export function isTrackedField(table: string, key: string): boolean {
  if (SHOWN_EXCEPTIONS.has(key)) return true
  if (ALWAYS_HIDDEN.has(key)) return false
  if (key.endsWith('_id') || key.endsWith('_at')) return false
  if (SYSTEM_FIELDS[table]?.includes(key)) return false
  return true
}

export type LogRow = {
  id: number
  action: 'INSERT' | 'UPDATE' | 'DELETE'
  old_values: any
  new_values: any
  changed_at: string
  changed_by: string | null
  txid?: number | string | null
  [k: string]: any
}

function asObject(v: any): Record<string, any> {
  if (!v) return {}
  if (typeof v === 'string') { try { return JSON.parse(v) || {} } catch { return {} } }
  return v
}

// Returns a slim version of the row, or null when the row holds nothing worth showing.
export function slimRow(table: string, r: LogRow): LogRow | null {
  const base = {
    id: r.id, action: r.action, changed_at: r.changed_at, changed_by: r.changed_by, txid: r.txid ?? null,
  } as LogRow
  if (r.action !== 'UPDATE') return { ...base, old_values: null, new_values: null }

  const o = asObject(r.old_values)
  const n = asObject(r.new_values)
  const oldPart: Record<string, any> = {}
  const newPart: Record<string, any> = {}
  let any = false
  for (const key of Object.keys(n)) {
    if (!isTrackedField(table, key)) continue
    if (JSON.stringify(o[key]) === JSON.stringify(n[key])) continue
    oldPart[key] = o[key]
    newPart[key] = n[key]
    any = true
  }
  return any ? { ...base, old_values: oldPart, new_values: newPart } : null
}

const WINDOW_MS = 10000
function sameEvent(a: LogRow, b: LogRow) {
  // rows written by the same database transaction are always one save
  if (a.txid != null && b.txid != null && String(a.txid) === String(b.txid)) return true
  const sameWho = !a.changed_by || !b.changed_by || a.changed_by === b.changed_by
  return sameWho && Math.abs(new Date(a.changed_at).getTime() - new Date(b.changed_at).getTime()) <= WINDOW_MS
}

// Reads the log newest-first in batches until `limit` useful rows are collected.
// Rows that belong to the same save as the last collected row are kept together,
// so one save is never cut in half between two pages.
export async function collectPage(
  table: string,
  limit: number,
  before: number | null,
  fetchBatch: (cursor: number | null) => Promise<LogRow[]>,
  batchSize = 200,
  maxBatches = 6,
): Promise<{ rows: LogRow[]; next: number | null }> {
  const kept: LogRow[] = []
  let cursor = before
  let lastConsumed: number | null = before
  let exhausted = false
  let stopped = false

  for (let i = 0; i < maxBatches && !exhausted && !stopped; i++) {
    const batch = await fetchBatch(cursor)
    if (batch.length === 0) { exhausted = true; break }
    for (const r of batch) {
      const slim = slimRow(table, r)
      if (slim && kept.length >= limit && !sameEvent(kept[kept.length - 1], slim)) {
        stopped = true
        break
      }
      if (slim) kept.push(slim)
      lastConsumed = r.id
      cursor = r.id
    }
    if (!stopped && batch.length < batchSize) exhausted = true
  }
  return { rows: kept, next: exhausted && !stopped ? null : lastConsumed }
}
