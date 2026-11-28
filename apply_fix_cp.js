// WHT Phase 2A - Cash Purchases. All-or-nothing: every anchor is checked first. Safe to run twice.
const fs = require("fs"), path = require("path")
const E = (find, repl, count = 1) => ({ find, repl, count })
const FILES = {
"src/app/dashboard/cash-purchases/new/page.tsx": [
  E('import { round2, fmtMoney } from "@/lib/money"', 'import { round2, fmtMoney } from "@/lib/money"\nimport { whtCodeUsable } from "@/lib/wht"'),
  E('.select("id, code, name, rate")', '.select("id, code, name, rate, is_locked, effective_from, effective_to")'),
  E('{whtTaxCodes.map(tc => (', '{whtTaxCodes.filter((t: any) => whtCodeUsable(t, purchaseDate) || t.id === whtTaxCodeId).map(tc => ('),
  E('WHT on later balance payments is worked out automatically at the same rate.', 'WHT on later balance payments starts at the same rate; you can change the rate or make a payment exempt when you pay.'),
],
"src/components/CashPurchaseBalancePaymentModal.tsx": [
  E('const [reference, setReference] = useState<string>(mode === "edit" && payment ? (payment.reference || "") : "")',
    'const [reference, setReference] = useState<string>(mode === "edit" && payment ? (payment.reference || "") : "")\n' +
    '  // tax: starts at the purchase rate (or the rate the saved payment really used); the user may change the rate or type the amount (0 = exempt)\n' +
    '  const [rate, setRate] = useState<number>(mode === "edit" && payment ? (Number(payment.amount) > 0 ? Math.round(Number(payment.wht_amount || 0) * 1e6 / Number(payment.amount)) / 1e4 : 0) : purchase.whtRate)\n' +
    '  const [whtManual, setWhtManual] = useState<number | null>(mode === "edit" && payment ? Number(payment.wht_amount || 0) : null)'),
  E('const wht = purchase.whtRate > 0 && amt > 0 ? round2(amt * purchase.whtRate / 100) : 0',
    'const wht = purchase.whtRate > 0 && amt > 0 ? (whtManual === null ? round2(amt * rate / 100) : round2(Math.max(whtManual, 0))) : 0'),
  E('if (!paymentDate) { setError("Please choose a date."); return }',
    'if (!paymentDate) { setError("Please choose a date."); return }\n    if (wht > amt + 0.005) { setError("Withholding tax cannot be more than the payment."); return }'),
  E('p_user_email: user?.email || "system",', 'p_user_email: user?.email || "system",\n          p_wht_amount: purchase.whtRate > 0 ? wht : null,', 2),
  E('onChange={(e) => setAmount(e.target.value === "" ? "" : Number(e.target.value))}',
    'onChange={(e) => { setAmount(e.target.value === "" ? "" : Number(e.target.value)); setWhtManual(null) }}'),
  E("          {purchase.whtRate > 0 && amt > 0 && (\n            <div style={{ background: \"var(--bg-soft)\", border: \"1px solid var(--border)\", borderRadius: 10, padding: 10, fontSize: 13, lineHeight: 1.7 }}>\n              <div style={{ display: \"flex\", justifyContent: \"space-between\" }}><span>Withholding tax ({purchase.whtRate}%)</span><b style={{ fontVariantNumeric: \"tabular-nums\" }}>PKR {fmtMoney(wht)}</b></div>\n              <div style={{ display: \"flex\", justifyContent: \"space-between\" }}><span>Cash / bank paid out</span><b style={{ fontVariantNumeric: \"tabular-nums\" }}>PKR {fmtMoney(cashOut)}</b></div>\n            </div>\n          )}", "          {purchase.whtRate > 0 && amt > 0 && (\n            <div style={{ background: \"var(--bg-soft)\", border: \"1px solid var(--border)\", borderRadius: 10, padding: 10, fontSize: 13, lineHeight: 1.7 }}>\n              <div style={{ display: \"grid\", gridTemplateColumns: \"1fr 1fr\", gap: 10, marginBottom: 8 }}>\n                <div>\n                  <label style={lbl}>WHT rate % (0 = exempt)</label>\n                  <input type=\"number\" inputMode=\"decimal\" min={0} max={100} step=\"0.01\" value={rate} onChange={(e) => { setRate(Math.min(Math.max(Number(e.target.value) || 0, 0), 100)); setWhtManual(null) }} disabled={busy} style={{ ...inp, textAlign: \"right\" }} />\n                </div>\n                <div>\n                  <label style={lbl}>Tax deducted (PKR)</label>\n                  <input type=\"number\" inputMode=\"decimal\" min={0} step=\"0.01\" value={wht} onChange={(e) => setWhtManual(e.target.value === \"\" ? 0 : Number(e.target.value))} disabled={busy} style={{ ...inp, textAlign: \"right\" }} />\n                </div>\n              </div>\n              <div style={{ display: \"flex\", justifyContent: \"space-between\" }}><span>Cash / bank paid out</span><b style={{ fontVariantNumeric: \"tabular-nums\" }}>PKR {fmtMoney(cashOut)}</b></div>\n            </div>\n          )}"),
],
}
const root = process.cwd(), plan = []
let bad = 0
for (const [rel, edits] of Object.entries(FILES)) {
  const full = path.join(root, rel)
  if (!fs.existsSync(full)) { console.log("MISSING FILE:", rel); bad++; continue }
  const raw = fs.readFileSync(full, "utf8"), crlf = raw.includes("\r\n")
  let txt = crlf ? raw.replace(/\r\n/g, "\n") : raw
  const MARK = rel.endsWith("Modal.tsx") ? "WHT rate % (0 = exempt)" : "whtCodeUsable"
  if (txt.includes(MARK)) { console.log("already patched, skipped:", rel); continue }
  for (const e of edits) {
    const n = txt.split(e.find).length - 1
    if (n !== e.count) { console.log(`ANCHOR PROBLEM in ${rel}: expected ${e.count}, found ${n}:\n   ${e.find.slice(0, 90).replace(/\n/g, "\\n")}`); bad++ }
  }
  if (bad === 0) { for (const e of edits) txt = txt.split(e.find).join(e.repl); plan.push({ full, rel, out: crlf ? txt.replace(/\n/g, "\r\n") : txt, raw }) }
}
if (bad > 0) { console.log(`\nSTOPPED: ${bad} problem(s). Nothing was changed. Send me this output.`); process.exit(1) }
for (const p of plan) { fs.writeFileSync(p.full + ".bak_wht2a", p.raw); fs.writeFileSync(p.full, p.out); console.log("patched:", p.rel) }
console.log(plan.length === 0 ? "Nothing to do." : "OK - " + plan.length + " file(s) patched.")
