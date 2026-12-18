"use client"

import { useState, useEffect, useMemo } from "react"
import { createBrowserClient } from "@supabase/ssr"
import { Plus, Search, Edit, Check, X, Power } from "lucide-react"
import RoleGuard from "@/components/RoleGuard"
import { useRole } from "@/contexts/RoleContext"
import { usePlan } from "@/contexts/PlanContext"

type Officer = { id: number; name: string; phone: string | null; is_active: boolean }

export default function SalesOfficersPage() {
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  const { role } = useRole()
  const { hasFeature, loading: planLoading } = usePlan()
  const canEdit = role === "admin" || role === "accountant"

  const [companyId, setCompanyId] = useState("")
  const [officers, setOfficers] = useState<Officer[]>([])
  const [counts, setCounts] = useState<Record<number, number>>({})
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState("")
  const [showInactive, setShowInactive] = useState(false)
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null)

  const [newName, setNewName] = useState("")
  const [newPhone, setNewPhone] = useState("")
  const [saving, setSaving] = useState(false)

  const [editId, setEditId] = useState<number | null>(null)
  const [editName, setEditName] = useState("")
  const [editPhone, setEditPhone] = useState("")

  const load = async (cid: string) => {
    setLoading(true)
    const [o, c] = await Promise.all([
      supabase.from("sales_officers").select("id, name, phone, is_active").eq("company_id", cid).is("deleted_at", null).order("name"),
      supabase.from("customers").select("default_sales_officer_id").eq("company_id", cid).is("deleted_at", null).not("default_sales_officer_id", "is", null),
    ])
    setOfficers((o.data as Officer[]) || [])
    const m: Record<number, number> = {}
    ;((c.data as any[]) || []).forEach(r => { m[r.default_sales_officer_id] = (m[r.default_sales_officer_id] || 0) + 1 })
    setCounts(m)
    setLoading(false)
  }

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) { setCompanyId(cid); load(cid) }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const flash = (kind: "ok" | "err", text: string) => {
    setMsg({ kind, text })
    setTimeout(() => setMsg(null), 4000)
  }

  const nameTaken = (name: string, exceptId?: number) =>
    officers.some(o => o.id !== exceptId && o.name.trim().toLowerCase() === name.trim().toLowerCase())

  const addOfficer = async () => {
    const name = newName.trim()
    if (!name) { flash("err", "Please enter the sales officer's name."); return }
    if (nameTaken(name)) { flash("err", "A sales officer with this name already exists."); return }
    setSaving(true)
    const { error } = await supabase.from("sales_officers").insert({ company_id: companyId, name, phone: newPhone.trim() || null })
    setSaving(false)
    if (error) { flash("err", error.message); return }
    setNewName(""); setNewPhone("")
    flash("ok", "Sales officer added.")
    load(companyId)
  }

  const startEdit = (o: Officer) => { setEditId(o.id); setEditName(o.name); setEditPhone(o.phone || "") }

  const saveEdit = async () => {
    if (editId === null) return
    const name = editName.trim()
    if (!name) { flash("err", "Name cannot be empty."); return }
    if (nameTaken(name, editId)) { flash("err", "A sales officer with this name already exists."); return }
    setSaving(true)
    const { error } = await supabase.from("sales_officers").update({ name, phone: editPhone.trim() || null }).eq("id", editId).eq("company_id", companyId)
    setSaving(false)
    if (error) { flash("err", error.message); return }
    setEditId(null)
    flash("ok", "Sales officer updated.")
    load(companyId)
  }

  const toggleActive = async (o: Officer) => {
    const { error } = await supabase.from("sales_officers").update({ is_active: !o.is_active }).eq("id", o.id).eq("company_id", companyId)
    if (error) { flash("err", error.message); return }
    flash("ok", o.is_active ? "Sales officer deactivated. Existing records keep this name." : "Sales officer reactivated.")
    load(companyId)
  }

  const visible = useMemo(() => {
    const s = search.trim().toLowerCase()
    return officers.filter(o => (showInactive || o.is_active) && (!s || o.name.toLowerCase().includes(s) || (o.phone || "").toLowerCase().includes(s)))
  }, [officers, search, showInactive])

  const cardStyle: React.CSSProperties = { background: "var(--bg-card, var(--bg))", border: "1px solid var(--border)", borderRadius: 12, padding: 16 }

  return (
    <RoleGuard allowedRoles={["admin", "accountant"]}>
      <div style={{ maxWidth: 900, margin: "0 auto", padding: "8px 4px 40px" }}>
        <div style={{ marginBottom: 16 }}>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>Sales Officers</h1>
          <p style={{ color: "var(--text-muted)", fontSize: 13, margin: "2px 0 0" }}>
            Keep one list of sales officers. Pick a default officer on each customer; it is copied onto invoices, cash sales and receipts when they are saved.
          </p>
        </div>

        {!planLoading && !hasFeature("sales_officers") && (
          <div style={{ ...cardStyle, color: "var(--text)", marginBottom: 16 }}>
            The Sales Officers feature is not switched on for this company. Please ask your administrator to enable it.
          </div>
        )}

        {msg && (
          <div role="status" style={{ ...cardStyle, marginBottom: 12, borderColor: msg.kind === "ok" ? "var(--success, #10B981)" : "var(--danger, #EF4444)", color: "var(--text)" }}>
            {msg.text}
          </div>
        )}

        {canEdit && (
          <div style={{ ...cardStyle, marginBottom: 16 }}>
            <div style={{ fontWeight: 700, color: "var(--text)", marginBottom: 10 }}>Add a sales officer</div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
              <div style={{ flex: "2 1 220px" }}>
                <label className="label">Name</label>
                <input className="input" value={newName} onChange={e => setNewName(e.target.value)} placeholder="e.g. Ali Raza"
                  onKeyDown={e => { if (e.key === "Enter") addOfficer() }} />
              </div>
              <div style={{ flex: "1 1 160px" }}>
                <label className="label">Phone (optional)</label>
                <input className="input" value={newPhone} onChange={e => setNewPhone(e.target.value)} placeholder="+92..." />
              </div>
              <button type="button" className="oa-btn oa-btn-primary" onClick={addOfficer} disabled={saving}>
                <Plus size={16} /> Add
              </button>
            </div>
          </div>
        )}

        <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
          <div style={{ position: "relative", flex: "1 1 240px", maxWidth: 320 }}>
            <Search size={16} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
            <input className="input" style={{ paddingLeft: 36 }} placeholder="Search officers..." value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--text-muted)", cursor: "pointer" }}>
            <input type="checkbox" checked={showInactive} onChange={e => setShowInactive(e.target.checked)} />
            Show inactive
          </label>
        </div>

        <div style={{ ...cardStyle, padding: 0, overflow: "hidden" }}>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, minWidth: 520 }}>
              <thead>
                <tr style={{ background: "var(--bg-soft)", color: "var(--text-muted)", textAlign: "left" }}>
                  <th style={{ padding: "10px 16px", fontWeight: 600 }}>Name</th>
                  <th style={{ padding: "10px 16px", fontWeight: 600 }}>Phone</th>
                  <th style={{ padding: "10px 16px", fontWeight: 600, textAlign: "right" }}>Customers</th>
                  <th style={{ padding: "10px 16px", fontWeight: 600 }}>Status</th>
                  {canEdit && <th style={{ padding: "10px 16px", fontWeight: 600, textAlign: "right" }}>Actions</th>}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={5} style={{ padding: 20, color: "var(--text-muted)" }}>Loading...</td></tr>
                ) : visible.length === 0 ? (
                  <tr><td colSpan={5} style={{ padding: 20, color: "var(--text-muted)" }}>
                    {officers.length === 0 ? "No sales officers yet. Add the first one above." : "No sales officers match your filters."}
                  </td></tr>
                ) : visible.map(o => (
                  <tr key={o.id} style={{ borderTop: "1px solid var(--border)", opacity: o.is_active ? 1 : 0.6 }}>
                    {editId === o.id ? (
                      <>
                        <td style={{ padding: "8px 16px" }}><input className="input" value={editName} onChange={e => setEditName(e.target.value)} autoFocus /></td>
                        <td style={{ padding: "8px 16px" }}><input className="input" value={editPhone} onChange={e => setEditPhone(e.target.value)} /></td>
                        <td style={{ padding: "8px 16px", textAlign: "right", color: "var(--text)" }}>{counts[o.id] || 0}</td>
                        <td style={{ padding: "8px 16px", color: "var(--text-muted)" }}>{o.is_active ? "Active" : "Inactive"}</td>
                        <td style={{ padding: "8px 16px", textAlign: "right", whiteSpace: "nowrap" }}>
                          <button type="button" className="oa-btn oa-btn-primary" onClick={saveEdit} disabled={saving} title="Save"><Check size={14} /></button>{" "}
                          <button type="button" className="oa-btn oa-btn-outline" onClick={() => setEditId(null)} title="Cancel"><X size={14} /></button>
                        </td>
                      </>
                    ) : (
                      <>
                        <td style={{ padding: "12px 16px", color: "var(--text)", fontWeight: 600 }}>{o.name}</td>
                        <td style={{ padding: "12px 16px", color: "var(--text-muted)" }}>{o.phone || "-"}</td>
                        <td style={{ padding: "12px 16px", textAlign: "right", color: "var(--text)", fontVariantNumeric: "tabular-nums" }}>{counts[o.id] || 0}</td>
                        <td style={{ padding: "12px 16px", color: "var(--text-muted)" }}>{o.is_active ? "Active" : "Inactive"}</td>
                        {canEdit && (
                          <td style={{ padding: "8px 16px", textAlign: "right", whiteSpace: "nowrap" }}>
                            <button type="button" className="oa-btn oa-btn-outline" onClick={() => startEdit(o)} title="Edit"><Edit size={14} /></button>{" "}
                            <button type="button" className="oa-btn oa-btn-outline" onClick={() => toggleActive(o)} title={o.is_active ? "Deactivate" : "Reactivate"}><Power size={14} /></button>
                          </td>
                        )}
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <p style={{ color: "var(--text-muted)", fontSize: 12, marginTop: 10 }}>
          Deactivating an officer hides the name from new selections. Customers, invoices and receipts that already use it are not changed.
        </p>
      </div>
    </RoleGuard>
  )
}
