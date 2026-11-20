# apply_alt_name.ps1 - Product "Alt Name / SKU" (optional text) : product form, product list, SALES INVOICE PDF.
# RUN ORDER: (1) run alt_name_stage1.sql in Supabase FIRST  (2) then run this script from the frontend folder (the one with package.json).
#
# Changes 5 existing files, adds NO new files, touches nothing else:
#   products/new/page.tsx      - new optional field "Alt Name / SKU" (Add + Edit)
#   products/page.tsx          - extra column (desktop) / extra line (mobile card) - only when a product on the page has a value
#   invoices/new/page.tsx      - passes the value to the invoice PDF
#   invoices/[id]/page.tsx     - passes the value to the invoice PDF
#   lib/pdf/invoicePDF.ts      - extra column only when at least one invoice line has a value (otherwise PDF is exactly as before)
#
# Safe by design: ALL-OR-NOTHING (if any expected text is not found exactly as expected, nothing is written);
# backs up the 5 files OUTSIDE the project first; keeps each file's own line endings / BOM; re-reads after writing.
# To undo: copy the 5 files back from the _backup_altname_* folder (one folder up from the frontend folder).

$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json')) -or -not (Test-Path -LiteralPath (Join-Path $root 'src'))) {
    Write-Host "STOP: run this from the frontend folder (the one that contains package.json). Nothing changed." -ForegroundColor Red
    return
}

function D([string]$b64) { return [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b64)) }

