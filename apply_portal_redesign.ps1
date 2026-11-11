# apply_portal_redesign.ps1 - Customer Portal premium, mobile-first redesign (look and layout only)
#
# Changes 7 existing files (customer portal screens only). No database change, no new files, no server code.
#   portalClient.tsx (shared look, side menu on laptops, bottom tabs on phones), sign-in, home, statement,
#   I have paid, password and the invoice page header.
#
# REQUIRES: apply_portal_claims.ps1 already applied.
#
# Safe by design: run it from the frontend folder (the one with package.json). ALL-OR-NOTHING:
# if any existing file on your PC differs from the version this fix was made for, or a new file
# already exists with different content, it stops and writes nothing. Changed files are backed up
# OUTSIDE the project (_backup_portal_redesign_... one level up). Line endings and the invisible
# start-of-file marker of each existing file are kept.
#
# To undo: copy the 7 files from the backup folder back over the project files.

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
EwAA
'@

$data3 = @'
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
4+KahuiPZv8FLGICjgQfAAA=
'@

$data4 = @'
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
'@

$data5 = @'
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
'@

$data6 = @'
H4sIAE4R9GoC/61X0W7bNhR9z1fcakBhA46dpEVReLa7NGvRbm0a1Hkb9kBLtMRGFgWSsuO5AvY1+7B9yQ5JSZFsZ2ixvSQSdXjvuede3ksHheYUpoJnJjg5
EatcKkM7wurcMMOppKWSKwoUZyEQbcBnWRiuGkTG780oY2sRMyNk1sLOE8HT6Crh4V2DTotQRPx03+wN03ojVfTW7hjQDVZZ+pFrzWJev84TnqYDy8C/v5Or
B54/jUIJYxni0aPcfa/+XdVB8nvnLOJLVqSGlkUWWsKV9ZrBDTz2+rQ7IQplpg0pH+70IfRev/m4o4gZNiCulFQDSiWLRBaD1bTLs2dUgUB2xNJUbj4W2lwl
LIv5mOwHKh8s/hYWSoHwgDQ3V/75d2/OZaYXBC2wFd8hr/HwOIzFTGQOd2mfHgcuCr11uNd46MCWLNW8hVzp2AE/6vjAHFBiSb1KjT4pbgqV0aSTVjKgPA0+
eNDff/4V0GhW7XRy0tev9MTK+68Gdg02uJJFGlEmjcvDMCh9WqzZhrcuFithQJjpbRbC05g+21ocvpVq9WYNsfs0nbn0E/Fhrrhd+9nXjEu8Z2iFqnm5RS9F
pabH2OTQkyl8WdFRUw3oNgH7jaSMbyivCk9TJB35FTNhMgz6P9Zhl7UDmxRXSd6HUduKaFOrXNvQNgwhLjnM9IIRy0V9IEJXc6e1x2DQbCdacZPIaEzBzaf5
Lb4knEVc6TFYQ9jMQIXT223OA0BYnqcidMd99EXjzFM5oIWMtmP6Zf7peqiNQkrFctvbUVPOTo2yP6g8lv0O8y8Nb8QwtEZ7/WFolej1XEZ6u7Jfb7HiWphG
xRWIGBI/Pzu3AvvDOlQ8T1mIYqwiPxDT23hijci7Vma+vBoeqycvHBmkrRbPJajOiT8cBz4eYTNK0BGqOinJBdmqjQevtkkmzqnmag1DdJNyhr5tE+9q6ggJ
57y0BV+R6Tk/k1YPdT1rurN/S0LtizWfBk1RVNyNMCn3oOGq6Vf0CrIkUoLEVhaK5CZrFAnIVk/1Qk/BC7kXZhvUcuDsPW4V58+b1AyViyaU+1gr8ZwMhtt5
wRB97dNuoQ1XnGJEAT0sh185z70tFoayyAzlSqzRnNASZhWXSSTWmH8wc81WNnxzGspU21MZzJpDcQzFEOkDApjkYg+SXASzYyHOuSHWOfOObgVo1srJKLno
eFiiN5HM5q53TXe+h5VtCEApW/B0jwnWAkrMKoW60wDpOE7s9kBXT8wf3Q4z52XPc2d4k4i8J1qztECuqwZQIgDvEQE0kw31Vxh5hdGdcsPdRrv80KL8TPiu
MLNNMLtuifytpLGv5mx71R7ha7fUZYtU/iemLO4y9Yf6W/lid83X7dsjfOnXvoPxDjOdnj49VvVoigHaGc5uwFKuDOoIYNQDoLOyy3RRGINrVdfAwmS0SGV4
F5A2W9sDdhh0KhbZrczHdP6SypIiodki5dF0Z8erm/9VQbhnN0Hsgw+3Sx703SZ7znAZrW4UY/fGu4duj+/IE+6cuJE9cq0+4OL8H9rCpH0n1uIP6HD+AklS
gp0mIop4Ng3sgG+phMZvMGzTy1TEGeI5fZbfYz578T6LODFjemHVG80uKZYyahX+Xh8p0n3xYe/8LL+nMzqDzZxF9i72gS+NTcmAlhj8c7DE23PcbkXG33Hv
8XyIz+iYUsHED8/ePD9/cYZrwEFTErNLXMfQyQ29tGNUYd7gWoEaF4fQ19IkABuLIJZhCharxaPoa4xIDYs8oo3ARpZtcf8njim4v2EyKjrn6UgC0VQfKc0L
G9b7pRs1KIsYXVzgPsP0XTWwCnsdwk8EI0lojeu8b/KH02q4X0ft19bLZNSa1napf1Ke/ANgV+hpsg0AAA==
'@

