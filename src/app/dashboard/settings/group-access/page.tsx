"use client"

import { useEffect, useState, useCallback } from "react"
import { useRole } from "@/contexts/RoleContext"
import { PORTAL_CSS } from "@/lib/portalStyles"

interface LogRow { action: string; detail: string | null; created_at: string }

const ACTION_TEXT: Record<string, string> = {
  code_created: "A connection code was created",
  connected: "Connected to the group",
  connect_failed: "A wrong code was tried",
  disconnected_by_company: "Disconnected by this company",
  disconnected_by_owner: "Removed by the group owner",
  view_dashboard: "The Group portal viewed the dashboard",
  view_profit_loss: "The Group portal viewed the Profit & Loss",
  view_balance_sheet: "The Group portal viewed the Balance Sheet",
  view_stock: "The Group portal viewed the Stock report",
  view_customer_balances: "The Group portal viewed the Customer Balances",
  view_vendor_balances: "The Group portal viewed the Vendor Balances",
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

  if (roleLoading || loading) return <div className="gp-muted" style={{ padding: 24 }}><style>{PORTAL_CSS}</style>Loading...</div>
  if (role !== "admin") {
    return <div style={{ padding: 24, color: "var(--text)" }}>Only an admin can manage group access.</div>
  }

  const secondsLeft = expiresAt ? Math.max(0, Math.floor((expiresAt - now) / 1000)) : 0
  const codeLive = !!code && secondsLeft > 0
  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, "0")
  const ss = String(secondsLeft % 60).padStart(2, "0")

  return (
    <div style={{ padding: 24, maxWidth: 760 }}>
      <style>{PORTAL_CSS}</style>
      <h1 className="gp-h1">Group access</h1>
      <p className="gp-muted" style={{ fontSize: 13, margin: "0 0 20px" }}>
        Lets the owner of a Group portal see this company's reports together with other companies.
        The Group portal can only read - it can never change anything here. You can disconnect at any time.
      </p>

      {error && <div className="gp-msg gp-msg-err" style={{ marginBottom: 12 }}>{error}</div>}

      {connected ? (
        <div className="gp-card">
          <div style={{ fontSize: 14, marginBottom: 4 }}>Connected to group <b>{groupName}</b></div>
          {connectedAt && (
            <div className="gp-muted" style={{ fontSize: 12, marginBottom: 14 }}>
              Since {new Date(connectedAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
            </div>
          )}
          {confirm ? (
            <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, flexWrap: "wrap" }}>
              <span>The group owner will lose access immediately. Continue?</span>
              <button onClick={disconnect} disabled={busy} className="gp-btn gp-btn-danger">Disconnect</button>
              <button onClick={() => setConfirm(false)} className="gp-btn gp-btn-secondary">Cancel</button>
            </div>
          ) : (
            <button onClick={() => setConfirm(true)} className="gp-btn gp-btn-danger">Disconnect from group</button>
          )}
        </div>
      ) : !enabled ? (
        <div className="gp-card">
          <div style={{ fontSize: 14 }}>
            Group access is not switched on for this company. Please contact support to enable it.
          </div>
        </div>
      ) : (
        <div className="gp-card">
          <div style={{ fontSize: 14, marginBottom: 12 }}>
            Not connected. Create a code and give it to the group owner (for example on WhatsApp).
            The code works once and expires in 15 minutes.
          </div>
          {codeLive ? (
            <div>
              <div style={{
                fontSize: 30, fontWeight: 800, letterSpacing: 4, background: "var(--bg-soft)",
                border: "1px dashed var(--border-strong, var(--border))", borderRadius: 10,
                padding: "14px 18px", display: "inline-block", color: "var(--text)",
              }}>{code}</div>
              <div className="gp-muted" style={{ fontSize: 13, marginTop: 8 }}>
                Expires in {mm}:{ss}. This code is shown only now.
              </div>
            </div>
          ) : (
            <>
              {code && <div className="gp-msg gp-msg-warn" style={{ marginBottom: 10 }}>The code has expired.</div>}
              <button onClick={generate} disabled={busy} className="gp-btn gp-btn-primary">Create connection code</button>
            </>
          )}
        </div>
      )}

      <div className="gp-card">
        <h2 className="gp-h2">Recent group activity</h2>
        {log.length === 0 ? (
          <div className="gp-muted" style={{ fontSize: 13 }}>Nothing yet.</div>
        ) : (
          log.map((r, i) => (
            <div key={i} style={{
              display: "flex", justifyContent: "space-between", gap: 12, padding: "8px 0",
              borderTop: i ? "1px solid var(--border)" : "none", fontSize: 13,
            }}>
              <span>{ACTION_TEXT[r.action] || r.action}{r.detail ? ` (${r.detail})` : ""}</span>
              <span className="gp-muted" style={{ whiteSpace: "nowrap" }}>
                {new Date(r.created_at).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
