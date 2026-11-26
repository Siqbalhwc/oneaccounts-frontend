# apply_receipt_hide_deleted_customers.ps1
# Stops the NEW RECEIPT screen from offering customers that were deleted (same rule as Customer List / Ledger).
# Run from the frontend folder (the one with package.json). No SQL needed.
#
# What changes: ONE existing file, ONE line added, nothing else touched:
#   src/app/dashboard/receipts/new/page.tsx  ->  customer search list now adds  .is("deleted_at", null)
# Editing an existing receipt of a deleted customer still opens normally (that path is separate and untouched).
#
# Safe by design: if the expected text is not found exactly once, NOTHING is written; backs the file up
# OUTSIDE the project first; keeps the file's own line endings / BOM; re-reads after writing.
# To undo: copy the file back from the _backup_receipt_deleted_* folder (one folder up from the frontend folder).

$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json')) -or -not (Test-Path -LiteralPath (Join-Path $root 'src'))) {
    Write-Host "STOP: run this from the frontend folder (the one that contains package.json). Nothing changed." -ForegroundColor Red
    return
}

$rel  = 'src/app/dashboard/receipts/new/page.tsx'
$path = Join-Path $root ($rel -replace '/', '\')
if (-not (Test-Path -LiteralPath $path)) { Write-Host "STOP: file not found: $rel. Nothing changed." -ForegroundColor Red; return }

$bytes = [IO.File]::ReadAllBytes($path)
$bom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
$skip = $(if ($bom) { 3 } else { 0 })
$raw = (New-Object Text.UTF8Encoding($false)).GetString($bytes, $skip, $bytes.Length - $skip)
$crlf = ([regex]::Matches($raw, "`r`n")).Count
$lf   = ([regex]::Matches($raw, "(?<!`r)`n")).Count
if ($crlf -gt 0 -and $lf -gt 0) { Write-Host "STOP: $rel has mixed line endings. Nothing changed." -ForegroundColor Red; return }
$text = $raw -replace "`r`n", "`n"

$find = @'
        .select("id, code, name, phone, balance, opening_balance, country_code, currency_code, opening_fc, opening_rate")
        .eq("company_id", companyId)
        .order("name")
'@
$find = $find -replace "`r`n", "`n"
$repl = @'
        .select("id, code, name, phone, balance, opening_balance, country_code, currency_code, opening_fc, opening_rate")
        .eq("company_id", companyId)
        .is("deleted_at", null)
        .order("name")
'@
$repl = $repl -replace "`r`n", "`n"

if ($text.Contains('.is("deleted_at", null)')) { Write-Host "STOP: $rel already filters deleted rows - looks already applied. Nothing changed." -ForegroundColor Red; return }
$count = ([regex]::Matches($text, [regex]::Escape($find))).Count
if ($count -ne 1) { Write-Host "STOP: expected text found $count time(s) (need exactly 1) in $rel. Nothing changed." -ForegroundColor Red; return }

$new = $text.Replace($find, $repl)
if ($crlf -gt 0) { $new = $new -replace "`n", "`r`n" }

# backup OUTSIDE the project
$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$bdir = Join-Path (Split-Path $root -Parent) "_backup_receipt_deleted_$stamp"
New-Item -ItemType Directory -Path $bdir | Out-Null
Copy-Item -LiteralPath $path -Destination (Join-Path $bdir 'page.tsx')

$enc = New-Object Text.UTF8Encoding($bom)
[IO.File]::WriteAllBytes($path, $enc.GetPreamble() + $enc.GetBytes($new))

# verify
$chk = [IO.File]::ReadAllText($path)
if ($chk.Contains('.is("deleted_at", null)')) {
    Write-Host "DONE. Receipt screen now hides deleted customers. Backup: $bdir" -ForegroundColor Green
    Write-Host "Next: run  npm run build  (or your normal deploy), then test New Receipt search." -ForegroundColor Yellow
} else {
    Copy-Item -LiteralPath (Join-Path $bdir 'page.tsx') -Destination $path -Force
    Write-Host "STOP: verification failed, original file restored." -ForegroundColor Red
}
