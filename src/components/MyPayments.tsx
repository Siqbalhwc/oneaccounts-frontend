"use client"
import { useEffect, useState } from "react"
import { fmtLongDate } from "@/lib/access"

const TONE: Record<string, [string, string, string]> = {
  pending:  ["Being verified", "#92400e", "#fef3c7"],
  approved: ["Approved", "#166534", "#dcfce7"],
  rejected: ["Not accepted", "#991b1b", "#fee2e2"],
}

export default function MyPayments() {
  const [rows, setRows] = useState<any[]>([])
  useEffect(() => { fetch("/api/upgrade/mine").then(r => r.ok ? r.json() : null).then(d => setRows(d?.rows || [])).catch(() => {}) }, [])
  if (!rows.length) return null
  return (
    <section style={{ border: "1px solid var(--border, #e2e8f0)", borderRadius: 12, background: "var(--card, #fff)", color: "var(--text, #0f172a)", marginBottom: 18, overflow: "hidden" }}>
      <div style={{ padding: "12px 16px", fontWeight: 700, fontSize: 14 }}>Your payments</div>
      {rows.map(r => {
        const [label, color, bg] = TONE[r.status] || TONE.pending
        return (
          <div key={r.id} style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "space-between", padding: "10px 16px", borderTop: "1px solid var(--border, #e2e8f0)", fontSize: 13 }}>
            <div>
              <b>{r.currency || "PKR"} {Number(r.amount).toLocaleString("en-US")}</b>
              <div style={{ opacity: 0.7 }}>{r.reference} · {fmtLongDate(String(r.created_at).slice(0, 10))}</div>
              {r.status === "rejected" && r.review_note && <div style={{ color: "#dc2626" }}>Reason: {r.review_note}</div>}
              {r.status === "approved" && r.access_until_set && <div style={{ opacity: 0.7 }}>Access until {fmtLongDate(r.access_until_set)}</div>}
            </div>
            <span style={{ alignSelf: "center", padding: "3px 10px", borderRadius: 999, fontSize: 12, fontWeight: 700, color, background: bg }}>{label}</span>
          </div>
        )
      })}
    </section>
  )
}
