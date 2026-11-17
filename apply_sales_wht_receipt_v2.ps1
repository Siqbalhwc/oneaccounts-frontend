# apply_sales_wht_receipt_v2.ps1 - Receipt screen: withholding tax works like the Payments screen (Phase 1b)
#
# Changes 1 existing file. Nothing else is touched. No new files.
#   src/app/dashboard/receipts/new/page.tsx - invoice table works in NET cash like the Payments screen: Gross Due, WHT Rate, Net to Receive,
#                                              Gross / WHT Applied, Balance After; gross is calculated from the net you type.
#
# REQUIRES (already done by you): the 4 SQL steps of the Sales WHT database stage (backup, objects, functions, test = 39 PASS).
#
# Safe by design: runs only from the frontend folder; ALL-OR-NOTHING - if any file on this PC differs from what the
# fix was made against, it stops and writes nothing; backs up the changed files OUTSIDE the project
# (_backup_sales_wht_receipt_... one level up); re-reads every file after writing; keeps each file's own line endings and
# invisible start-of-file marker.
#
# To undo: copy the files from the _backup_sales_wht_receipt_ folder back over the project files.
# Screens behave exactly as before unless a WHT code is chosen on an invoice / tax withheld is entered on a receipt.

$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path

if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json')) -or -not (Test-Path -LiteralPath (Join-Path $root 'src'))) {
    Write-Host "STOP: run this from the frontend folder (the one that contains package.json). Nothing changed." -ForegroundColor Red
    return
}

function Get-Sha([string]$text) {
    $sha = [Security.Cryptography.SHA256]::Create()
    $bytes = (New-Object Text.UTF8Encoding($false)).GetBytes($text)
    return ([BitConverter]::ToString($sha.ComputeHash($bytes)) -replace '-', '').ToLower()
}

function Unpack([string]$b64) {
    $raw = [Convert]::FromBase64String(($b64 -replace '\s', ''))
    $ms = New-Object IO.MemoryStream(, $raw)
    $gz = New-Object IO.Compression.GzipStream($ms, [IO.Compression.CompressionMode]::Decompress)
    $sr = New-Object IO.StreamReader($gz, (New-Object Text.UTF8Encoding($false)))
    $out = $sr.ReadToEnd()
    $sr.Close()
    return $out
}


$data1 = @'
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
'@


$files = @(
    @{ Path = 'src/app/dashboard/receipts/new/page.tsx'; Old = '97868c6d9763d8fc00368b4b7bd2bcbd2f652f5e7b1c6d710f5aaf05046b9efd'; New = '4d1f2358846c3d53dd7b97397d0cb2b1397a37a5572990581005e31651ff3220'; Data = $data1 }
)

# ---------------------------------------------------------------- 1. check everything first
$plan = @()
$problems = @()
foreach ($f in $files) {
    $target = Join-Path $root $f.Path
    $newText = Unpack $f.Data
    if ((Get-Sha $newText) -ne $f.New) { throw "Internal check failed for $($f.Path) (script damaged). Nothing changed." }

    $exists = Test-Path -LiteralPath $target
    $state = ''
    $crlf = $false
    $bom = $false
    $h = ''
    if ($exists) {
        $curBytes = [IO.File]::ReadAllBytes($target)
        $bom = ($curBytes.Length -ge 3 -and $curBytes[0] -eq 0xEF -and $curBytes[1] -eq 0xBB -and $curBytes[2] -eq 0xBF)
        $cur = [IO.File]::ReadAllText($target)
        $crlf = $cur.Contains("`r`n")
        $h = Get-Sha ($cur.Replace("`r`n", "`n"))
    }
    if (-not $exists) { $state = 'missing' }
    elseif ($h -eq $f.Old) { $state = 'update' }
    elseif ($h -eq $f.New) { $state = 'done' }
    else { $state = 'different' }
    if ($state -eq 'missing') { $problems += "$($f.Path): file not found on this PC" }
    if ($state -eq 'different') { $problems += "$($f.Path): this file on your PC is not the version the fix was made for (it has been edited or updated since)" }
    $plan += @{ Path = $f.Path; Target = $target; State = $state; Crlf = $crlf; Bom = $bom; NewText = $newText; New = $f.New }
}

if ($problems.Count -gt 0) {
    Write-Host "STOP: nothing was changed." -ForegroundColor Red
    foreach ($p in $problems) { Write-Host "  - $p" -ForegroundColor Red }
    Write-Host "Please send these lines to Claude." -ForegroundColor Yellow
    return
}

$todo = @($plan | Where-Object { $_.State -eq 'update' })
$done = @($plan | Where-Object { $_.State -eq 'done' })
if ($todo.Count -eq 0) {
    Write-Host "Already applied - all $($plan.Count) files are up to date. Nothing changed." -ForegroundColor Yellow
    return
}
if ($done.Count -gt 0) {
    Write-Host "STOP: only some of the files are already updated ($($done.Count) of $($plan.Count)). Nothing was changed. Please send this message to Claude." -ForegroundColor Red
    return
}

# ---------------------------------------------------------------- 2. back up (outside the project)
$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$backup = Join-Path (Split-Path $root -Parent) "_backup_sales_wht_receipt_$stamp"
foreach ($p in $todo) {
    $dest = Join-Path $backup $p.Path
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dest))
    Copy-Item -LiteralPath $p.Target -Destination $dest -Force
}

# ---------------------------------------------------------------- 3. write
foreach ($p in $todo) {
    $text = $p.NewText
    if ($p.Crlf) { $text = $text.Replace("`n", "`r`n") }
    # keep a file's invisible byte-order mark exactly as it was
    $utf8 = New-Object Text.UTF8Encoding($p.Bom)
    [IO.File]::WriteAllText($p.Target, $text, $utf8)
}

# ---------------------------------------------------------------- 4. verify
$bad = 0
foreach ($p in $todo) {
    $after = [IO.File]::ReadAllText($p.Target).Replace("`r`n", "`n")
    if ((Get-Sha $after) -eq $p.New) {
        Write-Host ("  OK   " + $p.Path) -ForegroundColor Green
    }
    else {
        Write-Host ("  FAIL " + $p.Path) -ForegroundColor Red
        $bad++
    }
}
if ($bad -gt 0) {
    Write-Host "Something did not verify. Your backup is in: $backup" -ForegroundColor Red
    return
}
Write-Host ""
Write-Host "Done. Changed $($todo.Count) existing files. Nothing else is touched." -ForegroundColor Green
Write-Host "Backup of the old files: $backup"
