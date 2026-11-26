# apply_bill_budget_trading_fix.ps1
# Fixes the false red warning "Some lines exceed the available budget" when EDITING a purchase bill
# in a Trading / Service company (e.g. Yasir Brothers). Budget rules belong to NGO and Construction only
# (the database check already works that way). Run from the frontend folder (the one with package.json). No SQL needed.
#
# Cause: on the Edit screen the bill lines load before the company type is known, so the screen briefly treats the
# company as "has budgets", finds no budget for the line, and blocks UPDATE. New bills never hit this.
#
# What changes: ONE existing file, 2 small edits, nothing else touched:
#   src/app/dashboard/bills/new/page.tsx
#     1) budget data for a line is only used when the company type is NGO or Construction
#     2) the budget check re-runs once the company type has loaded
# NGO and Construction behave exactly as before. Layout / decimals / mobile view unchanged.
#
# Safe by design: ALL-OR-NOTHING (each text must be found exactly once, else nothing is written);
# backs the file up OUTSIDE the project first; keeps BOM and line endings; re-reads after writing.
# To undo: copy the file back from the _backup_bill_budget_* folder (one folder up from the frontend folder).

$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json')) -or -not (Test-Path -LiteralPath (Join-Path $root 'src'))) {
    Write-Host "STOP: run this from the frontend folder (the one that contains package.json). Nothing changed." -ForegroundColor Red
    return
}

$rel  = 'src/app/dashboard/bills/new/page.tsx'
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

if ($text.Contains('BUDGET-TRADING-FIX')) { Write-Host "STOP: fix already applied. Nothing changed." -ForegroundColor Red; return }

$edits = @(
  @{
    find = @'
  const getLineBudgetData = (item: any) => {
    if (!item.activity_id || !item.account_id) return null
'@
    repl = @'
  const getLineBudgetData = (item: any) => {
    // BUDGET-TRADING-FIX: budget rules apply to NGO and Construction only (same as the database check)
    if (!isNGO && !isConstruction) return null
    if (!item.activity_id || !item.account_id) return null
'@
  },
  @{
    find = @'
  useEffect(() => {
    checkBudgetOverrun()
  }, [items, budgetInfo, pendingByKey])
'@
    repl = @'
  useEffect(() => {
    checkBudgetOverrun()
  }, [items, budgetInfo, pendingByKey, businessType])
'@
  }
)

$new = $text
foreach ($e in $edits) {
    $f = ($e.find -replace "`r`n", "`n"); $r = ($e.repl -replace "`r`n", "`n")
    $c = ([regex]::Matches($new, [regex]::Escape($f))).Count
    if ($c -ne 1) { Write-Host "STOP: expected text found $c time(s) (need exactly 1) in $rel. Nothing changed." -ForegroundColor Red; return }
    $new = $new.Replace($f, $r)
}
if ($crlf -gt 0) { $new = $new -replace "`n", "`r`n" }

$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$bdir = Join-Path (Split-Path $root -Parent) "_backup_bill_budget_$stamp"
New-Item -ItemType Directory -Path $bdir | Out-Null
Copy-Item -LiteralPath $path -Destination (Join-Path $bdir 'page.tsx')

$enc = New-Object Text.UTF8Encoding($bom)
[IO.File]::WriteAllBytes($path, $enc.GetPreamble() + $enc.GetBytes($new))

$chk = [IO.File]::ReadAllText($path)
if ($chk.Contains('BUDGET-TRADING-FIX') -and $chk.Contains('pendingByKey, businessType]')) {
    Write-Host "DONE. Trading bills no longer show the false budget warning. Backup: $bdir" -ForegroundColor Green
    Write-Host "Next: run  npm run build  (or your normal deploy), then edit bill PB/202611/0004 to test." -ForegroundColor Yellow
} else {
    Copy-Item -LiteralPath (Join-Path $bdir 'page.tsx') -Destination $path -Force
    Write-Host "STOP: verification failed, original file restored." -ForegroundColor Red
}
