"use client"

import { PERIOD_PRESETS, ASOF_PRESETS, type PresetKey, type AsOfKey } from "@/lib/portalPeriods"

export interface Avail { company_id: string; company_name: string }

export function CompanyChips({ available, company, onChange }: { available: Avail[]; company: string; onChange: (v: string) => void }) {
  return (
    <div className="row">
      <span className="lbl">COMPANY</span>
      <button className={`gp-chip ${company === "all" ? "active" : ""}`} onClick={() => onChange("all")}>All companies</button>
      {available.map(c => (
        <button key={c.company_id} className={`gp-chip ${company === c.company_id ? "active" : ""}`}
          onClick={() => onChange(c.company_id)}>{c.company_name}</button>
      ))}
    </div>
  )
}

export function PeriodChips({ preset, onPreset, custom, onCustom }: {
  preset: PresetKey; onPreset: (k: PresetKey) => void
  custom: { from: string; to: string }; onCustom: (v: { from: string; to: string }) => void
}) {
  return (
    <div className="row">
      <span className="lbl">PERIOD</span>
      {PERIOD_PRESETS.map(p => (
        <button key={p.key} className={`gp-chip ${preset === p.key ? "active" : ""}`} onClick={() => onPreset(p.key)}>{p.label}</button>
      ))}
      {preset === "custom" && (
        <>
          <input className="gp-input" type="date" value={custom.from} onChange={e => onCustom({ ...custom, from: e.target.value })} />
          <span className="gp-muted">to</span>
          <input className="gp-input" type="date" value={custom.to} onChange={e => onCustom({ ...custom, to: e.target.value })} />
        </>
      )}
    </div>
  )
}

export function AsOfChips({ preset, onPreset, custom, onCustom }: {
  preset: AsOfKey; onPreset: (k: AsOfKey) => void; custom: string; onCustom: (v: string) => void
}) {
  return (
    <div className="row">
      <span className="lbl">AS OF</span>
      {ASOF_PRESETS.map(p => (
        <button key={p.key} className={`gp-chip ${preset === p.key ? "active" : ""}`} onClick={() => onPreset(p.key)}>{p.label}</button>
      ))}
      {preset === "custom" && <input className="gp-input" type="date" value={custom} onChange={e => onCustom(e.target.value)} />}
    </div>
  )
}
