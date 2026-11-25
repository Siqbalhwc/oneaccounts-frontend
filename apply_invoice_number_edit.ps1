# apply_invoice_number_edit.ps1 - lets a user CORRECT the number of an existing sales invoice or purchase bill (Edit screen).
# RUN ORDER: (1) invoice_options_stage3.sql in Supabase  (2) this script, from the frontend folder (the one with package.json)  (3) build / deploy.
# Needs apply_invoice_options.ps1 to have been applied before (it was).
#
# Changes 2 existing files, adds NO new files:
#   invoices/new/page.tsx  - on the EDIT screen the "Invoice No" box now shows (only when the company has "Allow manual invoice / bill number" ON),
#                            filled with the current number; if changed, it is saved after the normal update via rename_document_no
#   bills/new/page.tsx     - same for "Bill No"
# Companies without the option, and the NEW invoice / NEW bill screens, behave exactly as before.
#
# Safe by design: ALL-OR-NOTHING (if any expected text is not found exactly as expected, nothing is written);
# backs up the 2 files OUTSIDE the project first; keeps each file's own line endings / BOM; re-reads after writing.
# To undo: copy the 2 files back from the _backup_invoicenoedit_* folder (one folder up from the frontend folder).

$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json')) -or -not (Test-Path -LiteralPath (Join-Path $root 'src'))) {
    Write-Host "STOP: run this from the frontend folder (the one that contains package.json). Nothing changed." -ForegroundColor Red
    return
}

function D([string]$b64) { return [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b64)) }

