# apply_fix.ps1 - Customer Ledger now reads from ONE database function (portal step 1)
#
# Changes 1 existing file and adds 1 new file. Nothing else is touched.
#   changed: src/app/dashboard/reports/customer-ledger/page.tsx
#            (the screen asks the server for the ledger instead of calculating it itself;
#             layout, sorting, dates, PDF and links stay as they are)
#   new    : src/app/api/reports/customer-ledger/route.ts
#            (checks who is asking, then calls the database function customer_ledger)
#
# REQUIRES: the SQL file stage1_customer_ledger.sql has already been run (it has - verified 122 of 122).
#
# Safe by design:
#   - runs only from the frontend folder (the one with package.json)
#   - ALL-OR-NOTHING: if the file on this PC differs from what the fix was made against,
#     it stops and writes nothing
#   - backs the changed file up OUTSIDE the project (a _backup_... folder one level up)
#   - re-reads every file after writing and checks it
#   - keeps the file's own line endings (Windows or Unix) and invisible start-of-file marker
#
# To undo: copy the page.tsx from the _backup_ledger_... folder back and delete the new route.ts.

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
H4sIAAAAAAAC/5VWbW/bNhD+7l9xKYpKwmzZHbovxrwu9bzOWJAEcbK3rlNpibbZSKRGUkk9x/99xxe9xDGCLQhs83h3fO7h8e6GQ5hWSouCSs
hptsavASgq7/CHFJWmcW84hOsNhZTkaZUTzQSHnN1RBYzDxfkMMqLJkigKq4qndjssq2XO0jj1nhPnOYrREVPOLwiebyHd0PRWmSN+/ekCcI+o
W8bXY9DmRFGUhG+B5Pdkq8wSD11JUdjdXKzXNBsgiArx9oFTg7nZXkpxb+WEZ/YscwjJCtTH7zQVFdeEawSTo9eCbEFSkgGpWQgVKSjIKqeIyX
pseDpzGiqVlPIo7vVYUQqpYQfn9Iu+on9XVOm+X6hScORm75AFHIVDx2/Q2qEnouk0ZxQR4XFufWrQemFt/72qSsv2sP4x+Kw6niSeziSdOupu
8KTWdJiz5ZCU7LTSm6DXo1+sTYr4NGRbTgqWwgSClZApHXgB6jkFR93kKbSwB1BKkVKlYsrv4vPZb9fJ5c27s/k0Wdxcnr47XcySm6uzk/6BYr
O5mF39Mp/OkquLs1ny8+x3q7kDgjDH+F1SqZjSC7TD5BrDiuSK9s22uKIrSdXmWtzSegPD3feiXq9JRqbmSvyAmEM1BqUlphc8AK/yPMK1yTkv
3OGpbAXhiYKHBzgZ/vVntnuzH+Dn1/7z5TDWeLWhiiIkWleSuzPR0LOIBHF6D+44+AqC69FobP//CCJU81Yn51WxpDJm6pych1m8pvqaFTREv6
9eQRZrMV9cLCysMIoVviUajvrwehTBZDIB1dv3TDovTIrmjN+6BHUJCRtMIP9k8GVkgPcJLy5K3MlEWhV4ZS/ilp6NpKsfhQzx2WUH/PSBoYhb
qCh6wl29rnhGV4zjUTWFLLM4jaLh0i8bvYa9RoJ26p7pdAMWSGQ9IaumrASM3wlkIBhD8+ftPw0zojZLQWQ29Fpq+HLHsv2njr0i+MQTZ+KdHL
G3WgO3ccSJpCllpQ7GT2XoGp8z2qPzI4691hGf+LlJzLltaEfsjdbAout6QOJIlesOJ489dKndm3zxz52oLU/bUv1+dh1izRh3S5dj32X0zldX
2RayCZB7wvSRUhN+CGyZCPoQtCU2+Bj5tGicmPdl/DaJ0Oy8ffuobsafleDhDqiUQo4huOGmKgjJ/qFZAPs+4lOa6Aqf9pvRa9jjw6+RqxKRIs
bYlNwbmceKEpluLokkhWq06hY1N0/XvcpQleZBhkG7F0R1CO3LnXNNsQ2ErVZk4uo4/HYCozqTfZzPxTbdCIEMkMZF/CTCkYnQ3GcTpCZSm2qD
6GvYjcxWHKdHeXag5SVBE1inTtYObECdDW8T/Y+gZsiShDuSYw3AQYGqZ4LqJJ2ZKfrOSSfjbHLFskzbu/GjBWacg1QmfmpITO0yORZ7wTzr1x
q1rVFp76vetuGPW2prOTUF0lNgZPuaOguzKVkYAY4UsRU+wYn9guGvceCDi3GkUWRNo/+cJKLKM+BC4/yD44odhKznGC5zaqqKljgxrQkSdcD0
N0eYxuaB088EwtAwbkYPZOrDR3vx+BUXpAwlTL6D0EVnGJMxjlbJLd0addcEHEXYWaTjPZRxvTAv2jYMo930EtteOkZcdIy4MEZBEB0eYBLInG
9QJ2ZxqOCGkywh2rprl49QPG5yvppi88QibQcMGXeWTzDQJUPvvlQYVVxbvkYNhuyRhhN0VWTFOTpMliQnPKUd3YOdrhFTpofb4diUn0S4le2s
WlY+TU07HzdNHeGJNDEdtSagD07WuRiXy7ZyPpOALlNsQm1wUMZ+Z2azYEpwhB9MBV6cMP0v4GKAGS9pYAaxqLfv/Qu46fNxYgwAAA==
'@

$files = @(
    @{ Path = 'src/app/dashboard/reports/customer-ledger/page.tsx'; Old = 'f3b3fe0a48346d44e2fd9c884b49f255d44ab5361daca57a5ab7832a7bf75bf8'; New = '6cea17a3e0c52706a2ab8dd2793f752e7b6aec10e88dd3470521ab7d7400feed'; Data = $data1 },
    @{ Path = 'src/app/api/reports/customer-ledger/route.ts'; Old = ''; New = 'e60b067b503da88d968c47d1318b10ee37938e5fa21691599d386ec1a16a0ac3'; Data = $data2 }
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
        else { $state = 'conflict' }
    }
    else {
        if (-not $exists) { $state = 'missing' }
        elseif ($h -eq $f.Old) { $state = 'update' }
        elseif ($h -eq $f.New) { $state = 'done' }
        else { $state = 'different' }
    }
    if ($state -eq 'conflict') { $problems += "$($f.Path): a file already exists there with different content" }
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
$backup = Join-Path (Split-Path $root -Parent) "_backup_ledger_$stamp"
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
    # keep a file's invisible byte-order mark exactly as it was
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
