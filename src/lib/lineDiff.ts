// Compares the OLD lines of a document with its NEW lines (same save) and describes what changed.
// The edit functions delete all lines and insert them again, so lines are matched here:
//   1. same product (or same description when there is no product), in order
//   2. a line left over in the same row position = that row was replaced ("Row 1: Cement -> Sand")
//   3. anything else is "added" or "removed"

export type LineRow = Record<string, any>
export type Change = { key: string; from: any; to: any }
export type LineChange = {
  kind: 'changed' | 'added' | 'removed'
  row: number            // 1-based position on the document (0 = unknown)
  label: string          // item name
  changes: Change[]      // for 'changed'
  info: Change[]         // for 'added' / 'removed': the main figures (from = to = value)
}

// keys that are bookkeeping, not something a person typed
const SKIP = new Set([
  'id', 'company_id', 'created_at', 'updated_at', 'deleted_at', 'cost_snapshot',
  'tax_code_snapshot', 'tax_name_snapshot',
])
export function isLineKey(k: string) {
  if (SKIP.has(k)) return false
  if (k.endsWith('_id') || k.endsWith('_at') || k.endsWith('_snapshot')) return false
  return true
}

function keyOf(l: LineRow): string {
  if (l.product_id != null && l.product_id !== '') return 'p:' + l.product_id
  const d = String(l.description ?? l.name ?? '').trim().toLowerCase()
  return d ? 'd:' + d : ''
}

function same(a: any, b: any): boolean {
  const na = a === null || a === undefined || a === '' ? null : a
  const nb = b === null || b === undefined || b === '' ? null : b
  if (na === null || nb === null) return na === nb
  const x = Number(na), y = Number(nb)
  if (!isNaN(x) && !isNaN(y) && String(na).trim() !== '' && String(nb).trim() !== '') return x === y
  return JSON.stringify(na) === JSON.stringify(nb)
}

function nameOf(l: LineRow): string {
  return String(l.description ?? l.name ?? '').trim() || (l.product_id != null ? `Product ${l.product_id}` : 'Line')
}

const MAIN_KEYS = ['qty', 'unit_price', 'rate', 'price', 'total']
function infoOf(l: LineRow): Change[] {
  const out: Change[] = []
  for (const k of MAIN_KEYS) if (l[k] !== undefined && l[k] !== null && l[k] !== '') out.push({ key: k, from: l[k], to: l[k] })
  return out
}

function compare(o: LineRow, n: LineRow): Change[] {
  const keys = new Set([...Object.keys(o), ...Object.keys(n)])
  const out: Change[] = []
  for (const k of keys) {
    if (!isLineKey(k)) continue
    if (!same(o[k], n[k])) out.push({ key: k, from: o[k], to: n[k] })
  }
  return out
}

const byId = (a: LineRow, b: LineRow) => Number(a.id) - Number(b.id)

export function diffLines(oldLinesIn: LineRow[], newLinesIn: LineRow[]): LineChange[] {
  const oldL = [...oldLinesIn].sort(byId)
  const newL = [...newLinesIn].sort(byId)
  const oldUsed: boolean[] = oldL.map(() => false)
  const pair: number[] = newL.map(() => -1)     // new index -> old index

  // pass 1: same product / description
  newL.forEach((n, i) => {
    const k = keyOf(n)
    if (!k) return
    const j = oldL.findIndex((o, idx) => !oldUsed[idx] && keyOf(o) === k)
    if (j >= 0) { pair[i] = j; oldUsed[j] = true }
  })
  // pass 2: same row slot was replaced in place
  newL.forEach((_, i) => {
    if (pair[i] === -1 && i < oldL.length && !oldUsed[i]) { pair[i] = i; oldUsed[i] = true }
  })

  const out: LineChange[] = []
  newL.forEach((n, i) => {
    if (pair[i] >= 0) {
      const changes = compare(oldL[pair[i]], n)
      if (changes.length) out.push({ kind: 'changed', row: i + 1, label: nameOf(n), changes, info: [] })
    } else {
      out.push({ kind: 'added', row: i + 1, label: nameOf(n), changes: [], info: infoOf(n) })
    }
  })
  oldL.forEach((o, j) => {
    if (!oldUsed[j]) out.push({ kind: 'removed', row: j + 1, label: nameOf(o), changes: [], info: infoOf(o) })
  })
  return out.sort((a, b) => a.row - b.row)
}

// Line rows changed one by one (UPDATE of a line): old and new are known directly
export function diffUpdatedLine(o: LineRow, n: LineRow): LineChange | null {
  const changes = compare(o, n)
  return changes.length ? { kind: 'changed', row: 0, label: nameOf(n), changes, info: [] } : null
}
