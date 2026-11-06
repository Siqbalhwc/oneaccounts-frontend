"use client"

import { useEffect, useState, useCallback } from "react"
import { createClient } from "@/lib/supabase/client"

interface Co { company_id: string; company_name: string; connected_at: string }

export default function GroupHomePage() {
  const supabase = createClient()
  const [companies, setCompanies] = useState<Co[]>([])
  const [loading, setLoading] = useState(true)
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)

  const [newPw, setNewPw] = useState("")
  const [newPw2, setNewPw2] = useState("")
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    const res = await fetch("/api/group/companies", { cache: "no-store" })
    if (res.status === 401 || res.status === 403) {
      window.location.href = "/group/login"
      return
    }
    const json = await res.json()
    setCompanies(json.companies || [])
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  const connect = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setMsg(null)
    const res = await fetch("/api/group/connect", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    })
    const json = await res.json()
    if (res.ok) {
      setMsg({ ok: true, text: `Connected: ${json.company_name}` })
      setCode("")
      await load()
    } else {
      setMsg({ ok: false, text: json.error || "Could not connect" })
    }
    setBusy(false)
  }

  const remove = async (id: string) => {
    setBusy(true)
    await fetch("/api/group/companies", {
      method: "DELETE", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ company_id: id }),
    })
    setConfirmId(null)
    await load()
    setBusy(false)
  }

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setPwMsg(null)
    if (newPw.length < 8) { setPwMsg({ ok: false, text: "Password must be at least 8 characters." }); return }
    if (newPw !== newPw2) { setPwMsg({ ok: false, text: "Passwords do not match." }); return }
    const { error } = await supabase.auth.updateUser({ password: newPw })
    if (error) { setPwMsg({ ok: false, text: error.message }); return }
    setNewPw(""); setNewPw2("")
    setPwMsg({ ok: true, text: "Password changed." })
  }

  const card: React.CSSProperties = {
    background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12,
    padding: 20, marginBottom: 20, boxShadow: "var(--shadow-sm)",
  }
  const input: React.CSSProperties = {
    padding: "10px 12px", border: "1px solid var(--border)", borderRadius: 8,
    background: "var(--bg)", color: "var(--text)", fontSize: 14,
  }
  const btn: React.CSSProperties = {
    padding: "10px 16px", border: "none", borderRadius: 8, cursor: "pointer",
    background: "var(--primary)", color: "var(--primary-text)", fontSize: 14, fontWeight: 700,
  }

  return (
    <div>
      <div style={card}>
        <h2 style={{ margin: "0 0 4px", fontSize: 16, color: "var(--text)" }}>Connect a company</h2>
        <p style={{ margin: "0 0 14px", fontSize: 13, color: "var(--text-muted)" }}>
          Ask the company's admin to open Settings, Group access, and generate a code. The code works once and
          expires in 15 minutes.
        </p>
        <form onSubmit={connect} style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <input
            value={code} onChange={e => setCode(e.target.value.toUpperCase())}
            placeholder="XXXXX-XXXXX" maxLength={12}
            style={{ ...input, letterSpacing: 2, width: 180, fontWeight: 700 }}
          />
          <button type="submit" disabled={busy || !code.trim()} style={{ ...btn, opacity: busy || !code.trim() ? 0.6 : 1 }}>
            Connect
          </button>
        </form>
        {msg && (
          <div style={{ marginTop: 12, fontSize: 13, color: msg.ok ? "var(--success)" : "var(--danger)" }}>
            {msg.text}
          </div>
        )}
      </div>

      <div style={card}>
        <h2 style={{ margin: "0 0 12px", fontSize: 16, color: "var(--text)" }}>Connected companies</h2>
        {loading ? (
          <div style={{ color: "var(--text-muted)", fontSize: 13 }}>Loading...</div>
        ) : companies.length === 0 ? (
          <div style={{ color: "var(--text-muted)", fontSize: 13 }}>No company connected yet.</div>
        ) : (
          companies.map(c => (
            <div key={c.company_id} style={{
              display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12,
              padding: "12px 0", borderTop: "1px solid var(--border)",
            }}>
              <div>
                <div style={{ fontWeight: 700, color: "var(--text)", fontSize: 14 }}>{c.company_name}</div>
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  Connected {new Date(c.connected_at).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                </div>
              </div>
              {confirmId === c.company_id ? (
                <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13 }}>
                  <span style={{ color: "var(--text)" }}>Remove from group?</span>
                  <button onClick={() => remove(c.company_id)} disabled={busy}
                    style={{ ...btn, background: "var(--danger)", padding: "6px 12px" }}>Remove</button>
                  <button onClick={() => setConfirmId(null)}
                    style={{ ...btn, background: "var(--card-alt)", color: "var(--text)", padding: "6px 12px" }}>Cancel</button>
                </div>
              ) : (
                <button onClick={() => setConfirmId(c.company_id)}
                  style={{ ...btn, background: "var(--card-alt)", color: "var(--text)", padding: "6px 12px" }}>
                  Disconnect
                </button>
              )}
            </div>
          ))
        )}
        <p style={{ margin: "14px 0 0", fontSize: 12, color: "var(--text-muted)" }}>
          Combined dashboard and reports will appear here in the next stages.
        </p>
      </div>

      <div style={card}>
        <h2 style={{ margin: "0 0 12px", fontSize: 16, color: "var(--text)" }}>Change my password</h2>
        <form onSubmit={changePassword} style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <input type="password" value={newPw} onChange={e => setNewPw(e.target.value)}
            placeholder="New password" autoComplete="new-password" style={{ ...input, width: 200 }} />
          <input type="password" value={newPw2} onChange={e => setNewPw2(e.target.value)}
            placeholder="Repeat new password" autoComplete="new-password" style={{ ...input, width: 200 }} />
          <button type="submit" style={btn}>Change</button>
        </form>
        {pwMsg && (
          <div style={{ marginTop: 12, fontSize: 13, color: pwMsg.ok ? "var(--success)" : "var(--danger)" }}>
            {pwMsg.text}
          </div>
        )}
      </div>
    </div>
  )
}
