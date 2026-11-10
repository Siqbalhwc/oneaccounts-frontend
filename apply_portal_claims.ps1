# apply_portal_claims.ps1 - Customer Portal "I have paid" payment claims
#
# Changes 3 existing files and adds 4 new files. Nothing else is touched.
#   changed: portalClient.tsx (new "I have paid" tab), portal home page (button), Portal Access screen (claims section)
#   new    : customer claims server route, staff claims server route, customer "I have paid" page,
#            staff claims component
#
# REQUIRES (do these first, in this order):
#   1. apply_portal_login_brand.ps1 - applied
#   2. portal_claims_stage1.sql run in the Supabase SQL editor and its result row checked
#
# Safe by design: run it from the frontend folder (the one with package.json). ALL-OR-NOTHING:
# if any existing file on your PC differs from the version this fix was made for, or a new file
# already exists with different content, it stops and writes nothing. Changed files are backed up
# OUTSIDE the project (_backup_portal_claims_... one level up). Line endings and the invisible
# start-of-file marker of each existing file are kept.
#
# To undo: copy the 3 files from the backup folder back and delete the 4 new files (listed by the script).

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
H4sIAGz58moC/7Va63LbxhX+r6fYIGmGTEWQ1M0yKVJJ1DTxjBO7kfsnmYy9BBYkLBDLAAvRDMOZPkTfpf/7KH2SfmexABYAKSlpankkXHbP/Xzn7C6cLBXM
i0IRK+foqN9ntwueCJ+tQuGJlMmAqQUGZKmSS5GwlUwUj1jqJULEKevkM1ka+qLrsu8kSwVeqZQtRCLco6NwSTPYloHNDY+iGffujunmqyAQntKXt4orcczU
ZiXY94J76jvpC7ZjQSKXzEnoiVMj9L3MFGQpRsTig+rH/D6ccxXKGGqID3qwpvhaS/wlh5oTtj1ipS4jEPPAacRSlYTxfMxivizv2I6GyuWKxxsaab8bs0jO
ZTnyVxZnUTRmis+jMLZGcd9PRJpWD1YLab8XSx5GNYZLyHaz4PEco2ZSRoLHR7s96rxQYmnUCf0R+C9nIoECsiLuw6jWXSb+Yj0wMmO6kiBXUVhxmx7snCoe
+5hRPfT5Jn11LxKQrB6G6Yv4XobeI3J/A8NDbssnn2olZjzisSeuK4JZTKJYDyTiMCnvaU7m3SHSrrUfsyRBHFpCDt+eDqzb0+HbC/v+Yvj2uX1f3Wg/hLAv
Ua6s/eNPUKjQyJNxqliwVGRT6NMJU3ndsG2XTaZEKZXsmsVizWhs51YPofFdN41gr87gmA0HXfZn5rwZDEb6/w9O11XypfR4pL1mJjki7n39pXMMfeGDEQI/
QxiHHp4sZawWeJIuIB7uN4IntQEqXIofdPA5f39z47Bdl+HyP//4Z570LyX3U7ZeSMiLZJ7HQIAwZh34HikaR4hiFoU6S4EGxluQWa5EnBsL2X8rYhCpwYWS
dE8cknC+UAivuQAbTKJhKcgiYRnmgZ9MGNeGWvE0XcvEJ1kS8XMWAo/cwvRBFnuU5YQDVUx1SLgy9I4hlwkMQI5cf1tm1XU5hiyg0UC7MskRZVKhS6dbvvwR
qcSPIS25m/+Uj9KgdWVFde71aUf7vporkkQmevJXdGXP7jiONTCCC+BlPfRlfl0brJJMdI/K8TQ8f13Aaoenm9hjHQo8rRqzSOXTx6UchjfyP9mYwaUtAPsT
xtc8hLWF8hadd32+Cvs59PcXUPaTLdkbce1c08Vk6FA0Obt3FJse9xYUZ7HsIQoSQcFWY/C+JA9W7vtUxp2u63HilAvf2e66xZQwYB0aBhxSGQSbTNjZYAjf
GZ+5iVhFHHnkGAEdaIkKlCWxzuSCxkdERN51EXiJXOs4yw3x/trVPmK//sqcG5lFPmDU2HcjMwSl58ksVq5ji/TeraCaffop+0hHnNsItwfE7BdRvkdeE2md
9znHHdPGYR1YFdWIiJZuFNfuEllEafW4/IZBEMaQc5OTKeIj4FEq8hG7Y0SjTvZcdpNOTeV+0tFYlnLju63mjGtNBZc/kRJGQQIuSiWTFGXIJ4IuR7nQOwJa
IMbrAgZm8gNbh2oBeLhdwHd99g3aDeC/UsCBDgC2wJsUloqhFWEMV4QxG119um34KKj/NRSR39mijB6zex5l0FrGuYLHjGdK3qAHiARZQztwISOfisSoLL5F
idWzq9uCyoh17oun2kIok/64Rvra6hAqHuXToxpU/QiMX2uUIGPUICL3YWXujnb3lR/eo8ODvt+hh5k4K9VbrZ2pibWrMF5lCopMtqG/a4xDCVjwtKfkfB4h
j8mUky3xp9RXaLt03peRvMttMNnqP0U0s9IUk60gAxS3HeEqnsyFcvX47q5mlMnWvtvZlplsrZuKjR4PpEJ2hb9AgRj1zjE00R54auLIIHBYuhJRdLMQ3t1k
q022Y/3SHCaqtKpOfuM0rCI2RDYJeW9F7Z3wc5vs8mfwkkpklGp72iZAtQfDPEuM9zr3dPPRfXc3Lc1Ksa3NSgOc3VU/FyIX8KoPZ9Jl1yTJq1h8ked3qptS
1GTqVBEfmB2zPAlQhldFJ0/FnfxKlbidFRa5LxMU/04eeY/F04zGwrBqE8FvW/Ye+RgGmxuYQndljoc/IqFGBQ4P4y8lVFqO2PCM7XaF6bf9z5hATxSrnh+m
fBaJHnX2Peqp2ed5k69/yV64nPdEJJa09PisvytDeTlnaeJNnD6Zwl3Fc/gpgtsttRxAia8Wk+3pyQ6LFOpK8usqBMjEV7OpNQlOmF6lWAo09F4CHn1nelO0
O3k7cNWnodPSV3vc5nwtFKtJhV4vQqL1eO6IAAWpQjVqzJIM7gTopTBHWizMwoTBzQ/68QaF5Gle9DjAFn9juQLsKMufudfeyNWI2R7bR0PxEloeCJVqyB/g
9z/Q96X/rXsChelruRa0LJ5tWCMu6iMPB8n38J+ux5SXpRtNcU6P0W7r9RMexX5zve2akLKl7NfEbN7ytl96MwUoWyQimDgLpVbpqN9fr9cuULKQYrZJw5/R
3btY+ALuNThPnLcztPt3DlVpAlXq+SFZjNYuQCFHWk8b0XzV52WIHEoCE7F5z1rGba7uLTDqVaY6eftBbbzpnlBLV61aWnTyupOt9a2O3bdSWGRKr56WQi0k
Krfz+tXtG70WKlqsLUMwgjt0Q4Dpbuhgm9laD75+9f2bL16+vbm9RVF+h6kulVpqzcAyjHt5xAH1BoP7xZhRzz4H9RiSfBwMg/Pg+Rh5jzQI+DKMsMB7Eevu
K92kWGH1shCXPE57KdZ0wRhMIwnjfDwIhs9OuLnvpWi+aaciIl5jrQGJsU74isTgH3o6B0bs8nKw+jA2qT1iA10oaQPAz5f7wwt6XczX2LBtyBxAihkKv0h6
CTq5LC1mVUQuKx69WYn69BBdXS9dcF+uiflw9YHhMUvmM44lMf24g2fdSoCF4CQAEAJ+gG2CSICIKTS66OpKgzTxRG8m1Br7U+iyIl3uaIE6YnkRGrM5RxAN
T0gIoqJtM2L029JXgpl2RopeolBEP1gbN14OBtgIQhpXjnVPKgppNmuQ0BwLr12cPTu7nJW2UYStJ7bFsaHV1leLfrlXcpvQsEYJMt6BVOkUzC99UHfeoFTS
iHza0vqCtKbWr+cLTyZ6xw1bJwCRSrfT07Ph+fmBCM95wudj2rVJacJKhrlnbImBS82AGz47G3iXFR8dgMUcoJut5JAiKo/GvVpaYjzOo2aBZ2QB20jalC1d
7Iw/O7P9AUlHptJRSEuEbKjgYveiIuOLgGeRqk1y5wuZqlYWGrs2jV9MDMksJueBPH8ymRf+os1kbINH46btTmwz0ZNURkDbj72Zfy6GTwgebfy2GdoY0kQy
mHp2F6qeDrMgRGPUwjrsUavW00rl0cherG1LDs/P+OkM3i1tPnyIWzHaolsMJrCksaD9uLR1qKMfOAIGJe1R97EYqHis1hTFMg3zxELNRYrdC1sIt1qTVRHf
S0x0XtqhhqVKjRyfwYmoZ2NmhmuPaMzQV4WnTkvfmci5OKvh+mBPFtXD4bLpaoXGD+hM27SVx4tsexhzdMYdBAvoOFrIe+3nvZlRphC1nm1MfaBGDGppq6dT
n1nm0+lJzWgne9DmnDKOGBUgWSfXrBHazKWAs0h6dw8VGbR1T1TosUr5pKKYN5E2xzDWwv0WxsWLCm4GJVTvQYu94P00xLZt2g6oA0WsrEF8ZitqXNGq53sC
1chx9uz8/OJ51WHReCROrRSgf25FrQhOgpOKzOz50Bt6e5EY227c4y1Lnjy9tB9uGuRdS7BB4AdnVu6eXw5O/b2CzWbBM3/w/xEMy5N6zpwO9rdm+sk97cng
rzkJAQzxWRbxhB6kdTY1x+hFm1U4inat5f9iwjwJa9hC92P9G4UBe1jYn6O6kC3jlFB9JbjqnODoJ0i6NbQ5rDhyI2z55DLggdc26km9C6+sXyP2WICfl4b9
DWasN7HZEjx0pmlwGOV152lU1wtASU/jFCVnHYvULGr3NdoIsHLEVynmFFd74ssmoxYNGSMRqPqcoS6TNESXMezOYB2TrVYi8TjRxxYlME3Lqi3uDs7Fst3s
11pwuzctl0ZVDokTcRkMmpI+aNTaUN/uhp8/zq+oliikKsRuVEEbTm1QTjQ+0Mmf8g8FZBsWCxLcyqoCug9AcXvhUYGzEhadAiMPc6X1a2qHex3s6Uho+wTj
1FNqUCMwwoYLGC3CyG/Tqg9lLu3I/ubVrLX6OxTPdOqfHlg3GqhtVvda1dZvcR7bpDhltJW3NZ3MkH7Oyu7o86XwQ8461u7CBb3tmpNFawOiZsCxOZCyNhiq
93ur/1l9EsKxILzHsQc8b4CuGtGqKCfl1oelnd4TtRQyu6RN1uyj/EsVHiubh9kGaq99WhawFwu5LlXX/ZjuWrUDEuzNgNbY3dG7o/ZZWb4rt8CxSac4wqN9
6nucM+h4R1OvT8T0u5H1ecfYjMNeG50bOzgld+gkV2/h6rsV35i/5hBpXJIc2V8DPfm03sNzEsM1H+885TgMzqkOxPSu93Rb7ebhDCZ/dnjbmxzx8L43md9p
bjM3xtAel9PYUG5tRu+nLp3p1nPp6GfX2Ao2m+yeaz5PotPqPRSwXaVJmFGGyu5x1vnE3OJm1zqXg/37X6zxnD632iffvkfmIK7OTG9l2UcUjXO1ffvHOFyj
B/QxU/0w7QDvPTrSXpzFtSGpvde+fVdI+ck2D339yYKJfhzv0XFi/q3EzuzF2x9WONNvN8WZgLWL/hsYWdn1ILdq3PS2uPx9HHUGP8iLRkxf4CgZU+irrt/L
xyDEY8zMsGlxxN9g9/DJybZAnyr0tx3P1V/u0ScWnqu/2utSGnUejpp8DbH3QI0ani/y/qo6Gy1x3rnQK0Xac3as47b8398ykRIqp9eU1LlclNJT+g6ofIQs
m+7s90ZuunQoMx16qx/tDtumW727qh8pWselj5zwNKrIt/nXKp3cBuZTkLx40APr40h60f5e62lY/j+A+CHsfsR5phXN1UGAmp5UR6np/7UvtzTbYOAh0/0X
BfFccJQrAAA=
'@

