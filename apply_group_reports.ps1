# apply_group_reports.ps1 - Group Portal, STEP C (website): three new reports. Run ONLY AFTER group_reports_stageC.sql has been run in Supabase (it has).
# 
# What is added (8 NEW files) and changed (2 small edits). Nothing existing is rewritten, no database change:
#   1. Stock          - stock on hand and value per company (same figures as each company's Products page), books Inventory next to it,
#                       the difference, search, 'show more', PDF / Excel / Print.
#   2. Customers      - every customer's balance per company (from the customer ledgers), net / owing / in credit, search, PDF / Excel / Print.
#   3. Vendors        - the same for vendors.
#   4. Group Portal top menu gets three new tabs after Balance Sheet: Stock, Customers, Vendors.            [GroupTopBar.tsx]
#   5. Each company's 'Group Access' page shows readable names for the new views in its access log.         [group-access/page.tsx]
# All three reports work for one company or all together; customers, vendors and products are never merged across companies.
# 
# Safe by design: runs only from the frontend folder; ALL-OR-NOTHING - if any existing file on this PC differs from the one the fix was
# made against, or a new file already exists, it stops and writes nothing; backs the 2 edited files up OUTSIDE the project;
# re-reads every file after writing; keeps each file's own line endings. To undo: copy the 2 files back from the _backup_groupreports_ folder
# and delete the 8 new files listed by the script.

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
H4sIAAAAAAAC/6VVTY/TMBC991eMckCtlDa7iBWoNAUWJIS0WlYqHwfEYeq4qVXHjmxnu90o/52Jk6ZmqeDAIUo8nnkz8/zGiSrLgUnBlYtGI1
GU2ji4EWoHG6MLiBR/cImkdXTcrIFC7tBtFRYcmtBP4b3I0QmtAu8bPOjKfUC7XWs0WQxfDFeZUPnXMoYVQ8ljuK6EbE3PY7jR+efKxXDL3V6b
XQx3yHaYk9NXy41twyu2G/LKiomMTw1H5oKkjAyOv/d9Db5vqZF1YqsS12h5MnTNtLIObt99gxR+jIDCt4Zv5hAludFVGcUgcc0lGYYuyPaJwu
ZPu4Mm/hMgKY3eCDeV2toA7M5b4Rm17O0d4Imd81hrlKgYn9ot5y5Au+7ssOrtHZrn9zyQdZrtAoBVv+4Ce9bPh7KKggtupn0xYVfv+71TR/7c
zgPdU6/6LMw3vxPS4k/9bDW6KFGJ36sIbB3AILEW5OdoxB+8VDK+wUo62FSKtcKFjy3mF11eoxnX4DPceqHPIVjOwTpDaNBMoKaaOgkdpUU6Cg
U4ngwe5XFu0nCKAgcrckX6p320B8VgPIF06VMA4B7FKckMK7ed9f4eAWAviLX9TGrmp3DWEkVQR6akzgWNJkBDj+GuMgrGPnCRiXu6BtDatrs0
ysup0+UaTbT0+72HdQfJ07qGTNhS4oGY3kj+QCSjpEI+OV5YsjFqmhuy5ljO4fJVDK3Xd9Ouoj29ImiaI/B/QV8QtFbuOxf51s3h1UVvWIlHOq
PLq9/yUCZLqnjS59qgyqLlor9w6AQeqY7Llw0ky0XSBvyBsKwHITQd5FB9WM1VW40ukQlH7VzMXvpy4Fkhsky7153U4I5kiLLP9DThIiFugiXd
sH9hynPy4h9s0wDRVTcrsByPu1Hqx6ablFbRpLhx4E95/R9hxw9p3QY0Puz4faKzPsk7Tb0PvIGIbmZxzyOgaqJmufBJepKvWpJrn71ZJG2SsM
7JpAmIoNYHLYasLNaVcwSpFU0b26V1PxLN03N2CrrX1HKqIUNzGAwFCaD78xxLe9GWBivCArrgF0mXpUs65J+MmtEvKG1GmUIHAAA=
'@

