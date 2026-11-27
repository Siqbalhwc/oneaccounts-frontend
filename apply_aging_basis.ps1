# apply_aging_basis.ps1
# AR Aging + AP Aging screens: (1) use the new "as at cutoff" database functions, (2) new "Age from: Invoice date / Due date" selector,
# (3) "today" default uses your LOCAL date (the old code used the UTC date, which is yesterday in Pakistan before 5 AM).
# Run from the frontend folder (the one with package.json). RUN aging_asof_stage1.sql IN SUPABASE FIRST.
#
# Changes exactly TWO existing files, 7 small edits each, nothing else:
#   src/app/dashboard/reports/ar-aging/page.tsx
#   src/app/dashboard/reports/ap-aging/page.tsx
# Safe by design: every expected text must be found EXACTLY ONCE in BOTH files, otherwise NOTHING is written;
# backs both files up OUTSIDE the project first; keeps each file's own line endings / BOM; re-reads after writing
# and restores both originals automatically if the check fails.
# To undo: copy the two files back from the _backup_aging_basis_* folder (one folder above the frontend folder).

$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json')) -or -not (Test-Path -LiteralPath (Join-Path $root 'src'))) {
    Write-Host "STOP: run this from the frontend folder (the one that contains package.json). Nothing changed." -ForegroundColor Red
    return
}

$targets = @()
$pairs = @()
$f = @'
  const today = new Date().toISOString().split("T")[0]
  const [asOfDate, setAsOfDate] = usePersistedState("asOfDate", today)
'@
$r = @'
  // Local calendar date (toISOString gives the UTC date, which is "yesterday" in the early morning in Pakistan)
  const _now = new Date()
  const today = `${_now.getFullYear()}-${String(_now.getMonth() + 1).padStart(2, "0")}-${String(_now.getDate()).padStart(2, "0")}`
  const [asOfDate, setAsOfDate] = usePersistedState("asOfDate", today)
  // Age from: invoice date (default) or due date
  const [ageBasis, setAgeBasis] = usePersistedState<"invoice" | "due">("ageBasis", "invoice")
'@
$pairs += ,@('today + age basis state', $f, $r)
$f = @'
.rpc("get_ar_aging_fc", { p_company_id: companyId, p_as_of_date: asOfDate })
'@
$r = @'
.rpc("get_ar_aging_asof_fc", { p_company_id: companyId, p_as_of_date: asOfDate })
'@
$pairs += ,@('database function with cutoff', $f, $r)
$f = @'
          const due = new Date(inv.due_date)
          const days = Math.floor((refDate.getTime() - due.getTime()) / 86400000)
'@
$r = @'
          // Age from invoice date (default) or from due date, as chosen on the screen
          const basisDate = new Date(ageBasis === "invoice" ? (inv.date || inv.due_date) : inv.due_date)
          const days = Math.floor((refDate.getTime() - basisDate.getTime()) / 86400000)
'@
$pairs += ,@('age calculation', $f, $r)
$f = @'
  }, [companyId, asOfDate, selectedCustomerIds])
'@
$r = @'
  }, [companyId, asOfDate, ageBasis, selectedCustomerIds])
'@
$pairs += ,@('reload when switch changes', $f, $r)
$f = @'
<input type="date" className="ar-input" value={asOfDate} onChange={e => setAsOfDate(e.target.value)} />
'@
$r = @'
<input type="date" className="ar-input" value={asOfDate} onChange={e => setAsOfDate(e.target.value)} />
        <label style={{ fontSize: 13, color: "var(--text-muted)" }}>Age from:</label>
        <select className="ar-input" value={ageBasis} onChange={e => setAgeBasis(e.target.value as "invoice" | "due")}>
          <option value="invoice">Invoice date</option>
          <option value="due">Due date</option>
        </select>
'@
$pairs += ,@('Age from selector', $f, $r)
$f = @'
Accounts Receivable aging analysis as of {asOfDate}</p>
'@
$r = @'
Accounts Receivable aging analysis as of {asOfDate} &middot; age from {ageBasis === "invoice" ? "invoice date" : "due date"}</p>
'@
$pairs += ,@('subtitle', $f, $r)
$f = @'
      asOfDate,
      filterLabel,
      groups:
'@
$r = @'
      asOfDate,
      filterLabel: filterLabel + " | Age from: " + (ageBasis === "invoice" ? "Invoice date" : "Due date"),
      groups:
'@
$pairs += ,@('PDF label', $f, $r)
$targets += ,@('src/app/dashboard/reports/ar-aging/page.tsx', $pairs)

$pairs = @()
$f = @'
  const today = new Date().toISOString().split("T")[0]
  const [asOfDate, setAsOfDate] = usePersistedState("asOfDate", today)
'@
$r = @'
  // Local calendar date (toISOString gives the UTC date, which is "yesterday" in the early morning in Pakistan)
  const _now = new Date()
  const today = `${_now.getFullYear()}-${String(_now.getMonth() + 1).padStart(2, "0")}-${String(_now.getDate()).padStart(2, "0")}`
  const [asOfDate, setAsOfDate] = usePersistedState("asOfDate", today)
  // Age from: invoice date (default) or due date
  const [ageBasis, setAgeBasis] = usePersistedState<"invoice" | "due">("ageBasis", "invoice")
'@
$pairs += ,@('today + age basis state', $f, $r)
$f = @'
.rpc("get_ap_aging_fc", { p_company_id: companyId, p_as_of_date: asOfDate })
'@
$r = @'
.rpc("get_ap_aging_asof_fc", { p_company_id: companyId, p_as_of_date: asOfDate })
'@
$pairs += ,@('database function with cutoff', $f, $r)
$f = @'
          const due = new Date(inv.due_date)
          const days = Math.floor((refDate.getTime() - due.getTime()) / 86400000)
