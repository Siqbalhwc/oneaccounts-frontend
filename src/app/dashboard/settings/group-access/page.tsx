"use client"

import { useEffect, useState, useCallback } from "react"
import { useRole } from "@/contexts/RoleContext"

interface LogRow { action: string; detail: string | null; created_at: string }

const ACTION_TEXT: Record<string, string> = {
  code_created: "A connection code was created",
  connected: "Connected to the group",
  connect_failed: "A wrong code was tried",
  disconnected_by_company: "Disconnected by this company",
  disconnected_by_owner: "Removed by the group owner",
}

export default function GroupAccessPage() {
  const { role, loading: roleLoading } = useRole()
  const [loading, setLoading] = useState(true)
  const [enabled, setEnabled] = useState(false)
  const [connected, setConnected] = useState(false)
  const [groupName, setGroupName] = useState<string | null>(null)
  const [connectedAt, setConnectedAt] = useState<string | null>(null)
  const [log, setLog] = useState<LogRow[]>([])
  const [code, setCode] = useState<string | null>(null)
  const [expiresAt, setExpiresAt] = useState<number | null>(null)
  const [now, setNow] = useState(Date.now())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [confirm, setConfirm] = useState(false)

  const load = useCallback(async () => {
    const res = await fetch("/api/group/company", { cache: "no-store" })
    if (res.ok) {
      const j = await res.json()
      setEnabled(!!j.feature_enabled)
      setConnected(!!j.connected)
      setGroupName(j.group_name)
      setConnectedAt(j.connected_at)
      setLog(j.log || [])
    } else {
      const j = await res.json().catch(() => ({}))
      setError(j.error || "Could not load")
    }
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  const generate = async () => {
    setBusy(true); setError("")
    const res = await fetch("/api/group/company", { method: "POST" })
    const j = await res.json()
    if (res.ok) {
      setCode(j.code)
      setExpiresAt(new Date(j.expires_at).getTime())
      await load()
    } else {
      setError(j.error || "Could not create a code")
    }
    setBusy(false)
  }

  const disconnect = async () => {
    setBusy(true); setError("")
    const res = await fetch("/api/group/company", { method: "DELETE" })
    const j = await res.json()
    if (!res.ok) setError(j.error || "Could not disconnect")
    setConfirm(false)
    setCode(null)
    await load()
    setBusy(false)
  }

  if (roleLoading || loading) return <div style={{ padding: 24, color: "var(--text-muted)" }}>Loading...</div>
  if (role !== "admin") {
    return <div style={{ padding: 24, color: "var(--text)" }}>Only an admin can manage group access.</div>
  }

  const secondsLeft = expiresAt ? Math.max(0, Math.floor((expiresAt - now) / 1000)) : 0
  const codeLive = !!code && secondsLeft > 0
  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, "0")
  const ss = String(secondsLeft % 60).padStart(2, "0")

  const card: React.CSSProperties = {
    background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12,
    padding: 20, marginBottom: 20, boxShadow: "var(--shadow-sm)",
  }
  const btn: React.CSSProperties = {
    padding: "10px 16px", border: "none", borderRadius: 8, cursor: "pointer",
    background: "var(--primary)", color: "var(--primary-text)", fontSize: 14, fontWeight: 700,
  }

  return (
    <div style={{ padding: 24, maxWidth: 760 }}>
      <h1 style={{ fontSize: 20, fontWeight: 800, color: "var(--text)", margin: "0 0 4px" }}>Group access</h1>
      <p style={{ fontSize: 13, color: "var(--text-muted)", margin: "0 0 20px" }}>
        Lets the owner of a Group portal see this company's reports together with other companies.
        The Group portal can only read - it can never change anything here. You can disconnect at any time.
      </p>

      {error && <div style={{ color: "var(--danger)", fontSize: 13, marginBottom: 12 }}>{error}</div>}

      {connected ? (
        <div style={card}>
          <div style={{ fontSize: 14, color: "var(--text)", marginBottom: 4 }}>
            Connected to group <b>{groupName}</b>
          </div>
          {connectedAt && (
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 14 }}>
              Since {new Date(connectedAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
            </div>
          )}
          {confirm ? (
            <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, flexWrap: "wrap" }}>
              <span style={{ color: "var(--text)" }}>The group owner will lose access immediately. Continue?</span>
              <button onClick={disconnect} disabled={busy} style={{ ...btn, background: "var(--danger)" }}>Disconnect</button>
              <button onClick={() => setConfirm(false)} style={{ ...btn, background: "var(--card-alt)", color: "var(--text)" }}>Cancel</button>
            </div>
          ) : (
            <button onClick={() => setConfirm(true)} style={{ ...btn, background: "var(--danger)" }}>Disconnect from group</button>
          )}
        </div>
      ) : !enabled ? (
        <div style={card}>
          <div style={{ fontSize: 14, color: "var(--text)" }}>
            Group access is not switched on for this company. Please contact support to enable it.
          </div>
        </div>
      ) : (
        <div style={card}>
          <div style={{ fontSize: 14, color: "var(--text)", marginBottom: 12 }}>
            Not connected. Create a code and give it to the group owner (for example on WhatsApp).
            The code works once and expires in 15 minutes.
          </div>
          {codeLive ? (
            <div>
              <div style={{
                fontSize: 30, fontWeight: 800, letterSpacing: 4, color: "var(--text)",
                background: "var(--bg-soft)", border: "1px dashed var(--border-strong)",
                borderRadius: 10, padding: "14px 18px", display: "inline-block",
              }}>{code}</div>
              <div style={{ fontSize: 13, color: "var(--text-muted)", marginTop: 8 }}>
                Expires in {mm}:{ss}. This code is shown only now.
              </div>
            </div>
          ) : (
            <>
              {code && <div style={{ fontSize: 13, color: "var(--warning)", marginBottom: 10 }}>The code has expired.</div>}
              <button onClick={generate} disabled={busy} style={{ ...btn, opacity: busy ? 0.6 : 1 }}>
                Create connection code
              </button>
            </>
          )}
        </div>
      )}

      <div style={card}>
        <h2 style={{ margin: "0 0 10px", fontSize: 15, color: "var(--text)" }}>Recent group activity</h2>
        {log.length === 0 ? (
          <div style={{ fontSize: 13, color: "var(--text-muted)" }}>Nothing yet.</div>
        ) : (
          log.map((r, i) => (
            <div key={i} style={{
              display: "flex", justifyContent: "space-between", gap: 12, padding: "8px 0",
              borderTop: i ? "1px solid var(--border)" : "none", fontSize: 13,
            }}>
              <span style={{ color: "var(--text)" }}>
                {ACTION_TEXT[r.action] || r.action}{r.detail ? ` (${r.detail})` : ""}
              </span>
              <span style={{ color: "var(--text-muted)", whiteSpace: "nowrap" }}>
                {new Date(r.created_at).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
