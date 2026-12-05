# apply_month_default.ps1
# Dashboard (Trading / Service) now opens on THIS MONTH instead of All Time, on computer and phone.
# Also fixes the period end date in Pakistan time (This Month was stopping one day before month end).
# Changes 2 existing files. Nothing else is touched. No SQL needed.
# Run from the frontend folder (the one with package.json).
#   Check only (changes nothing):  powershell -ExecutionPolicy Bypass -File .\apply_month_default.ps1 -CheckOnly
#   Apply:                         powershell -ExecutionPolicy Bypass -File .\apply_month_default.ps1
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
    @{ f='src/components/dashboard/TradingServiceDashboard.tsx'; a='ZnVuY3Rpb24gZ2V0UGVyaW9kRGF0ZXMoa2V5OiBQZXJpb2RLZXkpOiB7IHN0YXJ0OiBzdHJpbmcgfCBudWxsOyBlbmQ6IHN0cmluZyB8IG51bGwgfSB7CiAgY29uc3Qgbm93ICAgPSBuZXcgRGF0ZSgpCiAgY29uc3QgeSAgICAgPSBub3cuZ2V0RnVsbFllYXIoKQogIGNvbnN0IG0gICAgID0gbm93LmdldE1vbnRoKCkKICBjb25zdCBwYWQgICA9IChuOiBudW1iZXIpID0+IFN0cmluZyhuKS5wYWRTdGFydCgyLCAiMCIpCiAgY29uc3QgeW1kICAgPSAoZDogRGF0ZSkgICA9PiBkLnRvSVNPU3RyaW5nKCkuc3BsaXQoIlQiKVswXQo='; r='ZnVuY3Rpb24gZ2V0UGVyaW9kRGF0ZXMoa2V5OiBQZXJpb2RLZXkpOiB7IHN0YXJ0OiBzdHJpbmcgfCBudWxsOyBlbmQ6IHN0cmluZyB8IG51bGwgfSB7CiAgY29uc3Qgbm93ICAgPSBuZXcgRGF0ZSgpCiAgY29uc3QgeSAgICAgPSBub3cuZ2V0RnVsbFllYXIoKQogIGNvbnN0IG0gICAgID0gbm93LmdldE1vbnRoKCkKICBjb25zdCBwYWQgICA9IChuOiBudW1iZXIpID0+IFN0cmluZyhuKS5wYWRTdGFydCgyLCAiMCIpCiAgY29uc3QgeW1kICAgPSAoZDogRGF0ZSkgICA9PiBgJHtkLmdldEZ1bGxZZWFyKCl9LSR7cGFkKGQuZ2V0TW9udGgoKSArIDEpfS0ke3BhZChkLmdldERhdGUoKSl9YCAvLyBNT05USC1ERUZBVUxUOiBsb2NhbCBkYXRlLCBub3QgVVRDCg==' }
    @{ f='src/components/dashboard/TradingServiceDashboard.tsx'; a='ZnVuY3Rpb24gZ2V0UHJldmlvdXNQZXJpb2REYXRlcyhrZXk6IFBlcmlvZEtleSk6IHsgc3RhcnQ6IHN0cmluZyB8IG51bGw7IGVuZDogc3RyaW5nIHwgbnVsbCB9IHsKICBjb25zdCBub3cgICA9IG5ldyBEYXRlKCkKICBjb25zdCB5ICAgICA9IG5vdy5nZXRGdWxsWWVhcigpCiAgY29uc3QgbSAgICAgPSBub3cuZ2V0TW9udGgoKQogIGNvbnN0IHBhZCAgID0gKG46IG51bWJlcikgPT4gU3RyaW5nKG4pLnBhZFN0YXJ0KDIsICIwIikKICBjb25zdCB5bWQgICA9IChkOiBEYXRlKSAgID0+IGQudG9JU09TdHJpbmcoKS5zcGxpdCgiVCIpWzBdCg=='; r='ZnVuY3Rpb24gZ2V0UHJldmlvdXNQZXJpb2REYXRlcyhrZXk6IFBlcmlvZEtleSk6IHsgc3RhcnQ6IHN0cmluZyB8IG51bGw7IGVuZDogc3RyaW5nIHwgbnVsbCB9IHsKICBjb25zdCBub3cgICA9IG5ldyBEYXRlKCkKICBjb25zdCB5ICAgICA9IG5vdy5nZXRGdWxsWWVhcigpCiAgY29uc3QgbSAgICAgPSBub3cuZ2V0TW9udGgoKQogIGNvbnN0IHBhZCAgID0gKG46IG51bWJlcikgPT4gU3RyaW5nKG4pLnBhZFN0YXJ0KDIsICIwIikKICBjb25zdCB5bWQgICA9IChkOiBEYXRlKSAgID0+IGAke2QuZ2V0RnVsbFllYXIoKX0tJHtwYWQoZC5nZXRNb250aCgpICsgMSl9LSR7cGFkKGQuZ2V0RGF0ZSgpKX1gIC8vIE1PTlRILURFRkFVTFQ6IGxvY2FsIGRhdGUsIG5vdCBVVEMK' }
    @{ f='src/components/dashboard/TradingServiceDashboard.tsx'; a='ICBjb25zdCBbc2VsZWN0ZWRQZXJpb2QsICBzZXRTZWxlY3RlZFBlcmlvZF0gICAgID0gdXNlU3RhdGU8UGVyaW9kS2V5PigiYWxsIikK'; r='ICBjb25zdCBbc2VsZWN0ZWRQZXJpb2QsICBzZXRTZWxlY3RlZFBlcmlvZF0gICAgID0gdXNlU3RhdGU8UGVyaW9kS2V5PigidGhpc19tb250aCIpCg==' }
    @{ f='src/components/dashboard/MobileDashboard.tsx'; a='ICBjb25zdCBbbG9hZGluZywgc2V0TG9hZGluZ10gPSB1c2VTdGF0ZSh0cnVlKQo='; r='ICBjb25zdCBbbG9hZGluZywgc2V0TG9hZGluZ10gPSB1c2VTdGF0ZSh0cnVlKQogIGNvbnN0IFtwZXJpb2QsIHNldFBlcmlvZF0gPSB1c2VTdGF0ZTwidGhpc19tb250aCIgfCAiYWxsIj4oInRoaXNfbW9udGgiKSAvLyBNT05USC1ERUZBVUxUCg==' }
    @{ f='src/components/dashboard/MobileDashboard.tsx'; a='ICAvLyDilIDilIAgRGFzaGJvYXJkIG1ldHJpY3Mg4pSA4pSACiAgdXNlRWZmZWN0KCgpID0+IHsKICAgIGlmICghY29tcGFueUlkKSByZXR1cm4KICAgIGNvbnN0IGZldGNoRGF0YSA9IGFzeW5jICgpID0+IHsKICAgICAgc2V0TG9hZGluZyh0cnVlKQogICAgICB0cnkgewogICAgICAgIGNvbnN0IHsgZGF0YSwgZXJyb3IgfSA9IGF3YWl0IHN1cGFiYXNlLnJwYygiZ2V0X2Rhc2hib2FyZF9tZXRyaWNzIiwgewogICAgICAgICAgcF9jb21wYW55X2lkOiBjb21wYW55SWQsCiAgICAgICAgfSkKCiAgICAgICAgaWYgKCFlcnJvciAmJiBkYXRhKSB7CiAgICAgICAgICBzZXRSZXZlbnVlVG90YWwoZGF0YS5yZXZlbnVlVG90YWwgfHwgMCkKICAgICAgICAgIHNldEV4cGVuc2VUb3RhbChkYXRhLmV4cGVuc2VUb3RhbCB8fCAwKQogICAgICAgICAgc2V0Q2FzaEJhbGFuY2UoZGF0YS5jYXNoQmFsYW5jZSB8fCAwKQogICAgICAgICAgc2V0VG90YWxSZWNlaXZhYmxlcyhkYXRhLnRvdGFsUmVjZWl2YWJsZXMgfHwgMCkKICAgICAgICAgIHNldFRvdGFsUGF5YWJsZXMoZGF0YS50b3RhbFBheWFibGVzIHx8IDApCiAgICAgICAgICBzZXRNb250aGx5UHJvZml0KGRhdGEubW9udGhseVByb2ZpdCB8fCBbXSkKICAgICAgICB9CiAgICAgIH0gY2F0Y2ggKGVycikgewogICAgICAgIGNvbnNvbGUuZXJyb3IoIk1vYmlsZSBkYXNoYm9hcmQgZmV0Y2ggZXJyb3I6IiwgZXJyKQogICAgICB9IGZpbmFsbHkgewogICAgICAgIHNldExvYWRpbmcoZmFsc2UpCiAgICAgIH0KICAgIH0KICAgIGZldGNoRGF0YSgpCiAgfSwgW2NvbXBhbnlJZF0pCgo='; r='ICAvLyDilIDilIAgRGFzaGJvYXJkIG1ldHJpY3Mg4pSA4pSACiAgdXNlRWZmZWN0KCgpID0+IHsKICAgIGlmICghY29tcGFueUlkKSByZXR1cm4KICAgIGxldCBjYW5jZWxsZWQgPSBmYWxzZQogICAgY29uc3QgZmV0Y2hEYXRhID0gYXN5bmMgKCkgPT4gewogICAgICBzZXRMb2FkaW5nKHRydWUpCiAgICAgIHRyeSB7CiAgICAgICAgY29uc3Qgbm93ID0gbmV3IERhdGUoKQogICAgICAgIGNvbnN0IHBhZCA9IChuOiBudW1iZXIpID0+IFN0cmluZyhuKS5wYWRTdGFydCgyLCAiMCIpCiAgICAgICAgY29uc3QgeW0gPSBgJHtub3cuZ2V0RnVsbFllYXIoKX0tJHtwYWQobm93LmdldE1vbnRoKCkgKyAxKX1gCiAgICAgICAgY29uc3QgbGFzdERheSA9IG5ldyBEYXRlKG5vdy5nZXRGdWxsWWVhcigpLCBub3cuZ2V0TW9udGgoKSArIDEsIDApLmdldERhdGUoKQogICAgICAgIGNvbnN0IGFsbCA9IHN1cGFiYXNlLnJwYygiZ2V0X2Rhc2hib2FyZF9tZXRyaWNzIiwgeyBwX2NvbXBhbnlfaWQ6IGNvbXBhbnlJZCB9KQogICAgICAgIGNvbnN0IGNob3NlbiA9IHBlcmlvZCA9PT0gImFsbCIKICAgICAgICAgID8gYWxsCiAgICAgICAgICA6IHN1cGFiYXNlLnJwYygiZ2V0X2Rhc2hib2FyZF9tZXRyaWNzIiwgewogICAgICAgICAgICAgIHBfY29tcGFueV9pZDogY29tcGFueUlkLAogICAgICAgICAgICAgIHBfZGF0ZV9mcm9tOiBgJHt5bX0tMDFgLAogICAgICAgICAgICAgIHBfZGF0ZV90bzogYCR7eW19LSR7cGFkKGxhc3REYXkpfWAsCiAgICAgICAgICAgIH0pCiAgICAgICAgLy8gVGhlIHByb2ZpdCBncmFwaCBhbHdheXMgc2hvd3MgcmVjZW50IG1vbnRocywgc28gaXQgdXNlcyB0aGUgdW5maWx0ZXJlZCBmaWd1cmVzCiAgICAgICAgY29uc3QgW21haW4sIHRyZW5kXSA9IHBlcmlvZCA9PT0gImFsbCIKICAgICAgICAgID8gYXdhaXQgYWxsLnRoZW4oKHg6IGFueSkgPT4gW3gsIHhdKQogICAgICAgICAgOiBhd2FpdCBQcm9taXNlLmFsbChbY2hvc2VuLCBhbGxdKQogICAgICAgIGlmIChjYW5jZWxsZWQpIHJldHVybgoKICAgICAgICBpZiAoIW1haW4uZXJyb3IgJiYgbWFpbi5kYXRhKSB7CiAgICAgICAgICBzZXRSZXZlbnVlVG90YWwobWFpbi5kYXRhLnJldmVudWVUb3RhbCB8fCAwKQogICAgICAgICAgc2V0RXhwZW5zZVRvdGFsKG1haW4uZGF0YS5leHBlbnNlVG90YWwgfHwgMCkKICAgICAgICAgIHNldENhc2hCYWxhbmNlKG1haW4uZGF0YS5jYXNoQmFsYW5jZSB8fCAwKQogICAgICAgICAgc2V0VG90YWxSZWNlaXZhYmxlcyhtYWluLmRhdGEudG90YWxSZWNlaXZhYmxlcyB8fCAwKQogICAgICAgICAgc2V0VG90YWxQYXlhYmxlcyhtYWluLmRhdGEudG90YWxQYXlhYmxlcyB8fCAwKQogICAgICAgIH0KICAgICAgICBpZiAoIXRyZW5kLmVycm9yICYmIHRyZW5kLmRhdGEpIHNldE1vbnRobHlQcm9maXQodHJlbmQuZGF0YS5tb250aGx5UHJvZml0IHx8IFtdKQogICAgICB9IGNhdGNoIChlcnIpIHsKICAgICAgICBjb25zb2xlLmVycm9yKCJNb2JpbGUgZGFzaGJvYXJkIGZldGNoIGVycm9yOiIsIGVycikKICAgICAgfSBmaW5hbGx5IHsKICAgICAgICBpZiAoIWNhbmNlbGxlZCkgc2V0TG9hZGluZyhmYWxzZSkKICAgICAgfQogICAgfQogICAgZmV0Y2hEYXRhKCkKICAgIHJldHVybiAoKSA9PiB7IGNhbmNlbGxlZCA9IHRydWUgfQogIH0sIFtjb21wYW55SWQsIHBlcmlvZF0pCgo=' }
    @{ f='src/components/dashboard/MobileDashboard.tsx'; a='ICAgICAgICAgIHtidXNpbmVzc1R5cGUgPT09ICJ0cmFkaW5nIiA/ICJUcmFkaW5nIERhc2hib2FyZCIgOiAiU2VydmljZSBEYXNoYm9hcmQifQogICAgICAgIDwvZGl2PgogICAgICA8L2Rpdj4KCg=='; r='ICAgICAgICAgIHtidXNpbmVzc1R5cGUgPT09ICJ0cmFkaW5nIiA/ICJUcmFkaW5nIERhc2hib2FyZCIgOiAiU2VydmljZSBEYXNoYm9hcmQifQogICAgICAgIDwvZGl2PgogICAgICAgIDxzZWxlY3QKICAgICAgICAgIGFyaWEtbGFiZWw9IkRhc2hib2FyZCBwZXJpb2QiCiAgICAgICAgICB2YWx1ZT17cGVyaW9kfQogICAgICAgICAgb25DaGFuZ2U9eyhlKSA9PiBzZXRQZXJpb2QoZS50YXJnZXQudmFsdWUgYXMgInRoaXNfbW9udGgiIHwgImFsbCIpfQogICAgICAgICAgc3R5bGU9e3sKICAgICAgICAgICAgbWFyZ2luVG9wOiA4LCBtaW5IZWlnaHQ6IDQwLCBwYWRkaW5nOiAiNnB4IDEwcHgiLCBmb250U2l6ZTogMTYsIGZvbnRGYW1pbHk6ICJpbmhlcml0IiwKICAgICAgICAgICAgYmFja2dyb3VuZDogInZhcigtLWNhcmQpIiwgY29sb3I6ICJ2YXIoLS10ZXh0KSIsIGJvcmRlcjogIjFweCBzb2xpZCB2YXIoLS1ib3JkZXIpIiwgYm9yZGVyUmFkaXVzOiA4LAogICAgICAgICAgfX0KICAgICAgICA+CiAgICAgICAgICA8b3B0aW9uIHZhbHVlPSJ0aGlzX21vbnRoIj5UaGlzIE1vbnRoPC9vcHRpb24+CiAgICAgICAgICA8b3B0aW9uIHZhbHVlPSJhbGwiPkFsbCBUaW1lPC9vcHRpb24+CiAgICAgICAgPC9zZWxlY3Q+CiAgICAgIDwvZGl2PgoK' }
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

$bk = Join-Path (Split-Path $root -Parent) ("_backup_monthdefault_" + (Get-Date -Format 'yyyyMMdd_HHmmss'))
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
