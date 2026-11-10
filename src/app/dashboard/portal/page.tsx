"use client"

// Portal Access: staff choose the company portal code and give customers a login to the customer portal.
// Admin only. The temporary password is shown once; only a scrambled copy is stored.

import { useCallback, useEffect, useMemo, useState } from "react"
import { useRole } from "@/contexts/RoleContext"
import { usePlan } from "@/contexts/PlanContext"
import { getWhatsAppLink } from "@/lib/whatsapp"
import PortalClaimsAdmin from "@/components/portal/PortalClaimsAdmin"

type Cust = { id: number; code: string; name: string; phone: string; hasAccount: boolean; disabled: boolean; mustChange: boolean; locked: boolean; lastLogin: string | null }
type Issued = { name: string; phone: string; tempPassword: string; portalCode: string; customerCode: string }

const fmtWhen = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "Never"

export default function PortalAccessPage() {
  const { role } = useRole()
  const { hasFeature, loading: planLoading } = usePlan()
  const [loading, setLoading] = useState(true)
  const [portalCode, setPortalCode] = useState("")
  const [codeInput, setCodeInput] = useState("")
  const [enabled, setEnabled] = useState(false)
  const [configured, setConfigured] = useState(true)
  const [custs, setCusts] = useState<Cust[]>([])
  const [q, setQ] = useState("")
  const [busy, setBusy] = useState<string>("")
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string } | null>(null)
  const [blocked, setBlocked] = useState("")
  const [issued, setIssued] = useState<Issued | null>(null)
  const [copied, setCopied] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch("/api/portal-staff", { cache: "no-store" })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { setBlocked(j?.error || "Could not load."); return }
      setBlocked("")
      setPortalCode(j.portalCode || ""); setCodeInput(j.portalCode || "")
      setEnabled(j.enabled === true); setConfigured(j.configured !== false)
      setCusts(j.customers || [])
    } catch { setBlocked("Could not load. Please try again.") }
    finally { setLoading(false) }
  }, [])

  useEffect(() => {
    if (planLoading || !hasFeature("portal") || role !== "admin") return
    load()
  }, [planLoading, hasFeature, role, load])

  const call = async (key: string, body: any) => {
    setBusy(key); setBanner(null)
    try {
      const res = await fetch("/api/portal-staff", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) { setBanner({ kind: "err", text: j?.error || "Something went wrong." }); return null }
      return j
    } catch { setBanner({ kind: "err", text: "Could not reach the server." }); return null }
    finally { setBusy("") }
  }

  const saveCode = async () => {
    const j = await call("code", { action: "set_code", code: codeInput })
    if (j) { setBanner({ kind: "ok", text: "Portal code saved." }); await load() }
  }
  const toggleEnabled = async () => {
    const j = await call("enabled", { action: "set_enabled", enabled: !enabled })
    if (j) await load()
  }
  const issue = async (c: Cust) => {
    if (c.hasAccount && !window.confirm(`Issue a NEW temporary password for ${c.name}? The old password stops working and any open session ends.`)) return
    const j = await call(`i-${c.id}`, { action: "issue", customerId: c.id })
    if (j) { setIssued({ name: c.name, phone: c.phone, tempPassword: j.tempPassword, portalCode: j.portalCode, customerCode: j.customerCode }); setCopied(false); await load() }
  }
  const simple = async (c: Cust, action: "disable" | "enable" | "remove") => {
    if (action === "remove" && !window.confirm(`Remove the portal login of ${c.name}?`)) return
    const j = await call(`${action}-${c.id}`, { action, customerId: c.id })
    if (j) await load()
  }

  const link = typeof window !== "undefined" && portalCode ? `${window.location.origin}/portal?c=${portalCode}` : ""
  const message = (i: Issued) => [
    `Hello ${i.name},`,
    ``,
    `You can now see your statement and unpaid invoices online.`,
    `🔗 ${link}`,
    `Company code: ${i.portalCode}`,
    `Customer code: ${i.customerCode}`,
    `Temporary password: ${i.tempPassword}`,
    ``,
    `You will be asked to choose your own password when you sign in.`,
  ].join("\n")

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    return s ? custs.filter(c => c.name.toLowerCase().includes(s) || c.code.toLowerCase().includes(s)) : custs
  }, [custs, q])

  if (planLoading) return <div style={{ padding: 24, color: "var(--text-muted)" }}>Loading…</div>
  if (!hasFeature("portal")) return <div style={{ padding: 24, color: "var(--text-muted)" }}>The Portal is not switched on for your company.</div>
  if (role !== "admin") return <div style={{ padding: 24, color: "var(--text-muted)" }}>Only an admin can manage portal access.</div>
  if (blocked) return <div style={{ padding: 24, color: "var(--text-muted)" }}>{blocked}</div>

  const status = (c: Cust) => !c.hasAccount ? ["No login", "#6B7280"] : c.disabled ? ["Disabled", "#EF4444"] : c.locked ? ["Locked (15 min)", "#F59E0B"] : c.mustChange ? ["Password not changed yet", "#F59E0B"] : ["Active", "#10B981"]

  const actions = (c: Cust) => (
    <div className="pa-actions">
      <button className="oa-btn oa-btn-primary" disabled={!!busy || !portalCode} onClick={() => issue(c)}>{busy === `i-${c.id}` ? "…" : c.hasAccount ? "New password" : "Give access"}</button>
      {c.hasAccount && (c.disabled
        ? <button className="oa-btn" disabled={!!busy} onClick={() => simple(c, "enable")}>Enable</button>
        : <button className="oa-btn oa-btn-outline" disabled={!!busy} onClick={() => simple(c, "disable")}>Disable</button>)}
      {c.hasAccount && <button className="oa-btn oa-btn-outline" disabled={!!busy} onClick={() => simple(c, "remove")}>Remove</button>}
    </div>
  )

  return (
    <div className="pa-page" style={{ padding: 16 }}>
      <style>{`
        .pa-page .pa-card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 16px; margin-bottom: 14px; box-shadow: var(--shadow-sm); }
        .pa-page h1 { font-size: 20px; margin: 0 0 4px; }
        .pa-page .pa-muted { color: var(--text-muted); font-size: 12px; }
        .pa-page .pa-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: flex-end; margin-top: 10px; }
        .pa-page .pa-in { padding: 9px 12px; border: 1px solid var(--border); border-radius: 8px; font-size: 14px; background: var(--card); color: inherit; min-height: 40px; box-sizing: border-box; }
        .pa-page table { width: 100%; border-collapse: collapse; min-width: 700px; }
        .pa-page th { text-align: left; font-size: 10px; font-weight: 700; text-transform: uppercase; color: var(--text-muted); padding: 10px 12px; border-bottom: 1px solid var(--border); }
        .pa-page td { padding: 10px 12px; font-size: 13px; border-bottom: 1px solid var(--border); vertical-align: middle; }
        .pa-page .pa-scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; }
        .pa-page .pa-actions { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
        .pa-page .pa-actions .oa-btn { padding: 6px 12px; font-size: 12px; }
        .pa-page .pa-cards { display: none; flex-direction: column; gap: 10px; }
        .pa-page .pa-c { border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px; background: var(--card); }
        .pa-page .pa-c .pa-actions { justify-content: stretch; margin-top: 10px; }
        .pa-page .pa-c .pa-actions .oa-btn { flex: 1 1 0; min-height: 40px; }
        .pa-page .pa-pill { font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px; white-space: nowrap; }
        .pa-modal { position: fixed; inset: 0; background: rgba(0,0,0,.45); display: flex; align-items: center; justify-content: center; padding: 16px; z-index: 1000; }
        .pa-modal > div { background: var(--card); color: inherit; border-radius: 14px; padding: 20px; width: 100%; max-width: 440px; max-height: 90vh; overflow: auto; }
        .pa-pw { font-family: ui-monospace, Menlo, monospace; font-size: 22px; font-weight: 800; letter-spacing: .05em; background: var(--bg, #f1f5f9); border-radius: 10px; padding: 12px; text-align: center; margin: 12px 0; word-break: break-all; }
        @media (max-width: 760px) { .pa-page .pa-scroll { display: none; } .pa-page .pa-cards { display: flex; } }
      `}</style>

      <h1>Portal Access</h1>
      <div className="pa-muted">Customers sign in with the company code, their customer code and a password you give them. They can view their account and tell you about payments they made. Nothing changes in your books until you approve a payment below.</div>

      {!configured && <div className="pa-card" style={{ borderColor: "#EF4444", color: "#B91C1C", marginTop: 12 }}>The portal secret is not set on the server yet, so nobody can sign in. See the setup steps (PORTAL_SECRET in Vercel).</div>}
      {banner && <div className="pa-card" style={{ marginTop: 12, borderColor: banner.kind === "ok" ? "#10B981" : "#EF4444", color: banner.kind === "ok" ? "#047857" : "#B91C1C" }}>{banner.text}</div>}

      <PortalClaimsAdmin />

      <div className="pa-card" style={{ marginTop: 12 }}>
        <b>Company portal code</b>
        <div className="pa-muted">3–24 letters, numbers or hyphens, for example <i>acme</i>. Customers type this on the sign-in page.</div>
        <div className="pa-row">
          <input className="pa-in" value={codeInput} onChange={e => setCodeInput(e.target.value.toLowerCase())} maxLength={24} autoCapitalize="none" placeholder="acme" />
          <button className="oa-btn oa-btn-primary" disabled={!!busy || !codeInput.trim() || codeInput === portalCode} onClick={saveCode}>{busy === "code" ? "Saving…" : "Save code"}</button>
          {portalCode && <button className="oa-btn oa-btn-outline" disabled={!!busy} onClick={toggleEnabled}>{enabled ? "Switch portal OFF" : "Switch portal ON"}</button>}
        </div>
        {portalCode && (
          <div className="pa-muted" style={{ marginTop: 10 }}>
            Portal is <b style={{ color: enabled ? "#10B981" : "#EF4444" }}>{enabled ? "ON" : "OFF"}</b> · Link to share: <b style={{ wordBreak: "break-all" }}>{link}</b>
          </div>
        )}
      </div>

      <div className="pa-card">
        <div className="pa-row" style={{ marginTop: 0, justifyContent: "space-between" }}>
          <b>Customers ({custs.length})</b>
          <input className="pa-in" placeholder="Search name or code" value={q} onChange={e => setQ(e.target.value)} style={{ maxWidth: 260, width: "100%" }} />
        </div>
        {loading ? <div className="pa-muted" style={{ padding: 16 }}>Loading…</div> : shown.length === 0 ? <div className="pa-muted" style={{ padding: 16 }}>No customers found.</div> : (
          <>
            <div className="pa-scroll" style={{ marginTop: 10 }}>
              <table>
                <thead><tr><th>Customer</th><th>Code</th><th>Status</th><th>Last sign-in</th><th /></tr></thead>
                <tbody>
                  {shown.map(c => { const [t, col] = status(c); return (
                    <tr key={c.id}><td><b>{c.name}</b></td><td>{c.code || "—"}</td>
                      <td><span className="pa-pill" style={{ background: col + "22", color: col }}>{t}</span></td>
                      <td>{c.hasAccount ? fmtWhen(c.lastLogin) : "—"}</td><td>{actions(c)}</td></tr>
                  ) })}
                </tbody>
              </table>
            </div>
            <div className="pa-cards" style={{ marginTop: 10 }}>
              {shown.map(c => { const [t, col] = status(c); return (
                <div className="pa-c" key={c.id}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><b>{c.name}</b><span className="pa-pill" style={{ background: col + "22", color: col }}>{t}</span></div>
                  <div className="pa-muted">{c.code || "No code"}{c.hasAccount && ` · last sign-in: ${fmtWhen(c.lastLogin)}`}</div>
                  {actions(c)}
                </div>
              ) })}
            </div>
          </>
        )}
      </div>

      {issued && (
        <div className="pa-modal" onClick={() => setIssued(null)}>
          <div onClick={e => e.stopPropagation()} role="dialog" aria-modal="true">
            <b style={{ fontSize: 16 }}>Temporary password for {issued.name}</b>
            <div className="pa-muted">Shown only once. Give it to the customer; they must choose their own password at first sign-in.</div>
            <div className="pa-pw">{issued.tempPassword}</div>
            <div className="pa-muted">Company code: <b>{issued.portalCode}</b> · Customer code: <b>{issued.customerCode}</b></div>
            <div className="pa-row">
              <button className="oa-btn oa-btn-primary" onClick={async () => { try { await navigator.clipboard.writeText(message(issued)); setCopied(true) } catch { setBanner({ kind: "err", text: "Could not copy. Please select and copy the password by hand." }) } }}>{copied ? "Copied ✓" : "Copy message"}</button>
              {getWhatsAppLink(issued.phone, message(issued)) && <a className="oa-btn oa-btn-outline" style={{ textDecoration: "none" }} target="_blank" rel="noreferrer" href={getWhatsAppLink(issued.phone, message(issued))}>WhatsApp</a>}
              <button className="oa-btn oa-btn-outline" onClick={() => setIssued(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
