// LEDGER-CLEAN-HISTORY
// Payments and receipts keep their full edit trail in the books (original entry, then for every edit
// a "reversal" entry plus a new "(edited)" entry). The numbers are right, but the General Ledger listed
// every one of those lines. This helper hides only the superseded trail, for display:
//   - live document      -> only its latest posting is shown
//   - reversed document  -> its latest posting + its latest reversal are shown
// Safety rules (a document is left exactly as it is if any of them fails):
//   * it must have at least one posting line in this account
//   * every posting after the first must be an edit entry (entry_no starts with "JE-EDIT-")
//   * the lines that would be hidden must add up to exactly zero, so no total or running balance changes
const FAMILY: Record<string, { fam: string; reversal: boolean }> = {
  payment:          { fam: "payment", reversal: false },
  payment_reversal: { fam: "payment", reversal: true  },
  receipt:          { fam: "receipt", reversal: false },
  receipt_reversal: { fam: "receipt", reversal: true  },
}

export function hideSupersededPostings<T extends { debit?: number | null; credit?: number | null; source_type?: string | null; source_id?: any; journal_entries?: any }>(lines: T[]): T[] {
  type Doc = { posts: Map<number, string>; revs: Set<number> }
  const docs = new Map<string, Doc>()
  for (const l of lines) {
    const f = l.source_type ? FAMILY[l.source_type] : undefined
    const eid = Number(l.journal_entries?.id)
    if (!f || l.source_id == null || !Number.isFinite(eid)) continue
    const key = f.fam + ":" + l.source_id
    let d = docs.get(key)
    if (!d) { d = { posts: new Map(), revs: new Set() }; docs.set(key, d) }
    if (f.reversal) d.revs.add(eid)
    else d.posts.set(eid, String(l.journal_entries?.entry_no || ""))
  }

  const hideEntries = new Set<string>()          // "<fam>:<source_id>:<entry id>"
  for (const [key, d] of docs) {
    if (d.posts.size === 0) continue
    const postIds = [...d.posts.keys()].sort((a, b) => a - b)
    const newestPost = postIds[postIds.length - 1]
    const newestRev = d.revs.size ? Math.max(...d.revs) : -1
    // every posting after the first must be an edit entry
    if (postIds.slice(1).some(id => !d.posts.get(id)!.startsWith("JE-EDIT-"))) continue
    const reversed = newestRev > newestPost
    const keep = new Set<number>([newestPost])
    if (reversed) keep.add(newestRev)
    const toHide: number[] = [...postIds, ...d.revs].filter(id => !keep.has(id))
    if (toHide.length === 0) continue
    // hidden lines must net to zero
    const hs = new Set(toHide)
    let net = 0
    for (const l of lines) {
      const f = l.source_type ? FAMILY[l.source_type] : undefined
      if (!f || l.source_id == null) continue
      if (f.fam + ":" + l.source_id !== key) continue
      if (hs.has(Number(l.journal_entries?.id))) net += (Number(l.debit) || 0) - (Number(l.credit) || 0)
    }
    if (Math.abs(net) > 0.005) continue
    for (const id of toHide) hideEntries.add(key + ":" + id)
  }
  if (hideEntries.size === 0) return lines
  return lines.filter(l => {
    const f = l.source_type ? FAMILY[l.source_type] : undefined
    if (!f || l.source_id == null) return true
    return !hideEntries.has(f.fam + ":" + l.source_id + ":" + Number(l.journal_entries?.id))
  })
}