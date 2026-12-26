"use client"
// Currency (and opening-balance rate) fields for the New Customer / New Vendor forms.
// Shown only when Multi-Currency is on. The currency of a party is fixed once it has history.
import { getActiveCurrency, currencyName } from "@/lib/baseCurrency"
import { useEffect, useState } from "react"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
import { localToday } from "@/lib/useCurrencies"

interface Props {
  mc: { enabled: boolean; currencies: { code: string; name: string }[]; getRate: (code: string, date: string) => Promise<number | null> }
  isEdit: boolean
  currencyCode: string
  onCurrency: (code: string) => void
  rate: string
  onRate: (v: string) => void
  amountFc: string            // the opening balance typed in the foreign currency
  partyLabel: "customer" | "vendor"
}

export default function PartyCurrencyFields({ mc, isEdit, currencyCode, onCurrency, rate, onRate, amountFc, partyLabel }: Props) {
  const { currency: baseCur } = useBaseCurrency()
  const foreign = currencyCode !== "PKR"
  const [rateNote, setRateNote] = useState("")

  // prefill the rate for today when a foreign currency is chosen on a NEW party
  useEffect(() => {
    if (isEdit || !foreign) { setRateNote(""); return }
    let cancelled = false
    mc.getRate(currencyCode, localToday()).then(r => {
      if (cancelled) return
      if (r) { onRate(String(r)); setRateNote("") }
      else { onRate(""); setRateNote(`No ${currencyCode} rate yet. Type one here, or add it in Settings > Currencies.`) }
    })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currencyCode, isEdit])

  if (!mc.enabled) return null
  if (!foreign && mc.currencies.length === 0) return null

  const fc = parseFloat(amountFc || "0")
  const rt = parseFloat(rate || "0")
  const pkr = Number.isFinite(fc) && Number.isFinite(rt) && rt > 0 ? Math.round(fc * rt * 100) / 100 : null

  return (
    <div className="inline-group" style={{ marginBottom: 16 }}>
      <div>
        <label className="label">Currency</label>
        {isEdit ? (
          <div className="input" style={{ display: "flex", alignItems: "center", background: "var(--bg-soft)", fontWeight: 700 }}>
            {currencyCode}
          </div>
        ) : (
          <select className="select" value={currencyCode} onChange={e => onCurrency(e.target.value)}>
            <option value="PKR">{getActiveCurrency()} – {currencyName(getActiveCurrency())} (base)</option>
            {mc.currencies.map(c => <option key={c.code} value={c.code}>{c.code} – {c.name}</option>)}
          </select>
        )}
        <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 5 }}>
          {isEdit
            ? (foreign ? `This ${partyLabel} trades in ${currencyCode}. The currency and the opening balance cannot be changed.` : "")
            : `The currency is fixed for this ${partyLabel} once there is any transaction.`}
        </div>
      </div>
      {foreign && !isEdit && (
        <div>
          <label className="label">Exchange rate on opening date ({baseCur} per 1 {currencyCode})</label>
          <input className="input" inputMode="decimal" value={rate} onChange={e => onRate(e.target.value)} placeholder="e.g. 283.25" />
          <div style={{ fontSize: 11.5, color: rateNote ? "color-mix(in srgb, var(--danger, #B91C1C) 80%, black)" : "var(--text-muted)", marginTop: 5 }}>
            {rateNote || (pkr !== null && fc !== 0
              ? `Opening balance ${currencyCode} ${fc.toLocaleString("en-US", { minimumFractionDigits: 2 })} = ${baseCur} ${pkr.toLocaleString("en-US", { minimumFractionDigits: 2 })}`
              : `Used only to value the opening balance in ${baseCur}.`)}
          </div>
        </div>
      )}
    </div>
  )
}
