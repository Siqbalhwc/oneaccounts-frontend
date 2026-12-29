"use client"
// Multi-Currency for the Invoice and Bill entry screens.
// The currency of a document is the currency of its customer / vendor (fixed per party).
// For PKR parties everything here returns "nothing to do", so the screens behave exactly as before.
import { docCurrency } from "@/lib/baseCurrency" // STAGE-B2
import { useEffect, useRef, useState } from "react"
import { useCurrencies, localToday } from "@/lib/useCurrencies"

export function useDocCurrency(
  companyId: string,
  party: { currency_code?: string | null } | null | undefined,
  date: string,
  editId?: string | null,
) {
  const mc = useCurrencies(companyId)
  const code: string = party?.currency_code || "PKR"
  const isForeign = code !== "PKR"
  const [rate, setRate] = useState("")
  const [rateNote, setRateNote] = useState("")
  const [locked, setLocked] = useState(false)
  const storedRef = useRef(false) // an edited document keeps its own saved rate

  useEffect(() => {
    if (!isForeign) { setRate(""); setRateNote(""); return }
    if (editId && storedRef.current) return
    let cancelled = false
    mc.getRate(code, date || localToday()).then(r => {
      if (cancelled || (editId && storedRef.current)) return
      if (r) { setRate(String(r)); setRateNote("") }
      else { setRate(""); setRateNote(`No ${code} rate for ${date || "this date"}. Type the rate here, or add one in Settings > Currencies.`) }
    })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, date, isForeign, editId, companyId])

  const isStoredForeign = (doc: any) => !!doc?.currency_code && doc.currency_code !== "PKR"

  // call when an existing document is loaded for editing
  const loadStored = (doc: any) => {
    if (!isStoredForeign(doc)) return
    storedRef.current = true
    setRate(String(doc.exchange_rate))
    setLocked(Number(doc.paid || 0) > 0)
    setRateNote("")
  }

  const validate = (hasProductLine: boolean): string | null => {
    if (!isForeign) return null
    if (!mc.enabled) return "Multi-Currency is not switched on for this company."
    if (!(Number(rate) > 0)) return `Enter the ${code} exchange rate before saving.`
    if (hasProductLine) return "Products (stock items) are not available yet on foreign-currency documents. Use service lines."
    return null
  }

  // extra arguments for the database call: nothing at all for PKR documents
  const payload = (): Record<string, any> =>
    isForeign ? { p_currency_code: code, p_exchange_rate: Number(rate) } : {}
  // bills: no withholding tax and no purchase-order link on foreign bills (not available yet)
  const billPayload = (): Record<string, any> =>
    isForeign ? { ...payload(), p_wht_tax_code_id: null, p_wht_rate: 0, p_wht_amount: 0, p_po_id: null } : {}

  return { mc, code, label: docCurrency(code), isForeign, rate, setRate, rateNote, locked, loadStored, isStoredForeign, validate, payload, billPayload }
}

export type DocCurrency = ReturnType<typeof useDocCurrency>
