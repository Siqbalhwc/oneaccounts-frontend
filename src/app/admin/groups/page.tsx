"use client"

import { useEffect, useState, useCallback } from "react"
import { PORTAL_CSS } from "@/lib/portalStyles"

interface GroupRow {
  id: string
  name: string
  owner_email: string
  is_active: boolean
  failed_attempts: number
  locked_until: string | null
  created_at: string
  companies: { company_id: string; name: string; connected_at: string }[]
}

export default function AdminGroupsPage() {
  const [groups, setGroups] = useState<GroupRow[]>([])
  const [loading, setLoading] = useState(true)
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pwFor, setPwFor] = useState<string | null>(null)
  const [pwValue, setPwValue] = useState("")

  const load = useCallback(async () => {
    const res = await fetch("/api/super-admin/groups", { cache: "no-store" })
    if (res.ok) {
      const j = await res.json()
      setGroups(j.groups || [])
    } else {
      const j = await res.json().catch(() => ({}))
      setMsg({ ok: false, text: j.error || "Could not load groups" })
    }
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setMsg(null)
    const res = await fetch("/api/super-admin/groups", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password }),
    })
    const j = await res.json()
    if (res.ok) {
      setMsg({ ok: true, text: "Group created. Give the owner the email and password privately; they sign in at /group/login." })
      setName(""); setEmail(""); setPassword("")
      await load()
    } else {
      setMsg({ ok: false, text: j.error || "Could not create the group" })
    }
    setBusy(false)
  }

  const patch = async (payload: any) => {
    setBusy(true); setMsg(null)
    const res = await fetch("/api/super-admin/groups", {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
    const j = await res.json()
    setMsg(res.ok ? { ok: true, text: "Done." } : { ok: false, text: j.error || "Failed" })
    setPwFor(null); setPwValue("")
    await load()
    setBusy(false)
  }

  return (
    <div style={{ padding: 24, maxWidth: 980, margin: "0 auto", fontFamily: "var(--font-family)" }}>
      <style>{PORTAL_CSS}</style>
      <h1 className="gp-h1">Groups</h1>
      <p className="gp-muted" style={{ fontSize: 13, margin: "0 0 20px" }}>
        A Group is a separate owner login that can view several connected companies together (read-only).
        The owner login must be a NEW email that belongs to no company. A company joins a group only when
        its own admin creates a code and the owner enters it.
      </p>

      <div className="gp-card">
        <h2 className="gp-h2">Create a group</h2>
        <form onSubmit={create} style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <input className="gp-input" placeholder="Group name" value={name} onChange={e => setName(e.target.value)} required />
          <input className="gp-input" type="email" placeholder="Owner email (new)" value={email} onChange={e => setEmail(e.target.value)} required />
          <input className="gp-input" type="text" placeholder="Password (min 8)" value={password} onChange={e => setPassword(e.target.value)} required minLength={8} />
          <button type="submit" disabled={busy} className="gp-btn gp-btn-primary">Create</button>
        </form>
        {msg && <div className={`gp-msg ${msg.ok ? "gp-msg-ok" : "gp-msg-err"}`} style={{ marginTop: 12 }}>{msg.text}</div>}
      </div>

      <div className="gp-card">
        <h2 className="gp-h2">All groups</h2>
        {loading ? (
          <div className="gp-muted" style={{ fontSize: 13 }}>Loading...</div>
        ) : groups.length === 0 ? (
          <div className="gp-muted" style={{ fontSize: 13 }}>No groups yet.</div>
        ) : groups.map(g => {
          const locked = g.locked_until && new Date(g.locked_until).getTime() > Date.now()
          return (
            <div key={g.id} style={{ padding: "14px 0", borderTop: "1px solid var(--border)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>
                    {g.name} {!g.is_active && <span className="gp-neg" style={{ fontWeight: 700 }}>(inactive)</span>}
                  </div>
                  <div className="gp-muted" style={{ fontSize: 12 }}>Owner: {g.owner_email || "-"}</div>
                  <div className="gp-muted" style={{ fontSize: 12, marginTop: 4 }}>
                    Companies: {g.companies.length === 0 ? "none connected" : g.companies.map(c => c.name).join(", ")}
                  </div>
                  {locked && <div className="gp-msg gp-msg-warn" style={{ marginTop: 6, display: "inline-block" }}>Locked after wrong codes</div>}
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
                  <button className="gp-btn gp-btn-secondary gp-btn-sm" disabled={busy}
                    onClick={() => patch({ id: g.id, action: "set_active", is_active: !g.is_active })}>
                    {g.is_active ? "Deactivate" : "Activate"}
                  </button>
                  {locked && <button className="gp-btn gp-btn-secondary gp-btn-sm" disabled={busy} onClick={() => patch({ id: g.id, action: "unlock" })}>Unlock</button>}
                  <button className="gp-btn gp-btn-secondary gp-btn-sm" onClick={() => { setPwFor(pwFor === g.id ? null : g.id); setPwValue("") }}>Set password</button>
                </div>
              </div>
              {pwFor === g.id && (
                <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                  <input className="gp-input" type="text" placeholder="New password (min 8)" value={pwValue} onChange={e => setPwValue(e.target.value)} />
                  <button className="gp-btn gp-btn-primary gp-btn-sm" disabled={busy || pwValue.length < 8}
                    onClick={() => patch({ id: g.id, action: "set_password", password: pwValue })}>Save password</button>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
