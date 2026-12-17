# apply_old_id_pickers.ps1 - show the Old Customer ID in the customer search boxes of Sales Order, Invoice (and Cash Sale) and Receipt screens.
# Needs NO database change (the old_customer_id column already exists). Run from the frontend folder (the one with package.json).
#   Check only (changes nothing):  powershell -ExecutionPolicy Bypass -File .\apply_old_id_pickers.ps1 -CheckOnly
#   Apply:                         powershell -ExecutionPolicy Bypass -File .\apply_old_id_pickers.ps1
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
    @{ f='src/lib/entities/customer.meta.ts'; a='c2VhcmNoRmllbGRzOiBbJ2NvZGUnLCAnbmFtZScsICdwaG9uZScsICdlbWFpbCddLA=='; r='c2VhcmNoRmllbGRzOiBbJ2NvZGUnLCAnb2xkX2N1c3RvbWVyX2lkJywgJ25hbWUnLCAncGhvbmUnLCAnZW1haWwnXSw=' }
    @{ f='src/components/entity-picker/EntityPicker.tsx'; a='ICAgICAgICAgICAge3ZhbHVlLmNvZGUgPyBgJHt2YWx1ZS5jb2RlfSDigJQgYCA6ICIifQogICAgICAgICAgICB7dmFsdWUubmFtZX0K'; r='ICAgICAgICAgICAge3ZhbHVlLmNvZGUgPyBgJHt2YWx1ZS5jb2RlfSDigJQgYCA6ICIifQogICAgICAgICAgICB7dmFsdWUubmFtZX0KICAgICAgICAgICAge3ZhbHVlLm9sZF9jdXN0b21lcl9pZCA/IDxzcGFuIHN0eWxlPXt7IGNvbG9yOiAidmFyKC0tdGV4dC1tdXRlZCkiLCBmb250V2VpZ2h0OiA0MDAsIGZvbnRTaXplOiBjb21wYWN0ID8gMTAgOiAxMSB9fT4oT2xkIElEOiB7dmFsdWUub2xkX2N1c3RvbWVyX2lkfSk8L3NwYW4+IDogbnVsbH0K' }
    @{ f='src/components/entity-picker/EntityPicker.tsx'; a='ICAgICAgICAgICAgICAgICAgICAgIHtyLmNvZGUgPyBgJHtyLmNvZGV9IOKAlCBgIDogIiJ9CiAgICAgICAgICAgICAgICAgICAgICB7ci5uYW1lfQogICAgICAgICAgICAgICAgICAgIDwvc3Bhbj4K'; r='ICAgICAgICAgICAgICAgICAgICAgIHtyLmNvZGUgPyBgJHtyLmNvZGV9IOKAlCBgIDogIiJ9CiAgICAgICAgICAgICAgICAgICAgICB7ci5uYW1lfQogICAgICAgICAgICAgICAgICAgIDwvc3Bhbj4KICAgICAgICAgICAgICAgICAgICB7ci5vbGRfY3VzdG9tZXJfaWQgJiYgKAogICAgICAgICAgICAgICAgICAgICAgPHNwYW4gc3R5bGU9e3sgZm9udFNpemU6IDExLCBjb2xvcjogInZhcigtLXRleHQtbXV0ZWQpIiwgbWFyZ2luTGVmdDogOCB9fT5PbGQgSUQ6IHtyLm9sZF9jdXN0b21lcl9pZH08L3NwYW4+CiAgICAgICAgICAgICAgICAgICAgKX0K' }
    @{ f='src/app/dashboard/sales-orders/new/page.tsx'; a='c3VwYWJhc2UuZnJvbSgiY3VzdG9tZXJzIikuc2VsZWN0KCJpZCwgY29kZSwgbmFtZSwgcGhvbmUsIGN1cnJlbmN5X2NvZGUsIGFyY2hpdmVkX2F0Iik='; r='c3VwYWJhc2UuZnJvbSgiY3VzdG9tZXJzIikuc2VsZWN0KCJpZCwgY29kZSwgb2xkX2N1c3RvbWVyX2lkLCBuYW1lLCBwaG9uZSwgY3VycmVuY3lfY29kZSwgYXJjaGl2ZWRfYXQiKQ==' }
    @{ f='src/app/dashboard/sales-orders/new/page.tsx'; a='c2VhcmNoTWF0Y2hlcyhjdXN0b21lclNlYXJjaCwgYy5jb2RlLCBjLm5hbWUsIGMucGhvbmUp'; r='c2VhcmNoTWF0Y2hlcyhjdXN0b21lclNlYXJjaCwgYy5jb2RlLCBjLm9sZF9jdXN0b21lcl9pZCwgYy5uYW1lLCBjLnBob25lKQ==' }
    @{ f='src/app/dashboard/sales-orders/new/page.tsx'; a='cGxhY2Vob2xkZXI9IlNlYXJjaCBjdXN0b21lciBieSBuYW1lLCBjb2RlIG9yIHBob25lIg=='; r='cGxhY2Vob2xkZXI9IlNlYXJjaCBjdXN0b21lciBieSBuYW1lLCBjb2RlLCBvbGQgSUQgb3IgcGhvbmUi' }
    @{ f='src/app/dashboard/sales-orders/new/page.tsx'; a='PHNwYW4gY2xhc3NOYW1lPSJzby1tdXRlZCI+e2MuY29kZX08L3NwYW4+PC9zcGFuPg=='; r='PHNwYW4gY2xhc3NOYW1lPSJzby1tdXRlZCI+e2MuY29kZX17Yy5vbGRfY3VzdG9tZXJfaWQgPyBgIMK3IE9sZCBJRDogJHtjLm9sZF9jdXN0b21lcl9pZH1gIDogIiJ9PC9zcGFuPjwvc3Bhbj4=' }
    @{ f='src/app/dashboard/sales-orders/new/page.tsx'; a='e3BpY2tlZEN1c3RvbWVyLmNvZGV9PC9kaXY+fQ=='; r='e3BpY2tlZEN1c3RvbWVyLmNvZGV9e3BpY2tlZEN1c3RvbWVyLm9sZF9jdXN0b21lcl9pZCA/IGAgwrcgT2xkIElEOiAke3BpY2tlZEN1c3RvbWVyLm9sZF9jdXN0b21lcl9pZH1gIDogIiJ9PC9kaXY+fQ==' }
    @{ f='src/app/dashboard/receipts/new/page.tsx'; a='LnNlbGVjdCgiaWQsIGNvZGUsIG5hbWUsIHBob25lLCBiYWxhbmNlLCBvcGVuaW5nX2JhbGFuY2UsIGNvdW50cnlfY29kZSwgY3VycmVuY3lfY29kZSwgb3BlbmluZ19mYywgb3BlbmluZ19yYXRlLCBhcmNoaXZlZF9hdCIp'; r='LnNlbGVjdCgiaWQsIGNvZGUsIG9sZF9jdXN0b21lcl9pZCwgbmFtZSwgcGhvbmUsIGJhbGFuY2UsIG9wZW5pbmdfYmFsYW5jZSwgY291bnRyeV9jb2RlLCBjdXJyZW5jeV9jb2RlLCBvcGVuaW5nX2ZjLCBvcGVuaW5nX3JhdGUsIGFyY2hpdmVkX2F0Iik=' }
    @{ f='src/app/dashboard/receipts/new/page.tsx'; a='LnNlbGVjdCgiaWQsY29kZSxuYW1lLHBob25lLGJhbGFuY2Usb3BlbmluZ19iYWxhbmNlLGNvdW50cnlfY29kZSxjdXJyZW5jeV9jb2RlLG9wZW5pbmdfZmMsb3BlbmluZ19yYXRlIikKICAgICAgICAgICAgLmVxKCJpZCIsIGRhdGEucGFydHlfaWQp'; r='LnNlbGVjdCgiaWQsY29kZSxvbGRfY3VzdG9tZXJfaWQsbmFtZSxwaG9uZSxiYWxhbmNlLG9wZW5pbmdfYmFsYW5jZSxjb3VudHJ5X2NvZGUsY3VycmVuY3lfY29kZSxvcGVuaW5nX2ZjLG9wZW5pbmdfcmF0ZSIpCiAgICAgICAgICAgIC5lcSgiaWQiLCBkYXRhLnBhcnR5X2lkKQ==' }
    @{ f='src/app/dashboard/receipts/new/page.tsx'; a='ICAgIGMuY29kZS50b0xvd2VyQ2FzZSgpLmluY2x1ZGVzKGN1c3RvbWVyU2VhcmNoLnRvTG93ZXJDYXNlKCkpIHx8CiAgICAoYy5waG9uZSB8fCAiIikuaW5jbHVkZXMoY3VzdG9tZXJTZWFyY2gpCiAgKQoKICBjb25zdCBzZWxlY3RDdXN0b21lcg=='; r='ICAgIGMuY29kZS50b0xvd2VyQ2FzZSgpLmluY2x1ZGVzKGN1c3RvbWVyU2VhcmNoLnRvTG93ZXJDYXNlKCkpIHx8CiAgICAoYy5vbGRfY3VzdG9tZXJfaWQgfHwgIiIpLnRvTG93ZXJDYXNlKCkuaW5jbHVkZXMoY3VzdG9tZXJTZWFyY2gudG9Mb3dlckNhc2UoKSkgfHwKICAgIChjLnBob25lIHx8ICIiKS5pbmNsdWRlcyhjdXN0b21lclNlYXJjaCkKICApCgogIGNvbnN0IHNlbGVjdEN1c3RvbWVy' }
    @{ f='src/app/dashboard/receipts/new/page.tsx'; a='PHNwYW4gc3R5bGU9e3sgZmxleDogMSB9fT57c2VsZWN0ZWRDdXN0b21lci5jb2RlfSDigJQge3NlbGVjdGVkQ3VzdG9tZXIubmFtZX08L3NwYW4+'; r='PHNwYW4gc3R5bGU9e3sgZmxleDogMSB9fT57c2VsZWN0ZWRDdXN0b21lci5jb2RlfSDigJQge3NlbGVjdGVkQ3VzdG9tZXIubmFtZX17c2VsZWN0ZWRDdXN0b21lci5vbGRfY3VzdG9tZXJfaWQgPyBgIChPbGQgSUQ6ICR7c2VsZWN0ZWRDdXN0b21lci5vbGRfY3VzdG9tZXJfaWR9KWAgOiAiIn08L3NwYW4+' }
    @{ f='src/app/dashboard/receipts/new/page.tsx'; a='cGxhY2Vob2xkZXI9IlNlYXJjaCBieSBuYW1lLCBjb2RlIG9yIHBob25lLi4uIg=='; r='cGxhY2Vob2xkZXI9IlNlYXJjaCBieSBuYW1lLCBjb2RlLCBvbGQgSUQgb3IgcGhvbmUuLi4i' }
    @{ f='src/app/dashboard/receipts/new/page.tsx'; a='PGRpdiBjbGFzc05hbWU9ImN1c3Qtb3B0aW9uLW1ldGEiPntjLmNvZGV9e2MucGhvbmUgPyBgIMK3ICR7Yy5waG9uZX1gIDogIiJ9PC9kaXY+'; r='PGRpdiBjbGFzc05hbWU9ImN1c3Qtb3B0aW9uLW1ldGEiPntjLmNvZGV9e2Mub2xkX2N1c3RvbWVyX2lkID8gYCDCtyBPbGQgSUQ6ICR7Yy5vbGRfY3VzdG9tZXJfaWR9YCA6ICIifXtjLnBob25lID8gYCDCtyAke2MucGhvbmV9YCA6ICIifTwvZGl2Pg==' }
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
        Write-Host "STOP: change $no does not match in $($e.f). Your file differs from the version this fix was built on (or this was already applied). Nothing changed." -ForegroundColor Red
        Write-Host $a.Substring(0, [Math]::Min(120, $a.Length)); return
    }
    $state[$e.f].text = $t.Substring(0, $first) + $r + $t.Substring($first + $a.Length)
}

if ($CheckOnly) {
    Write-Host "CHECK PASSED: $($edits.Count) changes in $($state.Count) files match. NOTHING WAS CHANGED." -ForegroundColor Green
    return
}

$bk = Join-Path (Split-Path $root -Parent) ("_backup_oldidpick_" + (Get-Date -Format 'yyyyMMdd_HHmmss'))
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
