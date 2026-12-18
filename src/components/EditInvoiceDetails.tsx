"use client"
// "Edit details" panel for an invoice made from a Sales Order.
// Changes ONLY the invoice number, reference / PO number and notes (database function update_invoice_details).
import { useEffect, useRef, useState } from "react"
import { createBrowserClient } from "@supabase/ssr"
import { X, Info, AlertTriangle } from "lucide-react"

type Props = {
  companyId: string
  invoiceId: number
  invoiceNo: string
  reference: string
  notes: string
  hasReturns: boolean
  onClose: () => void
  onSaved: () => void
}

const field: React.CSSProperties = {
  width: "100%", borderRadius: 8, border: "1px solid var(--border)", background: "var(--card)", color: "var(--text)",
  padding: "0 10px", fontFamily: "inherit", fontSize: 14, boxSizing: "border-box",
}
const label: React.CSSProperties = { display: "block", fontSize: 12, fontWeight: 700, marginBottom: 4 }

export default function EditInvoiceDetails({ companyId, invoiceId, invoiceNo, reference, notes, hasReturns, onClose, onSaved }: Props) {
  const supabase = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)
  const [no, setNo] = useState(invoiceNo)
  const [ref, setRef] = useState(reference)
  const [note, setNote] = useState(notes)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState("")
  const firstRef = useRef<HTMLInputElement>(null)

  useEffect(() => { firstRef.current?.focus() }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [busy, onClose])

  const numberChanged = no.trim() !== invoiceNo
  const dirty = numberChanged || ref.trim() !== reference.trim() || note.trim() !== notes.trim()
  const numberBlank = no.trim() === ""

  const save = async () => {
    if (busy || !dirty || numberBlank) return
    setBusy(true); setErr("")
    try {
      const { data: u } = await supabase.auth.getUser()
      const { error } = await supabase.rpc("update_invoice_details", {
        p_company_id: companyId, p_invoice_id: invoiceId,
        p_invoice_no: no.trim(), p_reference: ref.trim(), p_notes: note.trim(),
        p_user_email: u.user?.email || "system",
      })
      if (error) { setErr(error.message); return }
      onSaved()
    } catch (e: any) {
      setErr(e?.message || "Network error")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div onClick={() => { if (!busy) onClose() }}
      style={{ position: "fixed", inset: 0, background: "var(--overlay, rgba(0,0,0,0.5))", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div role="dialog" aria-modal="true" aria-labelledby="eid-title" onClick={e => e.stopPropagation()}
        style={{ background: "var(--card)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 14, width: "100%", maxWidth: 480, padding: 20, boxShadow: "var(--shadow-lg, 0 20px 50px rgba(0,0,0,.3))", maxHeight: "92vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <h3 id="eid-title" style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>Edit invoice details</h3>
          <button type="button" className="oa-btn" onClick={onClose} disabled={busy} aria-label="Close"><X size={14} /></button>
        </div>

        <div style={{ display: "flex", gap: 8, alignItems: "flex-start", marginBottom: 14, fontSize: 12, lineHeight: 1.5, color: "var(--text-muted)" }}>
          <Info size={14} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>Only the number, reference and notes can be changed here. Amounts, items, customer, dates and stock stay as posted.</span>
        </div>

        <div style={{ marginBottom: 12 }}>
          <label htmlFor="eid-no" style={label}>Invoice number <span style={{ color: "var(--danger)" }}>*</span></label>
          <input id="eid-no" ref={firstRef} value={no} maxLength={40} onChange={e => setNo(e.target.value)} style={{ ...field, height: 40 }} />
          <div style={{ fontSize: 11, marginTop: 4, color: "var(--text-muted)", lineHeight: 1.4 }}>
            Must be unique. Numbers starting with SI/ or PB/ are reserved for automatic numbering.
          </div>
        </div>

        <div style={{ marginBottom: 12 }}>
          <label htmlFor="eid-ref" style={label}>Reference / PO number</label>
          <input id="eid-ref" value={ref} maxLength={200} onChange={e => setRef(e.target.value)} placeholder="Customer PO #" style={{ ...field, height: 40 }} />
        </div>

        <div style={{ marginBottom: 12 }}>
          <label htmlFor="eid-notes" style={label}>Notes</label>
          <textarea id="eid-notes" value={note} maxLength={2000} rows={3} onChange={e => setNote(e.target.value)} placeholder="Additional notes" style={{ ...field, padding: 10, resize: "vertical", minHeight: 72 }} />
        </div>

        {numberChanged && hasReturns && (
          <div role="status" style={{ display: "flex", gap: 8, alignItems: "flex-start", marginBottom: 12, padding: "8px 12px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--card-alt, var(--card))", fontSize: 12, lineHeight: 1.5 }}>
            <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>This invoice already has a return. The wording of earlier return entries will keep showing the old number. Amounts and balances are not affected.</span>
          </div>
        )}

        {numberBlank && <div role="alert" style={{ marginBottom: 12, fontSize: 12, color: "var(--danger)" }}>Please type the invoice number.</div>}
        {err && <div role="alert" style={{ marginBottom: 12, padding: "8px 12px", borderRadius: 8, border: "1px solid var(--danger)", background: "var(--danger-bg)", fontSize: 12, lineHeight: 1.5 }}>{err}</div>}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="oa-btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className="oa-btn oa-btn-primary" onClick={save} disabled={busy || !dirty || numberBlank}>{busy ? "Saving..." : "Save changes"}</button>
        </div>
      </div>
    </div>
  )
}