$data2 = @'
H4sIAGz58moC/61Y227bRhB991dMN0UgArIucWskqcS0tR8aoLmgcS9AUSRLciluTe4Sy6VslSGQf+g/9Bf63k/Jl3SGpCRKoqXY8YMt7u7MnLOzc1mS5ZkA
P5ZCWXZ0JJNUGwsFhIl9oZVYQAmh0Qmwb4ex9IYJzbG12Gv84fELkWV8JvrN8E0k4rhPJs65xVlEqBd+0IloGfQ1mlEInA3Tar35OVuyEdcVTCBCnscWwlz5
VmoFa2uvEbbnQHEE4GuVEaWAW94HYYw2fYg1D6Sa9cEIekTw6SadXsjjTDioL0PoNeIOitvcKJhs7A+suLZT9mMtBAudG+C+r3NlP374h8HQbcxU4PD+PXxB
ZFbWergMnTaLlQY703kcgNK24j5gZb2V2riz2qe0IslwMwQwqAeo/fsfKwFvuejl/qWw2WpBXwlS7NWLPObKF/DsGYwccGF0hHJddKszrQxOC/pf4s6tnIsp
i9CLzK1kUTqQc4wmnmUveYKLqT32uQlW650SSW4FihQVs2fAvkvIpRDkgsHTTqITGJHgmRGBRF+o+ixCPscf0mHf1+KsnAwRby86WmaQ2UUspkWBPoq1eQpL
Kg+8J2N/7Fc2H4y/fjw6CRiUpVss86P3gttowL2sg6bzCejN3t/gGEI5y42o95JZTJ0E0wCECjK4kohy2NrMyLavuxGlksydZClX3Vx+VimXAXp1rqWPbnjI
k/SbOuAmQ1JzJ17LAdW+80qHNuy5WzTvRuKVjYSBHg/m5M+sDzz4M88seSRzbqShSauTxdaw8ODhwybC93tzHRo0vBBJGuPJnOk4T1SGUWFEKrjt8dzq41Da
PuDWEn7dGz8apdd9GIfGcaqQaWHdzSUvsSYsRJUXXQ7wBn5uDPrnhlO4G+j444e/T0aY+IsMaOPdyMH47cnoXnFPCPi0Br4B82T89vR+QU8J9Mle0NPx2yf3
C/pqjoG+H/RGxK0Jp9wsDqvQTbiZSXWh06cw/oqCceLl1uptRp5VMIs0NgkcKJ0aiW0YtMKG7F9Oi7qHlu5PIjQii5BRZWSTVjP4nH7g61bWhVrZN/IvgcxP
ifmyOtXlaDOpq8lBLNTMRjCdTqsucSDJ61NY46U8oO6OmT1+lF7DqMpdTL2IWr7ESsylpccQe3LKF1SQBnARcXVJhfuL7ROhBtYmcDBerBcfXxmetihpjJAw
1le/ISmqM7vlBC1Z7sVi1xbbFiTRSPDAnViDf5F7rv2cdjEZ4qCaqNJ8OchXz1vGVZ4w90Lj3WCfwGs8rH3rr3KLrU6Ry2uxIdEa1hQ7qHs6WOzOr84+4WlP
wtTdcHpb38ClWEyLd18WciCD8ph+lS7flW6nAqkELslmz+t+iBE14Vs74QwiI0I0u7zINs1z2MCg+RpnMuQuhkTzbIO9qM0FuicH2NyEcyuFXJxXOgUpLzIq
MjhHNzxqfB1xR8WduZviZbvuU1wfotB1wutKJgeWwsX5XCvLq8atjWzUVTnQ69hb1tebTFZh2bHitEpuS7YrSnGaUnSrAHxSD6GSme1k8uGQ7zBl9BW7TQps
m7A6bbrZ/WcFHU8z9ijUml54KBw6jnHHqQffPbZzDf77ly5acIuc6mjxdVKRrT2JVW2zvAPpqvhCR34RIBVe6MqaTpjO6e3g7rh+3PLu8agPgczwBr3AVhbG
4pr1YcZx5TF+LsDhr4YGrO5/m01uJ7zostK+pqwA1whSxVKJYy/W/iUi0av2ufC14fQVAdcVuoZw6jhlyzBdvXsx9xcprvC7A776riYpWA/x2r1E3R87vHQw
9zlEfC4grborv+E1pzWYDFuv8fWXhPLof0EEx8b7EQAA
'@

