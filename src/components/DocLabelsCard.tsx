"use client"

import { useEffect, useState } from "react"
import { DocLabels, fetchDocLabels } from "@/lib/docLabels"
import { setCachedDocLabels } from "@/hooks/useDocLabels"

// STAGE-B: Company Settings card for the wording used on documents
export default function DocLabelsCard({ companyId }: { companyId: string }) {
  const [form, setForm] = useState<DocLabels | null>(null)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState("")

  useEffect(() => {
    let alive = true
    fetchDocLabels().then(l => { if (alive) setForm(l) })
    return () => { alive = false }
  }, [companyId])

  if (!form) return null

  const save = async () => {
    setSaving(true)
    setMsg("")
    try {
      const res = await fetch("/api/company/doc-labels", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reg1: form.reg1, reg2: form.reg2, title: form.title, titleNoTax: form.titleNoTax }), // STAGE-B2
      })
      const j = await res.json()
      if (j.success) {
        setForm(j.labels)
        setCachedDocLabels(companyId, j.labels)
        setMsg("Saved")
      } else setMsg(j.error || "Could not save")
    } catch {
      setMsg("Could not save")
    }
    setSaving(false)
  }

  const field = (key: "title" | "titleNoTax" | "reg1" | "reg2", label: string, max: number, hint: string) => (
    <div>
      <label className="inv-label">{label}</label>
      <input className="inv-input" value={form[key]} maxLength={max} placeholder={hint}
        onChange={e => setForm({ ...form, [key]: e.target.value })} />
    </div>
  )

  return (
    <section className="cs-card">
      <div className="cs-h">Document wording</div>
      <p style={{ fontSize: 12, color: "var(--text-muted)", margin: "0 0 12px" }}>
        Words printed on your documents. Leave a registration label blank to hide that field.
      </p>
      <div className="cs-two" style={{ marginBottom: 12 }}>
        {field("title", "Invoice title (with tax)", 20, "e.g. TAX INVOICE")}
        {field("titleNoTax", "Invoice title (without tax)", 20, "INVOICE")}
        {field("reg1", "Registration label 1", 25, "e.g. TRN, NTN, BIN")}
        {field("reg2", "Registration label 2 (optional)", 25, "e.g. STRN")}
      </div>
      <button type="button" onClick={save} disabled={saving}
        style={{ padding: "8px 16px", borderRadius: 8, border: "1.5px solid var(--primary)", background: "var(--primary)", color: "var(--primary-text)", fontWeight: 600, cursor: "pointer", fontSize: 13 }}>
        {saving ? "Saving..." : "Save wording"}
      </button>
      {msg && <span style={{ marginLeft: 10, fontSize: 12, color: "var(--text-muted)" }}>{msg}</span>}
    </section>
  )
}
