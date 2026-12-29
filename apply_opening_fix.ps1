# apply_opening_fix.ps1
# Fix: changing an opening balance could DOUBLE it (old amount not reversed when it was loaded in a combined entry).
# Changes: src/app/api/customers/route.ts, src/app/api/suppliers/route.ts, NEW src/lib/openingReversal.ts
# Run from the frontend folder. Nothing is written unless every expected text is found exactly once.
# Undo: copy the two route.ts files back from the _backup_opening_* folder and delete src\lib\openingReversal.ts

$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json')) -or -not (Test-Path -LiteralPath (Join-Path $root 'src'))) {
    Write-Host "STOP: run this from the frontend folder (the one that contains package.json). Nothing changed." -ForegroundColor Red
    return
}
$helperPath = Join-Path $root 'src\lib\openingReversal.ts'
if (Test-Path -LiteralPath $helperPath) { Write-Host "STOP: src\lib\openingReversal.ts already exists - looks already applied. Nothing changed." -ForegroundColor Red; return }

$targets = @()

$pairs = @()
$f = @'
import { logDataChange } from '@/lib/audit'

'@
$r = @'
import { logDataChange } from '@/lib/audit'
import { repostOpening } from '@/lib/openingReversal'

'@
$pairs += ,@('import', $f, $r)
$f = @'
      // 2. Reverse the old entry if it exists and old balance wasn't zero
      if (oldEntry && oldOpeningBalance !== 0) {
        // Get old lines
        const { data: oldLines } = await serviceSupabase
          .from('journal_lines')
          .select('*')
          .eq('entry_id', oldEntry.id)

        if (oldLines && oldLines.length === 2) {
          // Create reversal entry
          const reversalDate = oldEntryDate || reqDate || (await companyTodayFor(companyId))
          const { data: reversalEntry, error: revError } = await serviceSupabase
            .from('journal_entries')
            .insert({
              company_id: companyId,
              entry_no: `JE-REV-${id}-${Date.now()}`,
              date: reversalDate,
              description: `Reversal of old opening balance for customer ${id}`,
            })
            .select('id')
            .single()

          if (!revError && reversalEntry) {
            // Swap debit/credit for reversal
            const reversalLines = oldLines.map(line => ({
              entry_id: reversalEntry.id,
              account_id: line.account_id,
              debit: line.credit,
              credit: line.debit,
              company_id: companyId,
              source_type: 'opening_balance',
              source_id: id,
            }))
            await serviceSupabase.from('journal_lines').insert(reversalLines)

            // Update account balances (reverse the old effect)
            const { arAccount, equityAccount } = await getAccounts()
            await serviceSupabase
              .from('accounts')
              .update({ balance: (arAccount.balance || 0) - oldOpeningBalance })
              .eq('id', arAccount.id)
            await serviceSupabase
              .from('accounts')
              .update({ balance: (equityAccount.balance || 0) + oldOpeningBalance })
              .eq('id', equityAccount.id)
          }
        }
      }

      // 3. Create new entry for the new opening balance (if non-zero)
      if (newOpeningBalance !== 0) {
        const { arAccount, equityAccount } = await getAccounts()
        const newEntryDate = reqDate || oldEntryDate || (await companyTodayFor(companyId))

        const { data: newEntry, error: newEntryErr } = await serviceSupabase
          .from('journal_entries')
          .insert({
            company_id: companyId,
            entry_no: `JE-OP-${id}-${Date.now()}`,
            date: newEntryDate,
            description: `Opening balance for customer ${id}`,
          })
          .select('id')
          .single()

        if (newEntryErr) throw newEntryErr

        const newLines = [
          { entry_id: newEntry.id, account_id: arAccount.id, debit: Math.max(newOpeningBalance, 0), credit: Math.max(-newOpeningBalance, 0), company_id: companyId, source_type: 'opening_balance', source_id: id },
          { entry_id: newEntry.id, account_id: equityAccount.id, debit: Math.max(-newOpeningBalance, 0), credit: Math.max(newOpeningBalance, 0), company_id: companyId, source_type: 'opening_balance', source_id: id },
        ]
        const { error: linesErr } = await serviceSupabase.from('journal_lines').insert(newLines)
        if (linesErr) throw linesErr

        // Update account balances
        await serviceSupabase
          .from('accounts')
          .update({ balance: (arAccount.balance || 0) + newOpeningBalance })
          .eq('id', arAccount.id)
        await serviceSupabase
          .from('accounts')
          .update({ balance: (equityAccount.balance || 0) - newOpeningBalance })
          .eq('id', equityAccount.id)
      }


