# apply_balance_box.ps1 (2026-12-12) - shows the new switch "Hide account balance box" in the Super Admin screen.
# The switch itself and the Advance Return fix live in the database: run balance_box_stage1.sql FIRST (Supabase SQL Editor).
#
# Changes 1 existing file (src/app/admin/page.tsx), adds NO new files.
# Safe by design: ALL-OR-NOTHING; backs up the file OUTSIDE the project first; keeps line endings / BOM.
# To undo: copy the file back from the _backup_balancebox_* folder (one folder up from the frontend folder).

$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json')) -or -not (Test-Path -LiteralPath (Join-Path $root 'src'))) {
    Write-Host "STOP: run this from the frontend folder (the one that contains package.json). Nothing changed." -ForegroundColor Red
    return
}

function D([string]$b64) { return [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b64)) }

# each edit: file, expected-count, text-to-find (base64), replacement (base64)
$edits = @(
    @{ f='src/app/admin/page.tsx'; n=1; a='Im1hbnVhbF9pbnZvaWNlX25vIiwic2FsZXNfb3JkZXJzIg=='; r='Im1hbnVhbF9pbnZvaWNlX25vIiwic2FsZXNfb3JkZXJzIiwiaGlkZV9iYWxhbmNlX2JveCI=' }
    @{ f='src/app/admin/page.tsx'; n=1; a='ICBtYW51YWxfaW52b2ljZV9ubzogIkFsbG93IG1hbnVhbCBpbnZvaWNlIC8gYmlsbCBudW1iZXIiLAo='; r='ICBtYW51YWxfaW52b2ljZV9ubzogIkFsbG93IG1hbnVhbCBpbnZvaWNlIC8gYmlsbCBudW1iZXIiLAogIGhpZGVfYmFsYW5jZV9ib3g6ICJIaWRlIGFjY291bnQgYmFsYW5jZSBib3ggKE9wZW5pbmcgQmFsYW5jZSAvIFRvdGFsIFJlY2VpdmFibGUpIG9uIGludm9pY2UsIGJpbGwsIHJlY2VpcHQgYW5kIHBheW1lbnQiLAo=' }
)

$files = $edits | ForEach-Object { $_.f } | Select-Object -Unique
$state = @{}

# ---- Step 1: read + apply everything IN MEMORY, check every edit ----
foreach ($f in $files) {
    $path = Join-Path $root ($f -replace '/', '\')
    if (-not (Test-Path -LiteralPath $path)) { Write-Host "STOP: file not found: $f. Nothing changed." -ForegroundColor Red; return }
    $bytes = [IO.File]::ReadAllBytes($path)
    $bom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
    $raw = (New-Object Text.UTF8Encoding($false)).GetString($bytes, $(if ($bom) { 3 } else { 0 }), $bytes.Length - $(if ($bom) { 3 } else { 0 }))
    $crlf = ([regex]::Matches($raw, "`r`n")).Count
    $lf = ([regex]::Matches($raw, "(?<!`r)`n")).Count
    if ($crlf -gt 0 -and $lf -gt 0) { Write-Host "STOP: $f has mixed line endings. Nothing changed." -ForegroundColor Red; return }
    $text = $raw -replace "`r`n", "`n"
    if ($text.Contains('hide_balance_box')) { Write-Host "STOP: $f already contains hide_balance_box - this fix was already applied. Nothing changed." -ForegroundColor Red; return }
    $state[$f] = @{ path = $path; bom = $bom; crlf = ($crlf -gt 0); text = $text; bytes = $bytes }
}
foreach ($e in $edits) {
    $a = D $e.a; $r = D $e.r
    $t = $state[$e.f].text
    $cnt = ([regex]::Matches($t, [regex]::Escape($a))).Count
    if ($cnt -ne $e.n) {
        Write-Host "STOP: in $($e.f) expected $($e.n) match(es) but found $cnt for:" -ForegroundColor Red
        Write-Host $a.Substring(0, [Math]::Min(80, $a.Length))
        Write-Host "The file on this PC differs from the one the fix was built against. Nothing was changed." -ForegroundColor Red
        return
    }
    $state[$e.f].text = $t.Replace($a, $r)
}

# ---- Step 2: backup OUTSIDE the project ----
$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$bk = Join-Path (Split-Path $root -Parent) "_backup_balancebox_$stamp"
foreach ($f in $files) {
    $dest = Join-Path $bk ($f -replace '/', '\')
    New-Item -ItemType Directory -Force -Path (Split-Path $dest -Parent) | Out-Null
    [IO.File]::WriteAllBytes($dest, $state[$f].bytes)
}
Write-Host "Backup saved to: $bk" -ForegroundColor Cyan

# ---- Step 3: write, keeping BOM + line endings, then re-read to verify ----
foreach ($f in $files) {
    $s = $state[$f]
    $out = $s.text
    if ($s.crlf) { $out = $out -replace "`n", "`r`n" }
    $enc = New-Object Text.UTF8Encoding($s.bom)
    [IO.File]::WriteAllText($s.path, $out, $enc)
    $check = [IO.File]::ReadAllText($s.path, (New-Object Text.UTF8Encoding($false)))
    if ($check.Length -lt 10) { Write-Host "ERROR: verification failed for $f - restore from $bk" -ForegroundColor Red; return }
    Write-Host "  updated: $f" -ForegroundColor Green
}
Write-Host ""
Write-Host "DONE. $($files.Count) files updated. Now run:  npm run build   (or your normal deploy) and test as per the checklist." -ForegroundColor Green
