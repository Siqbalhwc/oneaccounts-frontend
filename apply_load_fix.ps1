# apply_load_fix.ps1
# 1) Trading / Service dashboard no longer throws away figures that arrive late.
# 2) Users added from Admin > Users now get the company tag on their login.
# Changes 2 existing files. Nothing else is touched. No screen layout changes.
# Run from the frontend folder (the one with package.json).
#   Check only (changes nothing):  powershell -ExecutionPolicy Bypass -File .\apply_load_fix.ps1 -CheckOnly
#   Apply:                         powershell -ExecutionPolicy Bypass -File .\apply_load_fix.ps1
# All-or-nothing: if any expected text differs, nothing is written. Backup is saved one folder above the project.
param([switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json')) -or -not (Test-Path -LiteralPath (Join-Path $root 'src'))) {
    Write-Host "STOP: run this from the frontend folder (the one that contains package.json). Nothing changed." -ForegroundColor Red; return
}
function D([string]$s) { return [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($s)) }
$utf8 = New-Object Text.UTF8Encoding($false)

$edits = @(
    @{ f='src/components/dashboard/TradingServiceDashboard.tsx'; a='ICAgIGNvbnN0IHNhZmV0eVRpbWVyID0gc2V0VGltZW91dCgoKSA9PiB7CiAgICAgIGlmICghZmluaXNoZWQpIHsKICAgICAgICBmaW5pc2hlZCA9IHRydWUKICAgICAgICBzZXRMb2FkaW5nKGZhbHNlKQogICAgICAgIHNldFJlZnJlc2hpbmcoZmFsc2UpCiAgICAgIH0KICAgIH0sIDgwMDApCg=='; r='ICAgIC8vIExPQUQtRklYOiBhZnRlciAxNXMgc3RvcCB0aGUgbG9hZGluZyBhbmltYXRpb24sIGJ1dCBzdGlsbCBhY2NlcHQgdGhlIGZpZ3VyZXMgaWYgdGhleSBhcnJpdmUgbGF0ZXIKICAgIGNvbnN0IHNhZmV0eVRpbWVyID0gc2V0VGltZW91dCgoKSA9PiB7CiAgICAgIGlmICghZmluaXNoZWQpIHsKICAgICAgICBzZXRMb2FkaW5nKGZhbHNlKQogICAgICAgIHNldFJlZnJlc2hpbmcoZmFsc2UpCiAgICAgIH0KICAgIH0sIDE1MDAwKQo=' }
    @{ f='src/app/api/admin/users/route.ts'; a='Ly8g4pSA4pSAIEdFVCAobGlzdCB1c2VycyB3aG8gaGF2ZSBhIHJvbGUgaW4gdGhpcyBjb21wYW55KSDilIDilIAK'; r='Ly8gTE9BRC1GSVg6IG1hbnkgc2NyZWVucyByZWFkIHRoZSBjb21wYW55IGZyb20gdGhlIGxvZ2luIGl0c2VsZiwgc28gYW4gYWRkZWQgdXNlciBtdXN0IGNhcnJ5IGl0CmFzeW5jIGZ1bmN0aW9uIHRhZ0xvZ2luV2l0aENvbXBhbnkodXNlcklkOiBzdHJpbmcsIGNvbXBhbnlJZDogc3RyaW5nKSB7CiAgY29uc3QgeyBlcnJvciB9ID0gYXdhaXQgc3VwYWJhc2VBZG1pbi5hdXRoLmFkbWluLnVwZGF0ZVVzZXJCeUlkKHVzZXJJZCwgeyBhcHBfbWV0YWRhdGE6IHsgY29tcGFueV9pZDogY29tcGFueUlkIH0gfSkKICBpZiAoZXJyb3IpIGNvbnNvbGUuZXJyb3IoJ0NvdWxkIG5vdCB0YWcgbG9naW4gd2l0aCBjb21wYW55OicsIGVycm9yLm1lc3NhZ2UpCn0KCi8vIOKUgOKUgCBHRVQgKGxpc3QgdXNlcnMgd2hvIGhhdmUgYSByb2xlIGluIHRoaXMgY29tcGFueSkg4pSA4pSACg==' }
    @{ f='src/app/api/admin/users/route.ts'; a='ICAgIGF3YWl0IHN1cGFiYXNlQWRtaW4KICAgICAgLmZyb20oJ3VzZXJfcm9sZXMnKQogICAgICAudXBzZXJ0KHsKICAgICAgICB1c2VyX2lkOiBpbnZpdGVEYXRhLnVzZXIuaWQsCiAgICAgICAgY29tcGFueV9pZDogY29tcGFueUlkLAogICAgICAgIHJvbGUsCiAgICAgICAgaXNfYWN0aXZlOiB0cnVlLAogICAgICB9KQoK'; r='ICAgIGNvbnN0IHsgZXJyb3I6IHJvbGVFcnJvciB9ID0gYXdhaXQgc3VwYWJhc2VBZG1pbgogICAgICAuZnJvbSgndXNlcl9yb2xlcycpCiAgICAgIC51cHNlcnQoewogICAgICAgIHVzZXJfaWQ6IGludml0ZURhdGEudXNlci5pZCwKICAgICAgICBjb21wYW55X2lkOiBjb21wYW55SWQsCiAgICAgICAgcm9sZSwKICAgICAgICBpc19hY3RpdmU6IHRydWUsCiAgICAgIH0pCiAgICBpZiAoIXJvbGVFcnJvcikgYXdhaXQgdGFnTG9naW5XaXRoQ29tcGFueShpbnZpdGVEYXRhLnVzZXIuaWQsIGNvbXBhbnlJZCBhcyBzdHJpbmcpCgo=' }
    @{ f='src/app/api/admin/users/route.ts'; a='ICAgIGlmIChleGlzdGluZ1JvbGUpIHsKICAgICAgYXdhaXQgc3VwYWJhc2VBZG1pbgogICAgICAgIC5mcm9tKCd1c2VyX3JvbGVzJykKICAgICAgICAudXBkYXRlKHsgcm9sZSwgaXNfYWN0aXZlOiB0cnVlIH0pCiAgICAgICAgLmVxKCdpZCcsIGV4aXN0aW5nUm9sZS5pZCkKICAgIH0gZWxzZSB7CiAgICAgIGF3YWl0IHN1cGFiYXNlQWRtaW4KICAgICAgICAuZnJvbSgndXNlcl9yb2xlcycpCiAgICAgICAgLmluc2VydCh7CiAgICAgICAgICB1c2VyX2lkOiB1c2VySWQsCiAgICAgICAgICBjb21wYW55X2lkOiBjb21wYW55SWQsCiAgICAgICAgICByb2xlLAogICAgICAgICAgaXNfYWN0aXZlOiB0cnVlLAogICAgICAgIH0pCiAgICB9Cg=='; r='ICAgIGlmIChleGlzdGluZ1JvbGUpIHsKICAgICAgY29uc3QgeyBlcnJvcjogcm9sZUVycm9yIH0gPSBhd2FpdCBzdXBhYmFzZUFkbWluCiAgICAgICAgLmZyb20oJ3VzZXJfcm9sZXMnKQogICAgICAgIC51cGRhdGUoeyByb2xlLCBpc19hY3RpdmU6IHRydWUgfSkKICAgICAgICAuZXEoJ2lkJywgZXhpc3RpbmdSb2xlLmlkKQogICAgICBpZiAoIXJvbGVFcnJvcikgYXdhaXQgdGFnTG9naW5XaXRoQ29tcGFueSh1c2VySWQgYXMgc3RyaW5nLCBjb21wYW55SWQgYXMgc3RyaW5nKQogICAgfSBlbHNlIHsKICAgICAgY29uc3QgeyBlcnJvcjogcm9sZUVycm9yIH0gPSBhd2FpdCBzdXBhYmFzZUFkbWluCiAgICAgICAgLmZyb20oJ3VzZXJfcm9sZXMnKQogICAgICAgIC5pbnNlcnQoewogICAgICAgICAgdXNlcl9pZDogdXNlcklkLAogICAgICAgICAgY29tcGFueV9pZDogY29tcGFueUlkLAogICAgICAgICAgcm9sZSwKICAgICAgICAgIGlzX2FjdGl2ZTogdHJ1ZSwKICAgICAgICB9KQogICAgICBpZiAoIXJvbGVFcnJvcikgYXdhaXQgdGFnTG9naW5XaXRoQ29tcGFueSh1c2VySWQgYXMgc3RyaW5nLCBjb21wYW55SWQgYXMgc3RyaW5nKQogICAgfQo=' }
)
$state = [ordered]@{}
$no = 0
foreach ($e in $edits) {
    $no++
    if (-not $state.Contains($e.f)) {
        $path = Join-Path $root $e.f
        if (-not (Test-Path -LiteralPath $path)) { Write-Host "STOP: file not found: $($e.f). Nothing changed." -ForegroundColor Red; return }
        $bytes = [IO.File]::ReadAllBytes($path)
        $bom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
        $skip = 0; if ($bom) { $skip = 3 }
        $raw = $utf8.GetString($bytes, $skip, $bytes.Length - $skip)
        $state[$e.f] = @{ path = $path; bom = $bom; crlf = $raw.Contains("`r`n"); text = $raw.Replace("`r`n", "`n"); bytes = $bytes }
    }
    $a = D $e.a; $r = D $e.r
    $t = $state[$e.f].text
    $first = $t.IndexOf($a, [StringComparison]::Ordinal)
    if ($first -lt 0 -or $t.IndexOf($a, $first + 1, [StringComparison]::Ordinal) -ge 0) {
        Write-Host "STOP: change $no does not match in $($e.f). Your file differs from the version this fix was built on. Nothing changed." -ForegroundColor Red
        Write-Host $a.Substring(0, [Math]::Min(120, $a.Length)); return
    }
    $state[$e.f].text = $t.Substring(0, $first) + $r + $t.Substring($first + $a.Length)
}

if ($CheckOnly) {
    Write-Host "CHECK PASSED: $($edits.Count) changes in $($state.Count) files match. NOTHING WAS CHANGED." -ForegroundColor Green
    return
}

$bk = Join-Path (Split-Path $root -Parent) ("_backup_loadfix_" + (Get-Date -Format 'yyyyMMdd_HHmmss'))
foreach ($f in $state.Keys) {
    $dest = Join-Path $bk $f
    New-Item -ItemType Directory -Force -Path (Split-Path $dest -Parent) | Out-Null
    [IO.File]::WriteAllBytes($dest, $state[$f].bytes)
}
Write-Host "Backup saved to: $bk" -ForegroundColor Cyan

foreach ($f in $state.Keys) {
    $s = $state[$f]; $out = $s.text
    if ($s.crlf) { $out = $out.Replace("`n", "`r`n") }
    [IO.File]::WriteAllText($s.path, $out, (New-Object Text.UTF8Encoding($s.bom)))
    Write-Host "  updated: $f" -ForegroundColor Green
}
Write-Host ""
Write-Host "DONE. Now run:  npm run build   then deploy as usual." -ForegroundColor Green
