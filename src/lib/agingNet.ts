// Aging: apply Customer/Vendor Offset amounts to the oldest open invoices / bills first.
// Display only - nothing in the books changes and each party's total stays exactly the same.
// An offset is a settlement between a customer and a supplier, so it should reduce the oldest documents
// and leave only the newest ones open, instead of showing the documents and the offset line side by side.
// Unapplied Advance lines are NOT netted: they are real receipts / payments that still have to be applied.
type Row = {
  invoice_id: number
  invoice_no: string
  date: string
  total: number
  paid: number
  currency_code?: string | null
}

export const OFFSET_LABEL = "Customer/Vendor Offset"
const NOT_OPEN = new Set(["Unapplied Advance", OFFSET_LABEL])
const cents = (n: number) => Math.round(n * 100)

export function netOffsets<T extends Row>(rows: T[], partyOf: (r: T) => number): { rows: T[]; applied: boolean } {
  const byParty = new Map<number, number[]>()
  rows.forEach((r, i) => {
    const p = partyOf(r)
    if (!byParty.has(p)) byParty.set(p, [])
    byParty.get(p)!.push(i)
  })

  const out = rows.map(r => ({ ...r }))
  let applied = false

  byParty.forEach(idxs => {
    const offsets = idxs.filter(i => out[i].invoice_no === OFFSET_LABEL)
    if (offsets.length === 0) return
    let credit = offsets.reduce((s, i) => s + cents(out[i].paid) - cents(out[i].total), 0)   // cents of credit available
    if (credit <= 0) return

    // open documents in PKR, oldest first (foreign-currency documents are left as they are)
    const open = idxs
      .filter(i => !NOT_OPEN.has(out[i].invoice_no)
        && (!out[i].currency_code || out[i].currency_code === "PKR")
        && cents(out[i].total) - cents(out[i].paid) > 0)
      .sort((a, b) => {
        const da = String(out[a].date || ""), db = String(out[b].date || "")
        return da === db ? out[a].invoice_id - out[b].invoice_id : da < db ? -1 : 1
      })

    let used = 0
    for (const i of open) {
      if (credit <= 0) break
      const bal = cents(out[i].total) - cents(out[i].paid)
      const take = Math.min(bal, credit)
      out[i].paid = (cents(out[i].paid) + take) / 100
      credit -= take
      used += take
    }
    if (used === 0) return
    applied = true

    // what was used comes off the offset line(s); any leftover stays visible
    let toRemove = used
    for (const i of offsets) {
      if (toRemove <= 0) break
      const amt = cents(out[i].paid) - cents(out[i].total)
      const cut = Math.min(amt, toRemove)
      out[i].paid = (cents(out[i].paid) - cut) / 100
      toRemove -= cut
    }
  })

  return { rows: out, applied }
}
