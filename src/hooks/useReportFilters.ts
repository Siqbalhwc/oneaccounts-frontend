"use client"

import { useState, useEffect, Dispatch, SetStateAction } from "react"
import { usePathname, useSearchParams } from "next/navigation"

// ---------------------------------------------------------------------------
// Navigation trail storage + report-filter memory (per browser tab).
// The trail lives in sessionStorage, so it survives a refresh but is cleared
// when the tab is closed. Filters are stored on the trail entry of the page
// they belong to, so going "back" to a page restores exactly what was there.
// ---------------------------------------------------------------------------

export interface TrailEntry {
  path: string
  href: string
  label: string
  filters?: Record<string, unknown>
}

const TRAIL_KEY = "oa_trail_v1"
const RESET_KEY = "oa_nav_reset"

// Becomes true after the first page has hydrated. Filters are only restored
// on in-app navigation (never during the first server/client render), which
// avoids any hydration mismatch.
let hydrated = false
export function markTrailHydrated() {
  hydrated = true
}

export function loadTrail(): TrailEntry[] {
  try {
    const raw = sessionStorage.getItem(TRAIL_KEY)
    const v = raw ? JSON.parse(raw) : []
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

export function saveTrail(trail: TrailEntry[]) {
  try {
    sessionStorage.setItem(TRAIL_KEY, JSON.stringify(trail))
  } catch {
    /* storage full or blocked - trail simply is not remembered */
  }
}

export function normalizeHref(href: string): string {
  const [p, q = ""] = href.split("?")
  const qs = new URLSearchParams(q)
  qs.sort()
  const s = qs.toString()
  return s ? `${p}?${s}` : p
}

// A click in the sidebar / bottom menu means "start fresh from here".
export function markNavReset() {
  try {
    sessionStorage.setItem(RESET_KEY, String(Date.now()))
  } catch {
    /* ignore */
  }
}
export function navResetPending(): boolean {
  try {
    const v = Number(sessionStorage.getItem(RESET_KEY) || 0)
    return !!v && Date.now() - v < 2500
  } catch {
    return false
  }
}
export function clearNavReset() {
  try {
    sessionStorage.removeItem(RESET_KEY)
  } catch {
    /* ignore */
  }
}

function lastIndexOfPath(trail: TrailEntry[], path: string): number {
  for (let i = trail.length - 1; i >= 0; i--) {
    if (trail[i].path === path) return i
  }
  return -1
}

export function setStoredFilter(path: string, name: string, value: unknown) {
  const trail = loadTrail()
  const idx = lastIndexOfPath(trail, path)
  if (idx < 0) return
  const entry = trail[idx]
  trail[idx] = { ...entry, filters: { ...(entry.filters || {}), [name]: value } }
  saveTrail(trail)
}

export function getStoredFilter(href: string, name: string): unknown {
  const trail = loadTrail()
  const idx = lastIndexOfPath(trail, href.split("?")[0])
  if (idx < 0) return undefined
  const entry = trail[idx]
  // Only restore when we are returning to the very same page address.
  if (normalizeHref(entry.href) !== normalizeHref(href)) return undefined
  return entry.filters ? entry.filters[name] : undefined
}

/**
 * Drop-in replacement for useState for a report filter (dates, customer,
 * project, sort...). Behaves exactly like useState, but when the user comes
 * BACK to the page through the breadcrumb / back arrow, the last value is
 * restored. A fresh visit (menu click, new link) starts from `initial`.
 */
export function usePersistedState<T>(name: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const pathname = usePathname()
  const sp = useSearchParams()
  const qs = sp ? sp.toString() : ""

  const [value, setValue] = useState<T>(() => {
    if (typeof window === "undefined" || !hydrated || navResetPending()) return initial
    const stored = getStoredFilter(qs ? `${pathname}?${qs}` : pathname, name)
    return stored === undefined ? initial : (stored as T)
  })

  useEffect(() => {
    setStoredFilter(pathname, name, value)
  }, [pathname, name, value])

  return [value, setValue]
}
