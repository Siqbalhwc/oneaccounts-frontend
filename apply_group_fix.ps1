# apply_group_fix.ps1 - Group Portal fix, STEP B (website). Run ONLY AFTER group_fix_stageA.sql has been run in Supabase.
# 
# What changes (8 existing files, nothing new is added, no database change):
#   1. Dashboard numbers: the group dashboard now uses the new ledger-based function (Receivables, Payables, top customers owing,
#      overdue invoices = unpaid + part-paid). Wording on the page matches.                  [dashboard/route.ts, page.tsx]
#   2. Wrong-company fix: creating or cancelling a group code uses the company the admin has SELECTED, never just the first
#      company they are admin of. With several companies and none selected, they are asked to select again.   [portalServer.ts]
#   3. Owner dead end: a Group Portal owner who opens the normal dashboard is sent to the Group Portal instead of
#      'No Company Linked'.                                                                    [dashboard/layout.tsx]
#   4. Raw database error text is no longer shown to the user on the group routes.            [companies/route.ts, company/route.ts]
#   5. Phone: big amounts no longer split in the middle of a number (PKR can move to its own line); on long periods the
#      month names on the chart are thinned out so they never overlap.                          [portalStyles.ts, charts.tsx]
# 
# Safe by design: runs only from the frontend folder; ALL-OR-NOTHING - if any file on this PC differs from the one the fix was
# made against, it stops and writes nothing; backs every file up OUTSIDE the project; re-reads each file after writing;
# keeps each file's own line endings. To undo: copy the files back from the _backup_groupfix_ folder.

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
H4sIAAAAAAAC/8VXbXMaNxD+zq9Y50PumMGHk/QTreM67iXx1GMzgDPtdDqMuFtAzSERSWdCHf/37kp3vNnYbmfafsEg7fs++6zcbsOH3tV1F7
pXvcHpBRyCRXOD5lCrYglTLOZobNJotyGl0yV8MLqcH861caIA+u4QcsxkjhZeLKYapAU3pQ+hclhMhYOZWNIJ0ocus+kL+Jj2Um9vMEXI9Gwu
1JK1LtNPaQ+c+IwKxkbPWAlGRi8oHjD4pUTrvgfpWNagyFdCbKvQkwnmh1JBSeKRBb1QFF2BJJppk0NcexL5TKomaLN2MuGUgg7bEpmTNxyaUk
hftbIQexEWQNOCGym8XijCUBSFXmA+DB4kFWJcKq/YTBpyxlJwCxnF7PCskKgcCFv97pdzMRK2Pr8LQUU/tgs5atvqsh06Eu0xtlJay1dfDv+w
UaOBX70W5WNdFfMpFwGOt+zEDYC50Rlam6C6SS7TXwbD7vW7i/OzYf+6e/rutJ8Or3sXB60dwdVlP+19Oj9Lh72ri3T4c/qrl7wFUbpph/4ykK
R1fdKj2nRgLAqLLb7WPRwbtNOBpuZXF5TWXaO5il7YpcpWhYUJ1nauqThxE27JVciwTp7SEwtBeHmo0nFzJX8LuXCCA2TosNuVZm0q4RQS8hmc
kapBV5oAtsZdg1HTLYQbazMDckRmQoVjK2ZImB4REBkxmj4Mm6X58kAME2TZUHNPqgx9adCb9Va3svUx1/HuVoWk5BjiAxZq1jHfAhqjTQeia8
V5aSP/xDxqgXXClbYD3x29anm7HVBlUVAbtku1UaANNJEQQMJIjCOf4NAnaKNmuLFY0DTFERseyrw+xi/ro+A1kXl1R8wxwr5UkwLXuXAED+Ty
XpuRzHNUW4m8uZfIriJfrDVeHx21KhhUbQ191GMQNVclu8TlG6tCg73ulMa7n16kZ4P0J4jdhnRWCDkDMkiH0jBrERe1POkQXQZuE8VCLJniDr
MpZp8xBzERsu71kEnNEi8bJKpWSLywy5kVV3qO7TP+TEnwE7ZG0lkIhiHCoYi5PGV4O0t10JSnz6GiclGnb9kTMf6K5Nh6JpTS9YAxpdJBhgXZ
CHyZ6RyBhsKHtTBaTVZFfBzsVYj/B9xbdYjneQUbqpx1hmAI33YHwveTOnQMsYeumM+HM3TCj4ngJbhsniSVQYL4lq1S5TiWCnMyV6AD6hrt1+
N9Q7Xu/u5Ire0/Z6r4js3QReTbu6kk7TCsP7p1psS6plWizVWQ/q9X2fDeqgtyn10DbNfMEfRpM1PjthJICjmTLn696mbQ/PYtmEgKVBM3hePj
YzgKyLg/1NEVv11WE1uhmMAJufavk/0k8cz239XR1Qh4+XI7vrfwam903QJ5P4X2wVKXZh0pj7onA9Iyy604j/5hnM+kvC2LPpffjn5/GLs1OZ
4H8vNPQuiGJ+GYuKAkcrIL6YjAcqLGigKITuo0R8vNNXmyhwwq6Y/Ceg/vg+V4I8wQT7MDXRoRafGHkabAhXq7QRk1AsdP760q9nsDtj1YzGo8
PJ7jhsFU9NjKGp/w9NV98K+be9Flzwiv7sW+MFHxQ2Mn1s3hrAu3IVDZCgLj/bu3Cv7gIKNsKkcVCj6s38YdmJWUFD++adhOzwbnn9JqFzCm/e
Xl1QBGWPAycBr8VnzWTvBurtjLf74RfAaMtyiqflzSXuWfNAobrcx06d/jT/RxP5OvObsyRj7wKzEynUzpf56OJ2W4e4rmOek4RHNywjz59hGy
fMbT6YkSwHYZAqInTxei+gfKm3tg6FqgyMcmnD3Iho9ttocW2L65nDT/jWL8HcZdGZokmwS7ZXSScBV22PcvxGVVU7YPAAA=
'@

