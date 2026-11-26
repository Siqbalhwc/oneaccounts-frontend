# apply_pdf_po_notes.ps1
# Makes the PO number (the "Reference" box, placeholder "Customer PO #") and the Notes appear on the INVOICE PDF.
# Run from the frontend folder (the one with package.json). No SQL needed.
#
# Cause: both values were saved with the invoice but never handed to the PDF, and the PDF had no place for the PO.
#
# What changes (4 existing files, NO new files):
#   src/lib/pdf/invoicePDF.ts            PO shown under the Date at top right ("PO / Ref:"), auto-shrinks/truncates if very long;
#                                        Notes shown in the NOTES & TERMS box as "Notes: ..." (Terms line unchanged)
#   src/app/dashboard/invoices/[id]/page.tsx   passes reference + notes to the PDF (View invoice -> Download PDF)
#   src/app/dashboard/invoices/new/page.tsx    passes reference + notes to the PDF (2 places: save/share PDF and preview PDF)
#   src/app/dashboard/bills/new/page.tsx       passes reference + notes to the bill preview PDF
# Nothing is printed when the PO / Notes box is empty, so old layouts stay the same.
#
# Safe by design: ALL-OR-NOTHING (every text must be found the exact expected number of times, else nothing is written);
# backs up all files OUTSIDE the project first; keeps each file's BOM and line endings; re-reads after writing.
# To undo: copy the 4 files back from the _backup_pdf_po_notes_* folder (one folder up from the frontend folder).

$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json')) -or -not (Test-Path -LiteralPath (Join-Path $root 'src'))) {
    Write-Host "STOP: run this from the frontend folder (the one that contains package.json). Nothing changed." -ForegroundColor Red
    return
}

