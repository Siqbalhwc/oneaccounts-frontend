"use client"

// Show / hide columns on a list screen.
// The choice is remembered in THIS browser (per company and per screen). Nothing is stored in the database.
import { useCallback, useEffect, useState } from "react"

export type ColDef = { key: string; label: string; defaultOn: boolean }

export function useColumnPicker(screen: string, cols: ColDef[], companyId: string) {
  const storageKey = `oa_cols:${companyId || "none"}:${screen}`
  const defaultKeys = cols.filter(c => c.defaultOn).map(c => c.key)
  const [on, setOn] = useState<string[]>(defaultKeys)

  // read the saved choice (after the screen has loaded, so server and browser agree)
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey)
      if (raw) {
        const saved = JSON.parse(raw)
        if (Array.isArray(saved)) {
          const known = new Set(cols.map(c => c.key))
          const clean = saved.filter((k: any) => typeof k === "string" && known.has(k))
          if (clean.length > 0) { setOn(clean); return }
        }
      }
    } catch {}
    setOn(cols.filter(c => c.defaultOn).map(c => c.key))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey])

  const save = (next: string[]) => {
    setOn(next)
    try { window.localStorage.setItem(storageKey, JSON.stringify(next)) } catch {}
  }

  const isOn = useCallback((key: string) => on.includes(key), [on])

  const toggle = (key: string) => {
    if (on.includes(key)) {
      if (on.length <= 1) return                       // always keep at least one column
      save(on.filter(k => k !== key))
    } else {
      save(cols.map(c => c.key).filter(k => k === key || on.includes(k)))   // keeps the original column order
    }
  }

  const reset = () => {
    setOn(defaultKeys)
    try { window.localStorage.removeItem(storageKey) } catch {}
  }

  const isDefault = on.length === defaultKeys.length && defaultKeys.every(k => on.includes(k))

  return { isOn, toggle, reset, isDefault }
}
