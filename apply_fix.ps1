# Phase 1 REPAIR - adds the missing imports (usePersistedState / BackButton) and finishes the Asset Ledger page.
# Safe to run more than once: it only adds what is missing.
$ErrorActionPreference = "Stop"
$base = Get-Location

function Count-Of($text, $needle) {
  return ($text.Split([string[]]@($needle), [System.StringSplitOptions]::None).Count - 1)
}
function Read-File($path) {
  $bytes = [System.IO.File]::ReadAllBytes($path)
  $bom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
  return @{ Text = [System.IO.File]::ReadAllText($path); Bom = $bom }
}
function Write-File($path, $text, $bom) {
  $enc = New-Object System.Text.UTF8Encoding($bom)
  [System.IO.File]::WriteAllText($path, $text, $enc)
}

$files = @(
  'src\app\dashboard\reports\ap-aging\page.tsx',
  'src\app\dashboard\reports\ar-aging\page.tsx',
  'src\app\dashboard\reports\asset-ledger\page.tsx',
  'src\app\dashboard\reports\balance-sheet\page.tsx',
  'src\app\dashboard\reports\budget-summary\page.tsx',
  'src\app\dashboard\reports\budget-vs-actual\page.tsx',
  'src\app\dashboard\reports\budgets\page.tsx',
  'src\app\dashboard\reports\general-ledger\page.tsx',
  'src\app\dashboard\reports\ledger\page.tsx',
  'src\app\dashboard\reports\overspent\page.tsx',
  'src\app\dashboard\reports\pl-analysis\page.tsx',
  'src\app\dashboard\reports\product-ledger\page.tsx',
  'src\app\dashboard\reports\profit-loss\page.tsx',
  'src\app\dashboard\reports\project-pl\page.tsx',
  'src\app\dashboard\reports\remaining-funds\page.tsx',
  'src\app\dashboard\reports\trial-balance\page.tsx',
  'src\app\dashboard\reports\vendor-ledger\page.tsx',
  'src\app\dashboard\customers\page.tsx',
  'src\app\dashboard\suppliers\page.tsx',
  'src\app\dashboard\products\page.tsx'
)

$ok = 0
$skipped = @()

# Part B: Asset Ledger body changes (only if not done yet)
$assetRel = 'src\app\dashboard\reports\asset-ledger\page.tsx'
try {
  $ap = Join-Path $base $assetRel
  $f = Read-File $ap
  $t = $f.Text
  if ($t -notmatch 'usePersistedState') {
    $lucideOld = 'import { Search, Download, ArrowLeft } from "lucide-react"'
    $lucideNew = 'import { Search, Download } from "lucide-react"'
    $rx1 = 'const \[selectedAssetId, setSelectedAssetId\] = useState<number \| null>\(\s*initialAssetId \? Number\(initialAssetId\) : null\s*\)'
    $rx1new = 'const [selectedAssetId, setSelectedAssetId] = usePersistedState<number | null>("assetId", initialAssetId ? Number(initialAssetId) : null)'
    $rx2 = '<button className="oa-btn" onClick=\{\(\) => router\.push\("/dashboard/reports"\)\}><ArrowLeft size=\{16\} /> Back to Reports</button>'
    $rx2new = '<BackButton fallbackHref="/dashboard/reports" className="oa-btn" label="Back" />'
    if ((Count-Of $t $lucideOld) -ne 1) { throw "lucide import line not found exactly once" }
    if ([regex]::Matches($t, $rx1).Count -ne 1) { throw "asset selection line not found exactly once" }
    if ([regex]::Matches($t, $rx2).Count -ne 1) { throw "back button not found exactly once" }
    $t = $t.Replace($lucideOld, $lucideNew)
    $t = [regex]::Replace($t, $rx1, $rx1new)
    $t = [regex]::Replace($t, $rx2, $rx2new)
    Write-File $ap $t $f.Bom
    Write-Host "Patched body : $assetRel"
  }
} catch {
  Write-Host "SKIPPED body : $assetRel  ->  $($_.Exception.Message)" -ForegroundColor Yellow
  $skipped += $assetRel
}

# Part A: add missing imports in every page
foreach ($rel in $files) {
  $path = Join-Path $base $rel
  try {
    if (-not (Test-Path -LiteralPath $path)) { throw "file not found" }
    $f = Read-File $path
    $t = $f.Text
    $need = @()
    if (($t -match 'usePersistedState[<(]') -and ($t -notmatch 'import \{ usePersistedState \}')) { $need += 'import { usePersistedState } from "@/hooks/useReportFilters"' }
    if (($t -match '<BackButton') -and ($t -notmatch 'import BackButton')) { $need += 'import BackButton from "@/components/BackButton"' }
    if ($need.Count -eq 0) { Write-Host "OK (nothing to add): $rel"; continue }
    $m = [regex]::Matches($t, '(?m)^import [^\r\n]*from "react"[^\r\n]*')
    if ($m.Count -ne 1) { throw "react import line found $($m.Count) times (need 1)" }
    $line = $m[0].Value
    $t = $t.Replace($line, $line + "`n" + ($need -join "`n"))
    Write-File $path $t $f.Bom
    Write-Host "Imports added: $rel"
    $ok++
  } catch {
    Write-Host "SKIPPED      : $rel  ->  $($_.Exception.Message)" -ForegroundColor Yellow
    $skipped += $rel
  }
}
Write-Host ""
Write-Host "Done. Imports added in $ok files. Skipped: $($skipped.Count)"

# Self-check: every page that uses the helpers must now import them
$problems = @()
foreach ($rel in $files) {
  $path = Join-Path $base $rel
  $t = [System.IO.File]::ReadAllText($path)
  if (($t -match 'usePersistedState[<(]') -and ($t -notmatch 'import \{ usePersistedState \}')) { $problems += "$rel : missing usePersistedState import" }
  if (($t -match '<BackButton') -and ($t -notmatch 'import BackButton')) { $problems += "$rel : missing BackButton import" }
}
if ($problems.Count -eq 0) {
  Write-Host "SELF-CHECK OK: all 20 pages have their imports." -ForegroundColor Green
} else {
  Write-Host "SELF-CHECK FAILED:" -ForegroundColor Red
  $problems | ForEach-Object { Write-Host "  $_" -ForegroundColor Red }
}