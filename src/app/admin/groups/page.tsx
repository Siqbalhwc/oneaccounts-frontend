"use client"

import { useEffect, useState, useCallback } from "react"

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

  const card: React.CSSProperties = {
    background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12,
    padding: 20, marginBottom: 20,
  }
  const input: React.CSSProperties = {
    padding: "10px 12px", border: "1px solid var(--border)", borderRadius: 8,
    background: "var(--bg)", color: "var(--text)", fontSize: 14, minWidth: 200,
  }
  const btn: React.CSSProperties = {
    padding: "8px 14px", border: "none", borderRadius: 8, cursor: "pointer",
    background: "var(--primary)", color: "var(--primary-text)", fontSize: 13, fontWeight: 700,
  }
  const btn2: React.CSSProperties = { ...btn, background: "var(--card-alt)", color: "var(--text)" }

  return (
    <div style={{ padding: 24, maxWidth: 980, margin: "0 auto", fontFamily: "var(--font-family)" }}>
      <h1 style={{ fontSize: 20, fontWeight: 800, color: "var(--text)", margin: "0 0 4px" }}>Groups</h1>
      <p style={{ fontSize: 13, color: "var(--text-muted)", margin: "0 0 20px" }}>
        A Group is a separate owner login that can view several connected companies together (read-only).
        The owner login must be a NEW email that belongs to no company. A company joins a group only when
        its own admin creates a code and the owner enters it.
      </p>

      <div style={card}>
        <h2 style={{ margin: "0 0 12px", fontSize: 15, color: "var(--text)" }}>Create a group</h2>
        <form onSubmit={create} style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <input style={input} placeholder="Group name" value={name} onChange={e => setName(e.target.value)} required />
          <input style={input} type="email" placeholder="Owner email (new)" value={email} onChange={e => setEmail(e.target.value)} required />
          <input style={input} type="text" placeholder="Password (min 8)" value={password} onChange={e => setPassword(e.target.value)} required minLength={8} />
          <button type="submit" disabled={busy} style={{ ...btn, opacity: busy ? 0.6 : 1 }}>Create</button>
        </form>
        {msg && (
          <div style={{ marginTop: 12, fontSize: 13, color: msg.ok ? "var(--success)" : "var(--danger)" }}>{msg.text}</div>
        )}
      </div>

      <div style={card}>
        <h2 style={{ margin: "0 0 12px", fontSize: 15, color: "var(--text)" }}>All groups</h2>
        {loading ? (
          <div style={{ fontSize: 13, color: "var(--text-muted)" }}>Loading...</div>
        ) : groups.length === 0 ? (
          <div style={{ fontSize: 13, color: "var(--text-muted)" }}>No groups yet.</div>
        ) : groups.map(g => {
          const locked = g.locked_until && new Date(g.locked_until).getTime() > Date.now()
          return (
            <div key={g.id} style={{ padding: "14px 0", borderTop: "1px solid var(--border)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                <div>
                  <div style={{ fontWeight: 700, color: "var(--text)", fontSize: 14 }}>
                    {g.name} {!g.is_active && <span style={{ color: "var(--danger)", fontWeight: 600 }}>(inactive)</span>}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Owner: {g.owner_email || "-"}</div>
                  <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>
                    Companies: {g.companies.length === 0 ? "none connected" : g.companies.map(c => c.name).join(", ")}
                  </div>
                  {locked && <div style={{ fontSize: 12, color: "var(--warning)", marginTop: 4 }}>Locked after wrong codes</div>}
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
                  <button style={btn2} disabled={busy} onClick={() => patch({ id: g.id, action: "set_active", is_active: !g.is_active })}>
                    {g.is_active ? "Deactivate" : "Activate"}
                  </button>
                  {locked && <button style={btn2} disabled={busy} onClick={() => patch({ id: g.id, action: "unlock" })}>Unlock</button>}
                  <button style={btn2} onClick={() => { setPwFor(pwFor === g.id ? null : g.id); setPwValue("") }}>Set password</button>
                </div>
              </div>
              {pwFor === g.id && (
                <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                  <input style={input} type="text" placeholder="New password (min 8)" value={pwValue} onChange={e => setPwValue(e.target.value)} />
                  <button style={btn} disabled={busy || pwValue.length < 8} onClick={() => patch({ id: g.id, action: "set_password", password: pwValue })}>Save password</button>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