$data2 = @'
H4sIAAAAAAAC/41XbW8iNxD+zq+Yk07Z3Ygsie5FJ1pyjS6nU6S8KUlVnaqKM7sGXBabs00IJfz3ztjeF0hoyYfAzs6M5+WZZ4yYzpS2sIJr/m
TvuJkpaTisYajVFCKJwo7h+pHrqCVKVfpgxVk+FbINmv+cC82/aTWf3Swk15Xxb51CDDpe+X7bh1R6ygrxD7/iVovMtCFT04GQ9bMwF0adM8vb
EGSvev7izaJWiz853xlmYCFfSjYVGfQgGiqd8aMgQL1OB759fYAOm4nOiMLu5MyMB4rp/DMGMWNy2WNF8fxreACRnx7Qwb3v+Hd0dXV0fn5gVe
OJXF7c31yePVzcXHfBjjkUAoNQQ/A+BDeYD5xd/nH2/R4sm3DpU/E59PE4teB5v9KOFZUyScnzGdSBgOHSwmDpzhhotcDmkGcliyXMDc/BKpiJ
bIIS7o+wY2Z9OEcgOXYBrJ4bi6pKgrBou5BpWTxmljKD4VxmVuBrrFNMDebGduHOf0lg1YJQZYX1ZQsm7EsYxAlqiSHEKuVaKw3Pz/BGpRijTl
DbzrXcwFz6t1EyXoFT7kJptW4jWIxldm5I6L/BOmlVMcx1gVFIvoDf7y7LaFOUJpVKWb8eKaeGM52Nb5lmU5OOuI2j8D5KKMgImxFVpq6Eu+zo
ZVQfY9VOTasiFzIV5E2F7JgcuEMbMqsSX2LYo0zRhXzEMcohR1MTbZbr/fExVQpgHU52yZxinPt0IHpAiKErRAU5J5SxoSX4oJxLf+SuE8MQsq
XBksSUVzpj2rjsEIcNgStBAh349BGt8S/E6mxP4eTTu+O9or0tOEPmysZK4QeDGddC5TSCH2CJ/UCcayi42VGkKuYV5cW6EEbyji3a5RnsqyZ2
KyHfoMFUz7I42jXMUTv0c9Z3Y92nIeiLnABNX1ORt6lL5cTQOXvl/EXNixypFOdbsbzmmq0UP2x2hT0yUbBBwak1cZ0n4fDPvxLkALQNI+GiNM
i+cvRLJUMi5aUU1mjikkunbBYj4Z5CvGmepfVTe8tJ/Y6eMUrXiYLjMDGNk0PwqeIN5Smn+U2v54e1HJdXTNKhKBCzPq5mINBD6/Do4yfXwUNa
cDmyY6ezH/qusQehki/w9a4cwqoDmpt54QN1SLrFGRDoFD1UIVA1PRu72H2GTYgGWO4BSLfk+lO/RCswEhx3tqnSoCHv04x2HRVuvbAKt53ywn
VdxprwKdCqgCtI0zRrg5qgM1bQmBqfUhtCdF2Q86Igebnzn71k3STEpiNcZq/72bpgxD6UtRs0hzJcrQ+aSYM8xGW2BLwnOG4LZejiUI2c4FHg
colpoRZ40yBmqTYKfT85Bqz4HPmXKmD1cqNZRsiMhwXl+N1xn1SLmIgQbQ/hI/07QepLUqvwHnHvJiv29aSo4gAbYrOAnRLYTwSOp1RNqqWxTW
SaZ3RneBUmwQCHl5pbM1iWIVH2Mf8oqVUML3iGu0zkTSn/We1PBA6iSzdwtKXH3K0CdSIqab+6djX9jbBEUaY5VinvM4vKroINjUJMhY1PSolb
qSFJhJz/tjXBq8r6vycFMw7JN8bk/5m71moOlH5loLyWr0P3RRk2tXJukcW68OPtirqzpvvF25VV6x+13rqsgp8Ph27ImM3G2P/OIUF4RCw9xR
tfuP0NsLYTh+vqYDjsNOlJTS7putjbxpomrGnEGhwc4GcYtcRRVXgXZI0BpgB3E6iL2vOTXwgqdU/X+OCzdKxTkUxF7O0wYmHjdctYKzn9KKA+
uVxKOJzCMXze+qURe5UEPPeETbxu/QtQSqfRGg0AAA==
'@