# each edit: file, expected-count, text-to-find (base64), replacement (base64)
$edits = @(
    @{ f='src/app/dashboard/invoices/new/page.tsx'; n=1; a='ICBjb25zdCBbbWFudWFsTm8sIHNldE1hbnVhbE5vXSA9IHVzZVN0YXRlKCIiKQo='; r='ICBjb25zdCBbbWFudWFsTm8sIHNldE1hbnVhbE5vXSA9IHVzZVN0YXRlKCIiKQogIGNvbnN0IFtvcmlnTm8sIHNldE9yaWdOb10gPSB1c2VTdGF0ZSgiIikgICAvLyB0aGUgbnVtYmVyIHRoZSBkb2N1bWVudCBoYXMgbm93IChlZGl0IG1vZGUpCg==' }
    @{ f='src/app/dashboard/invoices/new/page.tsx'; n=1; a='ICAgICAgICBzZXROb3RlcyhiaWxsLm5vdGVzIHx8ICIiKQogICAgICAgIGRjLmxvYWRTdG9yZWQoYmlsbCkK'; r='ICAgICAgICBzZXROb3RlcyhiaWxsLm5vdGVzIHx8ICIiKQogICAgICAgIHNldE9yaWdObyhiaWxsLmludm9pY2Vfbm8gfHwgIiIpCiAgICAgICAgc2V0TWFudWFsTm8oYmlsbC5pbnZvaWNlX25vIHx8ICIiKQogICAgICAgIGRjLmxvYWRTdG9yZWQoYmlsbCkK' }
    @{ f='src/app/dashboard/invoices/new/page.tsx'; n=1; a='ICAgICAgICBjb25zdCB3aHRFcnIgPSBhd2FpdCBzYXZlV2h0KE51bWJlcihlZGl0SWQpKQo='; r='ICAgICAgICBpZiAoaW52T3B0cy5tYW51YWxObyAmJiBtYW51YWxOby50cmltKCkgJiYgbWFudWFsTm8udHJpbSgpICE9PSBvcmlnTm8pIHsKICAgICAgICAgIGNvbnN0IHsgZXJyb3I6IHJlbkVyciB9ID0gYXdhaXQgc3VwYWJhc2UucnBjKCdyZW5hbWVfZG9jdW1lbnRfbm8nLCB7IHBfY29tcGFueV9pZDogY29tcGFueUlkLCBwX2ludm9pY2VfaWQ6IE51bWJlcihlZGl0SWQpLCBwX25ld19ubzogbWFudWFsTm8udHJpbSgpIH0pCiAgICAgICAgICBpZiAocmVuRXJyKSB7IHNldEVycm9yKCJJbnZvaWNlIHdhcyB1cGRhdGVkLCBidXQgdGhlIG51bWJlciBjb3VsZCBub3QgYmUgY2hhbmdlZDogIiArIHJlbkVyci5tZXNzYWdlKTsgc2V0U2F2aW5nKGZhbHNlKTsgcmV0dXJuIH0KICAgICAgICB9CiAgICAgICAgY29uc3Qgd2h0RXJyID0gYXdhaXQgc2F2ZVdodChOdW1iZXIoZWRpdElkKSkK' }
    @{ f='src/app/dashboard/invoices/new/page.tsx'; n=1; a='e2ludk9wdHMubWFudWFsTm8gJiYgIWVkaXRJZCAmJiAo'; r='e2ludk9wdHMubWFudWFsTm8gJiYgKA==' }
    @{ f='src/app/dashboard/invoices/new/page.tsx'; n=1; a='PGxhYmVsIGNsYXNzTmFtZT0iaW52LWxhYmVsIj5JbnZvaWNlIE5vIChvcHRpb25hbCk8L2xhYmVsPg=='; r='PGxhYmVsIGNsYXNzTmFtZT0iaW52LWxhYmVsIj57ZWRpdElkID8gIkludm9pY2UgTm8iIDogIkludm9pY2UgTm8gKG9wdGlvbmFsKSJ9PC9sYWJlbD4=' }
    @{ f='src/app/dashboard/invoices/new/page.tsx'; n=1; a='cGxhY2Vob2xkZXI9IkxlYXZlIGJsYW5rIGZvciBhdXRvbWF0aWMgbnVtYmVyIg=='; r='cGxhY2Vob2xkZXI9e2VkaXRJZCA/ICJJbnZvaWNlIG51bWJlciIgOiAiTGVhdmUgYmxhbmsgZm9yIGF1dG9tYXRpYyBudW1iZXIifQ==' }
    @{ f='src/app/dashboard/bills/new/page.tsx'; n=1; a='ICBjb25zdCBbbWFudWFsTm8sIHNldE1hbnVhbE5vXSA9IHVzZVN0YXRlKCIiKQo='; r='ICBjb25zdCBbbWFudWFsTm8sIHNldE1hbnVhbE5vXSA9IHVzZVN0YXRlKCIiKQogIGNvbnN0IFtvcmlnTm8sIHNldE9yaWdOb10gPSB1c2VTdGF0ZSgiIikgICAvLyB0aGUgbnVtYmVyIHRoZSBkb2N1bWVudCBoYXMgbm93IChlZGl0IG1vZGUpCg==' }
    @{ f='src/app/dashboard/bills/new/page.tsx'; n=1; a='ICAgICAgICBzZXROb3RlcyhiaWxsLm5vdGVzIHx8ICIiKQogICAgICAgIHNldFBvSWQoYmlsbC5wb19pZCB8fCBudWxsKQo='; r='ICAgICAgICBzZXROb3RlcyhiaWxsLm5vdGVzIHx8ICIiKQogICAgICAgIHNldE9yaWdObyhiaWxsLmludm9pY2Vfbm8gfHwgIiIpCiAgICAgICAgc2V0TWFudWFsTm8oYmlsbC5pbnZvaWNlX25vIHx8ICIiKQogICAgICAgIHNldFBvSWQoYmlsbC5wb19pZCB8fCBudWxsKQo=' }
    @{ f='src/app/dashboard/bills/new/page.tsx'; n=1; a='ICAgICAgICBzZXRGbGFzaCgiQmlsbCB1cGRhdGVkIHN1Y2Nlc3NmdWxseS4iKQo='; r='ICAgICAgICBpZiAoaW52T3B0cy5tYW51YWxObyAmJiBtYW51YWxOby50cmltKCkgJiYgbWFudWFsTm8udHJpbSgpICE9PSBvcmlnTm8pIHsKICAgICAgICAgIGNvbnN0IHsgZXJyb3I6IHJlbkVyciB9ID0gYXdhaXQgc3VwYWJhc2UucnBjKCdyZW5hbWVfZG9jdW1lbnRfbm8nLCB7IHBfY29tcGFueV9pZDogY29tcGFueUlkLCBwX2ludm9pY2VfaWQ6IE51bWJlcihlZGl0SWQpLCBwX25ld19ubzogbWFudWFsTm8udHJpbSgpIH0pCiAgICAgICAgICBpZiAocmVuRXJyKSB7IHNldEVycm9yKCJCaWxsIHdhcyB1cGRhdGVkLCBidXQgdGhlIG51bWJlciBjb3VsZCBub3QgYmUgY2hhbmdlZDogIiArIHJlbkVyci5tZXNzYWdlKTsgc2V0U2F2aW5nKGZhbHNlKTsgcmV0dXJuIH0KICAgICAgICB9CiAgICAgICAgc2V0Rmxhc2goIkJpbGwgdXBkYXRlZCBzdWNjZXNzZnVsbHkuIikK' }
    @{ f='src/app/dashboard/bills/new/page.tsx'; n=1; a='e2ludk9wdHMubWFudWFsTm8gJiYgIWVkaXRJZCAmJiAo'; r='e2ludk9wdHMubWFudWFsTm8gJiYgKA==' }
    @{ f='src/app/dashboard/bills/new/page.tsx'; n=1; a='PGxhYmVsIGNsYXNzTmFtZT0iaW52LWxhYmVsIj5CaWxsIE5vIChvcHRpb25hbCk8L2xhYmVsPg=='; r='PGxhYmVsIGNsYXNzTmFtZT0iaW52LWxhYmVsIj57ZWRpdElkID8gIkJpbGwgTm8iIDogIkJpbGwgTm8gKG9wdGlvbmFsKSJ9PC9sYWJlbD4=' }
    @{ f='src/app/dashboard/bills/new/page.tsx'; n=1; a='cGxhY2Vob2xkZXI9IkxlYXZlIGJsYW5rIGZvciBhdXRvbWF0aWMgbnVtYmVyIg=='; r='cGxhY2Vob2xkZXI9e2VkaXRJZCA/ICJCaWxsIG51bWJlciIgOiAiTGVhdmUgYmxhbmsgZm9yIGF1dG9tYXRpYyBudW1iZXIifQ==' }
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
    if ($text.Contains('rename_document_no')) { Write-Host "STOP: $f already contains rename_document_no - looks like this fix was already applied. Nothing changed." -ForegroundColor Red; return }
    if (-not $text.Contains('useInvoiceOptions')) { Write-Host "STOP: $f does not have the invoice options fix yet. Run apply_invoice_options.ps1 first. Nothing changed." -ForegroundColor Red; return }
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
$bk = Join-Path (Split-Path $root -Parent) "_backup_invoicenoedit_$stamp"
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
