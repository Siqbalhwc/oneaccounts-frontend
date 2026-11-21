"use client"

// GROUP PORTAL - report filters. Compact dropdowns instead of rows of buttons.
// "company" is the value pages send to the API: "all", or the chosen company ids joined by commas.
import { useEffect, useMemo, useRef, useState } from "react"
import { ChevronDown, Search } from "lucide-react"
import { PERIOD_PRESETS, ASOF_PRESETS, type PresetKey, type AsOfKey } from "@/lib/portalPeriods"

export interface Avail { company_id: string; company_name: string }

export function CompanyFilter({ available, company, onChange }: { available: Avail[]; company: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState("")
  const box = useRef<HTMLDivElement>(null)
  const ids = useMemo(() => available.map(c => c.company_id), [available])

  const selected = useMemo(() => {
    if (company === "all") return new Set(ids)
    const want = new Set(company.split(",").map(s => s.trim()).filter(Boolean))
    const s = new Set(ids.filter(id => want.has(id)))
    return s.size === 0 ? new Set(ids) : s
  }, [company, ids])

  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false) }
    document.addEventListener("mousedown", down)
    document.addEventListener("keydown", key)
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key) }
  }, [open])

  // At least one company always stays selected.
  const emit = (next: Set<string>) => {
    if (next.size === 0) return
    onChange(next.size === ids.length ? "all" : ids.filter(id => next.has(id)).join(","))
  }
  const toggle = (id: string) => {
    const next = new Set(selected)
    if (next.has(id)) next.delete(id); else next.add(id)
    emit(next)
  }

  const allSelected = selected.size === ids.length
  const names = available.filter(c => selected.has(c.company_id)).map(c => c.company_name)
  const label =
    ids.length === 0 ? "All companies"
    : allSelected ? (ids.length === 1 ? names[0] : "All companies (" + ids.length + ")")
    : names.length <= 2 ? names.join(" + ")
    : names.length + " of " + ids.length + " companies"
  const shown = available.filter(c => c.company_name.toLowerCase().includes(q.trim().toLowerCase()))

  return (
    <div className="gp-dd" ref={box}>
      <button type="button" className="gp-dd-btn" aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <span className="v">{label}</span>
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <div className="gp-dd-panel" role="group" aria-label="Select companies">
          {ids.length > 6 && (
            <div className="gp-dd-search">
              <Search size={14} aria-hidden="true" />
              <input autoFocus placeholder="Search companies" aria-label="Search companies" value={q} onChange={e => setQ(e.target.value)} />
            </div>
          )}
          <div className="gp-dd-list">
            {shown.map(c => (
              <label key={c.company_id} className="gp-dd-item">
                <input type="checkbox" checked={selected.has(c.company_id)} onChange={() => toggle(c.company_id)} />
                <span>{c.company_name}</span>
              </label>
            ))}
            {shown.length === 0 && <div className="gp-dd-empty">No company matches</div>}
          </div>
          <div className="gp-dd-foot">
            <span>{selected.size} of {ids.length} selected</span>
            <button type="button" className="gp-dd-link" disabled={allSelected} onClick={() => emit(new Set(ids))}>Select all</button>
          </div>
        </div>
      )}
    </div>
  )
}

export function PeriodFilter({ preset, onPreset, custom, onCustom }: {
  preset: PresetKey; onPreset: (k: PresetKey) => void
  custom: { from: string; to: string }; onCustom: (v: { from: string; to: string }) => void
}) {
  return (
    <>
      <select className="gp-select" aria-label="Period" value={preset} onChange={e => onPreset(e.target.value as PresetKey)}>
        {PERIOD_PRESETS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
      </select>
      {preset === "custom" && (
        <>
          <input className="gp-input" type="date" aria-label="From date" value={custom.from} onChange={e => onCustom({ ...custom, from: e.target.value })} />
          <span className="gp-muted">to</span>
          <input className="gp-input" type="date" aria-label="To date" value={custom.to} onChange={e => onCustom({ ...custom, to: e.target.value })} />
        </>
      )}
    </>
  )
}

export function AsOfFilter({ preset, onPreset, custom, onCustom }: {
  preset: AsOfKey; onPreset: (k: AsOfKey) => void; custom: string; onCustom: (v: string) => void
}) {
  return (
    <>
      <select className="gp-select" aria-label="As of" value={preset} onChange={e => onPreset(e.target.value as AsOfKey)}>
        {ASOF_PRESETS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
      </select>
      {preset === "custom" && <input className="gp-input" type="date" aria-label="As of date" value={custom} onChange={e => onCustom(e.target.value)} />}
    </>
  )
}
