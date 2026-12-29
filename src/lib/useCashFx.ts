"use client"
// Multi-Currency for the Receipt and Payment entry screens.
// The currency of a receipt / payment is the currency of its customer / vendor.
// For PKR parties everything here is inert, so the screens behave exactly as before.
import { docCurrency } from "@/lib/baseCurrency" // STAGE-B2
import { useEffect, useRef, useState } from "react"
import { useCurrencies, localToday } from "@/lib/useCurrencies"
import { fxDerive } from "@/lib/fxPreview"

export function useCashFx(
  companyId: string,
  party: { currency_code?: string | null } | null | undefined,
  date: string,
  editId: string | null | undefined,
  amount: number,
) {
  const mc = useCurrencies(companyId)
  const code: string = party?.currency_code || "PKR"
  const isForeign = code !== "PKR"
  const [rateIn, setRateIn] = useState("")
  const [cashIn, setCashIn] = useState("")
  const [byCash, setByCash] = useState(false)   // true once the PKR amount was typed: it becomes the fixed figure
  const [rateNote, setRateNote] = useState("")
  const storedRef = useRef(false)

  useEffect(() => {
    if (!isForeign) { setRateIn(""); setCashIn(""); setByCash(false); setRateNote(""); return }
    if (editId && storedRef.current) return
    let cancelled = false
    mc.getRate(code, date || localToday()).then(r => {
      if (cancelled || (editId && storedRef.current)) return
      if (r) { setRateIn(String(r)); setRateNote("") }
      else { setRateIn(""); setRateNote(`No ${code} rate for ${date || "this date"}. Type the rate, or the PKR amount, or add a rate in Settings > Currencies.`) }
    })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, date, isForeign, editId, companyId])

  const d = fxDerive(amount, rateIn, cashIn, byCash)

  const isStoredForeign = (doc: any) => !!doc?.currency_code && doc.currency_code !== "PKR"
  // an existing receipt / payment keeps its own rate
  const loadStored = (doc: any) => {
    if (!isStoredForeign(doc)) return
    storedRef.current = true
    setRateIn(String(doc.exchange_rate)); setByCash(false); setRateNote("")
  }

  const onRate = (v: string) => { setRateIn(v); setByCash(false) }
  const onCash = (v: string) => { setCashIn(v); setByCash(true) }

  const validate = (): string | null => {
    if (!isForeign) return null
    if (!mc.enabled) return "Multi-Currency is not switched on for this company."
    if (!(d.rateNum > 0 && d.cashNum > 0)) return `Enter the ${code} exchange rate, or the PKR amount actually received / paid.`
    return null
  }

  // extra arguments for the database call (nothing at all for PKR)
  const payload = (amountFc: number): Record<string, any> =>
    isForeign ? { p_currency_code: code, p_amount_fc: amountFc, ...(byCash ? { p_cash_pkr: d.cashNum } : { p_exchange_rate: d.rateNum }) } : {}
  // the same for the /api/payments route
  const routeBody = (amountFc: number): Record<string, any> =>
    isForeign ? { currency_code: code, amount_fc: amountFc, exchange_rate: byCash ? null : d.rateNum, cash_pkr: byCash ? d.cashNum : null } : {}

  return {
    mc, code, label: docCurrency(code), isForeign, rateShown: d.rateShown, cashShown: d.cashShown, rateNum: d.rateNum, cashNum: d.cashNum,
    cashEstimate: d.cashNum > 0 ? d.cashNum : 1,   // the old PKR-style 'amount' field, only used to satisfy the call
    rateNote, onRate, onCash, byCash, loadStored, isStoredForeign, validate, payload, routeBody,
  }
}
export type CashFx = ReturnType<typeof useCashFx>
