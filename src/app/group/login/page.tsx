"use client"

import { useState } from "react"
import { createClient } from "@/lib/supabase/client"
import { PORTAL_CSS } from "@/lib/portalStyles"

export default function GroupLoginPage() {
  const supabase = createClient()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError("")
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    })
    if (signInError) {
      setError("Wrong email or password.")
      setLoading(false)
      return
    }
    // Full page load so the server guard on /group sees the new session
    window.location.href = "/group"
  }

  return (
    <div style={{
      minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center",
      background: "var(--bg)", padding: 24, fontFamily: "var(--font-family)",
    }}>
      <style>{PORTAL_CSS}</style>
      <form onSubmit={handleLogin} className="gp-card" style={{ width: "100%", maxWidth: 400, padding: 28, marginBottom: 0 }}>
        <h1 className="gp-h1">Group Portal</h1>
        <p className="gp-muted" style={{ fontSize: 13, margin: "0 0 20px" }}>
          Sign in with your Group login. This is separate from your company logins.
        </p>

        <label className="gp-muted" style={{ fontSize: 12, fontWeight: 600 }}>Email</label>
        <input className="gp-input" type="email" required value={email} onChange={e => setEmail(e.target.value)}
          autoComplete="username" style={{ width: "100%", margin: "4px 0 14px" }} />

        <label className="gp-muted" style={{ fontSize: 12, fontWeight: 600 }}>Password</label>
        <input className="gp-input" type="password" required value={password} onChange={e => setPassword(e.target.value)}
          autoComplete="current-password" style={{ width: "100%", margin: "4px 0 14px" }} />

        {error && <div className="gp-msg gp-msg-err" style={{ marginBottom: 12 }}>{error}</div>}

        <button type="submit" disabled={loading} className="gp-btn gp-btn-primary" style={{ width: "100%" }}>
          {loading ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </div>
  )
}
