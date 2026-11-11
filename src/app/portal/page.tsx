"use client"

import { useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { Suspense } from "react"
import { FileText, ShieldCheck, Wallet } from "lucide-react"
import { PORTAL_CSS, PasswordField, OneAccountsCta } from "@/components/portal/portalClient"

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
      <div className="pt-login">
        <section className="brandpane" aria-label="About the customer portal">
          <div className="pt-brandrow">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.png" alt="OneAccounts" width={44} height={44} />
            <div><b style={{ fontSize: 18 }}>OneAccounts</b><span>Customer Portal</span></div>
          </div>
          <h2>Your account,<br /><span>always up to date.</span></h2>
          <ul>
            <li><i><FileText size={18} aria-hidden="true" /></i><div><b style={{ color: "#fff" }}>Invoices and statements</b><br />See every invoice the moment it is posted, and your full ledger any time.</div></li>
            <li><i><Wallet size={18} aria-hidden="true" /></i><div><b style={{ color: "#fff" }}>Tell us when you pay</b><br />Send a payment message in seconds. Your account updates once it is confirmed.</div></li>
            <li><i><ShieldCheck size={18} aria-hidden="true" /></i><div><b style={{ color: "#fff" }}>Private and secure</b><br />You only ever see your own account.</div></li>
          </ul>
        </section>

        <div className="formcol">
          <div className="mhead">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.png" alt="OneAccounts" width={52} height={52} />
            <h1>Customer Portal</h1>
            <p>Statements, invoices and payments in one place</p>
          </div>
          <div className="formpane">
            <div className="pt-card" style={{ marginBottom: 14 }}>
              <div className="pt-h2" style={{ fontSize: 20 }}>Sign in</div>
              <div className="pt-sub" style={{ fontSize: 13 }}>Use the details your supplier gave you.</div>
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
                <button className="pt-btn block" style={{ marginTop: 18 }} disabled={busy || !portalCode.trim() || !customerCode.trim() || !password}>
                  {busy ? "Signing in…" : "Sign in"}
                </button>
              </form>
            </div>
            <div className="pt-muted" style={{ textAlign: "center", marginBottom: 16 }}>Forgot your password? Ask your supplier to issue a new one.</div>
            <OneAccountsCta />
          </div>
        </div>
      </div>
    </div>
  )
}

export default function PortalLoginPage() {
  return <Suspense fallback={null}><LoginForm /></Suspense>
}
