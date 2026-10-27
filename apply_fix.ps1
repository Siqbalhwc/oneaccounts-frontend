$f = "C:\Users\Shahid Iqbal\Desktop\OneAccounts\frontend\src\app\api\inventory\adjustments\route.ts"
$t = [IO.File]::ReadAllText($f)
$anchor = 'return NextResponse.json({ success: true, new_qty_on_hand: newQty, adjustment_id: moveData.id })'

if ($t.Contains('BALANCE-SYNC')) { Write-Host "STOP: fix already applied" -ForegroundColor Yellow; return }
if (([regex]::Matches($t, [regex]::Escape($anchor))).Count -ne 1) { Write-Host "STOP: expected line not found exactly once - nothing changed" -ForegroundColor Red; return }

Copy-Item -LiteralPath $f "$f.bak_balance_sync" -Force

$block = @'
// BALANCE-SYNC: keep stored account balances in step with the journal lines
    // (same convention as the other posting functions: balance += debit - credit).
    const invDelta = qtyNum > 0 ? amount : -amount
    const { data: invRow } = await supabase
      .from("accounts").select("balance")
      .eq("id", inventoryAccount.id).eq("company_id", companyId).single()
    const { data: eqRow } = await supabase
      .from("accounts").select("balance")
      .eq("id", equityAccount.id).eq("company_id", companyId).single()
    if (!invRow || !eqRow) {
      return NextResponse.json({ success: false, error: "Adjustment posted, but account balances could not be read. Please tell support." }, { status: 500 })
    }
    const { error: invBalErr } = await supabase
      .from("accounts").update({ balance: Number(invRow.balance || 0) + invDelta })
      .eq("id", inventoryAccount.id).eq("company_id", companyId)
    const { error: eqBalErr } = await supabase
      .from("accounts").update({ balance: Number(eqRow.balance || 0) - invDelta })
      .eq("id", equityAccount.id).eq("company_id", companyId)
    if (invBalErr || eqBalErr) {
      return NextResponse.json({ success: false, error: "Adjustment posted, but account balances could not be updated. Please tell support." }, { status: 500 })
    }
'@

$nl = if ($t.Contains("`r`n")) { "`r`n" } else { "`n" }
$block = ($block -replace "`r?`n", $nl)
$new = $block + $nl + "`n" + "    " + $anchor
$new = $new -replace "`n`n    return", "`n    return"
[IO.File]::WriteAllText($f, $t.Replace($anchor, $new), (New-Object Text.UTF8Encoding($false)))
Write-Host "Done" -ForegroundColor Green