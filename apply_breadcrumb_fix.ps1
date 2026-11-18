# apply_breadcrumb_fix.ps1 - Back button / breadcrumb no longer opens a 404 page
# 
# Problem: on a phone, pressing Back on Bank Accounts (and Bank Transfers) opened a page that does not exist (404).
# Cause: the trail used the folder name /dashboard/banking as the previous page, but that folder has no page.
# The same trap existed for /dashboard/inventory, /dashboard/companies and /dashboard/payroll/settings.
# Fix: those four folder names stay in the trail as plain text (not a link), so Back goes to the Dashboard like
# every other module (Sales, Purchases ...). One file changes: src/components/Breadcrumb.tsx (7 lines).
# 
# Safe by design: runs only from the frontend folder; ALL-OR-NOTHING - if the file on this PC differs from the one the
# fix was made against, it stops and writes nothing; backs the file up OUTSIDE the project; re-reads it after writing;
# keeps the file's own line endings. To undo: copy the file back from the _backup_breadcrumb_ folder.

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
H4sIAAAAAAAC/51Z61IbORb+76dQeqYy9sTtBobNZh1sBghJ2CKEgmSzVYSdkbtlW4vccvUF8HpcNe+w+4TzJPvp1he7naSGSgWsc3R0zqdzlb
08ZSQUnMWZ12rx2VwmGVkSrF7SbBrTGSMrMk7kjHgxe8yCmN7zCc24jD3Hfc7juyqLwGevFHUyZfeJjK/4ZJp13adzNs4KwSIPecT8hNEw82o6
HGMtCpN8NjqRcQbhxZ6fg9CspMEGEwwJAvLH/37HP4K1MZ/kidaZ/PH7f0ksHwh7VIewiKSSZFMgYMWHNCYJU5hgdWZltAy3Ykozcnx1evTq5O
rju+NfTt5fvD570ydXLJRJdJBmCY8nXagu6IiJPjELL8lMRrlgh26BrIZkQJYtQiKaTkeSJlGfmJ9iq/fKkTyy6oKVx/eShyx1nBXWaypYSs4s
g9dVVHOkI1oZIy5EKaAm4zJPwimF3ceKZ02GIzo5CQsZn2dNulxZkpFgfhp1mdPFDE7XJOPSkhplrOtCw1DmzXJOphS3JsfkyPJAYCHHruE6rK
B/yzyJqeg3gPN3QyKnMe7PIrxdUMKUt6RNgq4MyTJ6kEaFP6KCxiHz+hXGD4pCji3Fss8TOeaZL2Saev06YppCnpJzRbPsVq6fThnLatKtXHKt
KZY9zNNMzljiCxZNWFLbcGJp5NzQ7JZ7FkeysqGq0j80bW3DhMUsgcnljnLDG0Or73BKpZsB4nRy9qb5fI481sR67UjO9xJcXtjse5ZUemkiRa
NTXBqSZWSzuZALxhpOP3Wkwp9LZ67JoFkG0NTN9NdlHBUkJ2SLDE8wes/8bDFn605yrijkg6Z0v0EGVaCFOm+mNW8wgo6q5O42WULSeEvKOVek
aoxvxSW6V5Y3XdeRJZVittmUwueThR9KlJdYZ5d+PYWCimJRULtfk4RcDkfJE9Yo6bqkbpWU5HVoNp2LXOXxRjKuY5OmrJprqthoUmMSfc0fUf
ssgxE0oxlTSafBgd850qYDOxJ5R2M6YSptu3BkmcqJjfXKklyMA3QaL5pi7MSQLCPKcrLFlz6mZXQDHbaF7UqWBciDfyfyHtnoQSZ3YyEfavd4
ZKnkk6NuvceYPdSusSLlgj24BBHxbMtln4KkuVateqvx7v2rj+env1wcvTu93ugyzG/XSaS0NNrWWZ2/XLUEqVI6K4UTMupFbD3tFcZq0MbKc3
zjdd66J2kO50j+rHSJLZ6yXi2L+rjuQKXLaJDGeRzqdo6nFzlKAA/bQMO1Vx1AmzDEXkyCf32Onn0f9DKWZoqlQ1a6N8SuERyG0DgiHz+evUrR
XuEDMk2EiMV6wlSTA7gJj9IuWsYMmEwYUQ1x2nO3VNHjLDrnd2xNDW2eVqSmaIf89htUu9nx/0b98e3yxcov/t7/hr9391bfB7w0quI3ERvTXF
Q0K5vjtlHIeNbcNfeDaqvf7hQMS8IzNoPpIxrevU3YGJ33oLElxybVno5J+4mT2nFmx7kQigrI36LFJ1CoaHkRpzKzO/VZPcHiSTYlg8GA7CiI
Npd3ydOnRrGbnduejh+9XumWOxuHW4sTdg8L2oBhMNRIEDJGg9IWLCMclNphPtl7idUhNMFv3+/YHRV1b/htb6qAKVRyC0+URt95hSKOqiWs9P
9VFbHWqSAf5kmC4HAa3azptXvbKt2qrYUdDK1uyA0LwYbLX1suyfQk9UehP1tGPJ0LuujHKG+rgvzzDGmJkvaMPvoPPMqm/b8+fzF/7CxbZZ4y
IpYzmkx47Gdy3t/dmz8+MWMajbOXc0QN/B1N3Tjr7+430hI1/a0RVxuH+FFNzy+yliaNBWuU6v76dXUQGGAcTBhiCy6KpORrTxp4pW97BT0USH
YXcOqBpw8uKVrmYFnFyoD0ARiRvf2u/XgsMzSqfbK71yXyniWqmPwTGZHmmdSZzv08THHX13Oq+j8PU2pC5yg6aaiy74gmn/QFYWqY8hjrFlo1
SevTSrud4cNiaRn8SC6ngBTZ9BgBTZ6V6Yz8GJSYHUT8fsNkf+YVxhIq+CQ+Uz4JVUI4Knr1LplQmPyii4iKs2v+Hxiw+5P59JrOuEBx9344U7
w/wCC0fT7qNR+j6K2GFQCWOkgRT0XSObQuXuinHxtUlA2WjmlVKudcgng8xjME85VvQL0vKI1LCaWQSNvePU3avj9POO5t0fGM/p+Ydl3yfGen
S1S+e6Xqgm579S3FqiOf8fit5fvp+ZpRWu3qs0cKfAbL3ecrEgz1bdQtDJSJVQEd0teJohoEByn6otLuugVKy0b1nfeBc8qjiCk3Uszvy3UmBJ
+nXDVJKxMbNh8NPOUx3nBpP5vsq0ILmpTqHgTwoGGr5nnndI60YaptRkdCN6xjWESyhHJRd0ApNv0v8pqCTfA0u1bL5T2U9//1i9/vbgRun+wU
caX/rrjz3je4czUGa35tcviMztu6dnTRVTxW6lCRa3QB4Ok5TXX+jx51dVuvAA178IIX3ilose3JE7WhVptqdam2vVZIKv4lOLlji8ESOjTG1z
fg2xAHCgpj3eHGkX/Wrbc6qja82UuroVVCt0WnSsopsFx9SUl/luNpseNtzxdVE/6iTVhTdz0HlOr+KdhKjb568hagVps3+cReJXzsoPrI6xLc
3jeC5GLP2yFoLHTiCYbr5x3gWbmuVqfyaVXR7yCQoqj06r3afDgI1G/dK6MbfS1FpAaAbErxQhiLBZlihUi8+ia6NJpsNVUPHbE0xRIPiSDzhM
iHuEfez1ms3nJxoSSdyoeUePs7+0gBkG4elRcEEyajiZot1BuzSXY0JQghtaTem9tqsqBEPZl39Im6Oqd3yME6W+tn6F7LBPnF+18uj96c4r8P
b68R6Jg7CQaj9o0au4KisQ5GNL5zk1x13Qza3M5/VQoelxE5MllsUOwkGKTlAHbb0RBi5I7QsjBtHOYlniqkjJEL9NRtAxpgAl/EMU5lYtFFwh
ljxJpisJDyDld/1+kraaOciyjVOMUymWFOnFMVzal571frdjjrEtab9IgdFcmQrD1Obk5nWvZrqpqo8E4nq7abVOrDmoE5ZRP9/AyEHVsPaY9n
bS/wOr0xF8hy7WOJtwQad+wE4zZtTCuOgIHFjCpROaq47HtzW84p3CTTje8QVNYpv0C4gTC1DVUQUGOUz2e5wIQdqVEOJE9l+dp4o+YYckDW9M
Tis2duuCnMB3uhth1b1o94hjMCD30kGCubQ/1tC/ZvfEtyA0YjSsFl+A575kWlnK6MFKyem9mu9gRyY3bZTbdqRKytrE9oGwPlloHKDpKqPLqT
O5XKbPjneTptF7fi+Lr2XlBWkYRa1cHD/K/gt3OqA+fQaW3W+5XXAwZHPMQ0yzJEkQcSVnp4IRGYCdqBH+DZxyPwwWLp8+jzg1oNVTMR9jL5ES
knOcEjT7vTaTWiMQQW5ci6BQsFmTBAqK/GeJwbdDexcAjUklMPz0ztNZfRln2njFr3JQ3cqvJYog5prVr/B5MfVtucHAAA
'@

$files = @(
    @{ Path = 'src/components/Breadcrumb.tsx'; Old = '264fa86eca65eada7b63ef5a561f90fbe8182bca2bd5d3fc30272876a6f412bb'; New = 'c3b8b988440dc21013b4605179dc18f623f8cdce3a6a667ec04795e86f4cc916'; Data = $data1 }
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
$backup = Join-Path (Split-Path $root -Parent) "_backup_breadcrumb_$stamp"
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
