# apply_portal_login_brand.ps1 - Customer Portal sign-in fix + OneAccounts logo and "Get OneAccounts" button
#
# Changes 3 existing files only (no database change, no new files):
#   src/components/portal/portalClient.tsx     - dark readable text in boxes, Show/Hide password box,
#                                                OneAccounts logo + "Get OneAccounts" card under every portal page
#   src/app/portal/page.tsx                    - customer sign-in page uses the Show/Hide box + logo + button
#   src/app/portal/password/page.tsx           - change-password page uses the Show/Hide boxes
#
# Safe by design: run it from the frontend folder (the one with package.json). ALL-OR-NOTHING:
# if any of the 3 files on your PC differs from the version this fix was made for, it stops and
# writes nothing. Old files are backed up OUTSIDE the project (_backup_portal_login_... one level up).
# Each file keeps its own line endings and invisible start-of-file marker.
#
# To undo: copy the 3 files from the backup folder back over the project files.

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
H4sIAJe08moC/51X4W7bNhD+76e4ElghFbaUDsV+pLa71GuBDkVj1BmGoSgKWjpbSiRSICk7nitgT7MH25PsSMmy5Lhd1/yJTB7veB+/+45kpUaIshSFYYNB
mhdSGdgDjb5arTAyQ/u5MNwgVLBSMgemkEdk3LV9L0uDqrZFrqJkzhXPdbtE4L0JBd+ka25SKTqLF6UuUOgve59fv7+5evtptlgMYc613koVv04xi4dwLfAq
imQpjH6puOiPzAxvff4cRpL8CUpSh9Yvz5p/s0Pmq1JEdmvwVq5T8Vqq3PNhPwCIpNAGlEsQJsdkPb+d1EU90U29M/2hCSVjHIJGM29/fmzWWXg9XQRrNB6L
mA+fPwNjHQ9RqY3MUbU+Zp2BnpfesqLBqw7b/Piy+bLUO2f6kj56ZiueaexYolJSOdNX9uuBS7JsGeQRkJOpwxIgXYF3hMMHhaZUwk0ZtaPjrgNsyOE2FbHc
BpmMeLYwUvE1WoDeGMw9Jvmn2s2niPww/7nzvPH7+NqBCiJuooRch08gXQupEJ6EUFHMaggfPvoAYQios1SYUZxqvsxwRD8QHBNHiZR3OsT7hBPk6QZHMRZ6
cDz7cpmnhrbL9U5E4OElvLfrAkuhVxsiVyd7DAqFduwXXPEyM44kNSgW+x4czTF4RpVI6R2gbk6sgct9tRxFbfex5bSfFVLOHgt5kR4In1lis2G7CCBHk8j4
Etj8enFDMwnyGJW+JKzYTApDGx3d7ApkZMKLIksjV73hraYSJvRaR0sZ7y7h18X1u0AblYp1utp5e+jyvs/gAzGh8g9eKr+XzG2bCqUV2IieH7iTbPjk7Sv/
sMQC+MjayTsq2iNWty8Cx1RXTzNZZjEISWdGNIBUBKzG1cFcM/x5cwKOHkdSnqOi/gIVh520AwKDdCQw8q3cUu5co+d/lZL2r9aaQGGR8Qi92yAn7GYJF2uE
F8BaAWswZHB5HEwI44YgbZTG7ZFBRyQsxRMwCdKs2lBQmGdIu3R58zU/C1Lt3daPLYMGMM+NjuN0Q92EdvaO5zhhhRkVBBabNnsYa7PLcLo/ino1Duuxg8VD
D1vFCwbOarLfQ87vf09jk1zCsx8vLJXimBh3IwsauICqmra0HJ82CAg7kw8DRZzQPFqct5FsehBfqJVmHJLZfywjmWDTRc07MJIQRdjJUlFapJk5VRrY/ZWi
4GlMNhuZRsTnh65XJCsgxcLJzmRfy08FvDRyRj0uQ0MBqTy7i2hZxpeYneyJxhgkJs9IqmggosTIAxc7sEQeh27NiZ9UFKWBNHb2J/5IXWDDs5JO6VgCFW22
5u5kj7Zu+wJNJcIVqXrgFvpVLxrUaZGGkXn6J0UR1MNZk6xS1Fwo19WKyFFgls0SjO4me0fSClzxJDIjRZuwNQm3gOWuwby0YoaKdfnwjTBFBNMf1slB0L4J
rOhrYHWl8Rxc3V7/fwGLErqNRCQn+ntgI7IB3nNLK5j9trgZXVw8/R7Qii2bHq4f56Hq3exqfm2PbGomu+B0LjSn7I9KylFY5TkI5MmO93VTePz4XKXSHCMJ
Jq1hPENl2LQ2r+pa7AM+XpbG0KWx72JpREevtrVYsacXFz9Qd8jp+FLh5OrpTyRX0Nw54sne3gFsq3r0oIO40S5PuuMtPNMTMtQOqWVY4SGNJF3556+/Xb9o
pIidpBPW+fQUJ7SS09HNviSdQTCn9hV3ADB0+b/KKCDFjehgqPAOMLyUFC4nJJ5Z4SaurKkpuRo9JPUCrvRdv2ytfqZalwgcBG6JFHgqlOOTh0BLgI5d++kP
qJHhvXtvxPXFDNrnQK1V7lEwp07WPAqapjduXy9UPdmS2zoSZZZV03H7jKDY4/BgNx1Ug38Bmsj86nINAAA=
'@

