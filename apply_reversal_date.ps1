# apply_reversal_date.ps1
# Payments and Receipts: when you press Reverse, the box now asks for the REVERSAL DATE.
#   - starts at the date of the payment / receipt (so the reversal lands in the same period as the original)
#   - you can change it to a later date (never earlier than the document date, never after today)
#   - the chosen date is sent to the database, which already supports it (before, today's date was always used)
# Run from the frontend folder (the one with package.json). No SQL needed.
#
# What changes: 2 existing files  src/app/dashboard/payments/page.tsx  and  src/app/dashboard/receipts/page.tsx  (4 small edits each).
# Mobile: the date box is full width with 16px text (no zoom on phones). Nothing else on the pages changes.
# Safe by design: ALL-OR-NOTHING, backup OUTSIDE the project, keeps BOM / line endings, re-reads after writing.
# To undo: copy the 2 files back from the _backup_reversal_date_* folder (one folder up).

$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json')) -or -not (Test-Path -LiteralPath (Join-Path $root 'src'))) {
    Write-Host "STOP: run this from the frontend folder (the one that contains package.json). Nothing changed." -ForegroundColor Red
    return
}
$marker = 'REVERSAL-DATE'
$tag = 'reversal_date'
$doneMsg = 'Reverse on Payments and Receipts now asks for the reversal date.'
$testMsg = 'Test: Payments > Reverse on a test payment: the date box shows the payment date; pick a date and reverse, then check the ledger.'

