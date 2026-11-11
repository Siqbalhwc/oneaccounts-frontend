"use client"

import { Fragment, useEffect, useMemo, useState, useCallback } from "react"
import { ShieldCheck, Lock, Plus, Save, RotateCcw, Trash2, Info, Users, Eye } from "lucide-react"
import { useRole } from "@/contexts/RoleContext"
import { PORTAL_CSS } from "@/lib/portalStyles"
import {
  MODULES, ACTIONS, SPECIAL_APPROVE_PO, SPECIAL_SEE_COSTS,
  buildRights, defaultRightsFor, blankRights, cloneRights, rightsToStored,
  isBuiltinRole, can, type RightsSet, type Action,
} from "@/lib/rights"

interface RoleRow { role_name: string; permissions: any }
interface Payload { feature_enabled: boolean; roles: RoleRow[]; user_counts: Record<string, number> }

const ACTION_LABEL: Record<Action, string> = { view: "View", create: "Create", edit: "Edit", delete: "Delete" }
const LETTER: Record<Action, string> = { view: "V", create: "C", edit: "E", delete: "D" }
const GROUPS = Array.from(new Set(MODULES.map(m => m.group)))
const NAME_RX = /^[A-Za-z0-9][A-Za-z0-9 _&().-]{0,39}$/

const CSS = `
.ra-wrap{display:grid;grid-template-columns:280px 1fr;gap:20px;align-items:start}
.ra-roles{display:flex;flex-direction:column;gap:8px}
.ra-role{display:flex;flex-direction:column;gap:2px;text-align:left;padding:12px 14px;border-radius:10px;border:1px solid var(--border);background:var(--card);color:var(--text);cursor:pointer;font-family:inherit;border-left:4px solid transparent}
.ra-role:hover{background:var(--card-hover,var(--bg-soft))}
.ra-role.sel{border-color:var(--primary);border-left-color:var(--primary);background:color-mix(in srgb,var(--primary) 7%,var(--card))}
.ra-role .n{font-weight:700;font-size:14px;display:flex;align-items:center;gap:6px}
.ra-role .s{font-size:12px;color:var(--text-muted)}
.ra-tag{font-size:10.5px;font-weight:700;letter-spacing:.04em;padding:2px 7px;border-radius:999px;border:1px solid var(--border-strong,var(--border));color:var(--text-muted)}
.ra-tag.mod{border-color:var(--primary);color:var(--text);background:color-mix(in srgb,var(--primary) 10%,var(--card))}
.ra-grid{width:100%;border-collapse:separate;border-spacing:0;font-size:13px;color:var(--text)}
.ra-grid th{position:sticky;top:0;background:var(--card);z-index:2;padding:10px 12px;font-size:12px;color:var(--text-muted);border-bottom:1px solid var(--border-strong,var(--border));text-align:center;white-space:nowrap}
.ra-grid th:first-child,.ra-grid td:first-child{text-align:left}
.ra-grid td{padding:8px 12px;border-bottom:1px solid var(--border);text-align:center}
.ra-grid tr.grp td{background:var(--bg-soft);font-weight:800;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--text-muted);text-align:left}
.ra-grid tr.grp .lnk{margin-left:10px;font-weight:600;letter-spacing:0;text-transform:none;color:var(--primary);cursor:pointer;background:none;border:none;font-size:11.5px;font-family:inherit;padding:0 4px}
[data-theme="dark"] .ra-grid tr.grp .lnk{color:var(--text)}
.ra-grid tr.row:hover td{background:var(--card-hover,var(--bg-soft))}
.ra-grid input[type=checkbox]{width:17px;height:17px;accent-color:var(--primary);cursor:pointer}
.ra-grid input[type=checkbox]:disabled{cursor:not-allowed;opacity:.55}
.ra-new{font-size:9.5px;font-weight:800;margin-left:6px;padding:1px 6px;border-radius:999px;background:color-mix(in srgb,var(--success) 16%,var(--card));border:1px solid var(--success);color:var(--text)}
.ra-special{display:flex;gap:32px;flex-wrap:wrap;padding:14px 18px;border-bottom:1px solid var(--border);background:var(--bg-soft)}
.ra-switch{display:flex;gap:12px;align-items:flex-start;max-width:420px;cursor:pointer}
.ra-switch input{width:18px;height:18px;margin-top:2px;accent-color:var(--primary)}
.ra-chips{display:inline-flex;gap:3px}
.ra-c{width:18px;height:18px;border-radius:4px;display:inline-grid;place-items:center;font-size:10.5px;font-weight:800;background:color-mix(in srgb,var(--primary) 16%,var(--card));color:var(--text);border:1px solid color-mix(in srgb,var(--primary) 45%,var(--card))}
.ra-c.off{background:transparent;color:var(--text-muted);border:1px dashed var(--border-strong,var(--border));opacity:.55}
.ra-ov{width:100%;border-collapse:separate;border-spacing:0;font-size:13px;color:var(--text)}
.ra-ov th{position:sticky;top:0;background:var(--card);z-index:2;padding:10px 12px;font-size:12px;color:var(--text-muted);border-bottom:1px solid var(--border-strong,var(--border));white-space:nowrap;text-align:center}
.ra-ov th:first-child,.ra-ov td:first-child{text-align:left}
.ra-ov td{padding:8px 12px;border-bottom:1px solid var(--border);text-align:center;white-space:nowrap}
.ra-ov tr.grp td{background:var(--bg-soft);font-weight:800;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--text-muted);text-align:left}
.ra-bar{display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between;padding:14px 16px;border-bottom:1px solid var(--border);background:var(--card)}
.ra-modal{position:fixed;inset:0;background:rgba(0,0,0,.45);display:grid;place-items:center;z-index:50;padding:16px}
.ra-modal>div{background:var(--card);color:var(--text);border:1px solid var(--border);border-radius:14px;padding:22px;width:100%;max-width:440px;box-shadow:var(--shadow-lg,0 10px 40px rgba(0,0,0,.3))}
@media (max-width:900px){.ra-wrap{grid-template-columns:1fr}.ra-roles{flex-direction:row;overflow-x:auto;padding-bottom:4px}.ra-role{min-width:170px}}
`

