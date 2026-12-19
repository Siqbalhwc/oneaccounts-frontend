"use client"
// Shows the Sales Officer of a saved document on its detail page.
// Admin only: a "Change" control (calls set_document_officer). Everyone else just reads it.
import { useEffect, useMemo, useState } from "react"
import { createBrowserClient } from "@supabase/ssr"
import { usePlan } from "@/contexts/PlanContext"
import { useRole } from "@/contexts/RoleContext"
import { useCompany } from "@/contexts/CompanyContext"
import type { OfficerKind } from "@/lib/useDocOfficer"

const TABLE: Record<OfficerKind, string> = {
  invoice: "invoices", cash_sale: "cash_sales", receipt: "receipts", sales_order: "sales_orders",
}

type Props = { kind: OfficerKind; docId: number | string | null | undefined; variant?: "std" | "so" }

export default function DocOfficerInfo({ kind, docId, variant = "std" }: Props) {
  const supabase = useMemo(() => createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!), [])
  const { hasFeature } = usePlan()
  const { role } = useRole()
  const { companyId } = useCompany()
  const on = hasFeature("sales_officers")

  const [officers, setOfficers] = useState<{ id: number; name: string; is_active: boolean }[]>([])
  const [officerId, setOfficerId] = useState<number | null>(null)
  const [hidden, setHidden] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [editing, setEditing] = useState(false)
  const [pick, setPick] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState("")

  useEffect(() => {
    if (!on || !companyId || !docId) return
    let alive = true
    ;(async () => {
      const cols = kind === "invoice" ? "sales_officer_id, type" : "sales_officer_id"
      const [d, o] = await Promise.all([
        supabase.from(TABLE[kind]).select(cols).eq("id", Number(docId)).eq("company_id", companyId).maybeSingle(),
        supabase.from("sales_officers").select("id, name, is_active").eq("company_id", companyId).is("deleted_at", null).order("name"),
      ])
      if (!alive) return
      const row: any = d.data
      if (kind === "invoice" && row && row.type && row.type !== "sale") { setHidden(true); return }
      setOfficerId(row?.sales_officer_id ?? null)
      setOfficers((o.data as any[]) || [])
      setLoaded(true)
    })()
    return () => { alive = false }
  }, [on, companyId, docId, kind, supabase])

  if (!on || hidden || !loaded) return null

  const name = officerId != null ? (officers.find(o => o.id === officerId)?.name || "Unknown officer") : ""
  const canChange = role === "admin"

  const save = async () => {
    setBusy(true); setErr("")
    const { error } = await supabase.rpc("set_document_officer", {
      p_company_id: companyId, p_kind: kind, p_id: Number(docId), p_officer: pick,
    })
    setBusy(false)
    if (error) { setErr(error.message); return }
    setOfficerId(pick); setEditing(false)
  }

  const value = (
    <>
      {!editing && (
        <span>
          {name ? name : <span style={{ color: "var(--text-muted)" }}>Unassigned</span>}
          {canChange && (
            <button type="button" onClick={() => { setPick(officerId); setErr(""); setEditing(true) }}
              style={{ marginLeft: 10, background: "none", border: "none", color: "var(--primary)", cursor: "pointer", fontSize: 12, fontWeight: 600, padding: 0 }}>
              Change
            </button>
          )}
        </span>
      )}
      {editing && (
        <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <select value={pick ?? ""} onChange={e => setPick(e.target.value ? Number(e.target.value) : null)}
            style={{ padding: "6px 8px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-card, var(--bg))", color: "var(--text)", fontSize: 13 }}>
            <option value="">None</option>
            {officers.filter(o => o.is_active || o.id === officerId).map(o => <option key={o.id} value={o.id}>{o.name}{o.is_active ? "" : " (inactive)"}</option>)}
          </select>
          <button type="button" disabled={busy} onClick={save}
            style={{ padding: "6px 12px", borderRadius: 8, border: "none", background: "var(--primary)", color: "#fff", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
            {busy ? "Saving..." : "Save"}
          </button>
          <button type="button" disabled={busy} onClick={() => setEditing(false)}
            style={{ padding: "6px 12px", borderRadius: 8, border: "1px solid var(--border)", background: "transparent", color: "var(--text)", fontSize: 12, cursor: "pointer" }}>
            Cancel
          </button>
        </span>
      )}
      {err && <div role="alert" style={{ color: "var(--danger)", fontSize: 12, marginTop: 4 }}>{err}</div>}
    </>
  )

  if (variant === "so") {
    return <div><span className="so-label">Sales Officer</span><div style={{ fontSize: 13 }}>{value}</div></div>
  }
  return <div><div className="label">Sales Officer</div><div className="value">{value}</div></div>
}