$data2 = @'
H4sIAAAAAAAC/71ZbW/bOBL+7l8xEe66MmDLdra7V6S2e2kaFAVybRAH1zsUhZeWaIuNRAoSHcen6r/vkNQLZTtxAtxdPzSSOG8cPjN8SDvrjI
IfMcql0+mwOBGphBzw6+VySX3ZU48zSSTVTxckihbEv4MClqmIwUkp8VHTVrwREa3H/z7wBZf0QWYD9f3CvFgK119ubs+v5hezmaUTscVAjZNo
JrcRzVRoqJguiU/hSqxuxAZV0TMT/AwymTK+egsBlYRF1Tv8BL6OorfgY4ySBnMi66Gi08GwMgnnF7efvnye317+6/YMbqgv0mBsZHql7BQmkH
cAfBHQeWnqDJxz/MA51RHoMdiQrHLl9LSCHtfSF9UzSAEypLBKxTqxxeZLDL20vEkFxlgbxTBKkwHLaqvzxXbuizghfItKH6wRWGzRB8NozPBB
VbHhNEXFGxqL+0qnjAv0oFa7Z3QzD0gWLgRJVXS3KPRRC5n10RJqXvi9lmtUk1QsmZxHIsuOKF9rSXiFy5tljYEFiQj36TwLKZVHTLw3sjBTso
2JTAr/7ojqTMlAStVIo+mvUTemaRXFsTlclPJVJNY87ikPxLMN/VNL22YQsfRBl0xAl2QdSViuuUGfNnLuo1x2TVbU7ZZ4VfjOIcWq60EkSIBg
PtOvV+YF621S1avbrVW+lbJYAFSWot+NpO4DrkzX1BKnnCwQuVr80jy3xJckymz5GoZao66MJ3U0LD+TmGqdj9WbrTNuVf3UVf8f8nou237P5Q
usRKJKSyslY9OSvn2fut++t5wGtPQWvCRYXGmW0qwM9bJ6a1ng63iBSHvEAhcbrftZbFqJ/YD/eTjodi3hxTrbaun3+PDkOtA0FakJSj21ZB2n
ne4lS+Mq1er5kOFaQWHOjFc7jEuyLfcB0TyZakBXopgKlCQbgt1iSaUfus6AJGygMTKoex5C3yd+SLHSuOhjXabUgaKrDbEluGjGE3fd0nRl/E
dtWo3/yAR3u6VAA2/35OSHt8ROv07pvIS/JVVDS8vVwLMkagC7Pzwd9pzjyyET59K1TOAWZgkh6HAQIQk/f4LBHWBNU8zsM2bl+UTlzuTXzYuu
PU+1uGhbL7eyjhvYOgqAC7NSTumrU0eiu0QDl6KnA8KnmkiUnnJtAJ+ViHrUce9JWestMXj08Unt//ckKiUMtm0892A0HA5NZCnFteElePyIkr
RWl+34jI8VxQ0PTak87cGuLAzT9942+XHKNLwUljGVoVB76fWX2W2NySP4OwTZsrFohAQ2fOqO4XK6AZUjtZjmo8KQt6LyliH86kU3Ps3SHMLR
EVAY3gNEk5ZddOjkNdBost5wkv9v3j9cXl3eXr4k8ydV6o/koZlRGWPT/poMNAtXNe0D+T+cN40CawdH7+Vu3a0wPw7YPUKeZJlqMBNnlfTjte
KkyGeRSk/yHBISGDJw+hqKYjrWA9O8YeLFeGC+lX48zxsP0O7UCgFOJhNwSBAz7lSQtEM45K2HuY6Eop33JHX7fXUU6Doqhi882gLhoO1h4+YQ
E45kpiSkRLObJggLRBmSdh5kV3SpUFTvnPAO/kFk6MXkwR32zPMyErhybiPTx0XbdGFgOkcXzmBY21VIvmL3qiWcnGgu/upVy9nUEo5jFJvpPd
21XNniA/gdXXiYDdwBU+me9sAZWltmljUmbL2/Kr19tU7T5HTqn8g5puArC2R4Bn/7faiSXdb0E+teSYSjHSiFI2f60VqS8SAc1dLJEdwt8fA3
Y//BLXn0qworXTE8vTlDGMLpMHlwrNgArqjMNBfWhxEQS+wuLbqcUdo65vySlfwd1QQ2uBC1NkyGIPSjkWJYx7WLPQaucCcUErGdBYgOLEn1id
N7ZSAkHAGJntAr1h4apR78W6y1jNXLiFRCILHBVr7Gg2TaKZ9z0zgQTYdKNVuB+dNHMSt3JlvvhcQDBubvVOXKWCpMVRS1/eYg+K4ERw2QtjNf
HdWajO+CyFqu172dAHTjaJ1qTaGOF9O8JusY2WJa12z1L7eouMqCa43Bc9qXFdfpblyj1y0QmX8zpk6Feb0XWgF0PSmuhE8iqkbK8nMo7398r/
eMgKjT9Wk/YCuGB0OI0TcWkpOF+qAIW6QWimGu8dTHfLWlFO3p7M6+NZ6XNLm1UPsLgdhKIh3IMqIP6HVFkjN40wMSsRX/JGmszpM+VRQHR9tl
plS+pkrB2eAf50B+xhlWxvS2ffzH2oki3F2QBJhSBxbHNGCYpmjrgbrIYXxN32HLUNq7JhdrXBBVTRcR8+8meVMfhZqP5syTXJ08ip3lXkgO5k
8/UBWXOtPmdgMRpQ0f9VezxPb2+4Qz03RJunWmF+rUHR32tb+iuG3srN7RYDSledHEzdWYXp9DcVmwagWogjspjyj/xXawByJ7TwDsyYoMZdh9
8QAWYB5QOW01aw+ukZWrq0e0ivd4kK0TfbuBncSEi83X6zya9r1J/q8anem0rbl+VoS3aiFYCTb3xc4fwErRBiZbd31lUbkqEfSBxAnOEPPyNS
QyO0+SrtdyoWrR3P+J9C5DQd9YLqkLIEca/QZIlbA1Zk+kSbeYkscc6jF7ZWTnZWcMrDz9OjRt5itlqxCv5d4M8UNEJTagWUJ8TT0wleocr2bP
g5ryLVb9TCyR9fX2zC/w8lXfSY6SB32XiNAplfQIHuLVxWiv9bGLlkrNG+Sqa+yEo+G+7ZoQOaPXaH30JlF9tGmsjEeM0/4iwmtA5zBN3TWqNm
CV3GIv5y/fx2o6dCtUZz/QowEum7XP47g4y7Os8BApuqgQKvgXd6VNyWCQ2Hq7Ie3H+ZxmthtJXpHhp+nLhqT8cf6ieWiN8hBvuQ20A69iM0f6
e3Vif8FukqQsNu3dVOzOBf5j7f5ZbbZmX8e7zzg83SXVp84Uf3vA/bs+7kh2z+QW2fVpo5jjVY8XUb5CTjvBw9dwp6RfCDm1AtjKNJfdUuntYG
EXCcp5TBLXxfs/Zi6N9inLHd1OclY81kL2iMwPvDBny63+VYir633kEj6WIZUbSnnFdBTNawoYSxeGe9VoWoAuH4Z50T0kExFrtxA8bOr7QE53
eVJnp7QPUqTc+rnoW+qZ35++q1N49VLkqWd+hsIg/gD3L/V70f1D+XaKRwiT+nhk9TYhQ46qMqQn8RidA4vqpl7z61fDdV/Oc0OxTtsCeu+xPu
1RX1Ui+zPd7zjdzl51WUL1Y7dTdP4EEYTBga0cAAA=
'@

