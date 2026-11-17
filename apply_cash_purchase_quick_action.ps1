# apply_cash_purchase_quick_action.ps1 - adds a "Cash Purchase" quick-action button to both dashboards
#
# Changes 2 existing files (MobileDashboard.tsx, TradingServiceDashboard.tsx). Nothing else is touched.
# ALL-OR-NOTHING: stops and writes nothing if either file differs from the version this fix was made for.
# Backup goes OUTSIDE the project (_backup_cash_purchase_quick_action_... one level up).
# To undo: copy the 2 files back from the backup folder.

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

$data2 = @'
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
'@

$files = @(
    @{ Path = 'src/components/dashboard/MobileDashboard.tsx'; Old = '6d1fdcd1ef3d0a19437b46fb25b68a9b30da06544a8b6d104719078c2fc8750d'; New = 'b78d614cb45b82b423cca8c3ee3cc30c2975e4469b88792468e1b55a37e4333b'; Data = $data1 },
    @{ Path = 'src/components/dashboard/TradingServiceDashboard.tsx'; Old = 'e0e62dfafa5c93c596bba5145df705b44ecbab686fd4e7e08342eb49bf89fd97'; New = '7026fe38ef91f631aaa22c85f76f7923e1772dbaba2a67568e81c7b4d5c9316f'; Data = $data2 }
)

# ---------------------------------------------------------------- 1. check everything first
$plan = @()
$problems = @()
foreach ($f in $files) {
    $target = Join-Path $root $f.Path
    $newText = Unpack $f.Data
    if ((Get-Sha $newText) -ne $f.New) { throw "Internal check failed for $($f.Path) (script damaged). Nothing changed." }
    $exists = Test-Path -LiteralPath $target
    $crlf = $false; $bom = $false; $h = ''
    if ($exists) {
        $curBytes = [IO.File]::ReadAllBytes($target)
        $bom = ($curBytes.Length -ge 3 -and $curBytes[0] -eq 0xEF -and $curBytes[1] -eq 0xBB -and $curBytes[2] -eq 0xBF)
        $cur = [IO.File]::ReadAllText($target)
        $crlf = $cur.Contains("`r`n")
        $h = Get-Sha ($cur.Replace("`r`n", "`n"))
    }
    if ($f.Old -eq '') {
        if (-not $exists) { $state = 'create' }
        elseif ($h -eq $f.New) { $state = 'done' }
        else { $state = 'conflict'; $problems += "$($f.Path): a file already exists there with different content" }
    }
    else {
        if (-not $exists) { $state = 'missing'; $problems += "$($f.Path): file not found on this PC" }
        elseif ($h -eq $f.Old) { $state = 'update' }
        elseif ($h -eq $f.New) { $state = 'done' }
        else { $state = 'different'; $problems += "$($f.Path): this file on your PC is not the version the fix was made for (it has been edited or updated since)" }
    }
    $plan += @{ Path = $f.Path; Target = $target; State = $state; Crlf = $crlf; Bom = $bom; NewText = $newText; New = $f.New }
}

if ($problems.Count -gt 0) {
    Write-Host "STOP: nothing was changed." -ForegroundColor Red
    foreach ($p in $problems) { Write-Host "  - $p" -ForegroundColor Red }
    Write-Host "Please send these lines to Claude." -ForegroundColor Yellow
    return
}

$todo = @($plan | Where-Object { $_.State -eq 'update' -or $_.State -eq 'create' })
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
$backup = Join-Path (Split-Path $root -Parent) "_backup_cash_purchase_quick_action_$stamp"
foreach ($p in $todo) {
    if ($p.State -eq 'update') {
        $dest = Join-Path $backup $p.Path
        [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dest))
        Copy-Item -LiteralPath $p.Target -Destination $dest -Force
    }
}

# ---------------------------------------------------------------- 3. write
foreach ($p in $todo) {
    $text = $p.NewText
    if ($p.State -eq 'update' -and $p.Crlf) { $text = $text.Replace("`n", "`r`n") }
    $utf8 = New-Object Text.UTF8Encoding(($p.State -eq 'update' -and $p.Bom))
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($p.Target))
    [IO.File]::WriteAllText($p.Target, $text, $utf8)
}

# ---------------------------------------------------------------- 4. verify
$bad = 0
foreach ($p in $todo) {
    $after = [IO.File]::ReadAllText($p.Target).Replace("`r`n", "`n")
    if ((Get-Sha $after) -eq $p.New) {
        Write-Host ("  OK   " + $p.State.PadRight(7) + $p.Path) -ForegroundColor Green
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
$upd = @($todo | Where-Object { $_.State -eq 'update' }).Count
$cre = @($todo | Where-Object { $_.State -eq 'create' }).Count
Write-Host ""
Write-Host "Done. Changed $upd existing files and added $cre new files. Nothing else is touched." -ForegroundColor Green
Write-Host "Backup of the old files: $backup"
