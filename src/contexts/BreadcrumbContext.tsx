"use client"

import { createContext, useContext, useState, useEffect, useMemo, useCallback, ReactNode } from "react"
import { useRouter, usePathname } from "next/navigation"
import { BREADCRUMB_CONFIG, MODULE_NAMES, buildFallbackItems, isIdLike } from "@/components/Breadcrumb"
import {
  TrailEntry,
  loadTrail,
  saveTrail,
  markTrailHydrated,
  markNavReset,
  navResetPending,
  clearNavReset,
  normalizeHref,
} from "@/hooks/useReportFilters"

export interface BreadcrumbItem {
  label: string
  href: string
}

interface BreadcrumbContextType {
  /** The real path the user took (pages visited), oldest first. */
  trail: BreadcrumbItem[]
  /** What the breadcrumb bar shows: normal parents + the real trail. */
  items: BreadcrumbItem[]
  /** Address of the previous step, or null when there is none. */
  backHref: string | null
  /** Detail pages call this with the document number, e.g. INV/202609/0013. */
  setCurrentLabel: (label: string) => void
  /** Kept for older code: plain navigation (the trail is recorded automatically). */
  push: (targetHref: string) => void
}

const BreadcrumbContext = createContext<BreadcrumbContextType | undefined>(undefined)

const MAX_TRAIL = 10

function isFormPath(path: string): boolean {
  return /\/(new|edit|create|apply-advance)$/.test(path)
}

function labelForPath(path: string): string {
  const segments = path.split("/").filter(Boolean)
  if (segments.length === 0) return "Dashboard"
  const last = segments[segments.length - 1]
  if (isIdLike(last)) return "Detail"
  const config = BREADCRUMB_CONFIG[last]
  if (config) return config.label
  if (MODULE_NAMES[last]) return MODULE_NAMES[last]
  return last.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
}

export function BreadcrumbProvider({ children }: { children: ReactNode }) {
  const [entries, setEntries] = useState<TrailEntry[]>([])
  const router = useRouter()
  const pathname = usePathname()

  // After the first render, filters may be restored on in-app navigation.
  useEffect(() => {
    markTrailHydrated()
  }, [])

  // A click in the sidebar or bottom menu means "start a fresh trail".
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = e.target as Element | null
      if (el && el.closest && el.closest(".dl-sidebar, .mobile-bottom-nav, [data-oa-nav]")) {
        markNavReset()
      }
    }
    document.addEventListener("click", onClick, true)
    return () => document.removeEventListener("click", onClick, true)
  }, [])

  // Record every page the user lands on.
  useEffect(() => {
    if (!pathname) return
    const href = pathname + (typeof window !== "undefined" ? window.location.search : "")
    let trail = loadTrail()

    if (navResetPending()) {
      trail = []
      clearNavReset()
    }

    if (!pathname.startsWith("/dashboard") || pathname === "/dashboard") {
      trail = []
    } else {
      let idx = -1
      for (let i = trail.length - 1; i >= 0; i--) {
        if (trail[i].path === pathname) {
          idx = i
          break
        }
      }
      if (idx >= 0 && normalizeHref(trail[idx].href) === normalizeHref(href)) {
        // Going back to a page already in the trail: cut everything after it.
        trail = trail.slice(0, idx + 1)
      } else {
        // New page (or same page with a different address): add a fresh step.
        if (idx >= 0) trail = trail.slice(0, idx)
        // A form page (new / edit) is not worth coming back to once the user has
        // moved on (for example after saving), so it is dropped from the trail.
        if (trail.length > 0 && isFormPath(trail[trail.length - 1].path)) trail = trail.slice(0, -1)
        trail = [...trail, { path: pathname, href, label: labelForPath(pathname) }]
      }
      if (trail.length > MAX_TRAIL) trail = trail.slice(-MAX_TRAIL)
    }

    saveTrail(trail)
    setEntries(trail)
  }, [pathname])

  const setCurrentLabel = useCallback((label: string) => {
    if (!label) return
    const trail = loadTrail()
    if (trail.length === 0) return
    if (trail[trail.length - 1].label === label) return
    trail[trail.length - 1] = { ...trail[trail.length - 1], label }
    saveTrail(trail)
    setEntries(trail)
  }, [])

  const push = useCallback((targetHref: string) => router.push(targetHref), [router])

  const items = useMemo<BreadcrumbItem[]>(() => {
    if (!pathname) return []
    const last = entries[entries.length - 1]
    if (!last || last.path !== pathname) return buildFallbackItems(pathname)
    const parents = buildFallbackItems(entries[0].path).slice(0, -1)
    return [...parents, ...entries.map((e) => ({ label: e.label, href: e.href }))]
  }, [entries, pathname])

  const backHref = useMemo<string | null>(() => {
    for (let i = items.length - 2; i >= 0; i--) {
      if (items[i].href && items[i].href !== "#") return items[i].href
    }
    return null
  }, [items])

  const trail = useMemo<BreadcrumbItem[]>(() => entries.map((e) => ({ label: e.label, href: e.href })), [entries])

  return (
    <BreadcrumbContext.Provider value={{ trail, items, backHref, setCurrentLabel, push }}>
      {children}
    </BreadcrumbContext.Provider>
  )
}

export function useBreadcrumbContext() {
  const ctx = useContext(BreadcrumbContext)
  if (!ctx) throw new Error("useBreadcrumbContext must be used within BreadcrumbProvider")
  return ctx
}
