"use client"

// Shared pieces of the customer portal screens (client side). No secrets here.

import { useCallback, useEffect, useState, type ReactNode } from "react"
import { useRouter } from "next/navigation"

export type PortalBase = {
  customer: { code: string; name: string }
  company: { name: string; logo: string | null; tagline: string; address: string; phone: string; email: string }
  mustChange: boolean
}
export type PortalItem = {
  id: number; no: string; date: string; dueDate: string | null
  total: number; paid: number; outstanding: number; daysOverdue: number; isInvoice: boolean
}
export type PortalHome = PortalBase & {
  balance?: number; unpaid?: number; other?: number
  buckets?: { current: number; d1_30: number; d31_60: number; d61_90: number; d90: number }
  items?: PortalItem[]
}

export const fmtDate = (iso?: string | null) =>
  iso ? new Date(String(iso).slice(0, 10) + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—"

// Loads who is signed in (and, unless lite, the balance + open items). Sends the customer to the
// right page when the session ended or a new password is required.
export function usePortalHome(lite: boolean, opts?: { allowMustChange?: boolean }) {
  const router = useRouter()
  const [data, setData] = useState<PortalHome | null>(null)
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true); setError("")
    try {
      const res = await fetch(`/api/portal/home${lite ? "?lite=1" : ""}`, { cache: "no-store" })
      const j = await res.json().catch(() => ({}))
      if (res.status === 401) { router.replace("/portal"); return }
      if (!res.ok) throw new Error(j?.error || "Could not load your account.")
      if (j.mustChange && !opts?.allowMustChange) { router.replace("/portal/password"); return }
      setData(j)
    } catch (e: any) { setError(e?.message || "Could not load your account.") }
    finally { setLoading(false) }
  }, [lite, router, opts?.allowMustChange])

  useEffect(() => { load() }, [load])
  return { data, error, loading, reload: load }
}

// Password box with a Show / Hide button (so customers can see what they type).
export function PasswordField({ id, value, onChange, autoComplete, placeholder }: {
  id: string; value: string; onChange: (v: string) => void; autoComplete?: string; placeholder?: string
}) {
  const [show, setShow] = useState(false)
  return (
    <div className="pt-pw">
      <input id={id} className="pt-in has-toggle" type={show ? "text" : "password"} value={value}
        onChange={e => onChange(e.target.value)} autoComplete={autoComplete} placeholder={placeholder}
        autoCapitalize="none" autoCorrect="off" spellCheck={false} />
      <button type="button" className="pt-eye" aria-pressed={show} aria-controls={id}
        onClick={() => setShow(v => !v)}>{show ? "Hide" : "Show"}</button>
    </div>
  )
}

