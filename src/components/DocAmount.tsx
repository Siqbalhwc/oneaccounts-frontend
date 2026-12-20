"use client"
// Amount of an invoice / bill in a list. PKR documents render exactly as before.
// Foreign documents show their own currency first and the PKR value in the books underneath.
import CurrencyTag from "@/components/CurrencyTag"
import Cur from "@/components/Cur"
import { fmtMoney } from "@/lib/money"

export default function DocAmount({ doc, card }: { doc: any; card?: boolean }) {
  const foreign = !!doc?.currency_code && doc.currency_code !== "PKR"
  if (!foreign) return card ? <><CurrencyTag />{fmtMoney(doc.total)}</> : <>{fmtMoney(doc.total)}</>
  return (
    <>
      {card
        ? <CurrencyTag code={doc.currency_code} />
        : <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: 0.4, marginRight: 4, color: "var(--text-muted)" }}>{doc.currency_code}</span>}
      {fmtMoney(Number(doc.total_fc ?? 0))}
      <div style={{ fontSize: 11, fontWeight: 500, color: "var(--text-muted)" }}><Cur /> {fmtMoney(doc.total)}</div>
    </>
  )
}
