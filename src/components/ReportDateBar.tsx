"use client"

import { useMemo } from "react"
import { Calendar } from "lucide-react"
import { rangePresets, asAtPresets } from "@/lib/reportPeriod"

// Period picker for reports: preset list + exact dates + validation.
//   mode "range": start and end dates (Profit & Loss)
//   mode "asat" : a single "as at" date (Balance Sheet)
export default function ReportDateBar({
  mode, start, end, startMonth, today, onChange,
}: {
  mode: "range" | "asat"
  start: string
  end: string
  startMonth: number
  today?: string   // today in the company time zone
  onChange: (start: string, end: string) => void
}) {
  const presets = useMemo(() => (mode === "range" ? rangePresets(startMonth, today) : asAtPresets(startMonth, today)), [mode, startMonth, today])
  const matched = presets.find(p => {
    const [s, e] = p.range()
    return mode === "range" ? s === start && e === end : e === end
  })
  const bad = mode === "range" && !!start && !!end && start > end

  return (
    <>
      <Calendar size={13} color="var(--text-muted)" />
      <select
        className="project-select"
        style={{ width: 170 }}
        aria-label="Period"
        value={matched ? matched.key : "custom"}
        onChange={e => {
          const p = presets.find(x => x.key === e.target.value)
          if (!p) return
          const [s, en] = p.range()
          onChange(mode === "range" ? s : start, en)
        }}
      >
        <option value="custom">Custom</option>
        {presets.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
      </select>
      {mode === "range" && (
        <>
          <input type="date" className="date-input" value={start} max={end || undefined} onChange={e => onChange(e.target.value, end)} aria-label="From date" />
          <span style={{ color: "var(--text-muted)", fontSize: 12 }}>to</span>
        </>
      )}
      {mode === "asat" && <span style={{ color: "var(--text-muted)", fontSize: 12 }}>As at</span>}
      <input type="date" className="date-input" value={end} min={mode === "range" ? start || undefined : undefined} onChange={e => onChange(start, e.target.value)} aria-label={mode === "range" ? "To date" : "As at date"} />
      {bad && <span className="rpt-warn" role="alert">Start date is after the end date</span>}
    </>
  )
}