// OneAccounts logo + name, shown at the top of the sign-in page.
export function OneAccountsBrand() {
  return (
    <div className="pt-brand" style={{ justifyContent: "center", marginBottom: 14 }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo.png" alt="OneAccounts" width={32} height={32} />
      <div><b>OneAccounts</b><span className="pt-muted">Customer Portal</span></div>
    </div>
  )
}

// "Get OneAccounts" call-to-action for customers who run a business of their own.
export function OneAccountsCta() {
  return (
    <div className="pt-card pt-noprint" style={{ marginTop: 4 }}>
      <div className="pt-cta">
        <div className="pt-brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="OneAccounts" width={32} height={32} />
          <div>
            <b>Powered by OneAccounts</b>
            <span className="pt-muted">Run your own business accounts, invoices and customer portal.</span>
          </div>
        </div>
        <a className="pt-cta-btn" href="https://www.oneaccountsbysiqbal.com" target="_blank" rel="noopener noreferrer">Get OneAccounts</a>
      </div>
    </div>
  )
}

export async function portalSignOut(router: { replace: (p: string) => void }) {
  try { await fetch("/api/portal/logout", { method: "POST" }) } catch { /* ignore */ }
  router.replace("/portal")
}

export const PORTAL_CSS = `
  .pt-page { min-height: 100vh; background: #f1f5f9; font-family: Inter, system-ui, sans-serif; color: #0f172a; color-scheme: light; }
  .pt-wrap { max-width: 880px; margin: 0 auto; padding: 16px; }
  .pt-card { background: #fff; border-radius: 16px; padding: 18px; margin-bottom: 14px; box-shadow: 0 1px 4px rgba(0,0,0,.07); }
  .pt-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
  .pt-co { font-size: 18px; font-weight: 800; line-height: 1.2; }
  .pt-sub { font-size: 12px; color: #64748b; margin-top: 2px; }
  .pt-nav { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
  .pt-link { padding: 8px 14px; border-radius: 10px; font-size: 13px; font-weight: 600; text-decoration: none; color: #334155; background: #f1f5f9; border: 0; cursor: pointer; }
  .pt-link.on { background: #1740c8; color: #fff; }
  .pt-btn { padding: 11px 16px; border-radius: 10px; border: 0; background: #1740c8; color: #fff; font-weight: 700; font-size: 14px; cursor: pointer; min-height: 44px; }
  .pt-btn:disabled { opacity: .6; cursor: default; }
  .pt-btn.ghost { background: #f1f5f9; color: #334155; }
  .pt-in { width: 100%; box-sizing: border-box; padding: 11px 12px; border: 1px solid #cbd5e1; border-radius: 10px; font-size: 16px; min-height: 44px; background: #fff; color: #0f172a; -webkit-text-fill-color: #0f172a; caret-color: #0f172a; }
  .pt-in::placeholder { color: #94a3b8; opacity: 1; -webkit-text-fill-color: #94a3b8; }
  .pt-in:-webkit-autofill { -webkit-text-fill-color: #0f172a; box-shadow: 0 0 0 100px #fff inset; }
  .pt-pw { position: relative; }
  .pt-in.has-toggle { padding-right: 78px; }
  .pt-eye { position: absolute; right: 4px; top: 4px; height: 36px; min-width: 64px; padding: 0 10px; border: 0; border-radius: 8px; background: transparent; color: #1740c8; font-size: 13px; font-weight: 700; cursor: pointer; }
  .pt-eye:hover { background: #f1f5f9; }
  .pt-brand { display: flex; align-items: center; gap: 10px; }
  .pt-brand img { width: 32px; height: 32px; border-radius: 50%; flex: none; }
  .pt-brand b { font-size: 14px; display: block; line-height: 1.2; }
  .pt-cta { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
  .pt-cta-btn { display: inline-flex; align-items: center; justify-content: center; padding: 10px 16px; min-height: 44px; border-radius: 10px; background: #1740c8; color: #fff; font-size: 14px; font-weight: 700; text-decoration: none; }
  .pt-lab { display: block; font-size: 12px; font-weight: 700; color: #475569; margin: 12px 0 4px; }
  .pt-err { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; padding: 10px 12px; border-radius: 10px; font-size: 13px; margin-top: 12px; }
  .pt-ok { background: #f0fdf4; color: #15803d; border: 1px solid #bbf7d0; padding: 10px 12px; border-radius: 10px; font-size: 13px; margin-top: 12px; }
  .pt-bal { font-size: 30px; font-weight: 800; font-variant-numeric: tabular-nums; margin-top: 4px; }
  .pt-muted { color: #64748b; font-size: 12px; }
  .pt-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; margin-top: 12px; }
  .pt-mini { background: #f8fafc; border-radius: 12px; padding: 10px 12px; }
  .pt-mini b { display: block; font-size: 15px; font-variant-numeric: tabular-nums; margin-top: 2px; }
  .pt-num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .pt-tbl { width: 100%; border-collapse: collapse; font-size: 13px; }
  .pt-tbl th { text-align: left; font-size: 11px; text-transform: uppercase; letter-spacing: .05em; color: #64748b; padding: 8px 6px; border-bottom: 1px solid #e2e8f0; }
  .pt-tbl th.pt-num { text-align: right; }
  .pt-tbl td { padding: 9px 6px; border-bottom: 1px solid #f1f5f9; vertical-align: top; }
  .pt-tbl tr.pt-open td { background: #f8fafc; font-weight: 700; }
  .pt-a { color: #1740c8; text-decoration: none; font-weight: 600; }
  .pt-late { color: #b91c1c; font-weight: 700; }
  .pt-cards { display: none; }
  .pt-row { border-bottom: 1px solid #f1f5f9; padding: 10px 0; }
  .pt-row:last-child { border-bottom: 0; }
  .pt-row .top { display: flex; justify-content: space-between; gap: 8px; font-size: 13px; }
  .pt-dates { display: flex; gap: 10px; flex-wrap: wrap; align-items: flex-end; }
  .pt-dates > div { flex: 1 1 140px; }
  @media (max-width: 640px) {
    .pt-wrap { padding: 10px; }
    .pt-card { padding: 14px; border-radius: 14px; }
    .pt-tbl-wrap { display: none; }
    .pt-cards { display: block; }
    .pt-bal { font-size: 26px; }
  }
  @media print {
    .pt-noprint { display: none !important; }
    .pt-page { background: #fff; }
    .pt-card { box-shadow: none; padding: 0; }
    .pt-tbl-wrap { display: block !important; }
    .pt-cards { display: none !important; }
  }
`

export function PortalShell({ data, active, children }: { data: PortalBase; active: "home" | "statement" | "pay" | "password"; children: ReactNode }) {
  const router = useRouter()
  const c = data.company
  return (
    <div className="pt-page">
      <style>{PORTAL_CSS}</style>
      <div className="pt-wrap">
        <div className="pt-card">
          <div className="pt-head">
            <div>
              <div className="pt-co">{c.name}</div>
              {c.tagline && <div className="pt-sub">{c.tagline}</div>}
              <div className="pt-sub">{data.customer.name} · {data.customer.code}</div>
            </div>
            <button className="pt-link pt-noprint" onClick={() => portalSignOut(router)}>Sign out</button>
          </div>
          <div className="pt-nav pt-noprint">
            <a className={`pt-link ${active === "home" ? "on" : ""}`} href="/portal/home">My account</a>
            <a className={`pt-link ${active === "statement" ? "on" : ""}`} href="/portal/statement">Statement</a>
            <a className={`pt-link ${active === "pay" ? "on" : ""}`} href="/portal/pay">I have paid</a>
            <a className={`pt-link ${active === "password" ? "on" : ""}`} href="/portal/password">Password</a>
          </div>
        </div>
        {children}
        {(c.phone || c.email) && (
          <div className="pt-muted pt-noprint" style={{ textAlign: "center", padding: "6px 0 18px" }}>
            Questions? {c.phone && <>Call {c.phone}</>}{c.phone && c.email && " · "}{c.email}
          </div>
        )}
        <OneAccountsCta />
      </div>
    </div>
  )
}

export function PortalMessage({ text, error }: { text: string; error?: boolean }) {
  return (
    <div className="pt-page"><style>{PORTAL_CSS}</style>
      <div className="pt-wrap"><div className="pt-card" style={{ textAlign: "center", color: error ? "#b91c1c" : "#64748b" }}>{text}</div></div>
    </div>
  )
}