'@
$r = @'
      // 2 + 3. Cancel whatever is actually posted (even from a combined entry) and post the new amount, all or nothing
      {
        const { arAccount, equityAccount } = await getAccounts()
        const oldDate = oldEntryDate || reqDate || (await companyTodayFor(companyId))
        await repostOpening(serviceSupabase, {
          companyId, partyId: id,
          readSourceTypes: ['opening_balance', 'customer_opening'],
          writeSourceType: 'opening_balance',
          controlAccountId: arAccount.id, equityAccountId: equityAccount!.id,
          newNet: Number(newOpeningBalance), newDate: reqDate || oldDate, oldDate,
          newEntry: { prefix: 'JE-OP', description: `Opening balance for customer ${id}` },
          reversal: { prefix: 'JE-REV', description: `Reversal of old opening balance for customer ${id}` },
        })
      }


'@
$pairs += ,@('customer reversal', $f, $r)
$f = @'
      console.error('Error handling opening balance change:', err)
      return NextResponse.json({ error: 'Failed to update opening balance journal entry' }, { status: 500 })

'@
$r = @'
      console.error('Error handling opening balance change:', err)
      // put the old opening figures back, so saving again retries the posting
      await supabase.from('customers')
        .update({ opening_balance: oldCustomer.opening_balance, opening_date: oldCustomer.opening_date })
        .eq('id', id)
      return NextResponse.json({ error: 'The opening balance could not be posted, so it was not changed. Please try saving again.' }, { status: 500 })

'@
$pairs += ,@('customer failure', $f, $r)
$targets += ,@('src/app/api/customers/route.ts', $pairs)

$pairs = @()
$f = @'
import { logDataChange } from '@/lib/audit'

'@
$r = @'
import { logDataChange } from '@/lib/audit'
import { repostOpening } from '@/lib/openingReversal'

'@
$pairs += ,@('import', $f, $r)
$f = @'
      if (latestLine && oldOpeningBalance !== 0) {
        const { data: oldLines } = await serviceSupabase
          .from('journal_lines').select('*').eq('entry_id', latestLine.entry_id)

        if (oldLines && oldLines.length === 2) {
          const { data: reversalEntry } = await serviceSupabase
            .from('journal_entries')
            .insert({
              company_id: companyId,
              entry_no: `OB-SUPP-REV-${id}-${Date.now()}`,
              date: oldEntryDate || reqDate || (await companyTodayFor(companyId)),
              description: `Reversal of old opening balance - ${updatedSupplier.name}`,
            })
            .select('id').single()

          if (reversalEntry) {
            const reversalLines = oldLines.map(line => ({
              entry_id: reversalEntry.id,
              account_id: line.account_id,
              debit: line.credit,
              credit: line.debit,
              company_id: companyId,
              source_type: 'supplier_opening',
              source_id: id,
            }))
            await serviceSupabase.from('journal_lines').insert(reversalLines)

            const { apAcc, eqAcc } = await getAccounts()
            for (const line of reversalLines) {
              const delta = (line.debit || 0) - (line.credit || 0)
              if (line.account_id === apAcc.id) {
                await serviceSupabase.from('accounts').update({ balance: (apAcc.balance || 0) + delta }).eq('id', apAcc.id)
              } else if (line.account_id === eqAcc.id) {
                await serviceSupabase.from('accounts').update({ balance: (eqAcc.balance || 0) + delta }).eq('id', eqAcc.id)
              }
            }
          }
        }
      }

      if (newOpeningBalance !== 0) {
        const { apAcc, eqAcc } = await getAccounts()
        const { data: freshAp } = await serviceSupabase.from('accounts').select('id,balance').eq('id', apAcc.id).single()
        const { data: freshEq } = await serviceSupabase.from('accounts').select('id,balance').eq('id', eqAcc.id).single()

        const absAmount = Math.abs(newOpeningBalance)
        const { data: newEntry } = await serviceSupabase
          .from('journal_entries')
          .insert({
            company_id: companyId,
            entry_no: `OB-SUPP-EDIT-${id}-${Date.now()}`,
            date: reqDate || oldEntryDate || (await companyTodayFor(companyId)),
            description: `Opening Balance - ${updatedSupplier.name} (edited)`,
          })
          .select('id').single()

        if (newEntry) {
          const newLines = newOpeningBalance > 0
            ? [
                { company_id: companyId, entry_id: newEntry.id, account_id: (freshEq || eqAcc).id, debit: absAmount, credit: 0, source_type: 'supplier_opening', source_id: id },
                { company_id: companyId, entry_id: newEntry.id, account_id: (freshAp || apAcc).id, debit: 0, credit: absAmount, source_type: 'supplier_opening', source_id: id },
              ]
            : [
                { company_id: companyId, entry_id: newEntry.id, account_id: (freshAp || apAcc).id, debit: absAmount, credit: 0, source_type: 'supplier_opening', source_id: id },
                { company_id: companyId, entry_id: newEntry.id, account_id: (freshEq || eqAcc).id, debit: 0, credit: absAmount, source_type: 'supplier_opening', source_id: id },
              ]
          await serviceSupabase.from('journal_lines').insert(newLines)

          if (newOpeningBalance > 0) {
            await serviceSupabase.from('accounts').update({ balance: ((freshEq || eqAcc).balance || 0) + absAmount }).eq('id', (freshEq || eqAcc).id)
            await serviceSupabase.from('accounts').update({ balance: ((freshAp || apAcc).balance || 0) - absAmount }).eq('id', (freshAp || apAcc).id)
          } else {
            await serviceSupabase.from('accounts').update({ balance: ((freshAp || apAcc).balance || 0) + absAmount }).eq('id', (freshAp || apAcc).id)
            await serviceSupabase.from('accounts').update({ balance: ((freshEq || eqAcc).balance || 0) - absAmount }).eq('id', (freshEq || eqAcc).id)
          }
        }
      }


