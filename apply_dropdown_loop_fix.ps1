# apply_dropdown_loop_fix.ps1
# Stops the product drop-down on New Invoice / New Bill from re-downloading the product list again and again while it is open.
# Changes ONE file: src/components/entity-picker/EntityPicker.tsx (3 small edits). No SQL, no design change.
# Run from the frontend folder (the one with package.json). Stops without changing anything if the file is not as expected.
$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
$rel = 'src\components\entity-picker\EntityPicker.tsx'
$path = Join-Path $root $rel
if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json')) -or -not (Test-Path -LiteralPath $path)) {
    Write-Host "STOP: run this from the frontend folder (the one that contains package.json). Nothing changed." -ForegroundColor Red; return
}
$bytes = [IO.File]::ReadAllBytes($path)
$bom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
$skip = $(if ($bom) { 3 } else { 0 })
$raw = (New-Object Text.UTF8Encoding($false)).GetString($bytes, $skip, $bytes.Length - $skip)
$crlf = $raw.Contains("`r`n")
$text = $raw -replace "`r`n", "`n"
if ($text.Contains('LOOP-FIX')) { Write-Host "STOP: already applied. Nothing changed." -ForegroundColor Red; return }
$pairs = @()
$f = @'
  // Reset cache when allowedIds changes so that the picker refetches

'@
$r = @'
  // LOOP-FIX: the screen passes a new function on every redraw. It is kept here, outside the loader's triggers,
  // otherwise loading -> screen redraws -> loading again, without end, while the list is open.
  const onRecordsRefreshedRef = useRef(onRecordsRefreshed)
  useEffect(() => { onRecordsRefreshedRef.current = onRecordsRefreshed })

  // Reset cache when allowedIds changes so that the picker refetches

'@
$pairs += ,@('keep callback', $f, $r)
$f = @'
if (onRecordsRefreshed) onRecordsRefreshed(records)
'@
$r = @'
if (onRecordsRefreshedRef.current) onRecordsRefreshedRef.current(records)
'@
$pairs += ,@('use kept callback', $f, $r)
$f = @'
allowedIds, clearCacheOnOpen, onRecordsRefreshed])
'@
$r = @'
allowedIds, clearCacheOnOpen])
'@
$pairs += ,@('triggers', $f, $r)

foreach ($x in $pairs) {
    $find = ($x[1] -replace "`r`n", "`n"); $repl = ($x[2] -replace "`r`n", "`n")
    $count = ([regex]::Matches($text, [regex]::Escape($find))).Count
    if ($count -ne 1) { Write-Host "STOP: edit '$($x[0])' found $count time(s), need exactly 1. Nothing changed." -ForegroundColor Red; return }
    $text = $text.Replace($find, $repl)
}
$bdir = Join-Path (Split-Path $root -Parent) ("_backup_dropdown_loop_" + (Get-Date -Format 'yyyyMMdd_HHmmss'))
New-Item -ItemType Directory -Path $bdir | Out-Null
Copy-Item -LiteralPath $path -Destination (Join-Path $bdir 'EntityPicker.tsx')
if ($crlf) { $text = $text -replace "`n", "`r`n" }
$enc = New-Object Text.UTF8Encoding($bom)
[IO.File]::WriteAllBytes($path, [byte[]]($enc.GetPreamble() + $enc.GetBytes($text)))
Write-Host "DONE. Drop-down loop fixed. Backup: $bdir" -ForegroundColor Green
Write-Host "Next: run  npm run build" -ForegroundColor Yellow
