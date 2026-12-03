# apply_gl_clean_history.ps1
# General Ledger: a payment / receipt that was edited (or edited then reversed) appears ONCE instead of once per edit and reversal.
# Run from the frontend folder (the one with package.json). No SQL needed. Nothing in the database is changed.
#
# Rule (display only):
#   live payment/receipt      -> only its latest posting is listed
#   reversed payment/receipt  -> its latest posting + its latest reversal are listed
# Safety: a document is left untouched unless every later posting is an edit entry (JE-EDIT-...) AND the lines hidden add up to exactly zero,
#         so totals, opening balance and running balance never change.
#
# What changes: 1 NEW file  src/lib/ledgerCleanHistory.ts   and 1 existing file  src/app/api/general-ledger/route.ts (2 small edits)
# Safe by design: ALL-OR-NOTHING, backup OUTSIDE the project, keeps BOM / line endings, re-reads after writing.
# To undo: copy route.ts back from the _backup_gl_clean_history_* folder (one folder up) and delete src/lib/ledgerCleanHistory.ts.

$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json')) -or -not (Test-Path -LiteralPath (Join-Path $root 'src'))) {
    Write-Host "STOP: run this from the frontend folder (the one that contains package.json). Nothing changed." -ForegroundColor Red
    return
}
$marker = 'LEDGER-CLEAN-HISTORY'
$tag = 'gl_clean_history'
$doneMsg = 'General Ledger now lists each edited/reversed payment and receipt once.'
$testMsg = 'Test: General Ledger > Meezan WD bank account, July: PAY/202607/0007 and 0008 should show once each.'

$edits = @(
  @{ f='src/app/api/general-ledger/route.ts'; n=1
     find = @'
import { makeOpeningDrill } from '@/lib/openingDrill'
'@
     repl = @'
import { makeOpeningDrill } from '@/lib/openingDrill'
import { hideSupersededPostings } from '@/lib/ledgerCleanHistory'  // LEDGER-CLEAN-HISTORY
'@ },
  @{ f='src/app/api/general-ledger/route.ts'; n=1
     find = @'
    const sorted = [...allLines].sort((a: any, b: any) => {
'@
     repl = @'
    // LEDGER-CLEAN-HISTORY: hide the superseded edit trail of payments / receipts (display only, totals unchanged)
    const visibleLines = hideSupersededPostings(allLines)
    const sorted = [...visibleLines].sort((a: any, b: any) => {
'@ }
)

$newfiles = @(
  @{ f='src/lib/ledgerCleanHistory.ts'
     text = @'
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
'@ }
)

$files = $edits | ForEach-Object { $_.f } | Select-Object -Unique
$state = @{}

# ---- Step 1: read + apply everything IN MEMORY, check every edit ----
foreach ($f in $files) {
    $path = Join-Path $root ($f -replace '/', '\')
    if (-not (Test-Path -LiteralPath $path)) { Write-Host "STOP: file not found: $f. Nothing changed." -ForegroundColor Red; return }
    $bytes = [IO.File]::ReadAllBytes($path)
    $bom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
    $skip = $(if ($bom) { 3 } else { 0 })
    $raw = (New-Object Text.UTF8Encoding($false)).GetString($bytes, $skip, $bytes.Length - $skip)
    $crlf = ([regex]::Matches($raw, "`r`n")).Count
    $lf   = ([regex]::Matches($raw, "(?<!`r)`n")).Count
    if ($crlf -gt 0 -and $lf -gt 0) { Write-Host "STOP: $f has mixed line endings. Nothing changed." -ForegroundColor Red; return }
    $text = $raw -replace "`r`n", "`n"
    if ($text.Contains($marker)) { Write-Host "STOP: $f already contains this fix. Nothing changed." -ForegroundColor Red; return }
    $state[$f] = @{ path = $path; bom = $bom; crlf = ($crlf -gt 0); text = $text }
}
foreach ($nf in $newfiles) {
    if (Test-Path -LiteralPath (Join-Path $root ($nf.f -replace '/', '\'))) { Write-Host "STOP: $($nf.f) already exists. Nothing changed." -ForegroundColor Red; return }
}
foreach ($e in $edits) {
    $fnd = ($e.find -replace "`r`n", "`n"); $rep = ($e.repl -replace "`r`n", "`n")
    $c = ([regex]::Matches($state[$e.f].text, [regex]::Escape($fnd))).Count
    if ($c -ne $e.n) { Write-Host "STOP: in $($e.f) expected text found $c time(s) (need exactly $($e.n)). Nothing changed." -ForegroundColor Red; return }
    $state[$e.f].text = $state[$e.f].text.Replace($fnd, $rep)
}

# ---- Step 2: backup OUTSIDE the project, then write ----
$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$bdir = Join-Path (Split-Path $root -Parent) "_backup_${tag}_$stamp"
New-Item -ItemType Directory -Path $bdir | Out-Null
foreach ($f in $files) { Copy-Item -LiteralPath $state[$f].path -Destination (Join-Path $bdir ($f -replace '[\\/]', '__')) }
foreach ($f in $files) {
    $s = $state[$f]
    $out = $s.text
    if ($s.crlf) { $out = $out -replace "`n", "`r`n" }
    $enc = New-Object Text.UTF8Encoding($s.bom)
    [IO.File]::WriteAllBytes($s.path, $enc.GetPreamble() + $enc.GetBytes($out))
}
foreach ($nf in $newfiles) {
    $p = Join-Path $root ($nf.f -replace '/', '\')
    [IO.File]::WriteAllText($p, ($nf.text -replace "`r`n", "`n"), (New-Object Text.UTF8Encoding($false)))
}

# ---- Step 3: verify by re-reading ----
$ok = $true
foreach ($e in $edits) {
    $chk = ([IO.File]::ReadAllText($state[$e.f].path)) -replace "`r`n", "`n"
    if (-not $chk.Contains(($e.repl -replace "`r`n", "`n"))) { $ok = $false }
}
foreach ($nf in $newfiles) {
    $chk = ([IO.File]::ReadAllText((Join-Path $root ($nf.f -replace '/', '\')))) -replace "`r`n", "`n"
    if (-not $chk.Contains($marker)) { $ok = $false }
}
if ($ok) {
    Write-Host "DONE. $doneMsg Backup: $bdir" -ForegroundColor Green
    Write-Host "Next: run  npm run build  (or your normal deploy). $testMsg" -ForegroundColor Yellow
} else {
    foreach ($f in $files) { Copy-Item -LiteralPath (Join-Path $bdir ($f -replace '[\\/]', '__')) -Destination $state[$f].path -Force }
    foreach ($nf in $newfiles) { Remove-Item -LiteralPath (Join-Path $root ($nf.f -replace '/', '\')) -Force -ErrorAction SilentlyContinue }
    Write-Host "STOP: verification failed, all original files restored." -ForegroundColor Red
}
