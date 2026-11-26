"use client"
// OA_RESET_V2 - the form is unlocked ONLY by a reset link opened in this page load.
// An old login session in the browser is never accepted.

import { useState, useEffect, useRef } from "react"
import { createBrowserClient } from "@supabase/ssr"
import { useRouter } from "next/navigation"
import { ArrowLeft, Eye, EyeOff, CheckCircle, AlertTriangle, Loader2 } from "lucide-react"

type Status = "checking" | "ready" | "invalid"

// Survives a re-mount of this page (the app re-renders when the session changes).
// Set only after THIS page verified a reset link; cleared when the password is changed.
let verifiedEmailForThisLink: string | null = null

// True only for a session that was just created by a password-reset link.
function isFreshRecoveryLogin(u: { recovery_sent_at?: string | null; last_sign_in_at?: string | null }) {
  const rs = u.recovery_sent_at ? Date.parse(u.recovery_sent_at) : NaN
  const ls = u.last_sign_in_at ? Date.parse(u.last_sign_in_at) : NaN
  if (isNaN(rs) || isNaN(ls)) return false
  if (ls < rs || ls - rs > 60 * 60 * 1000) return false // login must follow the reset request
  return Math.abs(Date.now() - ls) < 10 * 60 * 1000 // and be brand new
}

