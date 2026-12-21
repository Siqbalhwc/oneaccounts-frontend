"use client"
// Foreign-currency box on the Receipt / Payment entry screens: the exchange rate, the PKR actually
// received / paid, and a live preview of the exchange gain or loss. Shows nothing for PKR.
import type { CashFx } from "@/lib/useCashFx"
import Cur from "@/components/Cur"
import { fxPreview, type FxLine } from "@/lib/fxPreview"

const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export default function FxCashBox({ fx, kind, amount, lines, rowClass, labelClass, inputClass }: {
  fx: CashFx; kind: "receipt" | "payment"; amount: number; lines: FxLine[]
  rowClass: string; labelClass: string; inputClass: string
}) {
  if (!fx.isForeign) return null
  const word = kind === "receipt" ? "received" : "paid"
  const ready = amount > 0 && fx.rateNum > 0 && fx.cashNum > 0
  const p = ready ? fxPreview(kind, amount, fx.cashNum, fx.rateNum, lines) : null
  const gl = p ? p.gain : 0
  return (
    <div style={{ margin: "12px 0", padding: "12px 14px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--bg-soft, var(--bg))" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
        <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: 0.5, padding: "3px 8px", borderRadius: 6, background: "color-mix(in srgb, var(--primary) 14%, var(--card))", color: "var(--text)", border: "1px solid var(--border)" }}>{fx.code}</span>
        <span style={{ fontSize: 12.5, color: "var(--text)", fontWeight: 600 }}>
          Foreign-currency {kind}: enter the {fx.code} amount, and the rate or the <Cur /> actually {word}
        </span>
      </div>
      <div className={rowClass} style={{ alignItems: "end" }}>
        <div>
          <label className={labelClass}>Exchange rate (<Cur /> per 1 {fx.code})</label>
          <input className={inputClass} inputMode="decimal" value={fx.rateShown} onChange={e => fx.onRate(e.target.value)} placeholder="e.g. 285" />
        </div>
        <div>
          <label className={labelClass}><Cur /> {word}</label>
          <input className={inputClass} inputMode="decimal" value={fx.cashShown} onChange={e => fx.onCash(e.target.value)} placeholder="auto" />
        </div>
      </div>
      {fx.rateNote && <div style={{ fontSize: 12, marginTop: 6, color: "color-mix(in srgb, var(--danger, #B91C1C) 80%, black)" }}>{fx.rateNote}</div>}
      {p && (
        <div style={{ marginTop: 10, fontSize: 12.5, color: "var(--text)", fontVariantNumeric: "tabular-nums", lineHeight: 1.7 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}><span style={{ color: "var(--text-muted)" }}>Cash {word} in your bank</span><b><Cur /> {money(fx.cashNum)}</b></div>
          {p.allocatedFc > 0 && <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}><span style={{ color: "var(--text-muted)" }}>Settles {fx.code} {money(p.allocatedFc)} booked at</span><b><Cur /> {money(p.carry)}</b></div>}
          {p.advanceFc > 0 && <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}><span style={{ color: "var(--text-muted)" }}>Advance {fx.code} {money(p.advanceFc)} held at</span><b><Cur /> {money(p.advancePkr)}</b></div>}
          <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", marginTop: 4, paddingTop: 6, borderTop: "1px dashed var(--border)" }}>
            <span style={{ fontWeight: 700 }}>
              {Math.abs(gl) < 0.005 ? "Exchange difference" : gl > 0 ? "Exchange gain" : "Exchange loss"}
            </span>
            <span style={{ fontWeight: 800, padding: "2px 10px", borderRadius: 999, border: "1px solid var(--border)",
              background: Math.abs(gl) < 0.005 ? "transparent" : `color-mix(in srgb, ${gl > 0 ? "var(--success, #10B981)" : "var(--danger, #EF4444)"} 16%, var(--card))`, color: "var(--text)" }}>
              <Cur /> {money(Math.abs(gl))}
            </span>
          </div>
        </div>
      )}
    </div>
  )
}
