"use client"

import { useState } from "react"
import { createClient } from "@/lib/supabase/client"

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
      <form onSubmit={handleLogin} style={{
        width: "100%", maxWidth: 400, background: "var(--card)", border: "1px solid var(--border)",
        borderRadius: 14, padding: 28, boxShadow: "var(--shadow)",
      }}>
        <h1 style={{ fontSize: 20, fontWeight: 800, color: "var(--text)", margin: "0 0 4px" }}>
          Group Portal
        </h1>
        <p style={{ fontSize: 13, color: "var(--text-muted)", margin: "0 0 20px" }}>
          Sign in with your Group login. This is separate from your company logins.
        </p>

        <label style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)" }}>Email</label>
        <input
          type="email" required value={email} onChange={e => setEmail(e.target.value)}
          autoComplete="username"
          style={{
            width: "100%", boxSizing: "border-box", padding: "10px 12px", margin: "4px 0 14px",
            border: "1px solid var(--border)", borderRadius: 8, background: "var(--bg)",
            color: "var(--text)", fontSize: 14,
          }}
        />

        <label style={{ fontSize: 12, fontWeight: 600, color: "var(--text-muted)" }}>Password</label>
        <input
          type="password" required value={password} onChange={e => setPassword(e.target.value)}
          autoComplete="current-password"
          style={{
            width: "100%", boxSizing: "border-box", padding: "10px 12px", margin: "4px 0 14px",
            border: "1px solid var(--border)", borderRadius: 8, background: "var(--bg)",
            color: "var(--text)", fontSize: 14,
          }}
        />

        {error && (
          <div style={{ color: "var(--danger)", fontSize: 13, marginBottom: 12 }}>{error}</div>
        )}

        <button type="submit" disabled={loading} style={{
          width: "100%", padding: "11px 0", border: "none", borderRadius: 8, cursor: "pointer",
          background: "var(--primary)", color: "var(--primary-text)", fontSize: 14, fontWeight: 700,
          opacity: loading ? 0.7 : 1,
        }}>
          {loading ? "Signing in..." : "Sign in"}
        </button>
      </form>
    </div>
  )
}