'@
$r = @'
          // Age from invoice date (default) or from due date, as chosen on the screen
          const basisDate = new Date(ageBasis === "invoice" ? (inv.date || inv.due_date) : inv.due_date)
          const days = Math.floor((refDate.getTime() - basisDate.getTime()) / 86400000)
'@
$pairs += ,@('age calculation', $f, $r)
$f = @'
  }, [companyId, asOfDate, selectedSupplierIds])
'@
$r = @'
  }, [companyId, asOfDate, ageBasis, selectedSupplierIds])
'@
$pairs += ,@('reload when switch changes', $f, $r)
$f = @'
<input type="date" className="ap-input" value={asOfDate} onChange={e => setAsOfDate(e.target.value)} />
'@
$r = @'
<input type="date" className="ap-input" value={asOfDate} onChange={e => setAsOfDate(e.target.value)} />
        <label style={{ fontSize: 13, color: "var(--text-muted)" }}>Age from:</label>
        <select className="ap-input" value={ageBasis} onChange={e => setAgeBasis(e.target.value as "invoice" | "due")}>
          <option value="invoice">Invoice date</option>
          <option value="due">Due date</option>
        </select>
'@
$pairs += ,@('Age from selector', $f, $r)
$f = @'
Accounts Payable aging analysis as of {asOfDate}</p>
'@
$r = @'
Accounts Payable aging analysis as of {asOfDate} &middot; age from {ageBasis === "invoice" ? "invoice date" : "due date"}</p>
'@
$pairs += ,@('subtitle', $f, $r)
$f = @'
      asOfDate,
      filterLabel,
      groups:
'@
$r = @'
      asOfDate,
      filterLabel: filterLabel + " | Age from: " + (ageBasis === "invoice" ? "Invoice date" : "Due date"),
      groups:
'@
$pairs += ,@('PDF label', $f, $r)
$targets += ,@('src/app/dashboard/reports/ap-aging/page.tsx', $pairs)


# ---- read both files, apply every edit in memory, stop on any doubt ----
$prepared = @()
foreach ($t in $targets) {
    $rel = $t[0]
    $edits = $t[1]
    $path = Join-Path $root ($rel -replace '/', '\')
    if (-not (Test-Path -LiteralPath $path)) { Write-Host "STOP: file not found: $rel. Nothing changed." -ForegroundColor Red; return }

    $bytes = [IO.File]::ReadAllBytes($path)
    $bom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
    $skip = $(if ($bom) { 3 } else { 0 })
    $raw = (New-Object Text.UTF8Encoding($false)).GetString($bytes, $skip, $bytes.Length - $skip)
    $crlf = ([regex]::Matches($raw, "`r`n")).Count
    $lf   = ([regex]::Matches($raw, "(?<!`r)`n")).Count
    if ($crlf -gt 0 -and $lf -gt 0) { Write-Host "STOP: $rel has mixed line endings. Nothing changed." -ForegroundColor Red; return }
    $text = $raw -replace "`r`n", "`n"

    if ($text.Contains('ageBasis')) { Write-Host "STOP: $rel already has the Age-from selector - looks already applied. Nothing changed." -ForegroundColor Red; return }

    foreach ($e in $edits) {
        $name = $e[0]
        $find = ($e[1] -replace "`r`n", "`n")
        $repl = ($e[2] -replace "`r`n", "`n")
        $count = ([regex]::Matches($text, [regex]::Escape($find))).Count
        if ($count -ne 1) { Write-Host "STOP: edit '$name' - expected text found $count time(s) (need exactly 1) in $rel. Nothing changed." -ForegroundColor Red; return }
        $text = $text.Replace($find, $repl)
    }
    $prepared += ,@($rel, $path, $bom, $crlf, $text)
}

# ---- backup OUTSIDE the project ----
$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$bdir = Join-Path (Split-Path $root -Parent) "_backup_aging_basis_$stamp"
New-Item -ItemType Directory -Path $bdir | Out-Null
foreach ($p in $prepared) {
    $leaf = ($p[0].Split('/'))[-2] + '_page.tsx'
    Copy-Item -LiteralPath $p[1] -Destination (Join-Path $bdir $leaf)
}

# ---- write ----
foreach ($p in $prepared) {
    $new = $p[4]
    if ($p[3] -gt 0) { $new = $new -replace "`n", "`r`n" }
    $enc = New-Object Text.UTF8Encoding($p[2])
    [IO.File]::WriteAllBytes($p[1], $enc.GetPreamble() + $enc.GetBytes($new))
}

# ---- verify, restore both if anything is off ----
$ok = $true
foreach ($p in $prepared) {
    $chk = [IO.File]::ReadAllText($p[1])
    if (-not ($chk.Contains('ageBasis') -and $chk.Contains('_aging_asof_fc'))) { $ok = $false }
}
if ($ok) {
    Write-Host "DONE. AR and AP Aging now have 'Age from' (Invoice date / Due date) and use the as-at-cutoff database functions." -ForegroundColor Green
    Write-Host "Backup of both original files: $bdir" -ForegroundColor Green
    Write-Host "Next: run  npm run build  (or your normal deploy), then test both reports." -ForegroundColor Yellow
} else {
    foreach ($p in $prepared) {
        $leaf = ($p[0].Split('/'))[-2] + '_page.tsx'
        Copy-Item -LiteralPath (Join-Path $bdir $leaf) -Destination $p[1] -Force
    }
    Write-Host "STOP: verification failed, both original files restored. Backup kept at $bdir" -ForegroundColor Red
}