$data3 = @'
H4sIAAAAAAAC/81WS28bNxC++1fMIYDIdrtWc1TrGEGQFEFcx7DTXAzDoXYpiciKXJNc2aqt/94ZPnZXlnPrIT5YO8N5zzfkHB/DX5ef/7mAi8
+XX96ewW/gVsLKmn5a6UDoGtrOSljJppXWwcJY8CsJjXIerGyN9Q7YlTfV9wLedc6btbQwF43QlXQFfJW6NgODl0fHx/AFDSzUEu06qFABFtas
g9laeDEXDjmdrrwy2gG5EM2tIxe30WMMK/JbYf32NtsHZrSESjQNYLhkvBV6G71eoKTKOVlTdxWGjsnC+fuv7y8B415i4qKyxrmkieIzkBtpt2
DNPXyXsnUhzmQYlIe5bIxeItuUR0fyIcTnt62EMyzRJ4XOTmASop/AE0yqVKNAuK5tG4VEr6m0l3Yhqqh+iU4fjwAdb2fgvFV6CaM/TKoPpIZf
Q4yqLqDT6q6TORWK935lmtg0tJZ0PtbZ5sDb49RyRGqxHpOV8HJp7FgBvfoReefxUHfrOfZhP+ZQDDC62QY3zr8g91xMrE2nDwWz2Aw2osGUzS
KkG3h/QBs7PsvwA5arPyOxLZh7CR2idBNQOgMkiYVna360+0FT3qWSU2NU/eMSuW69FlShS1kZW/8ZD4qUwhuUwH5hcKnR1zfksULIexJB1LDN
DAi9fdYnb4LTJIMS54HPNpyMSd9ZnVilch8U9kMyzeEUZWcwRfNREwPZs56AhdbZBk5OTtAdzs/TE0Sq07VcKI2zcQqTCVq6CvLolecCRbv2NZ
nVOVxOFv8WflVa7F3NmEaIpvDeX1x9PPt8zuEX+H065XBMP3298/CDNnYtGvWvDBcMOwBu8Ry3BVhxn/N63qyUPQaJQqdl6g8l+rjrj5/1hDJ6
a63YYkXDLwu6WNm1o8oiFQmsy/UNL9eiZewhRhAqSo7TAH979dhnsJu9esSQ2QPaqvnuWzFMZf9ZBNV+DkmWCF4MSCMeEcjbm8ggmxi8GEaT+E
TwaDvPKLHxm6yEcbSvWeISzZGf5284CQPHg6EdHwEwJkyDMcooBryXVz8eUQH6O3k2Bg05c2U+okiUvk0jfyCWj0hMy6XwaiNfEMtHPFUB4n1x
GzLqU3TliEsW58Z8dwdCIy4J1WqxkFbiZTOSGZjZ5S7+ENhCAUeXzSH408P1E8E/Xax5ABL5E43AZJJBT18B5tMM7ulLaE4vxP+CZ8SeH3UfKU
KGuccGjdiBpoMK9y01VogMOuofsMOJSB3gL0IJn8UrfEJoF8ptXijZ1GBwlwFHG41ohh0HWNsIpUHU6BehhzAiV3jjewOvoZaVQiTS8vYco2j9
AxlmtFrsQe76pog+MzaHZ+xxKC7mTJolZtxVkjGB5QigEfhWsCqD9DpYuiGsTrEsUz5+ncOydYVfn/BFx10rNjfsV9SmSSyHFLZa4euEnCIAao
ALR18O9Us4p8pAtRJ6KePiRGUN+4CTzUa6wwosVIPLAQ6LY89mp8BCk9NhOMnJLIfKx2M2zOcdphD1StRaM156c4ZLiX2HazEjXDbSg+k8yt2F
zp+GIMsYCAtbAo6ZDUOxA/qidNNXSnn3bd8sXp1V09V4ydwF7APOcrDqGlVFt2oBjBIIO0GsLE/DEaPB/yUJhC7OYxfLNCJlY3AplwEbVrJ55n
NqqQihHoiEoeYB0j1e0MdLV6Vyedlmrt9nnsIeQ/sNnv9o8R6D0cXURoJPmTcs6ruj/wBmjM7xNA0AAA==
'@