$edits = @(
  @{ f='src/lib/pdf/invoicePDF.ts'; n=1
     find = @'
  doc.text(data.date,      PW - MR, metaY + 5, { align: "right" })

  const HEADER_H = Math.max(LOGO_Y + LOGO_SIZE + 4, coTaxLine ? infoY - 2 : 0)
'@
     repl = @'
  doc.text(data.date,      PW - MR, metaY + 5, { align: "right" })

  // PO-NOTES-FIX: PO / Reference (customer PO number) printed under the date when entered
  let metaBottom = metaY + 5
  const refText = (data.reference ?? "").trim()
  if (refText) {
    doc.setFont("helvetica", "normal")
    doc.setFontSize(8)
    doc.setTextColor(...MUTED)
    doc.text("PO / Ref:", PW - MR - 36, metaY + 10)
    doc.setFont("helvetica", "bold")
    doc.setTextColor(...DARK)
    let refFs = 8
    doc.setFontSize(refFs)
    while (doc.getTextWidth(refText) > 36 && refFs > 6) { refFs -= 0.5; doc.setFontSize(refFs) }
    let refShown = refText
    if (doc.getTextWidth(refShown) > 36) {
      while (doc.getTextWidth(refShown + "...") > 36 && refShown.length > 3) refShown = refShown.slice(0, -1)
      refShown = refShown + "..."
    }
    // short value: same row as the label; long value: on its own row below
    const refRowY = doc.getTextWidth(refShown) <= 22 ? metaY + 10 : metaY + 14
    doc.text(refShown, PW - MR, refRowY, { align: "right" })
    metaBottom = refRowY
  }

  const HEADER_H = Math.max(LOGO_Y + LOGO_SIZE + 4, coTaxLine ? infoY - 2 : 0, metaBottom + 4)
'@ },
  @{ f='src/lib/pdf/invoicePDF.ts'; n=1
     find = @'
    const termsLines: string[] = [terms]
    if (data.notes) termsLines.push(data.notes)
'@
     repl = @'
    const termsLines: string[] = [terms]
    if (data.notes && String(data.notes).trim()) termsLines.push("Notes: " + String(data.notes).trim())
'@ },
  @{ f='src/app/dashboard/invoices/[id]/page.tsx'; n=1
     find = '      paymentTerms: customer?.payment_terms || null, createdBy:'
     repl = '      reference: invoice.reference || undefined, notes: invoice.notes || null,' + "`n" + '      paymentTerms: customer?.payment_terms || null, createdBy:' },
  @{ f='src/app/dashboard/invoices/new/page.tsx'; n=2
     find = @'
      paymentTerms: selectedCustomer.payment_terms || null,
      items: items.map(i => ({
'@
     repl = @'
      paymentTerms: selectedCustomer.payment_terms || null,
      reference: reference || undefined,
      notes: notes || null,
      items: items.map(i => ({
'@ },
  @{ f='src/app/dashboard/bills/new/page.tsx'; n=1
     find = @'
      showNtnStrn: invOpts.showNtnStrn,
      customerNtn: selectedSupplier.ntn || null,
'@
     repl = @'
      showNtnStrn: invOpts.showNtnStrn,
      reference: reference || undefined,
      notes: notes || null,
      customerNtn: selectedSupplier.ntn || null,
'@ }
)

$files = $edits | ForEach-Object { $_.f } | Select-Object -Unique
$state = @{}

# ---- Step 1: read + apply everything IN MEMORY, check every edit ----
foreach ($f in $files) {
    $path = Join-Path $root ($f -replace '/', '\')
    if (-not (Test-Path -LiteralPath $path)) { Write-Host "STOP: file not found: $f. Nothing changed." -ForegroundColor Red; return }
    $bytes = [IO.File]::ReadAllBytes($path)
    $bom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
    $skip = $(if ($bom) { 3 } else { 0 })
    $raw = (New-Object Text.UTF8Encoding($false)).GetString($bytes, $skip, $bytes.Length - $skip)
    $crlf = ([regex]::Matches($raw, "`r`n")).Count
    $lf   = ([regex]::Matches($raw, "(?<!`r)`n")).Count
    if ($crlf -gt 0 -and $lf -gt 0) { Write-Host "STOP: $f has mixed line endings. Nothing changed." -ForegroundColor Red; return }
    $text = $raw -replace "`r`n", "`n"
    if ($text.Contains('PO-NOTES-FIX') -or $text.Contains('reference: reference || undefined') -or $text.Contains('reference: invoice.reference || undefined')) {
        Write-Host "STOP: $f already contains this fix. Nothing changed." -ForegroundColor Red; return }
    $state[$f] = @{ path = $path; bom = $bom; crlf = ($crlf -gt 0); text = $text }
}
foreach ($e in $edits) {
    $fnd = ($e.find -replace "`r`n", "`n"); $rep = ($e.repl -replace "`r`n", "`n")
    $c = ([regex]::Matches($state[$e.f].text, [regex]::Escape($fnd))).Count
    if ($c -ne $e.n) { Write-Host "STOP: in $($e.f) expected text found $c time(s) (need exactly $($e.n)). Nothing changed." -ForegroundColor Red; return }
    $state[$e.f].text = $state[$e.f].text.Replace($fnd, $rep)
}

# ---- Step 2: backup OUTSIDE the project, then write ----
$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$bdir = Join-Path (Split-Path $root -Parent) "_backup_pdf_po_notes_$stamp"
New-Item -ItemType Directory -Path $bdir | Out-Null
foreach ($f in $files) {
    $dest = Join-Path $bdir ($f -replace '[\\/]', '__')
    Copy-Item -LiteralPath $state[$f].path -Destination $dest
}
foreach ($f in $files) {
    $s = $state[$f]
    $out = $s.text
    if ($s.crlf) { $out = $out -replace "`n", "`r`n" }
    $enc = New-Object Text.UTF8Encoding($s.bom)
    [IO.File]::WriteAllBytes($s.path, $enc.GetPreamble() + $enc.GetBytes($out))
}

# ---- Step 3: verify by re-reading ----
$ok = $true
foreach ($e in $edits) {
    $chk = ([IO.File]::ReadAllText($state[$e.f].path)) -replace "`r`n", "`n"
    $rep = ($e.repl -replace "`r`n", "`n")
    if (-not $chk.Contains($rep)) { $ok = $false }
}
if ($ok) {
    Write-Host "DONE. PO / Ref and Notes now print on the invoice PDF. Backup: $bdir" -ForegroundColor Green
    Write-Host "Next: run  npm run build  (or your normal deploy). Test: open an invoice that has a PO and Notes -> Download PDF." -ForegroundColor Yellow
} else {
    foreach ($f in $files) { Copy-Item -LiteralPath (Join-Path $bdir ($f -replace '[\\/]', '__')) -Destination $state[$f].path -Force }
    Write-Host "STOP: verification failed, all original files restored." -ForegroundColor Red
}
