# apply_ntn_fix.ps1 (v2, 2026-12-11) - company NTN / STRN printed on the invoice PDF.
# Your SQL check showed NTN / STRN ARE saved and both features are ON, so the data is fine.
# The invoice screens got NTN / STRN only through /api/company-settings, which can fail as a whole
# (it also asks for a business_type column), so the PDF received an empty NTN.
# Now the invoice screens read NTN / STRN directly from company settings (the same way Settings > Company reads them);
# the old API is kept only as a fallback.
#
# Changes 1 existing file, adds NO new files:  src/lib/useInvoiceOptions.ts
# Safe by design: ALL-OR-NOTHING; backs up the file OUTSIDE the project first; keeps line endings / BOM.
# To undo: copy the file back from the _backup_ntnfix_* folder (one folder up from the frontend folder).

$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json')) -or -not (Test-Path -LiteralPath (Join-Path $root 'src'))) {
    Write-Host "STOP: run this from the frontend folder (the one that contains package.json). Nothing changed." -ForegroundColor Red
    return
}

function D([string]$b64) { return [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b64)) }

# each edit: file, expected-count, text-to-find (base64), replacement (base64)
$edits = @(
    @{ f='src/lib/useInvoiceOptions.ts'; n=1; a='aW1wb3J0IHsgdXNlUGxhbiB9IGZyb20gIkAvY29udGV4dHMvUGxhbkNvbnRleHQiCgo='; r='aW1wb3J0IHsgdXNlUGxhbiB9IGZyb20gIkAvY29udGV4dHMvUGxhbkNvbnRleHQiCmltcG9ydCB7IHVzZUNvbXBhbnkgfSBmcm9tICJAL2NvbnRleHRzL0NvbXBhbnlDb250ZXh0IgppbXBvcnQgeyBjcmVhdGVCcm93c2VyQ2xpZW50IH0gZnJvbSAiQHN1cGFiYXNlL3NzciIKCg==' }
    @{ f='src/lib/useInvoiceOptions.ts'; n=1; a='ICBjb25zdCBbY29tcGFueVN0cm4sIHNldENvbXBhbnlTdHJuXSA9IHVzZVN0YXRlKCIiKQoK'; r='ICBjb25zdCBbY29tcGFueVN0cm4sIHNldENvbXBhbnlTdHJuXSA9IHVzZVN0YXRlKCIiKQogIGNvbnN0IHsgY29tcGFueUlkIH0gPSB1c2VDb21wYW55KCkKCg==' }
    @{ f='src/lib/useInvoiceOptions.ts'; n=1; a='ICAgIGxldCBhbGl2ZSA9IHRydWUKICAgIGZldGNoKCIvYXBpL2NvbXBhbnktc2V0dGluZ3MiKQogICAgICAudGhlbihyID0+IChyLm9rID8gci5qc29uKCkgOiBudWxsKSkKICAgICAgLnRoZW4oZCA9PiB7CiAgICAgICAgaWYgKCFhbGl2ZSB8fCAhZCkgcmV0dXJuCiAgICAgICAgc2V0Q29tcGFueU50bihkLm50biB8fCAiIikKICAgICAgICBzZXRDb21wYW55U3RybihkLnN0cm4gfHwgIiIpCiAgICAgIH0pCiAgICAgIC5jYXRjaCgoKSA9PiB7fSkKICAgIHJldHVybiAoKSA9PiB7IGFsaXZlID0gZmFsc2UgfQogIH0sIFtzaG93TnRuU3Rybl0pCgo='; r='ICAgIGxldCBhbGl2ZSA9IHRydWUKICAgIGNvbnN0IGxvYWQgPSBhc3luYyAoKSA9PiB7CiAgICAgIC8vIE5UTi1GSVg6IHJlYWQgTlROIC8gU1RSTiBzdHJhaWdodCBmcm9tIGNvbXBhbnlfc2V0dGluZ3MgKHNhbWUgcmVhZCBhcyBTZXR0aW5ncyA+IENvbXBhbnkpOwogICAgICAvLyAvYXBpL2NvbXBhbnktc2V0dGluZ3MgaXMgb25seSBhIGZhbGxiYWNrIChpdCBmYWlsZWQgZm9yIHNvbWUgY29tcGFuaWVzLCBzbyB0aGUgUERGIHByaW50ZWQgbm8gTlROKQogICAgICBpZiAoY29tcGFueUlkKSB7CiAgICAgICAgdHJ5IHsKICAgICAgICAgIGNvbnN0IHNiID0gY3JlYXRlQnJvd3NlckNsaWVudChwcm9jZXNzLmVudi5ORVhUX1BVQkxJQ19TVVBBQkFTRV9VUkwhLCBwcm9jZXNzLmVudi5ORVhUX1BVQkxJQ19TVVBBQkFTRV9BTk9OX0tFWSEpCiAgICAgICAgICBjb25zdCB7IGRhdGEgfSA9IGF3YWl0IHNiLmZyb20oImNvbXBhbnlfc2V0dGluZ3MiKS5zZWxlY3QoIm50biwgc3RybiIpLmVxKCJjb21wYW55X2lkIiwgY29tcGFueUlkKS5tYXliZVNpbmdsZSgpCiAgICAgICAgICBjb25zdCBudG4gPSBTdHJpbmcoKGRhdGEgYXMgYW55KT8ubnRuIHx8ICIiKS50cmltKCkKICAgICAgICAgIGNvbnN0IHN0cm4gPSBTdHJpbmcoKGRhdGEgYXMgYW55KT8uc3RybiB8fCAiIikudHJpbSgpCiAgICAgICAgICBpZiAobnRuIHx8IHN0cm4pIHsKICAgICAgICAgICAgaWYgKGFsaXZlKSB7IHNldENvbXBhbnlOdG4obnRuKTsgc2V0Q29tcGFueVN0cm4oc3RybikgfQogICAgICAgICAgICByZXR1cm4KICAgICAgICAgIH0KICAgICAgICB9IGNhdGNoIHt9CiAgICAgIH0KICAgICAgdHJ5IHsKICAgICAgICBjb25zdCByID0gYXdhaXQgZmV0Y2goIi9hcGkvY29tcGFueS1zZXR0aW5ncyIpCiAgICAgICAgY29uc3QgZCA9IHIub2sgPyBhd2FpdCByLmpzb24oKSA6IG51bGwKICAgICAgICBpZiAoYWxpdmUgJiYgZCkgeyBzZXRDb21wYW55TnRuKGQubnRuIHx8ICIiKTsgc2V0Q29tcGFueVN0cm4oZC5zdHJuIHx8ICIiKSB9CiAgICAgIH0gY2F0Y2gge30KICAgIH0KICAgIGxvYWQoKQogICAgcmV0dXJuICgpID0+IHsgYWxpdmUgPSBmYWxzZSB9CiAgfSwgW3Nob3dOdG5TdHJuLCBjb21wYW55SWRdKQoK' }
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
    if ($text.Contains('NTN-FIX')) { Write-Host "STOP: $f already contains NTN-FIX - this fix was already applied. Nothing changed." -ForegroundColor Red; return }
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
$bk = Join-Path (Split-Path $root -Parent) "_backup_ntnfix_$stamp"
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