$data4 = @'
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
oKeE1xkVAAA=
'@

$data5 = @'
H4sIAAAAAAAC/41UXU/bMBR976+4SNOSsOB02sdDRWFoTAgJKKJs0p5akzjFW2JnttPCSv77rp2PtiNI8FBi+9zre8491zwvpDKwhiv2YG6YLq
TQDCpIlczBE7gZaaaWTHkD3kLtP5qdJDkXISj2p+SKnSlZFpOVYKoL/hJl/C6qwdP/cyimZbZkt1QtmNEhZHLxg7NVb3AD2orm+lzLU2pYL/6r
zO+4YFt4IVVOM/6XTY2Mf/cGXXBtrxiwBxcTow4GkkdBcx7DGLxUqpgdNBuIiyI4+3YLES14tLDkI8VspI60veM4lnlBxeOYZtnTIU+O3lI9Sc
c/8e/g8vLg9NQmmAgGMQLAyEbUmQue1amgQDXxWK5YAk0+AiftJ5h7aiClPNMoCGRIAHFcwNzusWQeIoJZpQ1ow/EafS9XpGVI9aOIIS1FbLgU
loxve4noEdzUHwGsB9BIIVEEuqLcPO+4HyCKp+BLwpSSCp6eYE+SEo0TINqUSuzYi/zSUvhrcOARtFFViJ3ShppS2836C6pg0NVQqgyrEGiT7z
cXbbUEd4MO0moztmCiGVXx/TVVNNcEPeR7zbkX2CI9FNfrQm2DXoyzh17Lc6/zn2/3g9ew9M7FEi2YQIJh3i7Zj8PhDk+zpfX2mPi1qIQnYUu0
LcnUIr6mEtOnt+nTG28vM6O7aq5xajjmQ9nwQlMXRXJa+LWZcFCOnGXaBGvLlobQXNgl2npBiCpi3+txv2fLK2YNzxlPRhCTzSrEM6pnMh3Vja
sCd29Dfw1x6O4ewcaSdg3HIEochZE7hQqDqmBjn4WUCVbZECcpzwz6W1leitiIDbQeshfAew3aidOEb6rHN4Q5mWs1mrdvu7u2jv5YngQheEvE
12qhTHOqQabwZm2FqOYu88s2cDK5F8vVYUfNra5wETotQwehSyRI7zJmzdEt6rOae/1dUG3sKDR9OHTz6WbD/hAhV34A7+AT7MOHz2j0fXg/HA
4DYuT5dDI1iouFHxCd8Zj5wxAPg7BxkCXMGZpzV43dx9zfFSd8JnTYds7lRZtUg3+LOchN9QYAAA==
'@

