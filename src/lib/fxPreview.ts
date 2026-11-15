// Multi-Currency: the same arithmetic the database uses when it posts a foreign-currency receipt / payment,
// so the screen can show the exchange gain or loss BEFORE you save. Pure functions (no screen, no database).
import { round2 } from "@/lib/money"

export interface FxLine {
  fc: number            // amount being allocated to this invoice / bill / opening balance, in its currency
  due: number           // still due, in its currency
  rate: number          // the rate the invoice / bill was booked at
  pkrRemaining: number  // PKR still carried in the books for it (total - already settled)
}
export interface FxResult {
  carry: number         // PKR carrying value of everything being settled
  allocatedFc: number
  advanceFc: number     // part that is not allocated
  advancePkr: number    // held at today's PKR value (no gain / loss on it)
  gain: number          // + gain, - loss (for receipts AND payments)
}

// rate / PKR-cash: the user can give either one. The PKR cash is the fixed figure when typed.
export function fxDerive(amount: number, rateIn: string, cashIn: string, byCash: boolean) {
  const r6 = (n: number) => Math.round(n * 1e6) / 1e6
  const rateNum = byCash ? (amount > 0 && Number(cashIn) > 0 ? r6(Number(cashIn) / amount) : 0) : (Number(rateIn) > 0 ? Number(rateIn) : 0)
  const cashNum = byCash ? (Number(cashIn) > 0 ? round2(Number(cashIn)) : 0) : (amount > 0 && rateNum > 0 ? round2(amount * rateNum) : 0)
  return {
    rateNum, cashNum,
    rateShown: byCash ? (rateNum > 0 ? String(rateNum) : "") : rateIn,
    cashShown: byCash ? cashIn : (cashNum > 0 ? String(cashNum) : ""),
  }
}

export function fxPreview(kind: "receipt" | "payment", amountFc: number, cashPkr: number, rate: number, lines: FxLine[]): FxResult {
  let sumFc = 0, carry = 0
  for (const l of lines) {
    if (!(l.fc > 0)) continue
    const exact = Math.abs(l.fc - l.due) <= 0.005          // the last part takes the exact remainder
    sumFc += exact ? l.due : l.fc
    carry += exact ? l.pkrRemaining : round2(l.fc * l.rate)
  }
  carry = round2(carry); sumFc = round2(sumFc)
  let advanceFc = Math.max(round2(amountFc - sumFc), 0)
  if (advanceFc < 0.005) advanceFc = 0
  let advancePkr: number, gross: number
  if (sumFc === 0) { advancePkr = cashPkr; gross = 0 }
  else if (advanceFc === 0) { advancePkr = 0; gross = cashPkr - carry }
  else { advancePkr = round2(advanceFc * rate); gross = (cashPkr - advancePkr) - carry }
  gross = round2(gross)
  // receipts: more rupees than booked = gain. payments: fewer rupees than booked = gain.
  const gain = kind === "receipt" ? gross : round2(-gross)
  return { carry, allocatedFc: sumFc, advanceFc, advancePkr, gain }
}
