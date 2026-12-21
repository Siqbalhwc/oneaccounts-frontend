"use client"
// Read-only foreign-currency box on the Receipt / Payment detail pages:
// the foreign amount, the rate, the PKR cash and the exchange gain or loss. Shows nothing for PKR.
import { fmtMoney } from "@/lib/money"
import Cur from "@/components/Cur"
import { isForeignCash, fmtFxRate, fxResult } from "@/lib/fcCash"

export default function FxCashSummary({ doc, kind }: { doc: any; kind: "receipt" | "payment" }) {
  if (!isForeignCash(doc)) return null
  const code = doc.currency_code as string
  const word = kind === "receipt" ? "received" : "paid"
  const r = fxResult(doc)
  const row: React.CSSProperties = { display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }
  return (
    <div className="fx-summary" style={{ margin: "0 0 16px", padding: "14px 16px", borderRadius: 12, border: "1px solid var(--border)", background: "var(--card)", boxShadow: "var(--shadow-sm)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
        <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: 0.5, padding: "3px 8px", borderRadius: 6, background: "color-mix(in srgb, var(--primary) 14%, var(--card))", color: "var(--text)", border: "1px solid var(--border)" }}>{code}</span>
        <span style={{ fontSize: 13, fontWeight: 700, color: "var(--text)" }}>Foreign-currency {kind}</span>
      </div>
      <div style={{ fontSize: 13, color: "var(--text)", fontVariantNumeric: "tabular-nums", lineHeight: 1.9 }}>
        <div style={row}><span style={{ color: "var(--text-muted)" }}>Amount ({code})</span><b>{code} {fmtMoney(doc.amount_fc)}</b></div>
        <div style={row}><span style={{ color: "var(--text-muted)" }}>Exchange rate</span><b>1 {code} = <Cur /> {fmtFxRate(doc.exchange_rate)}</b></div>
        <div style={row}><span style={{ color: "var(--text-muted)" }}><Cur /> {word} (bank)</span><b><Cur /> {fmtMoney(doc.amount)}</b></div>
        <div style={{ ...row, marginTop: 4, paddingTop: 8, borderTop: "1px dashed var(--border)" }}>
          <span style={{ fontWeight: 700 }}>{r.label}</span>
          <span style={{ fontWeight: 800, padding: "2px 10px", borderRadius: 999, border: "1px solid var(--border)", color: "var(--text)",
            background: r.tone === "none" ? "transparent" : `color-mix(in srgb, ${r.tone === "gain" ? "var(--success, #10B981)" : "var(--danger, #EF4444)"} 16%, var(--card))` }}>
            <Cur /> {fmtMoney(r.amount)}
          </span>
        </div>
      </div>
    </div>
  )
}