# each edit: file, expected-count, text-to-find (base64), replacement (base64)
$edits = @(
    @{ f='src/app/dashboard/products/new/page.tsx'; n=1; a='ICBjb25zdCBbdW5pdCwgc2V0VW5pdF0gPSB1c2VTdGF0ZSgiUENTIikK'; r='ICBjb25zdCBbYWx0TmFtZSwgc2V0QWx0TmFtZV0gPSB1c2VTdGF0ZSgiIikKICBjb25zdCBbdW5pdCwgc2V0VW5pdF0gPSB1c2VTdGF0ZSgiUENTIikK' }
    @{ f='src/app/dashboard/products/new/page.tsx'; n=1; a='ICAgICAgICAgIHNldFVuaXQocHJvZHVjdC51bml0IHx8ICJQQ1MiKQo='; r='ICAgICAgICAgIHNldFVuaXQocHJvZHVjdC51bml0IHx8ICJQQ1MiKQogICAgICAgICAgc2V0QWx0TmFtZShwcm9kdWN0LmFsdF9uYW1lIHx8ICIiKQo=' }
    @{ f='src/app/dashboard/products/new/page.tsx'; n=1; a='ICAgICAgdW5pdDogdW5pdCwK'; r='ICAgICAgdW5pdDogdW5pdCwKICAgICAgYWx0X25hbWU6IGFsdE5hbWUudHJpbSgpIHx8IG51bGwsCg==' }
    @{ f='src/app/dashboard/products/new/page.tsx'; n=1; a='ICAgICAgc2V0Q2F0ZWdvcnkoIiIpCg=='; r='ICAgICAgc2V0Q2F0ZWdvcnkoIiIpCiAgICAgIHNldEFsdE5hbWUoIiIpCg==' }
    @{ f='src/app/dashboard/products/new/page.tsx'; n=1; a='PGlucHV0IGNsYXNzTmFtZT0iaW5wdXQiIHZhbHVlPXtuYW1lfSBvbkNoYW5nZT17ZSA9PiBzZXROYW1lKGUudGFyZ2V0LnZhbHVlKX0gcGxhY2Vob2xkZXI9ImUuZy4gV2lkZ2V0IEEiIC8+Cg=='; r='PGlucHV0IGNsYXNzTmFtZT0iaW5wdXQiIHZhbHVlPXtuYW1lfSBvbkNoYW5nZT17ZSA9PiBzZXROYW1lKGUudGFyZ2V0LnZhbHVlKX0gcGxhY2Vob2xkZXI9ImUuZy4gV2lkZ2V0IEEiIC8+CiAgICAgICAgICAgIDwvZGl2PgoKICAgICAgICAgICAgPGRpdiBzdHlsZT17eyBtYXJnaW5Cb3R0b206IDE2IH19PgogICAgICAgICAgICAgIDxsYWJlbCBjbGFzc05hbWU9ImxhYmVsIj5BbHQgTmFtZSAvIFNLVSAob3B0aW9uYWwpPC9sYWJlbD4KICAgICAgICAgICAgICA8aW5wdXQgY2xhc3NOYW1lPSJpbnB1dCIgdmFsdWU9e2FsdE5hbWV9IG9uQ2hhbmdlPXtlID0+IHNldEFsdE5hbWUoZS50YXJnZXQudmFsdWUpfSBwbGFjZWhvbGRlcj0iZS5nLiBTS1UtMTIzNCBvciBhbnkgb3RoZXIgbmFtZSIgbWF4TGVuZ3RoPXsxMDB9IC8+Cg==' }
    @{ f='src/app/dashboard/products/page.tsx'; n=1; a='ICBjYXRlZ29yeTogc3RyaW5nIHwgbnVsbAo='; r='ICBjYXRlZ29yeTogc3RyaW5nIHwgbnVsbAogIGFsdF9uYW1lPzogc3RyaW5nIHwgbnVsbAo=' }
    @{ f='src/app/dashboard/products/page.tsx'; n=1; a='ICBjb25zdCBjb2xDb3VudCA9IGlzQ29uc3RydWN0aW9uID8gOCA6IDEwCg=='; r='ICAvLyBPcHRpb25hbCAiQWx0IE5hbWUgLyBTS1UiIGNvbHVtbjogb25seSBhcHBlYXJzIHdoZW4gYXQgbGVhc3Qgb25lIHByb2R1Y3Qgb24gdGhpcyBwYWdlIGhhcyBhIHZhbHVlLgogIGNvbnN0IGhhc0FsdCA9IHByb2R1Y3RzLnNvbWUocCA9PiAhIShwLmFsdF9uYW1lICYmIHAuYWx0X25hbWUudHJpbSgpKSkKICBjb25zdCBjb2xDb3VudCA9IChpc0NvbnN0cnVjdGlvbiA/IDggOiAxMCkgKyAoaGFzQWx0ID8gMSA6IDApCg==' }
    @{ f='src/app/dashboard/products/page.tsx'; n=1; a='ICAgICAgICAgICAgICA8Y29sIHN0eWxlPXt7IG1pbldpZHRoOiAiMjUwcHgiIH19IC8+Cg=='; r='ICAgICAgICAgICAgICA8Y29sIHN0eWxlPXt7IG1pbldpZHRoOiAiMjUwcHgiIH19IC8+CiAgICAgICAgICAgICAge2hhc0FsdCAmJiA8Y29sIHN0eWxlPXt7IG1pbldpZHRoOiAiMTQwcHgiIH19IC8+fQo=' }
    @{ f='src/app/dashboard/products/page.tsx'; n=1; a='PFNvcnRUaCBmaWVsZD0ibmFtZSIgc3R5bGU9e3sgdGV4dEFsaWduOiAibGVmdCIgfX0+TmFtZTwvU29ydFRoPgo='; r='PFNvcnRUaCBmaWVsZD0ibmFtZSIgc3R5bGU9e3sgdGV4dEFsaWduOiAibGVmdCIgfX0+TmFtZTwvU29ydFRoPgogICAgICAgICAgICAgICAge2hhc0FsdCAmJiA8dGggc3R5bGU9e3sgLi4udGhTdHlsZSwgdGV4dEFsaWduOiAibGVmdCIgfX0+QWx0IE5hbWUgLyBTS1U8L3RoPn0K' }
    @{ f='src/app/dashboard/products/page.tsx'; n=1; a='e3Byb2QubmFtZX08L3RkPgo='; r='e3Byb2QubmFtZX08L3RkPgogICAgICAgICAgICAgICAgICAgICAge2hhc0FsdCAmJiA8dGQgc3R5bGU9e3sgLi4udGRTdHlsZSwgd2hpdGVTcGFjZTogIm5vd3JhcCIgfX0+e3Byb2QuYWx0X25hbWUgfHwgIi0ifTwvdGQ+fQo=' }
    @{ f='src/app/dashboard/products/page.tsx'; n=1; a='ICAgICAgICAgICAgICAgICAgICAgIDxkaXYgY2xhc3NOYW1lPSJwcm9kLWNhcmQtY29kZSI+e3Byb2QuY29kZX08L2Rpdj4K'; r='ICAgICAgICAgICAgICAgICAgICAgIDxkaXYgY2xhc3NOYW1lPSJwcm9kLWNhcmQtY29kZSI+e3Byb2QuY29kZX08L2Rpdj4KICAgICAgICAgICAgICAgICAgICAgIHtwcm9kLmFsdF9uYW1lICYmIHByb2QuYWx0X25hbWUudHJpbSgpICYmIDxkaXYgc3R5bGU9e3sgZm9udFNpemU6IDEyLCBjb2xvcjogInZhcigtLXRleHQtbXV0ZWQpIiwgbWFyZ2luVG9wOiAyIH19Pntwcm9kLmFsdF9uYW1lfTwvZGl2Pn0K' }
    @{ f='src/lib/pdf/invoicePDF.ts'; n=1; a='ICBwcm9kdWN0X25hbWU/OiBzdHJpbmcK'; r='ICBwcm9kdWN0X25hbWU/OiBzdHJpbmcKICBhbHRfbmFtZT86ICAgICBzdHJpbmcgfCBudWxsCg==' }
    @{ f='src/lib/pdf/invoicePDF.ts'; n=1; a='ICBjb25zdCBoYXNUYXggPSBkYXRhLnRvdGFsVGF4ICYmIGRhdGEudG90YWxUYXggPiAwCg=='; r='ICBjb25zdCBoYXNUYXggPSBkYXRhLnRvdGFsVGF4ICYmIGRhdGEudG90YWxUYXggPiAwCiAgLy8gT3B0aW9uYWwgIkFsdCBOYW1lIC8gU0tVIiBjb2x1bW46IG9ubHkgd2hlbiBhdCBsZWFzdCBvbmUgbGluZSBoYXMgYSB2YWx1ZS4KICBjb25zdCBoYXNBbHQgPSBkYXRhLml0ZW1zLnNvbWUoaSA9PiAhIShpLmFsdF9uYW1lICYmIFN0cmluZyhpLmFsdF9uYW1lKS50cmltKCkpKQo=' }
    @{ f='src/lib/pdf/invoicePDF.ts'; n=1; a='ICBjb25zdCBDT0xfVEFYX1cgID0gaGFzVGF4ID8gQ09MX0FNVF9XIDogMAogIGNvbnN0IENPTF9QUklDRV9XID0gaGFzVGF4ID8gMjYgOiAzMgogIGNvbnN0IENPTF9RVFlfVyAgPSAxNgogIGNvbnN0IENPTF9ERVNDX1cgPSBDVyAtIENPTF9JTUdfVyAtIENPTF9OVU1fVyAtIENPTF9RVFlfVyAtIENPTF9QUklDRV9XIC0gQ09MX1RBWF9XIC0gQ09MX0FNVF9XCg=='; r='ICAvLyBXaXRoIHRoZSBvcHRpb25hbCBBbHQgTmFtZSAvIFNLVSBjb2x1bW4sIHRoZSBudW1iZXIgY29sdW1ucyBhcmUgbWFkZSBzbGlnaHRseSBuYXJyb3dlciB0byBtYWtlIHJvb20KICAvLyAoQ09MX0FNVF9XIGl0c2VsZiBpcyB1bnRvdWNoZWQgYmVjYXVzZSB0aGUgdG90YWxzIGJsb2NrIGJlbG93IHVzZXMgaXQpLgogIGNvbnN0IENPTF9BTFRfVyAgID0gaGFzQWx0ID8gMjggOiAwCiAgY29uc3QgQ09MX0FNVENfVyAgPSBoYXNBbHQgPyAzMCA6IENPTF9BTVRfVyAgIC8vIEFtb3VudCBjb2x1bW4gd2lkdGggaW5zaWRlIHRoZSB0YWJsZQogIGNvbnN0IENPTF9UQVhfVyAgID0gaGFzVGF4ID8gKGhhc0FsdCA/IDI0IDogQ09MX0FNVF9XKSA6IDAKICBjb25zdCBDT0xfUFJJQ0VfVyA9IGhhc1RheCA/IChoYXNBbHQgPyAyMiA6IDI2KSA6IChoYXNBbHQgPyAyNiA6IDMyKQogIGNvbnN0IENPTF9RVFlfVyAgID0gaGFzQWx0ID8gMTQgOiAxNgogIGNvbnN0IENPTF9ERVNDX1cgID0gQ1cgLSBDT0xfSU1HX1cgLSBDT0xfTlVNX1cgLSBDT0xfQUxUX1cgLSBDT0xfUVRZX1cgLSBDT0xfUFJJQ0VfVyAtIENPTF9UQVhfVyAtIENPTF9BTVRDX1cK' }
    @{ f='src/lib/pdf/invoicePDF.ts'; n=1; a='ICBzZXBYICs9IENPTF9ERVNDX1cKICBkb2MubGluZShzZXBYLCB0YWJsZVksIHNlcFgsIHRhYmxlWSArIEhFQURFUl9ST1dfSCkK'; r='ICBzZXBYICs9IENPTF9ERVNDX1cKICBkb2MubGluZShzZXBYLCB0YWJsZVksIHNlcFgsIHRhYmxlWSArIEhFQURFUl9ST1dfSCkKICBpZiAoaGFzQWx0KSB7CiAgICBzZXBYICs9IENPTF9BTFRfVwogICAgZG9jLmxpbmUoc2VwWCwgdGFibGVZLCBzZXBYLCB0YWJsZVkgKyBIRUFERVJfUk9XX0gpCiAgfQo=' }
    @{ f='src/lib/pdf/invoicePDF.ts'; n=1; a='ICBjb25zdCBxdHlDZW50ZXJYICAgPSBNTCArIENPTF9JTUdfVyArIENPTF9OVU1fVyArIENPTF9ERVNDX1cgKyBDT0xfUVRZX1cgLyAyCiAgY29uc3QgcHJpY2VDZW50ZXJYID0gTUwgKyBDT0xfSU1HX1cgKyBDT0xfTlVNX1cgKyBDT0xfREVTQ19XICsgQ09MX1FUWV9XICsgQ09MX1BSSUNFX1cgLyAyCiAgY29uc3QgdGF4Q2VudGVyWCAgID0gaGFzVGF4ID8gTUwgKyBDT0xfSU1HX1cgKyBDT0xfTlVNX1cgKyBDT0xfREVTQ19XICsgQ09MX1FUWV9XICsgQ09MX1BSSUNFX1cgKyBDT0xfVEFYX1cgLyAyIDogMAogIGNvbnN0IGFtdENlbnRlclggICA9IGhhc1RheAogICAgPyBNTCArIENPTF9JTUdfVyArIENPTF9OVU1fVyArIENPTF9ERVNDX1cgKyBDT0xfUVRZX1cgKyBDT0xfUFJJQ0VfVyArIENPTF9UQVhfVyArIENPTF9BTVRfVyAvIDIKICAgIDogTUwgKyBDT0xfSU1HX1cgKyBDT0xfTlVNX1cgKyBDT0xfREVTQ19XICsgQ09MX1FUWV9XICsgQ09MX1BSSUNFX1cgKyBDT0xfQU1UX1cgLyAyCg=='; r='ICBjb25zdCBhbHRDZW50ZXJYICAgPSBNTCArIENPTF9JTUdfVyArIENPTF9OVU1fVyArIENPTF9ERVNDX1cgKyBDT0xfQUxUX1cgLyAyCiAgY29uc3QgcXR5Q2VudGVyWCAgID0gTUwgKyBDT0xfSU1HX1cgKyBDT0xfTlVNX1cgKyBDT0xfREVTQ19XICsgQ09MX0FMVF9XICsgQ09MX1FUWV9XIC8gMgogIGNvbnN0IHByaWNlQ2VudGVyWCA9IE1MICsgQ09MX0lNR19XICsgQ09MX05VTV9XICsgQ09MX0RFU0NfVyArIENPTF9BTFRfVyArIENPTF9RVFlfVyArIENPTF9QUklDRV9XIC8gMgogIGNvbnN0IHRheENlbnRlclggICA9IGhhc1RheCA/IE1MICsgQ09MX0lNR19XICsgQ09MX05VTV9XICsgQ09MX0RFU0NfVyArIENPTF9BTFRfVyArIENPTF9RVFlfVyArIENPTF9QUklDRV9XICsgQ09MX1RBWF9XIC8gMiA6IDAKICBjb25zdCBhbXRDZW50ZXJYICAgPSBoYXNUYXgKICAgID8gTUwgKyBDT0xfSU1HX1cgKyBDT0xfTlVNX1cgKyBDT0xfREVTQ19XICsgQ09MX0FMVF9XICsgQ09MX1FUWV9XICsgQ09MX1BSSUNFX1cgKyBDT0xfVEFYX1cgKyBDT0xfQU1UQ19XIC8gMgogICAgOiBNTCArIENPTF9JTUdfVyArIENPTF9OVU1fVyArIENPTF9ERVNDX1cgKyBDT0xfQUxUX1cgKyBDT0xfUVRZX1cgKyBDT0xfUFJJQ0VfVyArIENPTF9BTVRDX1cgLyAyCg==' }
    @{ f='src/lib/pdf/invoicePDF.ts'; n=1; a='ICBkb2MudGV4dCgiRGVzY3JpcHRpb24iLCBkZXNjTGVmdFgsICBoZWFkZXJUZXh0WSwgeyBhbGlnbjogImxlZnQiIH0pCg=='; r='ICBkb2MudGV4dCgiRGVzY3JpcHRpb24iLCBkZXNjTGVmdFgsICBoZWFkZXJUZXh0WSwgeyBhbGlnbjogImxlZnQiIH0pCiAgaWYgKGhhc0FsdCkgZG9jLnRleHQoIkFsdCBOYW1lIC8gU0tVIiwgYWx0Q2VudGVyWCwgaGVhZGVyVGV4dFksIHsgYWxpZ246ICJjZW50ZXIiIH0pCg==' }
    @{ f='src/lib/pdf/invoicePDF.ts'; n=1; a='ICAgICAgZGVzYywKICAgICAgZm10UXR5KGl0ZW0ucXR5KSwK'; r='ICAgICAgZGVzYywKICAgICAgLi4uKGhhc0FsdCA/IFtTdHJpbmcoaXRlbS5hbHRfbmFtZSA/PyAiIikudHJpbSgpXSA6IFtdKSwKICAgICAgZm10UXR5KGl0ZW0ucXR5KSwK' }
    @{ f='src/lib/pdf/invoicePDF.ts'; n=1; a='ICAgIDM6IHsgY2VsbFdpZHRoOiBDT0xfUVRZX1csIGhhbGlnbjogImNlbnRlciIgfSwKICAgIDQ6IHsgY2VsbFdpZHRoOiBDT0xfUFJJQ0VfVywgaGFsaWduOiAicmlnaHQiIH0sCiAgfQogIGlmIChoYXNUYXgpIHsKICAgIGNvbHVtblN0eWxlc1s1XSA9IHsgY2VsbFdpZHRoOiBDT0xfVEFYX1csIGhhbGlnbjogInJpZ2h0IiB9CiAgICBjb2x1bW5TdHlsZXNbNl0gPSB7IGNlbGxXaWR0aDogQ09MX0FNVF9XLCBoYWxpZ246ICJyaWdodCIsIGZvbnRTdHlsZTogImJvbGQiIH0KICB9IGVsc2UgewogICAgY29sdW1uU3R5bGVzWzVdID0geyBjZWxsV2lkdGg6IENPTF9BTVRfVywgaGFsaWduOiAicmlnaHQiLCBmb250U3R5bGU6ICJib2xkIiB9CiAgfQo='; r='ICB9CiAgbGV0IGNpID0gMwogIGlmIChoYXNBbHQpIGNvbHVtblN0eWxlc1tjaSsrXSA9IHsgY2VsbFdpZHRoOiBDT0xfQUxUX1csIGhhbGlnbjogImxlZnQiLCBmb250U2l6ZTogNy41IH0KICBjb2x1bW5TdHlsZXNbY2krK10gPSB7IGNlbGxXaWR0aDogQ09MX1FUWV9XLCBoYWxpZ246ICJjZW50ZXIiIH0KICBjb2x1bW5TdHlsZXNbY2krK10gPSB7IGNlbGxXaWR0aDogQ09MX1BSSUNFX1csIGhhbGlnbjogInJpZ2h0IiB9CiAgaWYgKGhhc1RheCkgY29sdW1uU3R5bGVzW2NpKytdID0geyBjZWxsV2lkdGg6IENPTF9UQVhfVywgaGFsaWduOiAicmlnaHQiIH0KICBjb2x1bW5TdHlsZXNbY2krK10gPSB7IGNlbGxXaWR0aDogQ09MX0FNVENfVywgaGFsaWduOiAicmlnaHQiLCBmb250U3R5bGU6ICJib2xkIiB9Cg==' }
    @{ f='src/app/dashboard/invoices/[id]/page.tsx'; n=1; a='ICBwcm9kdWN0X2ltYWdlPzogc3RyaW5nIHwgbnVsbAo='; r='ICBwcm9kdWN0X2ltYWdlPzogc3RyaW5nIHwgbnVsbAogIHByb2R1Y3RfYWx0X25hbWU/OiBzdHJpbmcgfCBudWxsCg==' }
    @{ f='src/app/dashboard/invoices/[id]/page.tsx'; n=1; a='LnNlbGVjdCgiaWQsIGNvZGUsIG5hbWUsIGltYWdlX3BhdGgiKS5pbigiaWQiLCBwcm9kdWN0SWRzKQ=='; r='LnNlbGVjdCgiaWQsIGNvZGUsIG5hbWUsIGltYWdlX3BhdGgsIGFsdF9uYW1lIikuaW4oImlkIiwgcHJvZHVjdElkcyk=' }
    @{ f='src/app/dashboard/invoices/[id]/page.tsx'; n=1; a='cHJvZHVjdF9pbWFnZTogcHJvZD8uaW1hZ2VfcGF0aCB8fCBudWxsIH0='; r='cHJvZHVjdF9pbWFnZTogcHJvZD8uaW1hZ2VfcGF0aCB8fCBudWxsLCBwcm9kdWN0X2FsdF9uYW1lOiBwcm9kPy5hbHRfbmFtZSB8fCBudWxsIH0=' }
    @{ f='src/app/dashboard/invoices/[id]/page.tsx'; n=1; a='dG90YWw6IGl0ZW0udG90YWwgfHwgMCwgaW1hZ2VfcGF0aDogaXRlbS5wcm9kdWN0X2ltYWdlIHx8IG51bGws'; r='dG90YWw6IGl0ZW0udG90YWwgfHwgMCwgaW1hZ2VfcGF0aDogaXRlbS5wcm9kdWN0X2ltYWdlIHx8IG51bGwsIGFsdF9uYW1lOiBpdGVtLnByb2R1Y3RfYWx0X25hbWUgfHwgbnVsbCw=' }
    @{ f='src/app/dashboard/invoices/new/page.tsx'; n=1; a='LnNlbGVjdCgiaWQsY29kZSxuYW1lLHNhbGVfcHJpY2UsY29zdF9wcmljZSxxdHlfb25faGFuZCxpbWFnZV9wYXRoLGRlZmF1bHRfdGF4X2NvZGVfaWQiKQ=='; r='LnNlbGVjdCgiaWQsY29kZSxuYW1lLHNhbGVfcHJpY2UsY29zdF9wcmljZSxxdHlfb25faGFuZCxpbWFnZV9wYXRoLGRlZmF1bHRfdGF4X2NvZGVfaWQsYWx0X25hbWUiKQ==' }
    @{ f='src/app/dashboard/invoices/new/page.tsx'; n=1; a='LnNlbGVjdCgiKiwgcHJvZHVjdHMobmFtZSwgaW1hZ2VfcGF0aCkiKQ=='; r='LnNlbGVjdCgiKiwgcHJvZHVjdHMobmFtZSwgaW1hZ2VfcGF0aCwgYWx0X25hbWUpIik=' }
    @{ f='src/app/dashboard/invoices/new/page.tsx'; n=1; a='ICAgICAgICAgICAgICAgIHByb2R1Y3RfaW1hZ2U6IGl0ZW0ucHJvZHVjdHM/LmltYWdlX3BhdGggfHwgbnVsbCwK'; r='ICAgICAgICAgICAgICAgIHByb2R1Y3RfaW1hZ2U6IGl0ZW0ucHJvZHVjdHM/LmltYWdlX3BhdGggfHwgbnVsbCwKICAgICAgICAgICAgICAgIHByb2R1Y3RfYWx0X25hbWU6IGl0ZW0ucHJvZHVjdHM/LmFsdF9uYW1lIHx8IG51bGwsCg==' }
    @{ f='src/app/dashboard/invoices/new/page.tsx'; n=1; a='ICAgICAgcHJvZHVjdF9pbWFnZTogcHJvZC5pbWFnZV9wYXRoIHx8IG51bGwsCg=='; r='ICAgICAgcHJvZHVjdF9pbWFnZTogcHJvZC5pbWFnZV9wYXRoIHx8IG51bGwsCiAgICAgIHByb2R1Y3RfYWx0X25hbWU6IHByb2QuYWx0X25hbWUgfHwgbnVsbCwK' }
    @{ f='src/app/dashboard/invoices/new/page.tsx'; n=2; a='ICAgICAgICBpbWFnZV9wYXRoOiBpLnByb2R1Y3RfaW1hZ2UgfHwgbnVsbCwK'; r='ICAgICAgICBpbWFnZV9wYXRoOiBpLnByb2R1Y3RfaW1hZ2UgfHwgbnVsbCwKICAgICAgICBhbHRfbmFtZTogaS5wcm9kdWN0X2FsdF9uYW1lIHx8IG51bGwsCg==' }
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
    if ($text.Contains('alt_name')) { Write-Host "STOP: $f already contains alt_name - looks like this fix was already applied. Nothing changed." -ForegroundColor Red; return }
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
$bk = Join-Path (Split-Path $root -Parent) "_backup_altname_$stamp"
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
    if (-not $check.Contains('alt_name')) { Write-Host "ERROR: verification failed for $f - restore from $bk" -ForegroundColor Red; return }
    Write-Host "  updated: $f" -ForegroundColor Green
}
Write-Host ""
Write-Host "DONE. 5 files updated. Now run:  npm run build   (or your normal deploy) and test as per the checklist." -ForegroundColor Green