$data6 = @'
H4sIAAAAAAAC/5VV30/bMBB+719xSBNJpJDwsKdqhf1gQmgwEGOT9lRMcineEjuznZau7f++s+MkBYrE+tKe/d35u+9+lFe1VAZW8BUfzDXqWg
qNsIFCyQoCQYepRjVHFYx4B7VfrPyQV1zEoPBPwxWeKtnUlwuBqnd+n5b8Lm3B357GUKhlOccbpmZodAylnP3guNjp7EFb3lyfaXnCDO7Ef5LV
HRf4CH/OtfnCRR6DkKpiJf+LV0wZjnpnCAunB0f44CJkpIqBfClYxTOYQFBIleGBPyBcmsLp5xtIWc3TmZUiVWg9dVrTK8uDO1YykaE+/k0cJl
mjjaxQrXVT1yVHtZ/JqmZiOWFluX7H86N9pi+LyU/6HFxcHJyc2Ac+tjFAFoAk5hK6MJDCHEUuFZSYz8iWAsw9I8JsGZOBkFFcMNJXbuo4TTtO
UJMLAeQCc/BEki5zppcig6IRmeEUlpIMbcVRmzFctz8iWI3ASyRJHLZg3DzvizAiFC8glAkqRWTXa9iTSUPtFRHaNEo8asLkl5YiXIEDj6Hz2s
RUT22YabQ9bH/BJhr1HBpVEgtBzfT9+rxjm9Bp1ENsFQhDZ4lGprJ76gVW6YTaLAzsZTBgvSIvwv19ENmEAtIx6F1tEV/0s5dBp8ne0KGhfT96
jSTBmZhTJ+dgljUGj5V5e3hoRemj+3kJ7av/Fzwnt93B+zzNVtW3xzpsy5twGjsvU0fJtOV8DROzq/JmV+Xp9aY0umdzRXPNKR4VhR40LamkYn
XYtjWN8pFr3i7AymbLYvAP9oG2Nl6i6iwMdg5SYAnWU5/plOdjyJLBiunO1nbs2s9aTE9lMW7bxBULOjlWkMWOyxiGYbE2HINoaJjH7hY25LSJ
hmadSWkb2wuRFLw0NHnK5qkS6zFAC8ZpXbwA3vNoJ5Z3H3KhrYdO9lYdv7u3q2157PbleRT7+ZvQIu12WECJBXOKMu1OBlkp2faq3XLbet8ybf
fhm5XVcHPrSL3cUU5ht55dCnZ/OOsrGbErQ0stdkA2J4XYXYm223qjvWvFi33r2Mzon2T8JO2n/zThYx3iZ5rGXZGi2NV1tBn9A1+1euygBwAA
'@