$data7 = @'
H4sIAE4R9GoC/21TyW7bMBC9+ysGSoDagGxZqZ0ghu20aVM0lyRAuhy6IGNyJBGRSIGkY7uCrj33G/slHdmKesmJw5k3y5tFFaWxHq71k1GCvijakH2XK9Ie
EmsKCN5EWJaROtijb0r+iF4AB71eFMFtSdrB7c0VmAR8RuBUqkkOlQaxdt4UZF85MBsNbTw3gk8Mk+gRBJvdISmnVFFTF+bPmcMm/iZTIgORkXh0XfwmOmrJ
f/R7ZesBK8qNThloWK1cV8KoR9s9aUkJrnMP6HZaQLLWwiuj4W6fuCV5hyn1KyjRYuGgnsGzPIM7LlU5mleg5Ayct0qnUC+hHkDVA+ajnYfGCDUsADeofOvb
WR0mxLbo53dZxWE8rY+jkSfn+0oO4KJxnUEwDhhvya+thj6LAPPl/mFBqqdWBK5gl9OiqmCF4jG1Zq25rCBXmtAOU4uyGVQ/fj2VlIZwNL4cv52+YyE+i0/P
rwZBCInR/gMWKt+x47X2ZENwO+epGK4Vi6jd0JFVCWNLlJIJMzA+KbcQn5Zb1q7M9j5DaTZN3TBpDWDTFfZjZjgOz0/C0cl0EEBdd5WLHJ27wYIWgTbDkhvp
g9a47EBzhMxSsgieNyPjYQb/WQuTG8tpj5Ikabl8JZVmfgZn4/FBca9+0QziSQietv49CWOxmTm7aaOJ3aRyZY4Nf6Wb1g2TnBpimPOqXXMnePCBoKY3rC2U
/tjmmEyY0fLv7z9wye1vlq7YAQrBY/DzCLuJRTyy7vPS2Sm5qJq9qIGv4LPNF9XDC/dwwbDjA+6hhugQcb5/B7269w9yqgFo1wMAAA==
'@

$files = @(
    @{ Path = 'src/components/portal/portalClient.tsx'; Old = '45269756b7e803bf9fc02d87c3a30055df795db97abb5116b8d5269f7f41e810'; New = '2ffd274576259c3e55a12817736e91130a772d77fff824e7741b4e7857f2adcd'; Data = $data1 },
    @{ Path = 'src/app/portal/page.tsx'; Old = '88de77517e0e092843036e0657929a379eaab58d2711388be13c76a9740cdbbd'; New = 'b614ea4ecff1b45f4dedaf15d9e539e8521be6e89c3377286f1eeb45f3eeadcd'; Data = $data2 },
    @{ Path = 'src/app/portal/home/page.tsx'; Old = '62f23e797b5cde1f7d1dcb1e60d49efaa2cad8afc08a4eae78fa0d082ff902c4'; New = '1d954dd7eaa5b7fdce7663a88ba0d9306bd16f76ba433dbbecad0dec17849ff5'; Data = $data3 },
    @{ Path = 'src/app/portal/statement/page.tsx'; Old = 'd82a86e4584e98285d32d8ab6163bcb18f63480676f48123d117e6efc5a12097'; New = '53e8b5d674f7a0fc8d20cd02c6074e975270cdf92b452c4305d792b9150b14ff'; Data = $data4 },
    @{ Path = 'src/app/portal/pay/page.tsx'; Old = 'ed0d8e1003b880637a9e616d468d4caacf844c4bc9ecea8b19bbc953b71037e8'; New = 'b36a4870cdce79c581f60afc4a0e0f711f261ac692ea876805dce135ab07a33a'; Data = $data5 },
    @{ Path = 'src/app/portal/password/page.tsx'; Old = 'd63589964a9b0ed36fba7c35d90f56dcd341562d00907611b9560f0d03c44715'; New = '2c8d673c6b64bf06b12d0fea56ca7da13bf8296200c43b31aa5873b36f11391a'; Data = $data6 },
    @{ Path = 'src/app/portal/invoice/[id]/page.tsx'; Old = '3bb5e45641207a7cf7a1f21c3f2d15cf21c24b3e40efc9bf4b3a9488bcab859b'; New = '0b306df1779424c60cfdafcc5a3d28c203e978cf742fe66d3a47e68bbd884f60'; Data = $data7 }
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
$backup = Join-Path (Split-Path $root -Parent) "_backup_portal_redesign_$stamp"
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
