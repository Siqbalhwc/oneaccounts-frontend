# apply_post_guard.ps1 - Stops DOUBLE POSTING on the New Sales Invoice and New Purchase Bill screens.
# Run from the frontend folder (the one with package.json). No SQL needed for this script.
#
# What changes (2 existing files, NO new files, nothing else touched):
#   invoices/new/page.tsx and bills/new/page.tsx
#     1) A second click while posting is ignored (instant lock, not waiting for the screen to redraw).
#     2) After a SUCCESSFUL post the POST buttons turn into a disabled "Saved" button, so the same
#        document can never be posted again from that screen.
#     3) The green "saved" bar is scrolled into view automatically (it sits at the top of the page).
#     4) Invoice screen: a "+ New Invoice" button next to "View Invoice" (the Bill screen already has "+ Add Another Bill").
#   Edit mode (UPDATE) behaves exactly as before. Layout, decimals and mobile view are unchanged
#   (the green bar may wrap onto two lines on a very small phone).
#
# Safe by design: ALL-OR-NOTHING (if any expected text is not found exactly as expected, nothing is written);
# backs up both files OUTSIDE the project first; keeps each file's own line endings / BOM; re-reads after writing.
# To undo: copy the 2 files back from the _backup_postguard_* folder (one folder up from the frontend folder).

$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json')) -or -not (Test-Path -LiteralPath (Join-Path $root 'src'))) {
    Write-Host "STOP: run this from the frontend folder (the one that contains package.json). Nothing changed." -ForegroundColor Red
    return
}

function D([string]$b64) { return [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b64)) }