$data7 = @'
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
'@

$data8 = @'
H4sIAAAAAAAC/13MsQrCQBCE4X6fYrhKm+QF1NbGQhTSh8ueLEnuwt4uCuK7a+y0G34+JnhlxEk4WyCSeSlqOEm1C6+zE74jaZkRmqb97R/Pj6
8fOPU+GZLnaFIyjlp8uVqJ47m/8WaLJwHK5pqx+3sfJQ/7UFcc0B7oRW/qvkI+lAAAAA==
'@

$data9 = @'
H4sIAAAAAAAC/12Nuw7CMAxF93yFlQmW9geAAQYWBtSBPUodZJE4lWMLpKr/zkMssB1dnavjrSHETMjqnaMyVVE4UdMB33ghvEOSWsB3Xf+7v3
x8fPwRU7CskIyjUmU4SrXpYE1rQdmHHDhiO4crrtYwOwBBNWHY/IVuxOPWx+/PQ79zi3sCCJ+9fqIAAAA=
'@

$data10 = @'
H4sIAAAAAAAC/12OMQoCMRBF+5xiSKXN7gXUwsbGQiy2D8lEBrOTMJlhBfHurnbaPT4P/vPWEWIhZPXO0dyqKJyp6xU/OBEukKXO4Idh/N1XHx
9fP2EOVhSycVSqDCep1ibkVOUYSuCI/RJuuNnC0wEIqgnD7u/mTpz2vltra454GA/u5d7BUcSnoAAAAA==
'@

$files = @(
    @{ Path = 'src/app/group/(portal)/GroupTopBar.tsx'; Old = '1e94774135003dedd49985ad9fcf1df9017dddf0cb4b416ed32afefba5cde6ca'; New = 'c798f9978dba1e9b732257f35076c4ccdaf0a49aeea54155e6ef37f721f3982c'; Data = $data1 },
    @{ Path = 'src/app/dashboard/settings/group-access/page.tsx'; Old = 'db3849744ba798eacf185a2a7f135937543feb43b6e99ca19efa58b7050d377e'; New = 'e49eb1b4025cf0927142146dd8bb4ade628b713671790406bafbce52614e423c'; Data = $data2 },
    @{ Path = 'src/lib/portalLists.ts'; Old = ''; New = 'bdfad0358f44de3c934ddd7f78006e0998f7b05867debc58161f68f1102ad042'; Data = $data3 },
    @{ Path = 'src/lib/portalListExport.ts'; Old = ''; New = 'ac7072da32fcb050b3d9319c4b0090be5c718142306cb5448c4a4a902be3ff38'; Data = $data4 },
    @{ Path = 'src/app/api/group/reports/stock/route.ts'; Old = ''; New = 'daf5b07a44a325baec0940603bd78aa06e4ad402e00f8012e3b7fff011338ba2'; Data = $data5 },
    @{ Path = 'src/app/api/group/reports/party-balances/route.ts'; Old = ''; New = '5243c46b9c76a8e61abdccaffb39ca3dbc737823806ea23f155dafc5976615ef'; Data = $data6 },
    @{ Path = 'src/app/group/(portal)/ListReportView.tsx'; Old = ''; New = 'f8aaa8c4e59c1787714cd3e078cb3190c7d9d088b6b31be6eb1994ed19e92925'; Data = $data7 },
    @{ Path = 'src/app/group/(portal)/stock/page.tsx'; Old = ''; New = 'a456e21437533a24d0a725921fd8a28704cbe12f2747e23e6a35bb8485f3bbe2'; Data = $data8 },
    @{ Path = 'src/app/group/(portal)/customer-balances/page.tsx'; Old = ''; New = '5fdc7bea252c44ea535890f75e92a399303dc20d3bc135627212356c9643567f'; Data = $data9 },
    @{ Path = 'src/app/group/(portal)/vendor-balances/page.tsx'; Old = ''; New = 'a997b381dede4a64fda8d11c73664d45fd984dbd2844984abff4533fff8d4902'; Data = $data10 }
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
$backup = Join-Path (Split-Path $root -Parent) "_backup_groupreports_$stamp"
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
