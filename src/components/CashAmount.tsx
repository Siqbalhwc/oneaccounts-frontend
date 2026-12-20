"use client"
// Amount of a receipt / payment in a list. PKR documents render exactly as before.
// Foreign documents show their own currency first and the PKR cash underneath.
import CurrencyTag from "@/components/CurrencyTag"
import Cur from "@/components/Cur"
import { fmtMoney } from "@/lib/money"
import { isForeignCash } from "@/lib/fcCash"

export default function CashAmount({ doc, card }: { doc: any; card?: boolean }) {
  if (!isForeignCash(doc)) return card ? <><CurrencyTag />{fmtMoney(doc.amount)}</> : <>{fmtMoney(doc.amount)}</>
  return (
    <>
      {card
        ? <CurrencyTag code={doc.currency_code} />
        : <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: 0.4, marginRight: 4, color: "var(--text-muted)" }}>{doc.currency_code}</span>}
      {fmtMoney(Number(doc.amount_fc ?? 0))}
      <div style={{ fontSize: 11, fontWeight: 500, color: "var(--text-muted)" }}><Cur /> {fmtMoney(doc.amount)}</div>
    </>
  )
}
