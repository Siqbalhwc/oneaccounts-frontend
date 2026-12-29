// Re-posts ONE customer's / supplier's opening balance: cancels what is actually posted (even when it came in a
// combined entry from the data migration) and posts the new amount. ALL journal lines are written in a single
// insert, so either everything is posted or nothing is. Throws when nothing was posted. Server routes only.

type Args = {
  companyId: string
  partyId: number | string
  readSourceTypes: string[]
  writeSourceType: string
  controlAccountId: number      // 1100 for customers, 2000 for suppliers
  equityAccountId: number       // 3000
  newNet: number                // new opening as debit minus credit on the control account (0 = none)
  newDate: string
  oldDate: string
  newEntry: { prefix: string; description: string }
  reversal: { prefix: string; description: string }
}

export async function repostOpening(db: any, a: Args): Promise<void> {
  const { data: lines, error: linesError } = await db
    .from('journal_lines')
    .select('entry_id, debit, credit')
    .eq('company_id', a.companyId)
    .eq('account_id', a.controlAccountId)
    .in('source_type', a.readSourceTypes)
    .eq('source_id', a.partyId)
  if (linesError) throw linesError

  const centsByDate = new Map<string, number>()
  if (lines && lines.length > 0) {
    const { data: entries, error: entriesError } = await db
      .from('journal_entries')
      .select('id, date')
      .in('id', Array.from(new Set(lines.map((l: any) => l.entry_id))))
    if (entriesError) throw entriesError
    const dateOf = new Map<number, string>((entries || []).map((e: any) => [e.id, e.date]))
    for (const l of lines as any[]) {
      const date = dateOf.get(l.entry_id) || a.oldDate
      const cents = Math.round(((Number(l.debit) || 0) - (Number(l.credit) || 0)) * 100)
      centsByDate.set(date, (centsByDate.get(date) || 0) + cents)
    }
  }

  // what has to be written: one reversal per date that still carries an amount, then the new opening
  const plan: { prefix: string; description: string; date: string; net: number }[] = []
  for (const [date, cents] of centsByDate) {
    if (cents !== 0) plan.push({ ...a.reversal, date, net: -cents / 100 })
  }
  if (a.newNet !== 0) plan.push({ ...a.newEntry, date: a.newDate, net: a.newNet })
  if (plan.length === 0) return

  const entryIds: number[] = []
  const newLines: any[] = []
  try {
    for (const [i, p] of plan.entries()) {
      const { data: entry, error } = await db
        .from('journal_entries')
        .insert({ company_id: a.companyId, entry_no: `${p.prefix}-${a.partyId}-${Date.now()}-${i + 1}`, date: p.date, description: p.description })
        .select('id')
        .single()
      if (error || !entry) throw error || new Error('Journal entry was not created')
      entryIds.push(entry.id)
      const tag = { entry_id: entry.id, company_id: a.companyId, source_type: a.writeSourceType, source_id: a.partyId }
      newLines.push(
        { ...tag, account_id: a.controlAccountId, debit: Math.max(p.net, 0), credit: Math.max(-p.net, 0) },
        { ...tag, account_id: a.equityAccountId, debit: Math.max(-p.net, 0), credit: Math.max(p.net, 0) },
      )
    }
    const { error } = await db.from('journal_lines').insert(newLines)
    if (error) throw error
  } catch (e) {
    if (entryIds.length > 0) await db.from('journal_entries').delete().in('id', entryIds)
    throw e
  }

  // The journal is now complete. Move the two account balances by the overall change (a failure here is only
  // logged: telling the user "not saved" would be untrue).
  const delta = plan.reduce((s, p) => s + Math.round(p.net * 100), 0) / 100
  if (delta === 0) return
  for (const [accountId, change] of [[a.controlAccountId, delta], [a.equityAccountId, -delta]]) {
    const { data: acc, error: readError } = await db.from('accounts').select('balance').eq('id', accountId).single()
    const balance = Math.round(((Number(acc?.balance) || 0) + change) * 100) / 100
    const { error } = readError ? { error: readError } : await db.from('accounts').update({ balance }).eq('id', accountId)
    if (error) console.error('Opening balance posted, but account balance was not updated:', accountId, change, error)
  }
}
