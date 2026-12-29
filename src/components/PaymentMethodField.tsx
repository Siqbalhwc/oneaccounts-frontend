"use client"
// Payment method picker. A cash account selects "Cash" automatically; the user can override.
export const PAYMENT_METHODS = ["Cash", "Bank Transfer", "Cheque", "Online"]

// Cash in Hand / Petty Cash / Cash ... (not "Jazz Cash", which is a wallet)
export const isCashAccount = (name?: string) => /cash\s*in\s*hand|petty\s*cash|^\s*cash\b/i.test(name || "")

export const methodFor = (chosen: string | null, accountName?: string) =>
  chosen || (isCashAccount(accountName) ? "Cash" : "Bank Transfer")

export default function PaymentMethodField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div style={{ marginTop: 10 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 }}>Method</div>
      <div role="radiogroup" aria-label="Method" style={{ display: "flex", flexWrap: "wrap", gap: 4, padding: 4, background: "var(--bg)", border: "1px solid var(--border)", borderRadius: 10 }}>
        {PAYMENT_METHODS.map(m => {
          const on = m === value
          return (
            <button key={m} type="button" role="radio" aria-checked={on} onClick={() => onChange(m)}
              style={{ flex: "1 1 90px", minHeight: 34, border: "none", borderRadius: 7, cursor: "pointer", fontSize: 13, fontWeight: on ? 700 : 500, whiteSpace: "nowrap",
                background: on ? "var(--primary)" : "transparent", color: on ? "var(--primary-text)" : "var(--text)" }}>
              {m}
            </button>
          )
        })}
      </div>
    </div>
  )
}