$data3 = @'
H4sIAAAAAAAC/81UXWvbMBR9z6+4gYFtcOzAPmCBjo0tlMLoRtu30hnFukk1bMmT5LQm9X/vlWznYyMlbC97siQfnXvu0ZFEWSltYQOX+Giv0F
RKGoQWllqVEEhaTA3qNepgJAao+7DiEy+FjEHjr1poPNeqrr49SNTbzR/TQizSDnzdc4zw0ZPkVMYCbyQrRQ5nECyVznHSLxAuTeF8fgMTsPdI
6LJiUqChmTCwcrVA+WIla8AgQsgxFxw5KFk0sGh6kRkrCvWAPNtSRIMEZhqZw7KWuRVKumphBJsR9NoUqWIPTNg/OwwjQoklhCpBrZWGpycYq6
QmoyJC21rLAzuTn0bJcAMePINhVxuTl8YyWxu32I2gjUZbDRvgzLIYevxW0d4BJLrKw+BYs0HsOwKoMm9X5jRmgrt6bpgIHtP/dmjIFzqlh+Cz
qgsOUlkoFOO7EwoO23o7nXbsL1D648zo4NHJ8rNLmsQ70pn3wdl8e+foWp+PL/Ov85s5FetwDfVFHnWJ6cKhsVRrSg0bIF0yHcCXORKFjjh054
7GzuCqG/xv6Vgo3hzIII0dWZTkzOb3IQX67AOEmzaKtrt6Jy44bb22WshV6IiSPRNJcBAMXYzTH7fTyXs2WU7uNq/fta9SkViqFG6JoqgP2Qmx
uZBrVoghL81vaXkzpKX96yvAhaGNEnObLZou9CdeAvd/Z8JsZ9Q/35AuhnsvWZPA9wIZPbRWN8BWjJo4ZsULlUyd52gIbHWNcV+GlI/H/rr4i/
IMfP4oO+AFAAA=
'@

