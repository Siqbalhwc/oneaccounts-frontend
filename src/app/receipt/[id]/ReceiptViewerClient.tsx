"use client"

import { showDate } from "@/lib/dates"
import { useEffect, useState } from "react"
import { fmtMoney } from "@/lib/money"
import { fmtFxRate } from "@/lib/fcCash"

export default function ReceiptViewerClient({ id }: { id: string }) {
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  useEffect(() => {
    fetch(`/api/public/receipt?id=${id}`)
      .then(r => r.json())
      .then(d => {
        if (d.error) setError(d.error)
        else setData(d)
        setLoading(false)
      })
      .catch(() => { setError("Failed to load receipt"); setLoading(false) })
  }, [id])

  if (loading) return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#f8fafc", fontFamily: "Inter, sans-serif" }}>
      <div style={{ textAlign: "center", color: "#64748b", fontSize: 14 }}>Loading receipt...</div>
    </div>
  )

  if (error) return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#f8fafc", fontFamily: "Inter, sans-serif" }}>
      <div style={{ textAlign: "center", color: "#ef4444", fontSize: 14 }}>{error}</div>
    </div>
  )

  const { receipt, company } = data
  const foreign = !!receipt.currency_code && receipt.currency_code !== "PKR"
  // A document marked "PKR" (or not marked) is in the company's own currency
  const base: string = company.currency || "PKR"
  const docCcy = (code?: string | null) => code && code !== "PKR" ? code : base
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || ""
  const logoSrc = company.logo
    ? company.logo.startsWith("http")
      ? company.logo
      : `${supabaseUrl}/storage/v1/object/public/logos/${company.logo}`
    : null

  return (
    <div style={{ minHeight: "100vh", background: "#f1f5f9", fontFamily: "Inter, sans-serif", padding: "24px 16px" }}>
      <div style={{ maxWidth: 560, margin: "0 auto" }}>

        <div style={{ background: "white", borderRadius: 16, padding: "28px 32px", marginBottom: 14, boxShadow: "0 1px 4px rgba(0,0,0,0.07)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 16 }}>
            <div>
              {logoSrc && <img src={logoSrc} alt="Logo" style={{ height: 48, objectFit: "contain", marginBottom: 10, display: "block" }} />}
              <div style={{ fontSize: 20, fontWeight: 800, color: "#0f172a" }}>{company.name}</div>
              {company.tagline && <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>{company.tagline}</div>}
              {company.address && <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>{company.address}</div>}
              {company.phone && <div style={{ fontSize: 12, color: "#64748b", marginTop: 1 }}>Phone: {company.phone}</div>}
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: "#94a3b8", textTransform: "uppercase", letterSpacing: "0.06em" }}>Receipt</div>
              <div style={{ fontSize: 24, fontWeight: 800, color: "#1740c8", marginTop: 4 }}>{receipt.receipt_no}</div>
            </div>
          </div>
        </div>

        <div style={{ background: "white", borderRadius: 16, padding: "20px 22px", marginBottom: 14, boxShadow: "0 1px 4px rgba(0,0,0,0.07)" }}>
          <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", color: "#94a3b8", letterSpacing: "0.06em", marginBottom: 10 }}>Received From</div>
          <div style={{ fontSize: 15, fontWeight: 700, color: "#0f172a", marginBottom: 4 }}>{receipt.customer_name}</div>
          {receipt.customer_address && <div style={{ fontSize: 12, color: "#64748b", marginBottom: 2 }}>{receipt.customer_address}</div>}
          {receipt.customer_phone && <div style={{ fontSize: 12, color: "#64748b" }}>Phone: {receipt.customer_phone}</div>}
        </div>

        <div style={{ background: "white", borderRadius: 16, padding: "20px 22px", marginBottom: 14, boxShadow: "0 1px 4px rgba(0,0,0,0.07)" }}>
          <DetailRow label="Date" value={showDate(receipt.date)} />
          {receipt.bank_name && <DetailRow label="Bank" value={receipt.bank_name} />}
          {receipt.reference && <DetailRow label="Reference" value={receipt.reference} />}
          {foreign && <DetailRow label="Exchange rate" value={`1 ${receipt.currency_code} = ${base} ${fmtFxRate(receipt.exchange_rate)}`} />}
          {foreign && <DetailRow label={`Received in ${base}`} value={`${base} ${fmtMoney(receipt.amount || 0)}`} />}
          <div style={{ height: 1, background: "#f1f5f9", margin: "10px 0" }} />
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 16 }}>
            <span style={{ fontWeight: 700, color: "#64748b" }}>Amount Received</span>
            <span style={{ fontWeight: 800, color: "#10b981" }}>{foreign ? receipt.currency_code + " " + fmtMoney(receipt.amount_fc || 0) : base + " " + fmtMoney(receipt.amount || 0)}</span>
          </div>
        </div>

        {data.balance_summary && (() => {
          const bs = data.balance_summary
          const money = (n: number) => n < 0 ? "(" + fmtMoney(Math.abs(Number(n))) + ")" : fmtMoney(Number(n))
          const moneyPkr = (n: number) => docCcy(bs.currency_code) + " " + money(n)
          return (
            <div style={{ background: "white", borderRadius: 16, padding: "18px 22px", marginBottom: 14, boxShadow: "0 1px 4px rgba(0,0,0,0.07)" }}>
              <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", color: "#94a3b8", letterSpacing: "0.06em", marginBottom: 12 }}>Account Summary</div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 7, fontSize: 13 }}>
                <span style={{ color: "#64748b" }}>Opening Balance</span>
                <span style={{ fontWeight: 600, color: "#0f172a" }}>{money(bs.opening_balance)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 7, fontSize: 13 }}>
                <span style={{ color: "#64748b" }}>Current Receipt</span>
                <span style={{ fontWeight: 600, color: "#10b981" }}>- {money(bs.document_amount)}</span>
              </div>
              <div style={{ height: 1, background: "#f1f5f9", margin: "8px 0" }} />
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 15 }}>
                <span style={{ color: "#64748b", fontWeight: 700 }}>Remaining Balance</span>
                <span style={{ fontWeight: 800, color: "#1740c8" }}>{moneyPkr(bs.total)}</span>
              </div>
            </div>
          )
        })()}

        {receipt.notes && (
          <div style={{ background: "white", borderRadius: 16, padding: "20px 22px", marginBottom: 14, boxShadow: "0 1px 4px rgba(0,0,0,0.07)" }}>
            <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", color: "#94a3b8", letterSpacing: "0.06em", marginBottom: 8 }}>Notes</div>
            <div style={{ fontSize: 13, color: "#475569", lineHeight: 1.6 }}>{receipt.notes}</div>
          </div>
        )}

        <div style={{ textAlign: "center", fontSize: 11, color: "#94a3b8", paddingBottom: 32, marginTop: 4 }}>
          Powered by <strong style={{ color: "#64748b" }}>OneAccounts by Siqbal</strong>
        </div>

      </div>
    </div>
  )
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 7, fontSize: 13 }}>
      <span style={{ color: "#64748b" }}>{label}</span>
      <span style={{ fontWeight: 600, color: "#0f172a" }}>{value || "-"}</span>
    </div>
  )
}