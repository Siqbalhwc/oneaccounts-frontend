"use client"

import { showDate } from "@/lib/dates"
import { CSSProperties, useEffect, useState } from "react"
import { fmtQty } from "@/lib/format-number"
import { fmtMoney, fmtRate } from "@/lib/money"

const card: CSSProperties = { background: "white", borderRadius: 16, padding: "20px 22px", marginBottom: 14, boxShadow: "0 1px 4px rgba(0,0,0,0.07)" }
const heading: CSSProperties = { fontSize: 10, fontWeight: 700, textTransform: "uppercase", color: "#64748b", letterSpacing: "0.06em", marginBottom: 12 }
const muted: CSSProperties = { fontSize: 12, color: "#64748b", marginTop: 2 }
const th: CSSProperties = { textAlign: "right", padding: "6px 4px 10px", color: "#64748b", fontWeight: 600, fontSize: 11 }
const td: CSSProperties = { textAlign: "right", padding: "10px 4px", color: "#475569" }
const center: CSSProperties = { minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#f8fafc", fontFamily: "Inter, sans-serif", fontSize: 14, padding: 24, textAlign: "center" }

export default function CashSaleViewerClient({ id }: { id: string }) {
  const [data, setData] = useState<any>(null)
  const [error, setError] = useState("")

  useEffect(() => {
    fetch(`/api/public/cash-sale?id=${encodeURIComponent(id)}`)
      .then(r => r.json())
      .then(d => d.error ? setError(d.error) : setData(d))
      .catch(() => setError("Failed to load. Please try again."))
  }, [id])

  if (error) return <div style={{ ...center, color: "#b91c1c" }}>{error}</div>
  if (!data) return <div style={{ ...center, color: "#475569" }}>Loading...</div>

  const { sale, customer, items, totals, company } = data
  const cur: string = company.currency
  const color = sale.status === "Paid" ? "#047857" : sale.status === "Partial" ? "#b45309" : "#b91c1c"
  const logo = company.logo
    ? company.logo.startsWith("http") ? company.logo : `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/logos/${company.logo}`
    : null

  const row = (label: string, value: string, strong = false, tone = "#0f172a") => (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, marginBottom: 7, fontSize: strong ? 15 : 13 }}>
      <span style={{ color: "#64748b", fontWeight: strong ? 700 : 400 }}>{label}</span>
      <span style={{ fontWeight: strong ? 800 : 600, color: tone, textAlign: "right" }}>{value}</span>
    </div>
  )

  return (
    <div style={{ minHeight: "100vh", background: "#f1f5f9", fontFamily: "Inter, sans-serif", padding: "24px 16px" }}>
      <div style={{ maxWidth: 680, margin: "0 auto" }}>
        <div style={{ ...card, display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 16 }}>
          <div>
            {logo && <img src={logo} alt="Logo" style={{ height: 48, objectFit: "contain", marginBottom: 10, display: "block" }} />}
            <div style={{ fontSize: 20, fontWeight: 800, color: "#0f172a" }}>{company.name}</div>
            {[company.tagline, company.address, company.phone, company.email].filter(Boolean).map((v: string) => <div key={v} style={muted}>{v}</div>)}
          </div>
          <div style={{ textAlign: "right", marginLeft: "auto" }}>
            <div style={heading}>Cash Sale</div>
            <div style={{ fontSize: 24, fontWeight: 800, color: "#1740c8" }}>{sale.sale_no}</div>
            <div style={{ display: "inline-block", marginTop: 10, padding: "5px 16px", borderRadius: 20, fontSize: 12, fontWeight: 700, background: color + "14", color, border: `1px solid ${color}40` }}>{sale.status}</div>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", columnGap: 14 }}>
          <div style={card}>
            <div style={heading}>Customer</div>
            <div style={{ fontSize: 15, fontWeight: 700, color: "#0f172a" }}>{customer.name}</div>
            {[customer.address, customer.phone, customer.email].filter(Boolean).map((v: string) => <div key={v} style={muted}>{v}</div>)}
          </div>
          <div style={card}>
            <div style={heading}>Details</div>
            {row("Date", showDate(sale.date))}
            {sale.reference && row("Reference", sale.reference)}
          </div>
        </div>

        <div style={card}>
          <div style={heading}>Items</div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: "2px solid #f1f5f9" }}>
                  <th style={{ ...th, textAlign: "left" }}>Description</th>
                  <th style={th}>Qty</th>
                  <th style={th}>Unit Price ({cur})</th>
                  <th style={th}>Total ({cur})</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item: any, i: number) => (
                  <tr key={i} style={{ borderBottom: "1px solid #f1f5f9" }}>
                    <td style={{ ...td, textAlign: "left", color: "#0f172a" }}>{item.description || "—"}</td>
                    <td style={td}>{fmtQty(item.qty)}</td>
                    <td style={td}>{fmtRate(item.unit_price)}</td>
                    <td style={{ ...td, fontWeight: 600, color: "#0f172a" }}>{fmtMoney(item.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 16, borderTop: "2px solid #f1f5f9", paddingTop: 14 }}>
            {row("Subtotal", fmtMoney(totals.subtotal))}
            {totals.discount > 0 && row("Discount", "(" + fmtMoney(totals.discount) + ")")}
            {totals.returned > 0 && row("Returned", "(" + fmtMoney(totals.returned) + ")")}
            {row("Amount Paid", fmtMoney(totals.paid), false, "#047857")}
            <div style={{ height: 1, background: "#f1f5f9", margin: "8px 0" }} />
            {row("Balance Due", `${cur} ${fmtMoney(totals.balance)}`, true, totals.balance > 0 ? "#b91c1c" : "#047857")}
          </div>
        </div>

        {sale.notes && (
          <div style={card}>
            <div style={heading}>Notes</div>
            <div style={{ fontSize: 13, color: "#475569", lineHeight: 1.6 }}>{sale.notes}</div>
          </div>
        )}

        <div style={{ textAlign: "center", fontSize: 11, color: "#64748b", paddingBottom: 32 }}>
          Powered by <strong>OneAccounts by Siqbal</strong>
        </div>
      </div>
    </div>
  )
}
