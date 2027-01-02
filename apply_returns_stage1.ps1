# apply_returns_stage1.ps1 (2027-01-02) - Returns, stage 1 (screens only, no SQL):
#   1. Purchase return page: "Debit Note PDF" button.
#   2. Online bill / invoice link: a Returned document shows Balance Due 0.
#   3. Bill and invoice lists: no Return option on foreign-currency documents (same as the document page).
#   4. Invoice list: Trading / Sales Order companies get the item-wise return (same as the invoice page).
#   5. Customer portal payment approval: never puts money on a Returned invoice.
#   6. Purchase return date box is the same as the sales one.
# Run from the frontend folder (the one with package.json).
#   Check only (changes nothing):  powershell -ExecutionPolicy Bypass -File .\apply_returns_stage1.ps1 -CheckOnly
#   Apply:                         powershell -ExecutionPolicy Bypass -File .\apply_returns_stage1.ps1
# All-or-nothing: if any expected text differs, nothing is written. A backup is saved one folder above the project.
param([switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json')) -or -not (Test-Path -LiteralPath (Join-Path $root 'src'))) {
    Write-Host "STOP: run this from the frontend folder (the one that contains package.json). Nothing changed." -ForegroundColor Red; return
}
function D([string]$s) { return [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($s)) }
$utf8 = New-Object Text.UTF8Encoding($false)

$edits = @(
    @{ f='src/lib/pdf/salesDocsPDF.ts'; a='ICBwYXJ0eUxhYmVsOiBzdHJpbmcKICBwYXJ0eTogU2FsZXNEb2NQYXJ0eQogIGV4dHJhUGFydHk/'; r='ICBwYXJ0eUxhYmVsOiBzdHJpbmcKICBwYXJ0eUNvZGVMYWJlbD86IHN0cmluZyAgICAgICAgICAgICAgICAvLyAiQ3VzdG9tZXIgY29kZSIgdW5sZXNzIHRvbGQgb3RoZXJ3aXNlCiAgcGFydHk6IFNhbGVzRG9jUGFydHkKICBleHRyYVBhcnR5Pw==' }
    @{ f='src/lib/pdf/salesDocsPDF.ts'; a='cGwoIkN1c3RvbWVyIGNvZGU6ICIgKyBjZmcucGFydHkuY29kZSk='; r='cGwoKGNmZy5wYXJ0eUNvZGVMYWJlbCB8fCAiQ3VzdG9tZXIgY29kZSIpICsgIjogIiArIGNmZy5wYXJ0eS5jb2RlKQ==' }
    @{ f='src/lib/pdf/salesDocsPDF.ts'; a='ZXhwb3J0IGFzeW5jIGZ1bmN0aW9uIGdlbmVyYXRlQ3JlZGl0Tm90ZVBERig='; r='ZXhwb3J0IGludGVyZmFjZSBEZWJpdE5vdGVQREZEYXRhIGV4dGVuZHMgU2FsZXNEb2NDb21wYW55IHsKICBkZWJpdE5vdGVObzogc3RyaW5nCiAgZGF0ZTogc3RyaW5nCiAgb3JpZ2luYWxCaWxsTm8/OiBzdHJpbmcgfCBudWxsCiAgc3VwcGxpZXI6IFNhbGVzRG9jUGFydHkKICBpdGVtczogU2FsZXNEb2NMaW5lW10KICBzdWJ0b3RhbDogbnVtYmVyCiAgdG90YWxUYXg6IG51bWJlcgogIHRvdGFsOiBudW1iZXIKICByZWFzb24/OiBzdHJpbmcgfCBudWxsCn0KCmV4cG9ydCBhc3luYyBmdW5jdGlvbiBnZW5lcmF0ZURlYml0Tm90ZVBERihkOiBEZWJpdE5vdGVQREZEYXRhKTogUHJvbWlzZTxqc1BERj4gewogIGNvbnN0IHN1bW1hcnk6IEJ1aWxkQ29uZmlnWyJzdW1tYXJ5Il0gPSBbeyBsYWJlbDogIlN1YnRvdGFsIiwgdmFsdWU6IHBrcihkLnN1YnRvdGFsKSB9XQogIGlmIChOdW1iZXIoZC50b3RhbFRheCkgPiAwKSBzdW1tYXJ5LnB1c2goeyBsYWJlbDogIlRheCByZXZlcnNlZCIsIHZhbHVlOiBwa3IoZC50b3RhbFRheCkgfSkKICByZXR1cm4gYnVpbGQoewogICAgY29tcGFueTogZCwgdGl0bGU6ICJERUJJVCBOT1RFIiwKICAgIG1ldGE6IFtbIkRlYml0IE5vdGUgTm8iLCBkLmRlYml0Tm90ZU5vXSwgWyJEYXRlIiwgZC5kYXRlXV0sCiAgICBwYXJ0eUxhYmVsOiAiU1VQUExJRVIiLCBwYXJ0eUNvZGVMYWJlbDogIlN1cHBsaWVyIGNvZGUiLCBwYXJ0eTogZC5zdXBwbGllciwKICAgIGV4dHJhUGFydHk6IFtbIkFnYWluc3QgYmlsbCIsIGQub3JpZ2luYWxCaWxsTm8gfHwgIi0iXV0sCiAgICBiYWRnZTogeyB0ZXh0OiAiRGViaXQgaXNzdWVkIiwgY29sb3I6IEdSRUVOIH0sCiAgICBpdGVtczogZC5pdGVtcywgYW1vdW50Q29sdW1uTGFiZWw6IGBEZWJpdCAoJHtnZXRBY3RpdmVDdXJyZW5jeSgpfSlgLAogICAgc3VtbWFyeSwgZ3JhbmRMYWJlbDogIlRvdGFsIERlYml0IiwgZ3JhbmRWYWx1ZTogZC50b3RhbCwKICAgIG5vdGVzVGl0bGU6ICJSRUFTT04gLyBOT1RFUyIsCiAgICBub3RlczogKGQucmVhc29uIHx8ICIiKS50cmltKCkgfHwgIkdvb2RzIHJldHVybmVkIHRvIHRoZSBzdXBwbGllci4iLAogICAgZm9vdGVyTGVmdDogW2QuY29tcGFueU5hbWUsIGQuY29tcGFueVRhZ2xpbmVdLmZpbHRlcihCb29sZWFuKS5qb2luKCIgLSAiKSwKICB9KQp9CgpleHBvcnQgYXN5bmMgZnVuY3Rpb24gZ2VuZXJhdGVDcmVkaXROb3RlUERGKA==' }
    @{ f='src/app/dashboard/purchase-returns/[id]/page.tsx'; a='aW1wb3J0IHsgUHJpbnRlciB9IGZyb20gImx1Y2lkZS1yZWFjdCIK'; r='aW1wb3J0IHsgUHJpbnRlciwgRmlsZVRleHQgfSBmcm9tICJsdWNpZGUtcmVhY3QiCmltcG9ydCB7IHVzZUNvbXBhbnkgfSBmcm9tICJAL2NvbnRleHRzL0NvbXBhbnlDb250ZXh0IgppbXBvcnQgeyB1c2VJbnZvaWNlT3B0aW9ucyB9IGZyb20gIkAvbGliL3VzZUludm9pY2VPcHRpb25zIgppbXBvcnQgeyBnZW5lcmF0ZURlYml0Tm90ZVBERiB9IGZyb20gIkAvbGliL3BkZi9zYWxlc0RvY3NQREYiCg==' }
    @{ f='src/app/dashboard/purchase-returns/[id]/page.tsx'; a='ICBjb25zdCBbcmV0LCBzZXRSZXRdID0gdXNlU3RhdGU8UHVyY2hhc2VSZXR1cm4gfCBudWxsPihudWxsKQo='; r='ICBjb25zdCB7IGNvbXBhbnlOYW1lLCBjb21wYW55VGFnbGluZSwgbG9nb1VybCB9ID0gdXNlQ29tcGFueSgpCiAgY29uc3QgaW52T3B0cyA9IHVzZUludm9pY2VPcHRpb25zKCkKCiAgY29uc3QgW3JldCwgc2V0UmV0XSA9IHVzZVN0YXRlPFB1cmNoYXNlUmV0dXJuIHwgbnVsbD4obnVsbCkK' }
    @{ f='src/app/dashboard/purchase-returns/[id]/page.tsx'; a='ICBjb25zdCB0b3RhbENyZWRpdCA9IGpvdXJuYWxMaW5lcy5yZWR1Y2UoKHMsIGwpID0+IHMgKyBsLmNyZWRpdCwgMCkK'; r='ICBjb25zdCB0b3RhbENyZWRpdCA9IGpvdXJuYWxMaW5lcy5yZWR1Y2UoKHMsIGwpID0+IHMgKyBsLmNyZWRpdCwgMCkKCiAgY29uc3QgaGFuZGxlRGViaXROb3RlUERGID0gYXN5bmMgKCkgPT4gewogICAgdHJ5IHsKICAgICAgY29uc3QgeyBkYXRhOiBzcCB9ID0gYXdhaXQgc3VwYWJhc2UuZnJvbSgic3VwcGxpZXJzIikuc2VsZWN0KCIqIikuZXEoImlkIiwgcmV0LnBhcnR5X2lkKS5tYXliZVNpbmdsZSgpCiAgICAgIGNvbnN0IHM6IGFueSA9IHNwIHx8IHt9CiAgICAgIGNvbnN0IGxpbmVzID0gKHJldC5pdGVtcyB8fCBbXSkubWFwKChpOiBhbnkpID0+ICh7CiAgICAgICAgZGVzY3JpcHRpb246IGkuZGVzY3JpcHRpb24gfHwgaS5wcm9kdWN0X25hbWUgfHwgIiIsCiAgICAgICAgcXR5OiBOdW1iZXIoaS5xdHkgfHwgMCksIHVuaXRfcHJpY2U6IE51bWJlcihpLnVuaXRfcHJpY2UgfHwgMCksCiAgICAgICAgdGF4X3JhdGU6IE51bWJlcihpLnRheF9yYXRlIHx8IDApLCB0YXhfYW1vdW50OiBOdW1iZXIoaS50YXhfYW1vdW50IHx8IDApLCB0b3RhbDogTnVtYmVyKGkudG90YWwgfHwgMCksCiAgICAgIH0pKQogICAgICBjb25zdCB0b3RhbFRheCA9IGxpbmVzLnJlZHVjZSgodCwgbCkgPT4gdCArIGwudGF4X2Ftb3VudCwgMCkKICAgICAgY29uc3QgbSA9IFN0cmluZyhyZXQubm90ZXMgfHwgIiIpLm1hdGNoKC9SZWFzb246XHMqKFtcc1xTXSopJC8pCiAgICAgIGNvbnN0IGRvYyA9IGF3YWl0IGdlbmVyYXRlRGViaXROb3RlUERGKHsKICAgICAgICBjb21wYW55TmFtZTogY29tcGFueU5hbWUgfHwgIiIsIGNvbXBhbnlBZGRyZXNzOiAiIiwgY29tcGFueVBob25lOiAiIiwgY29tcGFueUVtYWlsOiAiIiwKICAgICAgICBjb21wYW55VGFnbGluZTogY29tcGFueVRhZ2xpbmUgfHwgIiIsIGxvZ29VcmwsIGhpZGVMb2dvOiBpbnZPcHRzLmhpZGVMb2dvLAogICAgICAgIHNob3dOdG5TdHJuOiBpbnZPcHRzLnNob3dOdG5TdHJuLCBjb21wYW55TnRuOiBpbnZPcHRzLmNvbXBhbnlOdG4sIGNvbXBhbnlTdHJuOiBpbnZPcHRzLmNvbXBhbnlTdHJuLAogICAgICAgIGRlYml0Tm90ZU5vOiByZXQuaW52b2ljZV9ubywgZGF0ZTogc2hvd0RhdGUocmV0LmRhdGUpLAogICAgICAgIG9yaWdpbmFsQmlsbE5vOiByZXQub3JpZ2luYWxfaW52b2ljZV9ubyB8fCByZXQucmVmZXJlbmNlIHx8IG51bGwsCiAgICAgICAgc3VwcGxpZXI6IHsgbmFtZTogcy5uYW1lIHx8IHJldC5zdXBwbGllcj8ubmFtZSB8fCAiIiwgY29kZTogcy5jb2RlLCBwaG9uZTogcy5waG9uZSwgYWRkcmVzczogcy5hZGRyZXNzLCBlbWFpbDogcy5lbWFpbCwgbnRuOiBzLm50biwgc3Rybjogcy5zdHJuIH0sCiAgICAgICAgaXRlbXM6IGxpbmVzLAogICAgICAgIHN1YnRvdGFsOiBOdW1iZXIocmV0LnRvdGFsKSAtIHRvdGFsVGF4LCB0b3RhbFRheCwgdG90YWw6IE51bWJlcihyZXQudG90YWwpLAogICAgICAgIHJlYXNvbjogbSA/IG1bMV0gOiBudWxsLAogICAgICB9KQogICAgICBkb2Muc2F2ZSgiRGViaXROb3RlXyIgKyBTdHJpbmcocmV0Lmludm9pY2Vfbm8pLnJlcGxhY2UoL1wvL2csICItIikgKyAiLnBkZiIpCiAgICB9IGNhdGNoIChlOiBhbnkpIHsKICAgICAgd2luZG93LmFsZXJ0KGU/Lm1lc3NhZ2UgfHwgIkNvdWxkIG5vdCBjcmVhdGUgdGhlIGRlYml0IG5vdGUgUERGIikKICAgIH0KICB9Cg==' }
    @{ f='src/app/dashboard/purchase-returns/[id]/page.tsx'; a='ICAgICAgICAgIDxidXR0b24gY2xhc3NOYW1lPSJvYS1idG4iIG9uQ2xpY2s9eygpID0+IHdpbmRvdy5wcmludCgpfT48UHJpbnRlciBzaXplPXsxNH0gLz4gUHJpbnQ8L2J1dHRvbj4K'; r='ICAgICAgICAgIDxidXR0b24gY2xhc3NOYW1lPSJvYS1idG4iIG9uQ2xpY2s9e2hhbmRsZURlYml0Tm90ZVBERn0+PEZpbGVUZXh0IHNpemU9ezE0fSAvPiBEZWJpdCBOb3RlIFBERjwvYnV0dG9uPgogICAgICAgICAgPGJ1dHRvbiBjbGFzc05hbWU9Im9hLWJ0biIgb25DbGljaz17KCkgPT4gd2luZG93LnByaW50KCl9PjxQcmludGVyIHNpemU9ezE0fSAvPiBQcmludDwvYnV0dG9uPgo=' }
    @{ f='src/components/PurchaseReturnModal.tsx'; a='aW1wb3J0IHsgYWN0aXZlQ29tcGFueVRvZGF5IH0gZnJvbSAiQC9saWIvY29tcGFueVRpbWUiCg=='; r='aW1wb3J0IERhdGVGaWVsZCBmcm9tICJAL2NvbXBvbmVudHMvRGF0ZUZpZWxkIgppbXBvcnQgeyBhY3RpdmVDb21wYW55VG9kYXkgfSBmcm9tICJAL2xpYi9jb21wYW55VGltZSIK' }
    @{ f='src/components/PurchaseReturnModal.tsx'; a='ICAgICAgICAgICAgPGlucHV0CiAgICAgICAgICAgICAgdHlwZT0iZGF0ZSIK'; r='ICAgICAgICAgICAgPERhdGVGaWVsZAo=' }
    @{ f='src/app/dashboard/bills/page.tsx'; a='aGlkZGVuOiAhKGNhbkVkaXQgJiYgYmlsbC5zdGF0dXMgIT09ICJSZXR1cm5lZCIpLA=='; r='aGlkZGVuOiAhKGNhbkVkaXQgJiYgYmlsbC5zdGF0dXMgIT09ICJSZXR1cm5lZCIgJiYgIWlzRm9yZWlnbkRvYyhiaWxsKSks' }
    @{ f='src/app/dashboard/invoices/page.tsx'; a='ICBjb25zdCB7IGhhc0ZlYXR1cmUgfSA9IHVzZVBsYW4oKQo='; r='ICBjb25zdCB7IGhhc0ZlYXR1cmUsIGJ1c2luZXNzVHlwZSB9ID0gdXNlUGxhbigpCiAgY29uc3QgaXRlbVJldHVybnMgPSBoYXNGZWF0dXJlKCJzYWxlc19vcmRlcnMiKSB8fCBidXNpbmVzc1R5cGUgPT09ICJ0cmFkaW5nIiAgIC8vIHNhbWUgcnVsZSBhcyB0aGUgaW52b2ljZSBwYWdlCg==' }
    @{ f='src/app/dashboard/invoices/page.tsx'; a='aGlkZGVuOiAhKGNhbkVkaXQgJiYgaW52LnN0YXR1cyAhPT0gIlJldHVybmVkIiks'; r='aGlkZGVuOiAhKGNhbkVkaXQgJiYgaW52LnN0YXR1cyAhPT0gIlJldHVybmVkIiAmJiAhaXNGb3JlaWduRG9jKGludikpLA==' }
    @{ f='src/app/dashboard/invoices/page.tsx'; a='b25DbGljazogKCkgPT4gc2V0UmV0dXJuSW52b2ljZShpbnYpLA=='; r='b25DbGljazogKCkgPT4gKGl0ZW1SZXR1cm5zID8gcm91dGVyLnB1c2goYC9kYXNoYm9hcmQvc2FsZXMtcmV0dXJucy9jcmVhdGU/aW52b2ljZT0ke2ludi5pZH1gKSA6IHNldFJldHVybkludm9pY2UoaW52KSks' }
    @{ f='src/app/bill/[id]/BillViewerClient.tsx'; a='ICBjb25zdCBiYWxhbmNlRHVlID0gKGJpbGwudG90YWwgfHwgMCkgLSAoYmlsbC5wYWlkIHx8IDApCg=='; r='ICBjb25zdCBiYWxhbmNlRHVlID0gYmlsbC5zdGF0dXMgPT09ICJSZXR1cm5lZCIgPyAwIDogKGJpbGwudG90YWwgfHwgMCkgLSAoYmlsbC5wYWlkIHx8IDApCg==' }
    @{ f='src/app/bill/[id]/BillViewerClient.tsx'; a='Y29uc3Qgc3RhdHVzQ29sb3IgPSBiaWxsLnN0YXR1cyA9PT0gIlBhaWQiID8='; r='Y29uc3Qgc3RhdHVzQ29sb3IgPSBiaWxsLnN0YXR1cyA9PT0gIlJldHVybmVkIiA/ICIjM2I4MmY2IiA6IGJpbGwuc3RhdHVzID09PSAiUGFpZCIgPw==' }
    @{ f='src/app/invoice/[id]/InvoiceViewerClient.tsx'; a='ICBjb25zdCBiYWxhbmNlRHVlID0gKGludm9pY2UudG90YWwgfHwgMCkgLSAoaW52b2ljZS5wYWlkIHx8IDApCg=='; r='ICBjb25zdCBiYWxhbmNlRHVlID0gaW52b2ljZS5zdGF0dXMgPT09ICJSZXR1cm5lZCIgPyAwIDogKGludm9pY2UudG90YWwgfHwgMCkgLSAoaW52b2ljZS5wYWlkIHx8IDApCg==' }
    @{ f='src/app/invoice/[id]/InvoiceViewerClient.tsx'; a='Y29uc3Qgc3RhdHVzQ29sb3IgPSBpbnZvaWNlLnN0YXR1cyA9PT0gIlBhaWQiID8='; r='Y29uc3Qgc3RhdHVzQ29sb3IgPSBpbnZvaWNlLnN0YXR1cyA9PT0gIlJldHVybmVkIiA/ICIjM2I4MmY2IiA6IGludm9pY2Uuc3RhdHVzID09PSAiUGFpZCIgPw==' }
    @{ f='src/app/api/portal-claims/route.ts'; a='LmVxKCdwYXJ0eV9pZCcsIGNsYWltLmN1c3RvbWVyX2lkKS5lcSgndHlwZScsICdzYWxlJykuaXMoJ2RlbGV0ZWRfYXQnLCBudWxsKS5pbignaWQnLCBpZHMp'; r='LmVxKCdwYXJ0eV9pZCcsIGNsYWltLmN1c3RvbWVyX2lkKS5lcSgndHlwZScsICdzYWxlJykubmVxKCdzdGF0dXMnLCAnUmV0dXJuZWQnKS5pcygnZGVsZXRlZF9hdCcsIG51bGwpLmluKCdpZCcsIGlkcyk=' }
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
        $state[$e.f] = @{ path = $path; bom = $bom; crlf = $raw.Contains("`r`n"); text = [regex]::Replace($raw, "`r+`n", "`n"); bytes = $bytes }
    }
    $a = D $e.a; $r = D $e.r
    $t = $state[$e.f].text
    $first = $t.IndexOf($a, [StringComparison]::Ordinal)
    if ($first -lt 0 -or $t.IndexOf($a, $first + 1, [StringComparison]::Ordinal) -ge 0) {
        Write-Host "STOP: change $no does not match in $($e.f). Your file differs from the version this fix was built on. Nothing changed." -ForegroundColor Red
        return
    }
    $state[$e.f].text = $t.Substring(0, $first) + $r + $t.Substring($first + $a.Length)
}

if ($CheckOnly) {
    Write-Host "CHECK PASSED: $($edits.Count) changes in $($state.Count) files match. NOTHING WAS CHANGED." -ForegroundColor Green
    return
}

$bk = Join-Path (Split-Path $root -Parent) ("_backup_returns1_" + (Get-Date -Format 'yyyyMMdd_HHmmss'))
foreach ($f in $state.Keys) {
    $dest = Join-Path $bk $f
    [IO.Directory]::CreateDirectory((Split-Path $dest -Parent)) | Out-Null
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
Write-Host "DONE. Now run:  npm run build" -ForegroundColor Green