$data3 = @'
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
'@

$data4 = @'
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
R9kRAAA=
'@

$data5 = @'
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
'@

$data6 = @'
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
'@

$data7 = @'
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
ic1qdcO1nEecqTHm7OQ7/wFnjXjL8SoAAA==
'@

$files = @(
    @{ Path = 'src/components/portal/portalClient.tsx'; Old = 'd94d204cd041f32b5d1e222135ff4c52719a7a62d64af07634e0867fd2c55bc5'; New = '45269756b7e803bf9fc02d87c3a30055df795db97abb5116b8d5269f7f41e810'; Data = $data1 },
    @{ Path = 'src/app/portal/home/page.tsx'; Old = '905a5bcdb9744c0f623d82b60af327182d71d76cc4084304b4d04940c23b5a46'; New = '62f23e797b5cde1f7d1dcb1e60d49efaa2cad8afc08a4eae78fa0d082ff902c4'; Data = $data2 },
    @{ Path = 'src/app/dashboard/portal/page.tsx'; Old = '7883fba5877b3c8a6cccc42395f0717e6d6ca9dcaa76c624100110b64b3059bf'; New = '09171d23bf4ffb820764322bcdbb573a6182ced33812d0af10b81a652b094162'; Data = $data3 },
    @{ Path = 'src/app/api/portal/claims/route.ts'; Old = ''; New = 'dc3911031e12a098a1560b61932e1040a6abbd4e6d228a7a83dd7788bff35996'; Data = $data4 },
    @{ Path = 'src/app/api/portal-claims/route.ts'; Old = ''; New = '28e5c987b886136d4603f2105eaf0abcd40cbb3ed09e557eed7288368a397e6f'; Data = $data5 },
    @{ Path = 'src/app/portal/pay/page.tsx'; Old = ''; New = 'ed0d8e1003b880637a9e616d468d4caacf844c4bc9ecea8b19bbc953b71037e8'; Data = $data6 },
    @{ Path = 'src/components/portal/PortalClaimsAdmin.tsx'; Old = ''; New = '1f0153f68180791e510c6eefe14d94f4b75bb15ec108a807a2bf04ee27c8c703'; Data = $data7 }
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
$backup = Join-Path (Split-Path $root -Parent) "_backup_portal_claims_$stamp"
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