export default function RolesAccessPage() {
  const { role, loading: roleLoading } = useRole()
  const [data, setData] = useState<Payload | null>(null)
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<"roles" | "overview">("roles")
  const [sel, setSel] = useState<string>("accountant")
  const [draft, setDraft] = useState<RightsSet | null>(null)
  const [newName, setNewName] = useState("")
  const [startFrom, setStartFrom] = useState<"blank" | "accountant" | "viewer">("blank")
  const [showNew, setShowNew] = useState(false)
  const [confirm, setConfirm] = useState<null | "delete" | "reset">(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/roles", { cache: "no-store" })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) { setMsg({ ok: false, text: j.error || "Could not load roles" }); setLoading(false); return }
    setData(j); setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])

  const rowFor = useCallback((key: string) => data?.roles.find(r => r.role_name === key), [data])
  const savedFor = useCallback((key: string): RightsSet =>
    key === "admin" ? defaultRightsFor("admin") : buildRights(key, null, rowFor(key)?.permissions), [rowFor])

  const customNames = useMemo(() => (data?.roles || []).map(r => r.role_name).filter(n => !isBuiltinRole(n)), [data])
  const roleList = useMemo(() => [
    { key: "admin", name: "Admin", kind: "Built-in", custom: false },
    { key: "accountant", name: "Accountant", kind: "Built-in", custom: !!rowFor("accountant") },
    { key: "viewer", name: "Viewer", kind: "Built-in", custom: !!rowFor("viewer") },
    ...customNames.map(n => ({ key: n, name: n, kind: "Custom", custom: false })),
  ], [customNames, rowFor])

  // load the draft whenever the selected role (or the saved data) changes
  useEffect(() => {
    if (!data || sel === "__new__") return
    if (!roleList.some(r => r.key === sel)) { setSel("accountant"); return }
    setDraft(cloneRights(savedFor(sel)))
  }, [data, sel]) // eslint-disable-line react-hooks/exhaustive-deps

  const isNew = sel === "__new__"
  const readOnly = sel === "admin" || !data?.feature_enabled
  const savedJson = useMemo(() => JSON.stringify(rightsToStored(isNew ? blankRights() : savedFor(sel))), [isNew, sel, savedFor])
  const dirty = !!draft && JSON.stringify(rightsToStored(draft)) !== savedJson

  // ---------- editing rules: Create/Edit/Delete need View ----------
  const setCell = (module: string, action: Action, value: boolean) => {
    if (!draft || readOnly) return
    const d = cloneRights(draft); const m = d.modules[module]
    m[action] = value
    if (action === "view" && !value) { m.create = m.edit = m.delete = false }
    if (action !== "view" && value) m.view = true
    setDraft(d)
  }
  const setRow = (module: string, value: boolean) => {
    if (!draft || readOnly) return
    const d = cloneRights(draft); ACTIONS.forEach(a => (d.modules[module][a] = value)); setDraft(d)
  }
  const setColumn = (action: Action, value: boolean) => {
    if (!draft || readOnly) return
    const d = cloneRights(draft)
    MODULES.forEach(m => {
      const r = d.modules[m.name]
      r[action] = value
      if (action === "view" && !value) { r.create = r.edit = r.delete = false }
      if (action !== "view" && value) r.view = true
    })
    setDraft(d)
  }
  const setGroup = (group: string, value: boolean) => {
    if (!draft || readOnly) return
    const d = cloneRights(draft)
    MODULES.filter(m => m.group === group).forEach(m => ACTIONS.forEach(a => (d.modules[m.name][a] = value)))
    setDraft(d)
  }
  const colState = (action: Action) => {
    if (!draft) return { checked: false, mixed: false }
    const all = MODULES.every(m => draft.modules[m.name][action]); const any = MODULES.some(m => draft.modules[m.name][action])
    return { checked: all, mixed: any && !all }
  }

  // ---------- actions ----------
  const startNew = () => {
    const n = newName.trim()
    if (!NAME_RX.test(n)) { setMsg({ ok: false, text: "Role name: 1 to 40 characters - letters, numbers, spaces and _ & ( ) . - only" }); return }
    if (n.toLowerCase() === "admin" || isBuiltinRole(n.toLowerCase()) || customNames.some(c => c.toLowerCase() === n.toLowerCase())) {
      setMsg({ ok: false, text: "A role with this name already exists." }); return
    }
    setDraft(startFrom === "blank" ? blankRights() : cloneRights(defaultRightsFor(startFrom)))
    setSel("__new__"); setShowNew(false); setMsg(null)
  }
  const save = async () => {
    if (!draft) return
    setBusy(true); setMsg(null)
    const name = isNew ? newName.trim() : sel
    const res = await fetch("/api/admin/roles", {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role_name: name, permissions: rightsToStored(draft), create: isNew }),
    })
    const j = await res.json().catch(() => ({}))
    if (res.ok) { await load(); setSel(j.role_name || name); setNewName(""); setMsg({ ok: true, text: "Saved. Users with this role get the new rights." }) }
    else setMsg({ ok: false, text: j.error || "Could not save" })
    setBusy(false)
  }
  const removeRole = async () => {
    setBusy(true); setMsg(null)
    const res = await fetch("/api/admin/roles", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role_name: sel }) })
    const j = await res.json().catch(() => ({}))
    setConfirm(null)
    if (res.ok) { const wasCustom = !isBuiltinRole(sel); await load(); if (wasCustom) setSel("accountant"); setMsg({ ok: true, text: wasCustom ? "Role deleted." : "Reset to the default rights." }) }
    else setMsg({ ok: false, text: j.error || "Could not complete" })
    setBusy(false)
  }

  if (roleLoading || loading) {
    return <div style={{ padding: 24 }}><style>{PORTAL_CSS}</style><div className="gp-skel" style={{ height: 120, marginBottom: 14 }} /><div className="gp-skel" style={{ height: 380 }} /></div>
  }
  if (role !== "admin") return <div style={{ padding: 24, color: "var(--text)" }}>Only an admin can manage roles and access.</div>
  if (!data) return <div style={{ padding: 24 }}><style>{PORTAL_CSS}</style><div className="gp-msg gp-msg-err">{msg?.text || "Could not load."}</div></div>

  const selRole = roleList.find(r => r.key === sel)
  const title = isNew ? (newName.trim() || "New role") : selRole?.name || sel
  const userCount = (k: string) => data.user_counts[k] || 0

  return (
    <div style={{ padding: 24, maxWidth: 1240, margin: "0 auto", fontFamily: "var(--font-family)" }}>
      <style>{PORTAL_CSS}{CSS}</style>

      <div className="gp-pagehead">
        <div>
          <h1>Roles &amp; Access</h1>
          <p>Decide what each role can open and do. Four ticks per module: View, Create, Edit and Delete.</p>
        </div>
        <div className="gp-actions">
          <button className={`gp-chip ${tab === "roles" ? "active" : ""}`} onClick={() => setTab("roles")}><ShieldCheck size={13} style={{ verticalAlign: -2 }} /> Roles</button>
          <button className={`gp-chip ${tab === "overview" ? "active" : ""}`} onClick={() => setTab("overview")}><Eye size={13} style={{ verticalAlign: -2 }} /> Overview</button>
        </div>
      </div>

      {!data.feature_enabled && (
        <div className="gp-msg gp-msg-warn" style={{ marginBottom: 16, display: "flex", gap: 8 }}>
          <Info size={16} style={{ flex: "none", marginTop: 1 }} />
          <span>Roles &amp; Access is not switched on for this company, so you can look but not save. Contact support to switch it on. Until then everyone keeps working exactly as before.</span>
        </div>
      )}
      <div className="gp-msg" style={{ marginBottom: 16, display: "flex", gap: 8 }}>
        <Info size={16} style={{ flex: "none", marginTop: 1 }} />
        <span>These settings are <b>saved now</b> but are not applied to menus and pages yet. Enforcement is switched on in the next stage, so nothing changes for your users today.</span>
      </div>
      {msg && <div className={`gp-msg ${msg.ok ? "gp-msg-ok" : "gp-msg-err"}`} style={{ marginBottom: 16 }}>{msg.text}</div>}

      {tab === "overview" ? (
        <div className="gp-card" style={{ padding: 0, overflow: "hidden" }}>
          <div className="ra-bar"><b style={{ fontSize: 14 }}>All roles side by side</b>
            <span className="gp-muted" style={{ fontSize: 12 }}>V = View &nbsp; C = Create &nbsp; E = Edit &nbsp; D = Delete &nbsp; (dashed = not allowed)</span></div>
          <div className="gp-scroll-y" style={{ border: "none", borderRadius: 0 }}>
            <table className="ra-ov">
              <thead><tr><th>Module</th>{roleList.map(r => <th key={r.key}>{r.name}</th>)}</tr></thead>
              <tbody>
                {GROUPS.map(g => (
                  <Fragment key={g}>
                    <tr className="grp"><td colSpan={roleList.length + 1}>{g}</td></tr>
                    {MODULES.filter(m => m.group === g).map(m => (
                      <tr key={m.name}>
                        <td>{m.name}</td>
                        {roleList.map(r => {
                          const rs = savedFor(r.key)
                          return <td key={r.key}><span className="ra-chips">{ACTIONS.map(a => <span key={a} className={`ra-c ${can(rs, m.name, a) ? "" : "off"}`}>{LETTER[a]}</span>)}</span></td>
                        })}
                      </tr>
                    ))}
                  </Fragment>
                ))}
                <tr className="grp"><td colSpan={roleList.length + 1}>Special rights</td></tr>
                <tr><td>Approve purchase orders</td>{roleList.map(r => <td key={r.key}>{savedFor(r.key).approvePO ? "Yes" : <span className="gp-muted">No</span>}</td>)}</tr>
                <tr><td>See cost &amp; profit</td>{roleList.map(r => <td key={r.key}>{savedFor(r.key).seeCosts ? "Yes" : <span className="gp-muted">No</span>}</td>)}</tr>
                <tr><td>Users with this role</td>{roleList.map(r => <td key={r.key}><b>{userCount(r.key)}</b></td>)}</tr>
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="ra-wrap">
          {/* role list */}
          <div>
            <div className="ra-roles">
              {roleList.map(r => (
                <button key={r.key} className={`ra-role ${sel === r.key ? "sel" : ""}`} onClick={() => { setSel(r.key); setMsg(null) }}>
                  <span className="n">{r.key === "admin" && <Lock size={13} />}{r.name}
                    {r.custom && <span className="ra-tag mod">CUSTOMISED</span>}</span>
                  <span className="s">{r.kind} &middot; <Users size={11} style={{ verticalAlign: -1 }} /> {userCount(r.key)} user{userCount(r.key) === 1 ? "" : "s"}</span>
                </button>
              ))}
              {isNew && <button className="ra-role sel"><span className="n">{newName.trim() || "New role"} <span className="ra-tag mod">UNSAVED</span></span><span className="s">Custom &middot; not saved yet</span></button>}
            </div>
            <button className="gp-btn gp-btn-secondary" style={{ width: "100%", marginTop: 10 }} disabled={!data.feature_enabled} onClick={() => { setShowNew(true); setMsg(null) }}>
              <Plus size={15} /> New role
            </button>
          </div>

          {/* editor */}
          <div className="gp-card" style={{ padding: 0, overflow: "hidden", marginBottom: 0 }}>
            <div className="ra-bar">
              <div>
                <div style={{ fontWeight: 800, fontSize: 16, display: "flex", alignItems: "center", gap: 8 }}>
                  {sel === "admin" && <Lock size={15} />}{title}
                  {dirty && <span className="ra-tag mod">UNSAVED CHANGES</span>}
                </div>
                <div className="gp-muted" style={{ fontSize: 12, marginTop: 2 }}>
                  {sel === "admin" ? "Admin always has full access. It cannot be changed, so nobody can lock themselves out."
                    : isNew ? "Tick what this role may do, then save."
                    : isBuiltinRole(sel) ? "Built-in role. You can customise it for your company and reset it any time."
                    : "Custom role. Users with a module not ticked here cannot open it."}
                </div>
              </div>
              <div className="gp-actions">
                {!isNew && sel !== "admin" && selRole?.custom && <button className="gp-btn gp-btn-secondary gp-btn-sm" disabled={busy || !data.feature_enabled} onClick={() => setConfirm("reset")}><RotateCcw size={14} /> Reset to default</button>}
                {!isNew && !isBuiltinRole(sel) && <button className="gp-btn gp-btn-danger gp-btn-sm" disabled={busy || !data.feature_enabled} onClick={() => setConfirm("delete")}><Trash2 size={14} /> Delete role</button>}
                {isNew && <button className="gp-btn gp-btn-secondary gp-btn-sm" onClick={() => { setSel("accountant"); setNewName("") }}>Cancel</button>}
                <button className="gp-btn gp-btn-primary gp-btn-sm" disabled={busy || readOnly || (!dirty && !isNew)} onClick={save}><Save size={14} /> {busy ? "Saving..." : "Save"}</button>
              </div>
            </div>

            {draft && (
              <div className="ra-special">
                <label className="ra-switch">
                  <input type="checkbox" disabled={readOnly} checked={draft.seeCosts} onChange={e => { const d = cloneRights(draft); d.seeCosts = e.target.checked; setDraft(d) }} />
                  <span><b>See cost &amp; profit</b><div className="gp-muted" style={{ fontSize: 12 }}>Cost prices, cost of goods, margins, profit figures and profit reports. Turn off for clerk-type roles.</div></span>
                </label>
                <label className="ra-switch">
                  <input type="checkbox" disabled={readOnly} checked={draft.approvePO} onChange={e => { const d = cloneRights(draft); d.approvePO = e.target.checked; setDraft(d) }} />
                  <span><b>Approve purchase orders</b><div className="gp-muted" style={{ fontSize: 12 }}>May approve purchase orders raised by others.</div></span>
                </label>
              </div>
            )}
            {draft && (
              <div className="gp-scroll-y" style={{ border: "none", borderRadius: 0, maxHeight: "max(420px, calc(100vh - 360px))" }}>
                <table className="ra-grid">
                  <thead>
                    <tr>
                      <th>Module</th>
                      {ACTIONS.map(a => {
                        const st = colState(a)
                        return (
                          <th key={a}>
                            <label style={{ display: "inline-flex", gap: 6, alignItems: "center", cursor: readOnly ? "default" : "pointer" }}>
                              <input type="checkbox" disabled={readOnly} checked={st.checked} ref={el => { if (el) el.indeterminate = st.mixed }} onChange={e => setColumn(a, e.target.checked)} aria-label={`All ${ACTION_LABEL[a]}`} />
                              {ACTION_LABEL[a]}
                            </label>
                          </th>
                        )
                      })}
                      <th>All</th>
                    </tr>
                  </thead>
                  <tbody>
                    {GROUPS.map(g => (
                      <Fragment key={g}>
                        <tr className="grp"><td colSpan={6}>{g}
                          {!readOnly && <><button className="lnk" onClick={() => setGroup(g, true)}>all</button><button className="lnk" onClick={() => setGroup(g, false)}>none</button></>}</td></tr>
                        {MODULES.filter(m => m.group === g).map(m => {
                          const r = draft.modules[m.name]
                          const all = ACTIONS.every(a => r[a])
                          return (
                            <tr className="row" key={m.name}>
                              <td>{m.name}</td>
                              {ACTIONS.map(a => (
                                <td key={a}><input type="checkbox" disabled={readOnly} checked={r[a]} onChange={e => setCell(m.name, a, e.target.checked)} aria-label={`${m.name} ${ACTION_LABEL[a]}`} /></td>
                              ))}
                              <td><input type="checkbox" disabled={readOnly} checked={all} onChange={e => setRow(m.name, e.target.checked)} aria-label={`${m.name} all`} /></td>
                            </tr>
                          )
                        })}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

          </div>
        </div>
      )}

      {/* new role dialog */}
      {showNew && (
        <div className="ra-modal" onClick={() => setShowNew(false)}>
          <div onClick={e => e.stopPropagation()}>
            <h2 className="gp-h2" style={{ fontSize: 17 }}>New role</h2>
            <label className="gp-muted" style={{ fontSize: 12, fontWeight: 700 }}>Role name</label>
            <input className="gp-input" style={{ width: "100%", margin: "4px 0 14px" }} autoFocus value={newName} onChange={e => setNewName(e.target.value)} placeholder="for example Clerk, Cashier, Store keeper" maxLength={40} />
            <label className="gp-muted" style={{ fontSize: 12, fontWeight: 700 }}>Start from</label>
            <select className="gp-input" style={{ width: "100%", margin: "4px 0 18px" }} value={startFrom} onChange={e => setStartFrom(e.target.value as any)}>
              <option value="blank">Nothing ticked</option>
              <option value="accountant">Copy of Accountant</option>
              <option value="viewer">Copy of Viewer</option>
            </select>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button className="gp-btn gp-btn-secondary" onClick={() => setShowNew(false)}>Cancel</button>
              <button className="gp-btn gp-btn-primary" onClick={startNew}>Continue</button>
            </div>
          </div>
        </div>
      )}

      {/* confirm dialog */}
      {confirm && (
        <div className="ra-modal" onClick={() => setConfirm(null)}>
          <div onClick={e => e.stopPropagation()}>
            <h2 className="gp-h2" style={{ fontSize: 17 }}>{confirm === "delete" ? `Delete role "${title}"?` : `Reset "${title}" to its default rights?`}</h2>
            <p className="gp-muted" style={{ fontSize: 13, margin: "0 0 18px" }}>
              {confirm === "delete" ? "This cannot be undone. A role that still has users cannot be deleted." : "Your company's changes to this role are removed and the built-in rights apply again."}
            </p>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button className="gp-btn gp-btn-secondary" onClick={() => setConfirm(null)}>Cancel</button>
              <button className={`gp-btn ${confirm === "delete" ? "gp-btn-danger" : "gp-btn-primary"}`} disabled={busy} onClick={removeRole}>{confirm === "delete" ? "Delete" : "Reset"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
