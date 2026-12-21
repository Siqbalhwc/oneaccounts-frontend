"use client"
// The "foreign currency" strip shown on an invoice / bill entry screen when the customer or vendor
// trades in a foreign currency. Shows nothing for PKR documents.
import type { DocCurrency } from "@/lib/useDocCurrency"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
import Cur from "@/components/Cur"

const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export default function DocCurrencyBox({ dc, total }: { dc: DocCurrency; total: number }) {
  const { currency: baseCur } = useBaseCurrency()
  if (!dc.isForeign) return null
  const r = Number(dc.rate)
  const pkr = r > 0 ? Math.round(total * r * 100) / 100 : null
  return (
    <div style={{ margin: "12px 0", padding: "12px 14px", borderRadius: 10, border: "1px solid var(--border)", background: "var(--bg-soft, var(--bg))" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8, flexWrap: "wrap" }}>
        <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: 0.5, padding: "3px 8px", borderRadius: 6, background: "color-mix(in srgb, var(--primary) 14%, var(--card))", color: "var(--text)", border: "1px solid var(--border)" }}>
          {dc.code}
        </span>
        <span style={{ fontSize: 12.5, color: "var(--text)", fontWeight: 600 }}>
          Foreign-currency document: enter all prices in {dc.code}
        </span>
      </div>
      <div className="inv-row" style={{ alignItems: "end" }}>
        <div>
          <label className="inv-label">Exchange rate (<Cur /> per 1 {dc.code}) *</label>
          <input className="inv-input" inputMode="decimal" value={dc.rate} disabled={dc.locked}
            onChange={e => dc.setRate(e.target.value)} placeholder="e.g. 283.25" />
        </div>
        <div style={{ fontSize: 12.5, color: "var(--text-muted)", paddingBottom: 9, fontVariantNumeric: "tabular-nums" }}>
          {pkr !== null && total > 0
            ? <>Total {dc.code} {money(total)} ≈ <b style={{ color: "var(--text)" }}><Cur /> {money(pkr)}</b> in your books</>
            : `The ${baseCur} value is posted to your books at this rate.`}
        </div>
      </div>
      {dc.locked && (
        <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 6 }}>
          Payments are already recorded on this document, so its rate can no longer be changed.
        </div>
      )}
      {dc.rateNote && (
        <div style={{ fontSize: 12, marginTop: 6, color: "color-mix(in srgb, var(--danger, #B91C1C) 80%, black)" }}>{dc.rateNote}</div>
      )}
    </div>
  )
}
