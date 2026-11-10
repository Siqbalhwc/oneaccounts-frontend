"use client"

import { useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { Suspense } from "react"
import { PORTAL_CSS, PasswordField, OneAccountsBrand, OneAccountsCta } from "@/components/portal/portalClient"

function LoginForm() {
  const router = useRouter()
  const sp = useSearchParams()
  const [portalCode, setPortalCode] = useState(sp.get("c") || "")
  const [customerCode, setCustomerCode] = useState("")
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  useEffect(() => {
    if (portalCode) return
    try { const v = window.localStorage.getItem("oa_portal_code"); if (v) setPortalCode(v) } catch { /* ignore */ }
  }, [])  // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true); setError("")
    try {
      const res = await fetch("/api/portal/login", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ portalCode, customerCode, password }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { setError(j?.error || "Could not sign in."); setBusy(false); return }
      try { window.localStorage.setItem("oa_portal_code", portalCode.trim().toLowerCase()) } catch { /* ignore */ }
      router.replace(j.mustChange ? "/portal/password" : "/portal/home")
    } catch {
      setError("Could not reach the server. Please try again."); setBusy(false)
    }
  }

  return (
    <div className="pt-page">
      <style>{PORTAL_CSS}</style>
      <div className="pt-wrap" style={{ maxWidth: 420, paddingTop: 40 }}>
        <OneAccountsBrand />
        <div className="pt-card">
          <div className="pt-co">Customer Portal</div>
          <div className="pt-sub">Sign in to see your statement and unpaid invoices.</div>
          <form onSubmit={submit} autoComplete="on">
            <label className="pt-lab" htmlFor="pc">Company code</label>
            <input id="pc" className="pt-in" value={portalCode} onChange={e => setPortalCode(e.target.value)}
              autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="given by your supplier" />
            <label className="pt-lab" htmlFor="cc">Your customer code</label>
            <input id="cc" className="pt-in" value={customerCode} onChange={e => setCustomerCode(e.target.value)}
              autoCapitalize="characters" autoCorrect="off" spellCheck={false} placeholder="for example CUST-001" />
            <label className="pt-lab" htmlFor="pw">Password</label>
            <PasswordField id="pw" value={password} onChange={setPassword} autoComplete="current-password" />
            {error && <div className="pt-err" role="alert">{error}</div>}
            <button className="pt-btn" style={{ width: "100%", marginTop: 16 }} disabled={busy || !portalCode.trim() || !customerCode.trim() || !password}>
              {busy ? "Signing in…" : "Sign in"}
            </button>
          </form>
        </div>
        <div className="pt-muted" style={{ textAlign: "center", marginBottom: 14 }}>Forgot your password? Ask your supplier to issue a new one.</div>
        <OneAccountsCta />
      </div>
    </div>
  )
}

export default function PortalLoginPage() {
  return <Suspense fallback={null}><LoginForm /></Suspense>
}
