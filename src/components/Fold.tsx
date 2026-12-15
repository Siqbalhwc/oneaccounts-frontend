"use client"

// FOLD-EXPORT: shared fold / unfold controls for reports.
// Everything is open by default. Only the folded sections are remembered, so coming back
// from a drill-down (ledger, document) keeps the report as the user left it.
import { ChevronRight } from "lucide-react"
import { usePersistedState } from "@/hooks/useReportFilters"

export function useFold(name = "folded") {
  const [closed, setClosed] = usePersistedState<string[]>(name, [])
  return {
    isOpen: (key: string) => !closed.includes(key),
    toggle: (key: string) => setClosed(prev => prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]),
    unfoldAll: () => setClosed([]),
    foldAll: (keys: string[]) => setClosed(keys),
  }
}

export function FoldButton({ open, onToggle, label, color }: { open: boolean; onToggle: () => void; label: string; color?: string }) {
  return (
    <button type="button" aria-expanded={open} aria-label={(open ? "Fold " : "Unfold ") + label} title={open ? "Fold" : "Unfold"}
      onClick={e => { e.stopPropagation(); onToggle() }}
      style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: 24, height: 24, padding: 0, marginRight: 2,
        border: "none", background: "transparent", cursor: "pointer", color: color || "inherit", flexShrink: 0, verticalAlign: "middle" }}>
      <ChevronRight size={16} style={{ transform: open ? "rotate(90deg)" : "none", transition: "transform 0.2s" }} />
    </button>
  )
}

export function FoldAllButtons({ onUnfold, onFold }: { onUnfold: () => void; onFold: () => void }) {
  return (
    <div style={{ display: "inline-flex", gap: 6 }}>
      <button type="button" className="oa-btn oa-btn-outline" onClick={onUnfold}>Expand all</button>
      <button type="button" className="oa-btn oa-btn-outline" onClick={onFold}>Collapse all</button>
    </div>
  )
}