$data3 = @'
H4sIAJe08moC/6VW3W7bNhS+z1OcEFghA46dAEUxeJa7LlsxFEsa1Bl2MeyClmhLmSQaJGXHUAXsafZge5J9JCVZSpyiw24S6vD8fOc7PzQrtaAoS0Vh2NlZ
mm+lMlQRpEvDjaCa1krmxJTgETT6Cp9kaYTqNArxaKYF36UbblJZ9HTvuNZ7qeL3qcjiMd1ByrMboTXfiPZzmYgsG1u3/vtnmR+Dfz+NJJwVAKmnW3ff/Ltu
kYtHFywWa15mhtZlEVkUjfcWwR0iBiOqzogiWWhDyucQHvMJRt1lRTE3fExCKanGlEkep8UGqMIhzsCoEolUxLNM7m9Kba4TXmzEjOwF1UePv0elUgA8Ji3M
tT//4d05ugPGesqWUad5i8PLanzD08LpvbOnlxVXpT44vR9wGKiteaZFTzPXG6d4ozfP3EErXVPQsDEiJUypCpoPykoGkEP2i1f656+/GU0XjaWjkz5/pnNL
7xcdVJ0uu5ZlFlMhjavDhNW+LNZth1uXqzw1AMz1oYgQaUafbN9O3kuV/7QD2SMKF678RGKyVcLKfvQ94wrvEVqiWlxO6Klo2PQ6tjh0HiKWJR091SndJ0C/
l1SIPW2bxtMUSwc+5yZKJmz0XZt23QawRXGd5GMYdWiAdr0qtE1tz5HiWsBNwKZ8m7YDEbmeu2gjsnFnTpQLk8h4Ruzu4/IeN4ngsVB6BtQgtjBg4eL+sBUM
Kny7zdLIzfD0QWOQqR7TSsaHGX1YfrydaKNQ0nR9CCrq2tmxUY/GTcR6NED+0OFGDhPrNBhNIstEELiKBFU9ak0suVZNo+NKZAyKX19eWYL9sE6U2GY8QjM2
mT8j0/s4t07kn73KPLydnOonTxwZlK0lzxWorYkfjmcxXkAzTbARmj6pySXZ641jVLtQExdUC7WDI7rLBMcytoV3PXUChAte24ZvwAQuzry3Q93OCiv7tyb0
froTIeuaYtGAn8fpDmsf4lueWwVzEXHckzaHTIRVhUZ9/C2NTTKj128uqa4XXTOdspVs4UJO8m770VuQnEiJlA6yVCT3Rccvo5m9dGqdrJ5P4fmLcTDg7KhA
dComZt0H1BxTgoW39bw2hXKUG2HfJg6m2+jWhPZCCdqAMXBvEf4KM46FA3tD39pGUWAUg0P71CSQG/fBC5S0zFc4Yy8d8T9JZ40lRLJYuiUVVn5Z1f105hlf
iexJzpAxSkyeIbGQYeJOU33/LCVPsp/QAcsuyiDu4IWmNPZxaMezEs3QTHkN8D4ewHfPF5qsNPIa7zPoEM7Qio97yC/+/5BisWeL297u/DrAsGrx2mX0BOyt
Ew2RYj//D5R8M0TpZ/brsMK2xeqsnoB952VfjbbCc02vXp0aGOw7hk2FkWY8E8qgd6DcTFrdR7kqjcHvpaH5yhS9lbD3+4BdXV5+g0ck52qTFvdyO6OrN9gQ
FKearzIRh5V9QN0L33SDO7s3wh58zv0MkIMzQR8v8Quy+cUwc19i8JCyAeipR90bsqmdsm7LHSdwPu3tSCsandVn/wIpzx+s/QoAAA==
'@

