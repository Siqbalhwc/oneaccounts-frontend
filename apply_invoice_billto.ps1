# apply_invoice_billto.ps1
# Invoice PDF: (1) clean, professional BILL TO block, (2) company NTN / STRN printed clearly (bold, dark) when the logo/letterhead is hidden.
# Run from the frontend folder (the one with package.json). No SQL needed.
#
# BILL TO now reads:  Customer name (bold, wraps if long)
#                     Address (tidied, wrapped)
#                     Phone: ...   /   Email: ...   (only the ones that exist)
#                     NTN: ... STRN: ...  (bold, only when NTN/STRN option is on)
# Old look used "- " bullets, phone before address and pale small text.
#
# What changes: 1 existing file  src/lib/pdf/invoicePDF.ts  (4 small edits). Page size, colours, table, totals untouched.
# Safe by design: ALL-OR-NOTHING, backup OUTSIDE the project, keeps BOM / line endings, re-reads after writing.
# To undo: copy invoicePDF.ts back from the _backup_invoice_billto_* folder (one folder up).

$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json')) -or -not (Test-Path -LiteralPath (Join-Path $root 'src'))) {
    Write-Host "STOP: run this from the frontend folder (the one that contains package.json). Nothing changed." -ForegroundColor Red
    return
}
$marker = 'BILLTO-CLEAN'
$tag = 'invoice_billto'
$doneMsg = 'Invoice PDF has the new customer block and clearer company NTN/STRN.'
$testMsg = 'Test: open an invoice > Download PDF (try one with a long customer name, and one with hide-logo on).'