$data4 = @'
H4sIAAAAAAAC/81VS2/TQBC+51dMT7Zp6oTnIRIqqA1QCWhFygEhZG29k3bRZjfsrhuikv/O7MONAykEwYFLYo/n+c337YrZXBsHN/AWv7p3aO
daWYQVTI2eQabIOLBortFkPdG6+j8mn/OZUH0w+KURBo/0bM7UMhnr+PaK2ZdGN/MXyFxj1mmfDaS4GMQ0k5S9h19D+poacMCXis1EDU8hm2pT
40EyZL34/ej0eFy9OXn7/nw8Iaf7j3u9wQBejs/hwGdQWDuhFVhHhS3sU5c1KgesrtFakPoSKC28+dB2Cnn7wPwEoJVcFm1LzC5VDdNGxaRUJS
/gpgepV0YNsAUTbhsWeUF+Ygo5K9EYqvntG+yxMlU74QUFETZqA//ys9Uqv4EQMYI2dNUn8ONI3piGWxW921ZugDPHRgECQrvtq7MwcgUo/Rry
LJqrS7+iKnYk0GZF9LEoCcU8S3Air5jrQzfG5rQTLNoA/OKdw1yV4FkfumOuXWLb9DljhOc1tuEztrzAiVCXEvMtI/md7TpRXHNFIT8Ow8IK+8
DRMSGJqIaoGUb7gym04WjIax3rF8MsUYxT/yOYMulFlNylmAmXPxiGoe7ednCeRqVUqNiFRD5K427XU95trR/ib5c1gr09/xLNccV+WyPPdCIH
s0BxxWG5sdDD0vt4jqpGyh9S0qCRWYdl17bpTZjHXZH14ydvIxhWQZ1np5MgzwAbqUYrPHCCynUEW2uOP0lTIXIL7gpbeMAuhKuvkFOOu1Tqq/
07mab3hs7Cf6VYX20v33m/RZwFdqiehSTtYScsKO0gMSqA667ImFJnm00+Gj6MxF1tO1U49iFNtk2KpZnXtyKMe67Scisf7HUSZmiPGy+xUVdh
/fTZA52++cdS3H5xTlZUqnFI3XavgcS1CGxocpdNZUe6kTwglIjpeeabLeFMIiMdO0O3wiWj8X7Caph2+RtVB+DCE3GVmGeDlBQu4Jgq5v6nVH
pBdN3fvNnuwZMh/dwfDodF6fTJ5HTiDB0xeZL7r4CIojsevx6fj0l2XNi0iq62wn0snI0nBNFfLtiSjgYp9QI5LfsalQe0FR7xRk+nd2kuFvuv
Vddl9O5cXoNXXSxb7v4tm/+KrOuOdubpL48O24TTYkRZGhL5gtlq4y7xeEVWfQdTzF81MgoAAA==
'@

$data5 = @'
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
HBdKj97R6uh/srdWae8gAAA=
'@

$data6 = @'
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
uWGg/UIqv/Abe49t0LEwAA
'@

$data7 = @'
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
'@

$data8 = @'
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
oETJ7Yip9vfrv5Pzxl/X4UJgAA
'@

$files = @(
    @{ Path = 'src/lib/portalServer.ts'; Old = 'b95bc7745c54bf24558c662983b67b5d0d7d083cc45e20b7a082f9c954524ebe'; New = 'bbead6aa64a700b02865bf96cec4a4d82e60557ebe39bcc9027e5ba6d9506656'; Data = $data1 },
    @{ Path = 'src/app/api/group/dashboard/route.ts'; Old = '98fadcc19fc419f1f5c48a907f1ef1b5e189c345ea160c954c65c46fcd5b2984'; New = '348c4071ed7ebb6dc8855064a3896f73233f0cb184ce393f41526bb3ecaabe92'; Data = $data2 },
    @{ Path = 'src/app/api/group/companies/route.ts'; Old = '6110ba3e5e051d8bbbe5ac40bc101777c9a32d28f972d6c4caf66e3ca1b6843b'; New = '3cd599e75b042edfe22e7c0d5352b37409918cf54779c4fdfa3796c78815ee3a'; Data = $data3 },
    @{ Path = 'src/app/api/group/company/route.ts'; Old = 'b45fd84ab1296a98bea79ff9cb862918ca877e0ae1fa466e141f0cf4221b52cf'; New = 'e62d55886aa6b17ed5414691ef579bbed9046e421efebad1b3a58be0237800a3'; Data = $data4 },
    @{ Path = 'src/app/dashboard/layout.tsx'; Old = 'd679374d7b3f307af1f1422d93d1db8d1ae34a8ae62ae0f72fdc8a7a613d9c32'; New = '1e064bc72243aa7d1b137ba81d0c50c216fe4a2c67297e395f4ac295e360c7a1'; Data = $data5 },
    @{ Path = 'src/app/group/(portal)/charts.tsx'; Old = '2fc746527f5913efa5900fcf5e89c4b4d584a17332269c5519ee1b253cb9689b'; New = 'ee7c648742901f41600e4ec961cd68f1382f7e65b31a4ba16a4f6a8c6b052025'; Data = $data6 },
    @{ Path = 'src/app/group/(portal)/page.tsx'; Old = '5f48ce522e7a49221cc9c2ff3023736eed09bd0d5086a303d54b1a82e4958e02'; New = 'ec283c797d3b3eabb31e9e84b9a1ef38790e5c78a35ef5f2e4b13e9eee8ba99a'; Data = $data7 },
    @{ Path = 'src/lib/portalStyles.ts'; Old = '3fb98e15a974c15cf3ce241e21ac233709782c65c8f777fc886e57d3375ab202'; New = '06372a68ecd13fdaf2f3875ea3e98063f4ad0c96c945d47aa5af5a2ef5484574'; Data = $data8 }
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
$backup = Join-Path (Split-Path $root -Parent) "_backup_groupfix_$stamp"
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