# each edit: file, expected-count, text-to-find (base64), replacement (base64)
$edits = @(
    @{ f='src/app/dashboard/invoices/new/page.tsx'; n=1; a='ICBjb25zdCBbc2F2aW5nLCBzZXRTYXZpbmddID0gdXNlU3RhdGUoZmFsc2UpCg=='; r='ICBjb25zdCBbc2F2aW5nLCBzZXRTYXZpbmddID0gdXNlU3RhdGUoZmFsc2UpCiAgY29uc3QgcG9zdGluZ1JlZiA9IHVzZVJlZihmYWxzZSkgICAvLyBkb3VibGUtcG9zdCBndWFyZDogYSBwb3N0IGlzIGluIHByb2dyZXNzCiAgY29uc3QgcG9zdGVkUmVmID0gdXNlUmVmKGZhbHNlKSAgICAvLyBkb3VibGUtcG9zdCBndWFyZDogdGhpcyBpbnZvaWNlIHdhcyBhbHJlYWR5IHBvc3RlZAo=' }
    @{ f='src/app/dashboard/invoices/new/page.tsx'; n=1; a='ICBjb25zdCBoYW5kbGVTdWJtaXQgPSBhc3luYyAoKSA9PiB7CiAgICBpZiAoIWN1c3RvbWVySWQpIHsgc2V0RXJyb3IoIlBsZWFzZSBzZWxlY3QgYSBjdXN0b21lciIpOyByZXR1cm4gfQo='; r='ICAvLyBEb3VibGUtcG9zdCBndWFyZDogaWdub3JlcyBhIHNlY29uZCBjbGljayB3aGlsZSBwb3N0aW5nLCBhbmQgYWZ0ZXIgYSBzdWNjZXNzZnVsIHBvc3QgdW50aWwgIk5ldyBJbnZvaWNlIiBpcyBwcmVzc2VkLgogIGNvbnN0IGhhbmRsZVN1Ym1pdCA9IGFzeW5jICgpID0+IHsKICAgIGlmIChwb3N0aW5nUmVmLmN1cnJlbnQgfHwgcG9zdGVkUmVmLmN1cnJlbnQpIHJldHVybgogICAgcG9zdGluZ1JlZi5jdXJyZW50ID0gdHJ1ZQogICAgdHJ5IHsgYXdhaXQgc3VibWl0SW52b2ljZSgpIH0gZmluYWxseSB7IHBvc3RpbmdSZWYuY3VycmVudCA9IGZhbHNlIH0KICB9CgogIGNvbnN0IHN1Ym1pdEludm9pY2UgPSBhc3luYyAoKSA9PiB7CiAgICBpZiAoIWN1c3RvbWVySWQpIHsgc2V0RXJyb3IoIlBsZWFzZSBzZWxlY3QgYSBjdXN0b21lciIpOyByZXR1cm4gfQo=' }
    @{ f='src/app/dashboard/invoices/new/page.tsx'; n=1; a='ICAgICAgc2V0U2F2ZWRJbnZvaWNlSWQobmV3SW52b2ljZUlkIHx8IG51bGwpCiAgICAgIHNldEZsYXNoKCJJbnZvaWNlIHNhdmVkIHN1Y2Nlc3NmdWxseS4iICsgd2h0V2FybikK'; r='ICAgICAgcG9zdGVkUmVmLmN1cnJlbnQgPSB0cnVlCiAgICAgIHNldFNhdmVkSW52b2ljZUlkKG5ld0ludm9pY2VJZCB8fCBudWxsKQogICAgICBzZXRGbGFzaCgiSW52b2ljZSBzYXZlZCBzdWNjZXNzZnVsbHkuIiArIHdodFdhcm4pCiAgICAgIHNldFRpbWVvdXQoKCkgPT4geyB0cnkgeyBkb2N1bWVudC5nZXRFbGVtZW50QnlJZCgiaW52LWZsYXNoLWJhciIpPy5zY3JvbGxJbnRvVmlldyh7IGJlaGF2aW9yOiAic21vb3RoIiwgYmxvY2s6ICJzdGFydCIgfSkgfSBjYXRjaCB7fSB9LCAxNTApCg==' }
    @{ f='src/app/dashboard/invoices/new/page.tsx'; n=1; a='PGRpdiBzdHlsZT17eyBiYWNrZ3JvdW5kOiBpc0RhcmsgPyAidmFyKC0tY2FyZCkiIDogIiNFQ0ZERjUiLCBib3JkZXI6IGlzRGFyayA/ICIxcHggc29saWQgIzA2NUY0NiIgOiAiMXB4IHNvbGlkICMxMEI5ODEiLCBjb2xvcjogaXNEYXJrID8gIiM2RUU3QjciIDogIiMwNjVGNDYiLCBwYWRkaW5nOiAiMTBweCAxNHB4IiwgYm9yZGVyUmFkaXVzOiA4LCBtYXJnaW5Cb3R0b206IDEyLCBmb250U2l6ZTogMTMsIGRpc3BsYXk6ICJmbGV4IiwgYWxpZ25JdGVtczogImNlbnRlciIsIGdhcDogOCB9fT4='; r='PGRpdiBpZD0iaW52LWZsYXNoLWJhciIgc3R5bGU9e3sgYmFja2dyb3VuZDogaXNEYXJrID8gInZhcigtLWNhcmQpIiA6ICIjRUNGREY1IiwgYm9yZGVyOiBpc0RhcmsgPyAiMXB4IHNvbGlkICMwNjVGNDYiIDogIjFweCBzb2xpZCAjMTBCOTgxIiwgY29sb3I6IGlzRGFyayA/ICIjNkVFN0I3IiA6ICIjMDY1RjQ2IiwgcGFkZGluZzogIjEwcHggMTRweCIsIGJvcmRlclJhZGl1czogOCwgbWFyZ2luQm90dG9tOiAxMiwgZm9udFNpemU6IDEzLCBkaXNwbGF5OiAiZmxleCIsIGZsZXhXcmFwOiAid3JhcCIsIGFsaWduSXRlbXM6ICJjZW50ZXIiLCBnYXA6IDggfX0+' }
    @{ f='src/app/dashboard/invoices/new/page.tsx'; n=1; a='PEV4dGVybmFsTGluayBzaXplPXsxNH0gLz4gVmlldyBJbnZvaWNlPC9idXR0b24+fQo='; r='PEV4dGVybmFsTGluayBzaXplPXsxNH0gLz4gVmlldyBJbnZvaWNlPC9idXR0b24+fQogICAgICAgICAgICB7c2F2ZWRJbnZvaWNlSWQgJiYgIWVkaXRJZCAmJiA8YnV0dG9uIGNsYXNzTmFtZT0iaW52LWJ0biIgc3R5bGU9e3sgbWFyZ2luTGVmdDogOCB9fSBvbkNsaWNrPXsoKSA9PiB3aW5kb3cubG9jYXRpb24uYXNzaWduKCIvZGFzaGJvYXJkL2ludm9pY2VzL25ldyIpfT4rIE5ldyBJbnZvaWNlPC9idXR0b24+fQo=' }
    @{ f='src/app/dashboard/invoices/new/page.tsx'; n=1; a='b25DbGljaz17aGFuZGxlU3VibWl0fSBkaXNhYmxlZD17c2F2aW5nIHx8IGhhc1N0b2NrRXJyb3JzfT4KICAgICAgICAgICAgICAgICAge3NhdmluZyA/ICJQb3N0aW5nLi4uIiA6IGVkaXRJZCA/ICLwn5K+IFVQREFURSBJbnZvaWNlIiA6ICLwn5K+IFBPU1QgSW52b2ljZSJ9'; r='b25DbGljaz17aGFuZGxlU3VibWl0fSBkaXNhYmxlZD17c2F2aW5nIHx8IGhhc1N0b2NrRXJyb3JzIHx8ICghIXNhdmVkSW52b2ljZUlkICYmICFlZGl0SWQpfT4KICAgICAgICAgICAgICAgICAge3NhdmluZyA/ICJQb3N0aW5nLi4uIiA6IChzYXZlZEludm9pY2VJZCAmJiAhZWRpdElkKSA/ICLinJQgU2F2ZWQiIDogZWRpdElkID8gIvCfkr4gVVBEQVRFIEludm9pY2UiIDogIvCfkr4gUE9TVCBJbnZvaWNlIn0=' }
    @{ f='src/app/dashboard/invoices/new/page.tsx'; n=1; a='b25DbGljaz17aGFuZGxlU3VibWl0fSBkaXNhYmxlZD17c2F2aW5nIHx8IGhhc1N0b2NrRXJyb3JzfT4KICAgICAgICAgICAgICB7c2F2aW5nID8gIlBvc3RpbmcuLi4iIDogIlBPU1QifQ=='; r='b25DbGljaz17aGFuZGxlU3VibWl0fSBkaXNhYmxlZD17c2F2aW5nIHx8IGhhc1N0b2NrRXJyb3JzIHx8ICghIXNhdmVkSW52b2ljZUlkICYmICFlZGl0SWQpfT4KICAgICAgICAgICAgICB7c2F2aW5nID8gIlBvc3RpbmcuLi4iIDogKHNhdmVkSW52b2ljZUlkICYmICFlZGl0SWQpID8gIuKclCBTYXZlZCIgOiAiUE9TVCJ9' }
    @{ f='src/app/dashboard/bills/new/page.tsx'; n=1; a='ICBjb25zdCBbc2F2aW5nLCBzZXRTYXZpbmddID0gdXNlU3RhdGUoZmFsc2UpCg=='; r='ICBjb25zdCBbc2F2aW5nLCBzZXRTYXZpbmddID0gdXNlU3RhdGUoZmFsc2UpCiAgY29uc3QgcG9zdGluZ1JlZiA9IHVzZVJlZihmYWxzZSkgICAvLyBkb3VibGUtcG9zdCBndWFyZDogYSBwb3N0IGlzIGluIHByb2dyZXNzCiAgY29uc3QgcG9zdGVkUmVmID0gdXNlUmVmKGZhbHNlKSAgICAvLyBkb3VibGUtcG9zdCBndWFyZDogdGhpcyBiaWxsIHdhcyBhbHJlYWR5IHBvc3RlZAo=' }
    @{ f='src/app/dashboard/bills/new/page.tsx'; n=1; a='ICBjb25zdCBoYW5kbGVTdWJtaXQgPSBhc3luYyAoKSA9PiB7CiAgICBjb25zdCBkY0Vycm9yID0gZGMudmFsaWRhdGUoaXRlbXMuc29tZSgoaTogYW55KSA9PiBpLnByb2R1Y3RfaWQpKQo='; r='ICAvLyBEb3VibGUtcG9zdCBndWFyZDogaWdub3JlcyBhIHNlY29uZCBjbGljayB3aGlsZSBwb3N0aW5nLCBhbmQgYWZ0ZXIgYSBzdWNjZXNzZnVsIHBvc3QgdW50aWwgIkFkZCBBbm90aGVyIEJpbGwiIGlzIHByZXNzZWQuCiAgY29uc3QgaGFuZGxlU3VibWl0ID0gYXN5bmMgKCkgPT4gewogICAgaWYgKHBvc3RpbmdSZWYuY3VycmVudCB8fCBwb3N0ZWRSZWYuY3VycmVudCkgcmV0dXJuCiAgICBwb3N0aW5nUmVmLmN1cnJlbnQgPSB0cnVlCiAgICB0cnkgeyBhd2FpdCBzdWJtaXRCaWxsKCkgfSBmaW5hbGx5IHsgcG9zdGluZ1JlZi5jdXJyZW50ID0gZmFsc2UgfQogIH0KCiAgY29uc3Qgc3VibWl0QmlsbCA9IGFzeW5jICgpID0+IHsKICAgIGNvbnN0IGRjRXJyb3IgPSBkYy52YWxpZGF0ZShpdGVtcy5zb21lKChpOiBhbnkpID0+IGkucHJvZHVjdF9pZCkpCg==' }
    @{ f='src/app/dashboard/bills/new/page.tsx'; n=1; a='ICAgICAgc2V0U2F2ZWRCaWxsSWQobmV3QmlsbElkKQo='; r='ICAgICAgcG9zdGVkUmVmLmN1cnJlbnQgPSB0cnVlCiAgICAgIHNldFNhdmVkQmlsbElkKG5ld0JpbGxJZCkKICAgICAgc2V0VGltZW91dCgoKSA9PiB7IHRyeSB7IGRvY3VtZW50LmdldEVsZW1lbnRCeUlkKCJiaWxsLWZsYXNoLWJhciIpPy5zY3JvbGxJbnRvVmlldyh7IGJlaGF2aW9yOiAic21vb3RoIiwgYmxvY2s6ICJzdGFydCIgfSkgfSBjYXRjaCB7fSB9LCAxNTApCg==' }
    @{ f='src/app/dashboard/bills/new/page.tsx'; n=1; a='PGRpdiBzdHlsZT17eyBiYWNrZ3JvdW5kOiAidmFyKC0tY2FyZCkiLCBib3JkZXI6ICIxcHggc29saWQgIzA2NUY0NiIsIGNvbG9yOiAiIzZFRTdCNyIsIHBhZGRpbmc6ICIxMHB4IDE0cHgiLCBib3JkZXJSYWRpdXM6IDgsIG1hcmdpbkJvdHRvbTogMTIsIGZvbnRTaXplOiAxMywgZGlzcGxheTogImZsZXgiLCBhbGlnbkl0ZW1zOiAiY2VudGVyIiwgZ2FwOiA4IH19Pg=='; r='PGRpdiBpZD0iYmlsbC1mbGFzaC1iYXIiIHN0eWxlPXt7IGJhY2tncm91bmQ6ICJ2YXIoLS1jYXJkKSIsIGJvcmRlcjogIjFweCBzb2xpZCAjMDY1RjQ2IiwgY29sb3I6ICIjNkVFN0I3IiwgcGFkZGluZzogIjEwcHggMTRweCIsIGJvcmRlclJhZGl1czogOCwgbWFyZ2luQm90dG9tOiAxMiwgZm9udFNpemU6IDEzLCBkaXNwbGF5OiAiZmxleCIsIGZsZXhXcmFwOiAid3JhcCIsIGFsaWduSXRlbXM6ICJjZW50ZXIiLCBnYXA6IDggfX0+' }
    @{ f='src/app/dashboard/bills/new/page.tsx'; n=1; a='ICAgICAgICAgICAgICAgICAgZGlzYWJsZWQ9e3NhdmluZyB8fCBidWRnZXRFcnJvciAhPT0gIiJ9CiAgICAgICAgICAgICAgICA+CiAgICAgICAgICAgICAgICAgIHtzYXZpbmcgPyAiUG9zdGluZy4uLiIgOiBlZGl0SWQgPyAi8J+SviBVUERBVEUgQmlsbCIgOiAi8J+SviBQT1NUIEJpbGwifQ=='; r='ICAgICAgICAgICAgICAgICAgZGlzYWJsZWQ9e3NhdmluZyB8fCBidWRnZXRFcnJvciAhPT0gIiIgfHwgKCEhc2F2ZWRCaWxsSWQgJiYgIWVkaXRJZCl9CiAgICAgICAgICAgICAgICA+CiAgICAgICAgICAgICAgICAgIHtzYXZpbmcgPyAiUG9zdGluZy4uLiIgOiAoc2F2ZWRCaWxsSWQgJiYgIWVkaXRJZCkgPyAi4pyUIFNhdmVkIiA6IGVkaXRJZCA/ICLwn5K+IFVQREFURSBCaWxsIiA6ICLwn5K+IFBPU1QgQmlsbCJ9' }
    @{ f='src/app/dashboard/bills/new/page.tsx'; n=1; a='ICAgICAgICAgICAgICBkaXNhYmxlZD17c2F2aW5nIHx8IGJ1ZGdldEVycm9yICE9PSAiIn0KICAgICAgICAgICAgPgogICAgICAgICAgICAgIHtzYXZpbmcgPyAiUG9zdGluZy4uLiIgOiAiUE9TVCJ9'; r='ICAgICAgICAgICAgICBkaXNhYmxlZD17c2F2aW5nIHx8IGJ1ZGdldEVycm9yICE9PSAiIiB8fCAoISFzYXZlZEJpbGxJZCAmJiAhZWRpdElkKX0KICAgICAgICAgICAgPgogICAgICAgICAgICAgIHtzYXZpbmcgPyAiUG9zdGluZy4uLiIgOiAoc2F2ZWRCaWxsSWQgJiYgIWVkaXRJZCkgPyAi4pyUIFNhdmVkIiA6ICJQT1NUIn0=' }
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
    if ($text.Contains('postedRef')) { Write-Host "STOP: $f already contains postedRef - looks like this fix was already applied. Nothing changed." -ForegroundColor Red; return }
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
$bk = Join-Path (Split-Path $root -Parent) "_backup_postguard_$stamp"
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
    if (-not $check.Contains('postedRef')) { Write-Host "ERROR: verification failed for $f - restore from $bk" -ForegroundColor Red; return }
    Write-Host "  updated: $f" -ForegroundColor Green
}
Write-Host ""
Write-Host "DONE. 2 files updated. Now run:  npm run build   (or your normal deploy) and test as per the checklist." -ForegroundColor Green