$newfiles = @()
$edits = @(
  @{ f='src/lib/pdf/invoicePDF.ts'; n=1
     find = @'
  if (coTaxLine) { doc.text(coTaxLine, textX, infoY); infoY += 4 }
'@
     repl = @'
  if (coTaxLine) {
    // BILLTO-CLEAN: when our own letterhead is used, the company NTN / STRN is the only line printed here, so make it clear and readable
    if (data.hideLogo) { doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.setTextColor(...DARK) }
    doc.text(coTaxLine, textX, infoY); infoY += 4
  }
'@ },
  @{ f='src/lib/pdf/invoicePDF.ts'; n=1
     find = @'
  doc.text(data.customerName || "", ML, Y)
'@
     repl = @'
  // BILLTO-CLEAN: a long customer name wraps instead of running into AMOUNT DUE
  const custNameLines: string[] = doc.splitTextToSize((data.customerName || "").trim(), CW * 0.58)
  doc.text(custNameLines, ML, Y)
'@ },
  @{ f='src/lib/pdf/invoicePDF.ts'; n=1
     find = @'
  doc.text(pkr(data.balanceDue), PW - MR, Y, { align: "right" })

  Y += 5

  const phone
'@
     repl = @'
  doc.text(pkr(data.balanceDue), PW - MR, Y, { align: "right" })

  Y += 5 + (custNameLines.length - 1) * 5.3

  const phone
'@ },
  @{ f='src/lib/pdf/invoicePDF.ts'; n=1
     find = @'
  const phone = (data.customerPhone ?? "").trim()
  if (phone) {
    doc.setFont("helvetica", "normal")
    doc.setFontSize(9)
    doc.setTextColor(...MUTED)
    doc.text("- " + phone, ML, Y)
    Y += 4.5
  }

  const address = (data.customerAddress ?? "").trim()
  if (address) {
    doc.setFont("helvetica", "normal")
    doc.setFontSize(9)
    doc.setTextColor(...MUTED)
    const addrLines = doc.splitTextToSize("- " + address, CW * 0.55)
    doc.text(addrLines, ML, Y)
    Y += addrLines.length * 4.5
  }

  const email = (data.customerEmail ?? "").trim()
  if (email) {
    doc.setFont("helvetica", "normal")
    doc.setFontSize(9)
    doc.setTextColor(...MUTED)
    doc.text("- " + email, ML, Y)
    Y += 4.5
  }

  const partyTaxLine = data.showNtnStrn ? taxText(data.customerNtn, data.customerStrn) : ""
  if (partyTaxLine) {
    doc.setFont("helvetica", "normal")
    doc.setFontSize(9)
    doc.setTextColor(...MUTED)
    doc.text("- " + partyTaxLine, ML, Y)
    Y += 4.5
  }
'@
     repl = @'
  // BILLTO-CLEAN: stacked customer block - address, then phone / email, then NTN / STRN (no dash bullets)
  const BT_GREY: [number, number, number] = [71, 85, 105]
  const address = (data.customerAddress ?? "").replace(/\s*[\r\n]+\s*/g, ", ").replace(/\s{2,}/g, " ").replace(/,(\s*,)+/g, ",").trim()
  if (address) {
    doc.setFont("helvetica", "normal")
    doc.setFontSize(9)
    doc.setTextColor(...BT_GREY)
    const addrLines = doc.splitTextToSize(address, CW * 0.55)
    doc.text(addrLines, ML, Y)
    Y += addrLines.length * 4.4
  }

  const phone = (data.customerPhone ?? "").trim()
  if (phone) {
    doc.setFont("helvetica", "normal")
    doc.setFontSize(9)
    doc.setTextColor(...BT_GREY)
    doc.text("Phone: " + phone, ML, Y)
    Y += 4.4
  }

  const email = (data.customerEmail ?? "").trim()
  if (email) {
    doc.setFont("helvetica", "normal")
    doc.setFontSize(9)
    doc.setTextColor(...BT_GREY)
    doc.text("Email: " + email, ML, Y)
    Y += 4.4
  }

  const partyTaxLine = data.showNtnStrn ? taxText(data.customerNtn, data.customerStrn) : ""
  if (partyTaxLine) {
    doc.setFont("helvetica", "bold")
    doc.setFontSize(9)
    doc.setTextColor(...DARK)
    doc.text(partyTaxLine, ML, Y)
    Y += 4.8
  }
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
    if ($text.Contains($marker)) { Write-Host "STOP: $f already contains this fix. Nothing changed." -ForegroundColor Red; return }
    $state[$f] = @{ path = $path; bom = $bom; crlf = ($crlf -gt 0); text = $text }
}
foreach ($nf in $newfiles) {
    if (Test-Path -LiteralPath (Join-Path $root ($nf.f -replace '/', '\'))) { Write-Host "STOP: $($nf.f) already exists. Nothing changed." -ForegroundColor Red; return }
}
foreach ($e in $edits) {
    $fnd = ($e.find -replace "`r`n", "`n"); $rep = ($e.repl -replace "`r`n", "`n")
    $c = ([regex]::Matches($state[$e.f].text, [regex]::Escape($fnd))).Count
    if ($c -ne $e.n) { Write-Host "STOP: in $($e.f) expected text found $c time(s) (need exactly $($e.n)). Nothing changed." -ForegroundColor Red; return }
    $state[$e.f].text = $state[$e.f].text.Replace($fnd, $rep)
}

# ---- Step 2: backup OUTSIDE the project, then write ----
$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$bdir = Join-Path (Split-Path $root -Parent) "_backup_${tag}_$stamp"
New-Item -ItemType Directory -Path $bdir | Out-Null
foreach ($f in $files) { Copy-Item -LiteralPath $state[$f].path -Destination (Join-Path $bdir ($f -replace '[\\/]', '__')) }
foreach ($f in $files) {
    $s = $state[$f]
    $out = $s.text
    if ($s.crlf) { $out = $out -replace "`n", "`r`n" }
    $enc = New-Object Text.UTF8Encoding($s.bom)
    [IO.File]::WriteAllBytes($s.path, $enc.GetPreamble() + $enc.GetBytes($out))
}
foreach ($nf in $newfiles) {
    $p = Join-Path $root ($nf.f -replace '/', '\')
    [IO.File]::WriteAllText($p, ($nf.text -replace "`r`n", "`n"), (New-Object Text.UTF8Encoding($false)))
}

# ---- Step 3: verify by re-reading ----
$ok = $true
foreach ($e in $edits) {
    $chk = ([IO.File]::ReadAllText($state[$e.f].path)) -replace "`r`n", "`n"
    if (-not $chk.Contains(($e.repl -replace "`r`n", "`n"))) { $ok = $false }
}
foreach ($nf in $newfiles) {
    $chk = ([IO.File]::ReadAllText((Join-Path $root ($nf.f -replace '/', '\')))) -replace "`r`n", "`n"
    if (-not $chk.Contains($marker)) { $ok = $false }
}
if ($ok) {
    Write-Host "DONE. $doneMsg Backup: $bdir" -ForegroundColor Green
    Write-Host "Next: run  npm run build  (or your normal deploy). $testMsg" -ForegroundColor Yellow
} else {
    foreach ($f in $files) { Copy-Item -LiteralPath (Join-Path $bdir ($f -replace '[\\/]', '__')) -Destination $state[$f].path -Force }
    foreach ($nf in $newfiles) { Remove-Item -LiteralPath (Join-Path $root ($nf.f -replace '/', '\')) -Force -ErrorAction SilentlyContinue }
    Write-Host "STOP: verification failed, all original files restored." -ForegroundColor Red
}
