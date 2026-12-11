"use client"
// Gate pass verification chip: "Gate pass: Verified" / "Not verified", details on hover (or tap), verify / edit form.
// Outward = invoice made from a Sales Order.  Inward = sales return.
import { useEffect, useRef, useState } from "react"
import { createBrowserClient } from "@supabase/ssr"
import { ShieldCheck, ShieldAlert, X, Truck } from "lucide-react"
import { useRole } from "@/contexts/RoleContext"

export type GatePassData = {
  ref?: string | null
  vehicle: string
  driver: string
  receiver?: string | null      // outward: receiver, inward: received by
  remarks?: string | null
  by?: string | null
  at?: string | null
} | null

type Props = {
  kind: "outward" | "inward"
  companyId: string
  docId: number                 // invoice id (outward) or return id (inward)
  data: GatePassData
  onSaved: () => void
  compact?: boolean
}

const fmt = (d?: string | null) =>
  d ? new Date(d).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : ""

export default function GatePassChip({ kind, companyId, docId, data, onSaved, compact }: Props) {
  const supabase = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)
  const { role } = useRole()
  const canVerify = role === "admin" || role === "accountant" || role === "manager"
  const canEdit = role === "admin" || role === "accountant"
  const verified = !!data
  const wrap = useRef<HTMLSpanElement>(null)
  const [pop, setPop] = useState(false)
  const [form, setForm] = useState(false)
  const [f, setF] = useState({ ref: "", vehicle: "", driver: "", receiver: "", remarks: "" })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState("")

  useEffect(() => {
    if (!pop) return
    const h = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setPop(false) }
    document.addEventListener("mousedown", h)
    return () => document.removeEventListener("mousedown", h)
  }, [pop])

  const openForm = () => {
    setF({ ref: data?.ref || "", vehicle: data?.vehicle || "", driver: data?.driver || "", receiver: data?.receiver || "", remarks: data?.remarks || "" })
    setErr(""); setPop(false); setForm(true)
  }

  const save = async () => {
    if (busy) return
    if (kind === "inward" && !f.ref.trim()) { setErr("Enter the inward gate pass reference."); return }
    if (!f.vehicle.trim()) { setErr("Enter the vehicle number."); return }
    if (!f.driver.trim()) { setErr("Enter the driver name."); return }
    setBusy(true); setErr("")
    const { data: u } = await supabase.auth.getUser()
    const email = u.user?.email || ""
    const { error } = kind === "outward"
      ? await supabase.rpc("verify_outward_gate_pass", { p_company_id: companyId, p_invoice_id: docId, p_vehicle: f.vehicle, p_driver: f.driver, p_receiver: f.receiver || null, p_remarks: f.remarks || null, p_user_email: email })
      : await supabase.rpc("set_return_gate_pass", { p_company_id: companyId, p_return_id: docId, p_ref: f.ref, p_vehicle: f.vehicle, p_driver: f.driver, p_received_by: f.receiver || null, p_user_email: email })
    setBusy(false)
    if (error) { setErr(error.message); return }
    setForm(false); onSaved()
  }

  const Icon = verified ? ShieldCheck : ShieldAlert
  const tone = verified ? "var(--success)" : "var(--warning)"
  const toneBg = verified ? "var(--success-bg)" : "var(--warning-bg)"
  const label = verified ? "Gate pass: Verified" : "Gate pass: Not verified"
  const recvLabel = kind === "outward" ? "Receiver" : "Received by"

  return (
    <>
      <span ref={wrap} style={{ position: "relative", display: "inline-block" }}
        onMouseEnter={() => { if (window.matchMedia?.("(hover: hover)").matches) setPop(true) }}
        onMouseLeave={() => { if (window.matchMedia?.("(hover: hover)").matches) setPop(false) }}>
        <button type="button" aria-haspopup="dialog" aria-expanded={pop} aria-label={label}
          onClick={() => { if (!verified && canVerify) openForm(); else setPop(p => !p) }}
          style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: compact ? "2px 8px" : "5px 12px", borderRadius: 999,
            border: `1px solid ${tone}`, background: toneBg, color: "var(--text)", fontFamily: "inherit",
            fontSize: compact ? 11 : 12, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap", lineHeight: 1.4 }}>
          <Icon size={compact ? 12 : 14} style={{ color: tone, flexShrink: 0 }} />
          {compact ? (verified ? "Gate pass" : "Gate pass pending") : label}
        </button>

        {pop && (
          <div role="dialog" aria-label="Gate pass details" style={{ position: "absolute", zIndex: 60, top: "calc(100% + 6px)", left: 0, minWidth: 250, maxWidth: 320,
            background: "var(--card)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 10, padding: 12,
            boxShadow: "var(--shadow-lg, 0 12px 32px rgba(0,0,0,.25))", fontSize: 12, textAlign: "left", whiteSpace: "normal" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 800, fontSize: 13, marginBottom: 8 }}>
              <Truck size={14} style={{ color: tone }} /> {kind === "outward" ? "Outward gate pass" : "Inward gate pass"}
            </div>
            {verified && data ? (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "4px 12px" }}>
                  {kind === "inward" && <><span style={{ color: "var(--text-muted)" }}>Reference</span><b>{data.ref}</b></>}
                  <span style={{ color: "var(--text-muted)" }}>Vehicle</span><b>{data.vehicle}</b>
                  <span style={{ color: "var(--text-muted)" }}>Driver</span><b>{data.driver}</b>
                  {data.receiver ? <><span style={{ color: "var(--text-muted)" }}>{recvLabel}</span><b>{data.receiver}</b></> : null}
                  {data.remarks ? <><span style={{ color: "var(--text-muted)" }}>Remarks</span><span>{data.remarks}</span></> : null}
                  {data.by ? <><span style={{ color: "var(--text-muted)" }}>Verified by</span><span>{data.by}</span></> : null}
                  {data.at ? <><span style={{ color: "var(--text-muted)" }}>On</span><span>{fmt(data.at)}</span></> : null}
                </div>
                {canEdit && <button type="button" onClick={openForm} style={{ marginTop: 10, background: "none", border: "none", padding: 0, color: "var(--primary)", fontWeight: 700, cursor: "pointer", fontFamily: "inherit", fontSize: 12 }}>Edit details</button>}
              </>
            ) : (
              <div style={{ lineHeight: 1.5 }}>
                Not verified yet. {canVerify ? "Click the chip to enter the vehicle and driver details." : "An admin, accountant or manager must verify it."}
              </div>
            )}
          </div>
        )}
      </span>

      {form && (
        <div onClick={() => { if (!busy) setForm(false) }} style={{ position: "fixed", inset: 0, background: "var(--overlay, rgba(0,0,0,0.5))", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div role="dialog" aria-modal="true" aria-labelledby="gp-title" onClick={e => e.stopPropagation()}
            style={{ background: "var(--card)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 14, width: "100%", maxWidth: 440, padding: 20, boxShadow: "var(--shadow-lg, 0 20px 50px rgba(0,0,0,.3))", maxHeight: "92vh", overflowY: "auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <h3 id="gp-title" style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>{verified ? "Edit" : "Verify"} {kind === "outward" ? "outward" : "inward"} gate pass</h3>
              <button type="button" className="oa-btn" onClick={() => setForm(false)} disabled={busy} aria-label="Close"><X size={14} /></button>
            </div>
            {([
              ...(kind === "inward" ? [["ref", "Inward gate pass reference", true, "As written in the store register"]] : []),
              ["vehicle", "Vehicle number", true, "For example LEA-1234"],
              ["driver", "Driver name", true, ""],
              ["receiver", kind === "outward" ? "Receiver name (optional)" : "Received by (optional)", false, ""],
              ...(kind === "outward" ? [["remarks", "Remarks (optional)", false, ""]] : []),
            ] as [keyof typeof f, string, boolean, string][]).map(([k, lbl, req, ph]) => (
              <div key={k} style={{ marginBottom: 12 }}>
                <label htmlFor={`gp-${k}`} style={{ display: "block", fontSize: 12, fontWeight: 700, marginBottom: 4 }}>{lbl}{req && <span style={{ color: "var(--danger)" }}> *</span>}</label>
                <input id={`gp-${k}`} value={f[k]} placeholder={ph} onChange={e => setF({ ...f, [k]: e.target.value })}
                  style={{ width: "100%", height: 40, borderRadius: 8, border: "1px solid var(--border)", background: "var(--card)", color: "var(--text)", padding: "0 10px", fontFamily: "inherit", fontSize: 14, boxSizing: "border-box" }} />
              </div>
            ))}
            {err && <div role="alert" style={{ marginBottom: 12, padding: "8px 12px", borderRadius: 8, border: "1px solid var(--danger)", background: "var(--danger-bg)", fontSize: 12, lineHeight: 1.5 }}>{err}</div>}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className="oa-btn" onClick={() => setForm(false)} disabled={busy}>Cancel</button>
              <button type="button" className="oa-btn oa-btn-primary" onClick={save} disabled={busy}>{busy ? "Saving..." : verified ? "Save changes" : "Verify gate pass"}</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