'@
$r = @'
      // Cancel whatever is actually posted (even from a combined entry) and post the new amount, all or nothing
      {
        const { apAcc, eqAcc } = await getAccounts()
        const oldDate = oldEntryDate || reqDate || (await companyTodayFor(companyId))
        await repostOpening(serviceSupabase, {
          companyId, partyId: id,
          readSourceTypes: ['supplier_opening'],
          writeSourceType: 'supplier_opening',
          controlAccountId: apAcc.id, equityAccountId: eqAcc!.id,
          newNet: -Number(newOpeningBalance), newDate: reqDate || oldDate, oldDate,
          newEntry: { prefix: 'OB-SUPP-EDIT', description: `Opening Balance - ${updatedSupplier.name} (edited)` },
          reversal: { prefix: 'OB-SUPP-REV', description: `Reversal of old opening balance - ${updatedSupplier.name}` },
        })
      }


'@
$pairs += ,@('supplier posting', $f, $r)
$f = @'
      console.error('Error handling supplier opening balance change:', err)
      return NextResponse.json({ error: 'Failed to update opening balance journal entry' }, { status: 500 })

'@
$r = @'
      console.error('Error handling supplier opening balance change:', err)
      // put the old opening figures back, so saving again retries the posting
      await supabase.from('suppliers')
        .update({ opening_balance: oldSupplier.opening_balance, opening_date: oldSupplier.opening_date })
        .eq('id', id)
      return NextResponse.json({ error: 'The opening balance could not be posted, so it was not changed. Please try saving again.' }, { status: 500 })

'@
$pairs += ,@('supplier failure', $f, $r)
$targets += ,@('src/app/api/suppliers/route.ts', $pairs)

$helper = @'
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

'@

$prepared = @()
foreach ($t in $targets) {
    $rel = $t[0]
    $path = Join-Path $root ($rel -replace '/', '\')
    if (-not (Test-Path -LiteralPath $path)) { Write-Host "STOP: file not found: $rel. Nothing changed." -ForegroundColor Red; return }
    $bytes = [IO.File]::ReadAllBytes($path)
    $bom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
    $skip = $(if ($bom) { 3 } else { 0 })
    $raw = (New-Object Text.UTF8Encoding($false)).GetString($bytes, $skip, $bytes.Length - $skip)
    $useCrlf = $raw.Contains("`r`n")
    $text = $raw -replace "`r`n", "`n"
    foreach ($e in $t[1]) {
        $find = ($e[1] -replace "`r`n", "`n")
        $repl = ($e[2] -replace "`r`n", "`n")
        $count = ([regex]::Matches($text, [regex]::Escape($find))).Count
        if ($count -ne 1) { Write-Host "STOP: edit '$($e[0])' - expected text found $count time(s) (need exactly 1) in $rel. Nothing changed." -ForegroundColor Red; return }
        $text = $text.Replace($find, $repl)
    }
    $prepared += ,@($rel, $path, $bom, $useCrlf, $text)
}

$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$bdir = Join-Path (Split-Path $root -Parent) "_backup_opening_$stamp"
New-Item -ItemType Directory -Path $bdir | Out-Null
foreach ($p in $prepared) {
    Copy-Item -LiteralPath $p[1] -Destination (Join-Path $bdir (($p[0].Split('/'))[-2] + '_route.ts'))
}

$helperText = ($helper -replace "`r`n", "`n")
if (-not $helperText.EndsWith("`n")) { $helperText += "`n" }
[IO.File]::WriteAllText($helperPath, $helperText, (New-Object Text.UTF8Encoding($false)))
foreach ($p in $prepared) {
    $new = $p[4]
    if ($p[3]) { $new = $new -replace "`n", "`r`n" }
    $enc = New-Object Text.UTF8Encoding($p[2])
    [IO.File]::WriteAllBytes($p[1], [byte[]]($enc.GetPreamble() + $enc.GetBytes($new)))
}

Write-Host "DONE. Opening balance edits for customers and suppliers now reverse the old amount correctly." -ForegroundColor Green
Write-Host "Backup of the original files: $bdir" -ForegroundColor Green
Write-Host "Next: run  npm run build  and, if it succeeds, commit and push." -ForegroundColor Yellow