$files = @(
    @{ Path = 'src/components/portal/portalClient.tsx'; Old = 'f9248c24689384f871f7d3e61bbca72588ffa58f299ee235f64febeff2761618'; New = 'd94d204cd041f32b5d1e222135ff4c52719a7a62d64af07634e0867fd2c55bc5'; Data = $data1 },
    @{ Path = 'src/app/portal/page.tsx'; Old = '3d09f09b91302c9e799f4bc300d7bf1d36a4534f0ead5ab853a93316113e069a'; New = '88de77517e0e092843036e0657929a379eaab58d2711388be13c76a9740cdbbd'; Data = $data2 },
    @{ Path = 'src/app/portal/password/page.tsx'; Old = '8f54a657a44700eb6da26416728ba30f1f533c1c9447868f3e94850c14f1fca0'; New = 'd63589964a9b0ed36fba7c35d90f56dcd341562d00907611b9560f0d03c44715'; Data = $data3 }
)

# ---------------------------------------------------------------- 1. check everything first
$plan = @()
$problems = @()
foreach ($f in $files) {
    $target = Join-Path $root $f.Path
    $newText = Unpack $f.Data
    if ((Get-Sha $newText) -ne $f.New) { throw "Internal check failed for $($f.Path) (script damaged). Nothing changed." }
    if (-not (Test-Path -LiteralPath $target)) { $problems += "$($f.Path): file not found on this PC"; continue }
    $curBytes = [IO.File]::ReadAllBytes($target)
    $bom = ($curBytes.Length -ge 3 -and $curBytes[0] -eq 0xEF -and $curBytes[1] -eq 0xBB -and $curBytes[2] -eq 0xBF)
    $cur = [IO.File]::ReadAllText($target)
    $crlf = $cur.Contains("`r`n")
    $h = Get-Sha ($cur.Replace("`r`n", "`n"))
    if ($h -eq $f.Old) { $state = 'update' }
    elseif ($h -eq $f.New) { $state = 'done' }
    else { $state = 'different'; $problems += "$($f.Path): this file on your PC is not the version the fix was made for (it has been edited or updated since)" }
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
$backup = Join-Path (Split-Path $root -Parent) "_backup_portal_login_$stamp"
foreach ($p in $todo) {
    $dest = Join-Path $backup $p.Path
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($dest))
    Copy-Item -LiteralPath $p.Target -Destination $dest -Force
}

# ---------------------------------------------------------------- 3. write
foreach ($p in $todo) {
    $text = $p.NewText
    if ($p.Crlf) { $text = $text.Replace("`n", "`r`n") }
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
Write-Host "Done. Changed $($todo.Count) files. Nothing else is touched." -ForegroundColor Green
Write-Host "Backup of the old files: $backup"
