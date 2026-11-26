"use client"

// "Columns" button + tick-list to show or hide list columns (like Odoo's optional columns).
// Works on phones: the list opens under the button, never wider than the screen, and scrolls if long.
import { useEffect, useRef, useState } from "react"
import type { ColDef } from "@/lib/useColumnPicker"

export default function ColumnPicker({ cols, isOn, onToggle, onReset, isDefault }: {
  cols: ColDef[]
  isOn: (key: string) => boolean
  onToggle: (key: string) => void
  onReset: () => void
  isDefault: boolean
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: Event) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false) }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("touchstart", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("touchstart", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  const base = cols.filter(c => c.defaultOn)
  const more = cols.filter(c => !c.defaultOn)

  const row = (c: ColDef) => (
    <label key={c.key} style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 38, padding: "0 10px", borderRadius: 8, cursor: "pointer", fontSize: 13, color: "var(--text)" }}>
      <input type="checkbox" checked={isOn(c.key)} onChange={() => onToggle(c.key)} style={{ width: 16, height: 16, cursor: "pointer", flexShrink: 0 }} />
      <span style={{ wordBreak: "break-word" }}>{c.label}</span>
    </label>
  )

  const heading = (t: string) => (
    <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--text-muted)", padding: "8px 10px 2px" }}>{t}</div>
  )

  return (
    <div ref={ref} style={{ position: "relative", display: "inline-block" }}>
      <button type="button" className="oa-btn" onClick={() => setOpen(o => !o)} aria-haspopup="true" aria-expanded={open} title="Show or hide columns" style={{ height: 38, gap: 6 }}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="2" /><line x1="9" y1="4" x2="9" y2="20" /><line x1="15" y1="4" x2="15" y2="20" />
        </svg>
        Columns
      </button>
      {open && (
        <div role="menu" style={{ position: "absolute", top: "calc(100% + 6px)", left: 0, zIndex: 60, minWidth: 220, width: "max-content", maxWidth: "min(280px, calc(100vw - 32px))", maxHeight: "60vh", overflowY: "auto", background: "var(--card)", border: "1px solid var(--border)", borderRadius: 10, boxShadow: "0 8px 24px rgba(0,0,0,0.18)", padding: 6 }}>
          {base.map(row)}
          {more.length > 0 && heading("More fields")}
          {more.map(row)}
          <div style={{ borderTop: "1px solid var(--border)", marginTop: 6, paddingTop: 6 }}>
            <button type="button" onClick={onReset} disabled={isDefault} className="oa-btn oa-btn-outline" style={{ width: "100%", justifyContent: "center", height: 34, fontSize: 12 }}>
              Reset to default
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