export default function ResetPasswordPage() {
  const router = useRouter()
  // detectSessionInUrl OFF: this page handles the link itself, explicitly.
  const supabaseRef = useRef(
    createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { detectSessionInUrl: false } }
    )
  )
  const supabase = supabaseRef.current

  const [status, setStatus] = useState<Status>(verifiedEmailForThisLink ? "ready" : "checking")
  const [invalidMsg, setInvalidMsg] = useState("")
  const [accountEmail, setAccountEmail] = useState(verifiedEmailForThisLink || "")
  const [password, setPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [success, setSuccess] = useState(false)
  const ranRef = useRef(false)

  useEffect(() => {
    if (verifiedEmailForThisLink) return // already verified by this page
    if (ranRef.current) return // a link can be used only once
    ranRef.current = true

    const run = async () => {
      const url = new URL(window.location.href)
      const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""))
      const code = url.searchParams.get("code")
      const tokenHash = url.searchParams.get("token_hash")
      const type = url.searchParams.get("type")
      const linkError =
        url.searchParams.get("error_description") ||
        hash.get("error_description") ||
        url.searchParams.get("error") ||
        hash.get("error")

      // Remove the token from the address bar so a refresh cannot reuse it
      window.history.replaceState({}, "", window.location.pathname)

      const fail = (msg: string) => {
        setInvalidMsg(msg)
        setStatus("invalid")
      }

      if (linkError) {
        return fail("This reset link is invalid or has expired. Please request a new one.")
      }

      try {
        let user: { email?: string | null } | null = null

        if (tokenHash && type === "recovery") {
          // Works on any device or browser
          const { data, error: e } = await supabase.auth.verifyOtp({
            token_hash: tokenHash,
            type: "recovery",
          })
          if (e || !data?.session) throw e || new Error("no session")
          user = data.session.user
        } else if (code) {
          // Works only in the same browser that requested the reset
          const { data, error: e } = await supabase.auth.exchangeCodeForSession(code)
          if (e || !data?.session) {
            // Another part of the app may have used the code a moment earlier in this same
            // browser. Accept only a session that was CREATED BY a reset link just now
            // (recovery was requested for that account and the login is brand new).
            // An older login session is never accepted.
            let fresh: { email?: string | null } | null = null
            for (let i = 0; i < 10 && !fresh; i++) {
              const { data: u } = await supabase.auth.getUser()
              if (u?.user && isFreshRecoveryLogin(u.user)) fresh = u.user
              else await new Promise((r) => setTimeout(r, 400))
            }
            if (!fresh) {
              return fail(
                "This reset link could not be verified. Open the link in the same browser " +
                  "(and on the same device) where you pressed Send Reset Link, or request a new link."
              )
            }
            user = fresh
          } else {
            user = data.session.user
          }
        } else {
          return fail(
            "No reset link detected. Please open the link from your email, or request a new one."
          )
        }

        verifiedEmailForThisLink = user?.email || null
        if (!verifiedEmailForThisLink) return fail("This reset link is invalid. Please request a new one.")
        setAccountEmail(verifiedEmailForThisLink)
        setStatus("ready")
      } catch {
        fail("This reset link is invalid or has expired. Please request a new one.")
      }
    }

    run()
  }, [supabase])

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault()
    if (status !== "ready") return
    setLoading(true)
    setError("")

    if (password.length < 6) {
      setError("Password must be at least 6 characters long.")
      setLoading(false)
      return
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.")
      setLoading(false)
      return
    }

    // Safety: the logged-in user must still be the owner of the reset link
    const { data: cur } = await supabase.auth.getUser()
    if (!cur?.user || (cur.user.email || "") !== accountEmail) {
      setError("The session changed while this page was open. Please request a new reset link.")
      setStatus("invalid")
      setInvalidMsg("The session changed. Please request a new reset link.")
      setLoading(false)
      return
    }

    const { error: updateError } = await supabase.auth.updateUser({ password })
    if (updateError) {
      setError(updateError.message || "Failed to update password. Please try again.")
      setLoading(false)
      return
    }

    // End the temporary reset session; the user signs in fresh with the new password
    verifiedEmailForThisLink = null
    await supabase.auth.signOut({ scope: "local" })
    setSuccess(true)
    setLoading(false)
    setTimeout(() => router.push("/login"), 3000)
  }

  const inputStyle: React.CSSProperties = {
    width: "100%", height: "44px", border: "1.5px solid #E2E8F5", borderRadius: "10px",
    padding: "0 14px", fontSize: "14px", fontFamily: "inherit", color: "#0F172A",
    background: "#FBFCFF", outline: "none", transition: "border-color 0.18s, box-shadow 0.18s",
  }
  const focusOn = (e: React.FocusEvent<HTMLInputElement>) => {
    e.currentTarget.style.borderColor = "#1740C8"
    e.currentTarget.style.boxShadow = "0 0 0 3.5px rgba(23,64,200,0.10)"
  }
  const focusOff = (e: React.FocusEvent<HTMLInputElement>) => {
    e.currentTarget.style.borderColor = "#E2E8F5"
    e.currentTarget.style.boxShadow = "none"
  }
  const labelStyle: React.CSSProperties = {
    display: "block", fontSize: "10px", fontWeight: 700, color: "#64748B",
    textTransform: "uppercase", letterSpacing: "0.07em", marginBottom: "5px",
  }
  const primaryBtn: React.CSSProperties = {
    width: "100%", height: "46px", background: "linear-gradient(135deg, #1E55E8 0%, #0B1C6E 100%)",
    border: "none", borderRadius: "10px", fontSize: "14px", fontWeight: 700, color: "white",
    cursor: "pointer", fontFamily: "inherit", boxShadow: "0 6px 18px rgba(11,28,110,0.32)",
    display: "flex", alignItems: "center", justifyContent: "center", gap: "8px",
  }

  return (
    <div style={{
      minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center",
      background: "linear-gradient(160deg, #060F38 0%, #0A1B5E 22%, #0E2C8C 48%, #122E78 72%, #060F38 100%)",
      padding: "24px", fontFamily: "'Plus Jakarta Sans', sans-serif",
    }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@300;400;500;600;700;800&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; }
        @keyframes oa-spin { to { transform: rotate(360deg); } }
      `}</style>

      <div style={{
        maxWidth: "420px", width: "100%", background: "rgba(255,255,255,0.97)", borderRadius: "20px",
        padding: "40px 36px", boxShadow: "0 24px 70px rgba(0,0,0,0.45), 0 4px 16px rgba(0,0,0,0.30)",
      }}>
        <button onClick={() => router.push("/login")} style={{
          display: "inline-flex", alignItems: "center", gap: "6px", background: "none", border: "none",
          color: "#64748B", fontSize: "13px", fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
          marginBottom: "20px",
        }}>
          <ArrowLeft size={16} /> Back to Sign In
        </button>

        <div style={{ textAlign: "center", marginBottom: "24px" }}>
          <div style={{
            width: "56px", height: "56px", borderRadius: "14px",
            background: "linear-gradient(135deg, #EEF2FF, #E0EAFE)", display: "flex",
            alignItems: "center", justifyContent: "center", margin: "0 auto 12px",
          }}>
            {status === "invalid"
              ? <AlertTriangle size={28} style={{ color: "#B45309" }} />
              : <CheckCircle size={28} style={{ color: "#1740C8" }} />}
          </div>
          <h1 style={{ fontSize: "22px", fontWeight: 800, color: "#0F172A", marginBottom: "4px" }}>
            {status === "invalid" ? "Reset Link Problem" : "Set New Password"}
          </h1>
          {status === "ready" && !success && (
            <p style={{ fontSize: "13px", color: "#64748B" }}>
              Choose a new password for <strong style={{ color: "#0F172A" }}>{accountEmail}</strong>
            </p>
          )}
        </div>

        {status === "checking" && (
          <div style={{ textAlign: "center", color: "#64748B", fontSize: "13px", padding: "12px 0" }}>
            <Loader2 size={22} style={{ animation: "oa-spin 0.8s linear infinite", marginBottom: "8px" }} />
            <div>Verifying your reset link...</div>
          </div>
        )}

        {status === "invalid" && (
          <div>
            <div style={{
              background: "#FEF3C7", border: "1px solid #F59E0B", borderRadius: "10px",
              padding: "12px 14px", fontSize: "13px", color: "#92400E", marginBottom: "16px", lineHeight: 1.6,
            }}>
              {invalidMsg}
            </div>
            <button onClick={() => router.push("/forgot-password")} style={primaryBtn}>
              Request a New Reset Link
            </button>
          </div>
        )}

        {status === "ready" && success && (
          <div style={{
            background: "#F0FDF4", border: "1px solid #BBF7D0", borderRadius: "12px",
            padding: "20px", textAlign: "center",
          }}>
            <h3 style={{ fontSize: "16px", fontWeight: 700, color: "#065F46" }}>Password Updated</h3>
            <p style={{ fontSize: "13px", color: "#047857", marginTop: "4px", lineHeight: "1.6" }}>
              The password for <strong>{accountEmail}</strong> has been changed.<br />
              Redirecting to sign in...
            </p>
          </div>
        )}

        {status === "ready" && !success && (
          <form onSubmit={handleReset}>
            {error && (
              <div style={{
                background: "#FEF2F2", border: "1px solid #FECACA", borderRadius: "10px",
                padding: "10px 14px", fontSize: "13px", color: "#B91C1C", marginBottom: "16px",
              }}>{error}</div>
            )}

            <label style={labelStyle}>New Password</label>
            <div style={{ position: "relative", marginBottom: "16px" }}>
              <input
                type={showPassword ? "text" : "password"}
                placeholder="Minimum 6 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={{ ...inputStyle, padding: "0 44px 0 14px" }}
                onFocus={focusOn} onBlur={focusOff}
                required autoFocus autoComplete="new-password"
              />
              <button type="button" onClick={() => setShowPassword((p) => !p)} aria-label="Show or hide password"
                style={{
                  position: "absolute", right: "12px", top: "50%", transform: "translateY(-50%)",
                  background: "none", border: "none", color: "#64748B", cursor: "pointer",
                  padding: "4px", display: "flex", alignItems: "center",
                }}>
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>

            <label style={labelStyle}>Confirm Password</label>
            <input
              type="password"
              placeholder="Confirm your new password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              style={{ ...inputStyle, marginBottom: "16px" }}
              onFocus={focusOn} onBlur={focusOff}
              required autoComplete="new-password"
            />

            <button type="submit" disabled={loading} style={{ ...primaryBtn, opacity: loading ? 0.68 : 1 }}>
              {loading ? "Updating..." : "Update Password"}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