$newfiles = @()
$edits = @(
  @{ f='src/app/dashboard/payments/page.tsx'; n=1
     find = @'
  const [reversing, setReversing] = useState(false)
'@
     repl = @'
  const [reversing, setReversing] = useState(false)
  // REVERSAL-DATE: the user chooses the date the reversal is posted on (default = date of the document)
  const [reverseDate, setReverseDate] = useState("")
  const reverseToday = () => new Date().toLocaleDateString("en-CA")
  const reverseMax = (docDate: string) => (docDate > reverseToday() ? docDate : reverseToday())
  const reverseDateBad = (docDate: string) => !/^\d{4}-\d{2}-\d{2}$/.test(reverseDate) || reverseDate < docDate || reverseDate > reverseMax(docDate)
'@ },
  @{ f='src/app/dashboard/payments/page.tsx'; n=1
     find = @'
    if (pay) setReverseTarget(pay)
'@
     repl = @'
    if (pay) { setReverseTarget(pay); setReverseDate(String(pay.payment_date || "").slice(0, 10)) }
'@ },
  @{ f='src/app/dashboard/payments/page.tsx'; n=1
     find = @'
    const pay = reverseTarget
    setReversing(true)
    const { error } = await supabase.rpc('reverse_vendor_payment', { p_payment_id: pay.id, p_company_id: companyId })
'@
     repl = @'
    const pay = reverseTarget
    if (reverseDateBad(String(pay.payment_date || "").slice(0, 10))) return
    setReversing(true)
    const { error } = await supabase.rpc('reverse_vendor_payment', { p_payment_id: pay.id, p_company_id: companyId, p_reversal_date: reverseDate })
'@ },
  @{ f='src/app/dashboard/payments/page.tsx'; n=1
     find = @'
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button className="oa-btn" onClick={() => setReverseTarget(null)} disabled={reversing}>Cancel</button>
              <button className="oa-btn oa-btn-primary" onClick={confirmReverse} disabled={reversing}>{reversing ? "Reversing..." : "Reverse Payment"}</button>
'@
     repl = @'
            <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--text-muted)", margin: "0 0 6px 0" }}>Reversal date</label>
            <input type="date" value={reverseDate} min={String(reverseTarget.payment_date || "").slice(0, 10)} max={reverseMax(String(reverseTarget.payment_date || "").slice(0, 10))} onChange={(e) => setReverseDate(e.target.value)} disabled={reversing}
              style={{ width: "100%", boxSizing: "border-box", padding: "8px 10px", fontSize: 16, border: "1px solid var(--border)", borderRadius: 8, background: "var(--card)", color: "var(--text)", marginBottom: 6 }} />
            <p style={{ fontSize: 11.5, color: "var(--text-muted)", margin: "0 0 18px 0", lineHeight: 1.4 }}>The reversal is posted on this date. It starts at the payment date; change it only if the reversal belongs to a later date.</p>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button className="oa-btn" onClick={() => setReverseTarget(null)} disabled={reversing}>Cancel</button>
              <button className="oa-btn oa-btn-primary" onClick={confirmReverse} disabled={reversing || reverseDateBad(String(reverseTarget.payment_date || "").slice(0, 10))}>{reversing ? "Reversing..." : "Reverse Payment"}</button>
'@ },
  @{ f='src/app/dashboard/receipts/page.tsx'; n=1
     find = @'
  const [reversing, setReversing] = useState(false)
'@
     repl = @'
  const [reversing, setReversing] = useState(false)
  // REVERSAL-DATE: the user chooses the date the reversal is posted on (default = date of the document)
  const [reverseDate, setReverseDate] = useState("")
  const reverseToday = () => new Date().toLocaleDateString("en-CA")
  const reverseMax = (docDate: string) => (docDate > reverseToday() ? docDate : reverseToday())
  const reverseDateBad = (docDate: string) => !/^\d{4}-\d{2}-\d{2}$/.test(reverseDate) || reverseDate < docDate || reverseDate > reverseMax(docDate)
'@ },
  @{ f='src/app/dashboard/receipts/page.tsx'; n=1
     find = @'
    if (rec) setReverseTarget(rec)
'@
     repl = @'
    if (rec) { setReverseTarget(rec); setReverseDate(String(rec.date || "").slice(0, 10)) }
'@ },
  @{ f='src/app/dashboard/receipts/page.tsx'; n=1
     find = @'
    const rec = reverseTarget
    setReversing(true)
    const { error } = await supabase.rpc('reverse_receipt_transaction', { p_receipt_id: rec.id, p_company_id: companyId })
'@
     repl = @'
    const rec = reverseTarget
    if (reverseDateBad(String(rec.date || "").slice(0, 10))) return
    setReversing(true)
    const { error } = await supabase.rpc('reverse_receipt_transaction', { p_receipt_id: rec.id, p_company_id: companyId, p_reversal_date: reverseDate })
'@ },
  @{ f='src/app/dashboard/receipts/page.tsx'; n=1
     find = @'
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button className="oa-btn" onClick={() => setReverseTarget(null)} disabled={reversing}>Cancel</button>
              <button className="oa-btn oa-btn-primary" onClick={confirmReverse} disabled={reversing}>{reversing ? "Reversing..." : "Reverse Receipt"}</button>
'@
     repl = @'
            <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "var(--text-muted)", margin: "0 0 6px 0" }}>Reversal date</label>
            <input type="date" value={reverseDate} min={String(reverseTarget.date || "").slice(0, 10)} max={reverseMax(String(reverseTarget.date || "").slice(0, 10))} onChange={(e) => setReverseDate(e.target.value)} disabled={reversing}
              style={{ width: "100%", boxSizing: "border-box", padding: "8px 10px", fontSize: 16, border: "1px solid var(--border)", borderRadius: 8, background: "var(--card)", color: "var(--text)", marginBottom: 6 }} />
            <p style={{ fontSize: 11.5, color: "var(--text-muted)", margin: "0 0 18px 0", lineHeight: 1.4 }}>The reversal is posted on this date. It starts at the receipt date; change it only if the reversal belongs to a later date.</p>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button className="oa-btn" onClick={() => setReverseTarget(null)} disabled={reversing}>Cancel</button>
              <button className="oa-btn oa-btn-primary" onClick={confirmReverse} disabled={reversing || reverseDateBad(String(reverseTarget.date || "").slice(0, 10))}>{reversing ? "Reversing..." : "Reverse Receipt"}</button>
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
