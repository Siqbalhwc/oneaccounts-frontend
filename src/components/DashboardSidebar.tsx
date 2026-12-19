"use client"

import { useState, useEffect, useRef, useLayoutEffect, useCallback } from "react"
import { createPortal } from "react-dom"
import { usePathname, useRouter } from "next/navigation"
import { motion, AnimatePresence } from "framer-motion"
import { createBrowserClient } from "@supabase/ssr"
import { usePlan } from "@/contexts/PlanContext"
import { useTheme } from "@/contexts/ThemeContext"
import ThemeToggleButton from "@/components/ThemeToggleButton"
import { ChevronLeft, ChevronRight, ChevronDown, LogOut, LayoutDashboard, Receipt, ShoppingCart, Landmark, Boxes, Banknote, Factory, BookOpen, Settings, FolderKanban, type LucideIcon } from "lucide-react"
import { useNavSections, matchesItem, getSectionForPath, type NavItem, type NavSection } from "@/hooks/useNavSections"

export default function DashboardSidebar({
  email, initial, logoUrl, companyName, companyTagline,
}: { email: string; initial: string; logoUrl: string; companyName: string; companyTagline: string }) {
  const pathname = usePathname()
  const router = useRouter()
  const { hasFeature, features, loading } = usePlan()
  const { theme } = useTheme()

  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const [collapsed, setCollapsed] = useState(() => {
    if (typeof window !== "undefined") return localStorage.getItem("sidebarCollapsed") === "true"
    return false
  })

  // Tablet widths (641-960px) are forced to a 68px rail by the layout CSS,
  // so the rail menu must be used there too.
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 960px)")
    const on = () => setNarrow(mq.matches)
    on()
    mq.addEventListener("change", on)
    return () => mq.removeEventListener("change", on)
  }, [])
  const rail = collapsed || narrow

  const [dummy, setDummy] = useState(0)
  useEffect(() => {
    if (!loading && features.length > 0) {
      setDummy(prev => prev + 1)
    }
  }, [loading, features])

  // Menu comes from the shared hook (same source as the mobile drawer)
  const { sections: navSections, businessType } = useNavSections()

  const GAP = 6

  const [openSection, setOpenSection] = useState<string>(() => getSectionForPath(pathname, businessType))

  useEffect(() => {
    localStorage.setItem("sidebarCollapsed", String(collapsed))
    if (collapsed) {
      document.documentElement.setAttribute("data-sidebar-collapsed", "true")
    } else {
      document.documentElement.removeAttribute("data-sidebar-collapsed")
    }
  }, [collapsed])

  useEffect(() => {
    setOpenSection(getSectionForPath(pathname, businessType))
  }, [pathname, businessType])

  const handleSectionClick = (section: string) => {
    setOpenSection(prev => (prev === section ? "" : section))
  }

  const [visitedFeatures, setVisitedFeatures] = useState<Record<string, boolean>>({})
  useEffect(() => { const raw = localStorage.getItem("visitedFeatures"); if (raw) try { setVisitedFeatures(JSON.parse(raw)) } catch {} }, [])

  const markVisited = (code: string) => { const u = { ...visitedFeatures, [code]: true }; setVisitedFeatures(u); localStorage.setItem("visitedFeatures", JSON.stringify(u)) }

  const isNew = (item: NavItem): boolean => {
    if (!item.feature) return false
    if (!hasFeature(item.feature)) return false
    return !visitedFeatures[item.feature]
  }

  const gradientThemes = ["oneaccounts", "light"]
  const bg = theme === "ledger" ? "var(--sidebar-bg)" : theme === "oneaccounts"
    ? "linear-gradient(155deg, #04092E 0%, #071352 18%, #0F2280 40%, #1740C8 72%, #1E55E8 100%)"
    : theme === "light"
    ? "linear-gradient(155deg, #021B0E 0%, #04331A 22%, #085C30 50%, #0B7C44 78%, #0F9D58 100%)"
    : "var(--main-bg)"

  const hasGradient = gradientThemes.includes(theme)
  const isDarkText = !hasGradient && (theme === "system" && typeof window !== "undefined" && !window.matchMedia("(prefers-color-scheme: dark)").matches)
  const textColor      = theme === "ledger" ? "#E6F2EE" : hasGradient ? "rgba(255,255,255,0.9)" : (isDarkText ? "rgba(0,0,0,0.8)" : "rgba(255,255,255,0.85)")
  const mutedTextColor  = theme === "ledger" ? "#B4CFC6" : hasGradient ? "rgba(255,255,255,0.6)" : (isDarkText ? "rgba(0,0,0,0.5)" : "rgba(255,255,255,0.5)")
  const borderColor     = theme === "ledger" ? "rgba(255,255,255,0.12)" : hasGradient ? "rgba(255,255,255,0.15)" : (isDarkText ? "rgba(0,0,0,0.06)" : "rgba(255,255,255,0.08)")
  const shadow = hasGradient
    ? "0 25px 50px -12px rgba(0,0,0,0.6)"
    : (isDarkText ? "0 25px 50px -12px rgba(0,0,0,0.15)" : "0 25px 50px -12px rgba(0,0,0,0.5)")

  const flyoutBg = theme === "ledger" ? "var(--sidebar-bg)" : theme === "oneaccounts" ? "#0A1A6E"
    : theme === "light" ? "#05452A" : "var(--main-bg)"

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    router.push('/login')
  }

  return (
    <motion.aside
      className="dl-sidebar"
      id="dl-sidebar"
      key={`sidebar-${dummy}`}
      style={{
        width: rail ? 68 : 240,
        minWidth: rail ? 68 : 240,
        overflowX: "hidden",
        margin: GAP,
        marginRight: 0,
        borderRadius: 24,
        background: "transparent",
        boxShadow: shadow,
        border: `1px solid ${borderColor}`,
        position: "fixed",
        top: 0, left: 0, bottom: GAP,
        zIndex: 40,
        display: "flex", flexDirection: "column",
      }}
      animate={{ width: rail ? 68 : 240 }}
      transition={{ duration: 0.35, ease: [0.25, 0.8, 0.25, 1] }}
    >
      <div
        style={{
          position: "absolute",
          inset: 0,
          zIndex: -1,
          borderRadius: 24,
          background: bg,
          backdropFilter: "blur(24px)",
          WebkitBackdropFilter: "blur(24px)",
        }}
      />

      <div style={{
        display: "flex", alignItems: "center",
        justifyContent: rail ? "center" : "space-between",
        padding: rail ? "14px 0" : "14px 16px",
        borderBottom: `1px solid ${borderColor}`, transition: "padding 0.3s",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, overflow: "hidden", flex: 1, minWidth: 0 }}>
          <img src={logoUrl} alt={companyName} style={{
            width: 34, height: 34, borderRadius: 9, objectFit: "contain",
            flexShrink: 0, imageRendering: "auto",
          }} />
          {!rail && (
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ color: textColor, fontSize: 13, fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{companyName}</div>
              <div style={{ color: mutedTextColor, fontSize: 9, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{companyTagline}</div>
            </div>
          )}
        </div>
        {!narrow && <motion.button
          onClick={() => setCollapsed(!collapsed)}
          style={{ background: "none", border: "none", color: mutedTextColor, cursor: "pointer", padding: 4, borderRadius: 4, display: "flex", alignItems: "center", flexShrink: 0 }}
          whileHover={{ scale: 1.1, color: textColor }} whileTap={{ scale: 0.9 }}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          {collapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
        </motion.button>}
      </div>

      <nav className="dl-sidebar-nav" style={{ flex: 1, overflowY: "auto", overflowX: "hidden", padding: "8px 8px" }}>
        {navSections.map(sec => {
          const isOpen = openSection === sec.section

          if (rail) {
            return (
              <RailSection
                key={sec.section}
                sec={sec}
                pathname={pathname}
                isNew={isNew}
                markVisited={markVisited}
                router={router}
                textColor={textColor}
                mutedTextColor={mutedTextColor}
                borderColor={borderColor}
                flyoutBg={flyoutBg}
              />
            )
          }

          return (
            <div key={sec.section} style={{ marginBottom: 4 }}>
              {!rail && (
                <motion.div
                  style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: 4, userSelect: "none", padding: "10px 14px 4px", color: mutedTextColor, fontSize: 11, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase" }}
                  onClick={() => handleSectionClick(sec.section)}
                  whileHover={{ color: textColor }}
                >
                  <span style={{ flex: 1 }}>{sec.displayLabel ?? sec.section}</span>
                  <motion.span animate={{ rotate: isOpen ? 0 : -90 }} transition={{ duration: 0.2 }}><ChevronDown size={12} /></motion.span>
                </motion.div>
              )}
              <AnimatePresence initial={false}>
                {(rail || isOpen) && (
                  <motion.div key="content" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.3, ease: "easeInOut" }} style={{ overflow: "hidden" }}>
                    {(sec.groups ?? []).map(group => (
                      <div key={group.groupLabel}>
                        {!rail && <div style={{ padding: "6px 14px 2px", color: mutedTextColor, fontSize: 8, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em" }}>{group.groupLabel}</div>}
                        {group.items.map(item => <NavLink key={item.href} {...{ item, collapsed: rail, isNew: isNew(item), markVisited, isActive: matchesItem(item, pathname), textColor, mutedTextColor, router }} />)}
                      </div>
                    ))}
                    {(sec.items ?? []).map(item => <NavLink key={item.href} {...{ item, collapsed: rail, isNew: isNew(item), markVisited, isActive: matchesItem(item, pathname), textColor, mutedTextColor, router }} />)}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )
        })}
      </nav>

      <div style={{
        borderTop: `1px solid ${borderColor}`, display: "flex", alignItems: "center",
        padding: rail ? "12px 0" : "14px 16px",
        justifyContent: rail ? "center" : "flex-start", flexShrink: 0, transition: "padding 0.3s",
        flexDirection: rail ? "column" : "row", gap: rail ? 6 : 10,
      }}>
        <div style={{ background: "rgba(255,255,255,0.1)", color: textColor, width: 32, height: 32, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 13, fontWeight: 700 }}>{initial}</div>
        {!rail && (
          <div style={{ overflow: "hidden", flex: 1, minWidth: 0 }}>
            <div style={{ color: textColor, fontSize: 11, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{email}</div>
            <button
              onClick={handleSignOut}
              style={{ color: mutedTextColor, fontSize: 10, background: "none", border: "none", cursor: "pointer", padding: 0 }}
            >
              Sign out
            </button>
          </div>
        )}
        {!rail && <ThemeToggleButton />}
        {rail && (
          <button
            onClick={handleSignOut}
            title="Sign out"
            aria-label="Sign out"
            style={{ background: "none", border: "none", cursor: "pointer", color: mutedTextColor, display: "flex", padding: 4, borderRadius: 6 }}
          >
            <LogOut size={16} />
          </button>
        )}
      </div>
    </motion.aside>
  )
}

// ── NavLink (unchanged) ──
function NavLink({ item, collapsed, isNew, markVisited, isActive, textColor, mutedTextColor, router }: {
  item: NavItem; collapsed: boolean; isNew: boolean; markVisited: (c: string) => void; isActive: boolean; textColor: string; mutedTextColor: string; router: ReturnType<typeof useRouter>
}) {
  return (
    <motion.a
      href={item.href}
      onClick={(e) => {
        e.preventDefault()
        if (item.feature) markVisited(item.feature)
        router.push(item.href)
      }}
      style={{
        justifyContent: collapsed ? "center" : "flex-start",
        padding: collapsed ? "0" : "0 14px",
        height: 44, borderRadius: 10,
        position: "relative",
        color: isActive ? textColor : mutedTextColor,
        background: isActive ? "var(--nav-active-bg, rgba(255,255,255,0.08))" : "transparent",
        textDecoration: "none", display: "flex", alignItems: "center", gap: 9, marginBottom: 2, overflow: "hidden",
        fontWeight: isActive ? 600 : 400,
      }}
      whileHover={{ x: 4, backgroundColor: isActive ? "rgba(255,255,255,0.12)" : "rgba(255,255,255,0.05)", color: textColor, transition: { duration: 0.2 } }}
      whileTap={{ scale: 0.97 }}
      title={collapsed ? item.label : undefined}
    >
      {isActive && (
        <motion.div layoutId="activeSidebar" style={{ position: "absolute", left: 0, top: "50%", transform: "translateY(-50%)", width: 3, height: 24, borderRadius: "0 3px 3px 0", background: "var(--nav-accent, var(--primary-solid))", boxShadow: "0 0 8px var(--nav-accent-glow, rgba(59,130,246,0.6))" }} transition={{ duration: 0.3 }} />
      )}
      <span className="dl-nav-icon" style={{ width: 18, textAlign: "center", flexShrink: 0, fontSize: 14 }}>{item.icon}</span>
      {!collapsed && (
        <span style={{ display: "flex", alignItems: "center", gap: 4, whiteSpace: "nowrap", fontSize: 13 }}>
          {item.label}
          {isNew && <span style={{ width: 6, height: 6, borderRadius: "50%", backgroundColor: "#F97316", marginLeft: 4 }} />}
        </span>
      )}
    </motion.a>
  )
}

// ── Collapsed rail: one icon + short name per MODULE, full menu in a hover/click flyout (Odoo style) ──
const RAIL_ICONS: Record<string, LucideIcon> = {
  MAIN: LayoutDashboard, SALES: Receipt, PURCHASE: ShoppingCart, BANKING: Landmark, INVENTORY: Boxes,
  PAYROLL: Banknote, MATERIALS: Factory, ACCOUNTING: BookOpen, SYSTEM: Settings,
}

function railLabel(raw: string): string {
  if (raw === "MAIN") return "Home"
  const w = raw.split(/[\s&]+/)[0] || raw
  return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
}

function RailSection({ sec, pathname, isNew, markVisited, router, textColor, mutedTextColor, borderColor, flyoutBg }: {
  sec: NavSection; pathname: string; isNew: (i: NavItem) => boolean; markVisited: (c: string) => void
  router: ReturnType<typeof useRouter>; textColor: string; mutedTextColor: string; borderColor: string; flyoutBg: string
}) {
  const btnRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({ top: 0, left: 80 })

  const allItems: NavItem[] = [...(sec.groups ?? []).flatMap(g => g.items), ...(sec.items ?? [])]
  const active = allItems.some(i => matchesItem(i, pathname))
  const hasNew = allItems.some(i => isNew(i))
  const single = allItems.length === 1
  const Icon = RAIL_ICONS[sec.section] ?? FolderKanban
  const label = railLabel(sec.displayLabel ?? sec.section)
  const title = sec.displayLabel ?? sec.section

  const cancel = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null } }
  const show = useCallback(() => {
    cancel()
    const r = btnRef.current?.getBoundingClientRect()
    const side = document.getElementById("dl-sidebar")?.getBoundingClientRect()
    if (r) setPos({ top: r.top, left: (side?.right ?? 74) + 8 })
    setOpen(true)
  }, [])
  const hideSoon = () => { cancel(); timer.current = setTimeout(() => setOpen(false), 160) }

  useEffect(() => { setOpen(false) }, [pathname])
  useEffect(() => () => cancel(), [])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false) }
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (!panelRef.current?.contains(t) && !btnRef.current?.contains(t)) setOpen(false)
    }
    document.addEventListener("keydown", onKey)
    document.addEventListener("mousedown", onDown)
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("mousedown", onDown) }
  }, [open])

  // keep the flyout fully on screen
  useLayoutEffect(() => {
    if (!open || !panelRef.current) return
    const h = panelRef.current.offsetHeight
    const maxTop = window.innerHeight - h - 8
    const top = Math.max(8, Math.min(pos.top, maxTop))
    if (top !== pos.top) setPos(p => ({ ...p, top }))
  }, [open, pos.top])

  const go = (item: NavItem) => {
    if (item.feature) markVisited(item.feature)
    setOpen(false)
    router.push(item.href)
  }

  const onButton = () => {
    if (single) { go(allItems[0]); return }
    open ? setOpen(false) : show()
  }

  return (
    <div style={{ marginBottom: 2 }}>
      <button
        ref={btnRef}
        onClick={onButton}
        onMouseEnter={show}
        onMouseLeave={hideSoon}
        onFocus={show}
        aria-label={title}
        aria-haspopup={single ? undefined : "menu"}
        aria-expanded={single ? undefined : open}
        style={{
          width: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
          gap: 3, padding: "8px 2px 6px", borderRadius: 12, border: "none", cursor: "pointer", position: "relative",
          color: active ? textColor : mutedTextColor,
          background: active ? "var(--nav-active-bg, rgba(255,255,255,0.10))" : open ? "rgba(255,255,255,0.07)" : "transparent",
          fontFamily: "inherit",
        }}
      >
        {active && <span style={{ position: "absolute", left: 0, top: "50%", transform: "translateY(-50%)", width: 3, height: 26, borderRadius: "0 3px 3px 0", background: "var(--nav-accent, var(--primary-solid))" }} />}
        <span style={{ position: "relative", display: "flex" }}>
          <Icon size={21} strokeWidth={active ? 2.2 : 1.8} />
          {hasNew && <span style={{ position: "absolute", top: -2, right: -4, width: 7, height: 7, borderRadius: "50%", background: "#F97316" }} />}
        </span>
        <span style={{ fontSize: 9.5, fontWeight: active ? 700 : 600, letterSpacing: "0.02em", lineHeight: 1.1, maxWidth: 58, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
      </button>

      {open && !single && typeof document !== "undefined" && createPortal(
        <div
          ref={panelRef}
          role="menu"
          aria-label={title}
          onMouseEnter={cancel}
          onMouseLeave={hideSoon}
          style={{
            position: "fixed", top: pos.top, left: pos.left, zIndex: 60, width: 256,
            maxHeight: "calc(100vh - 16px)", overflowY: "auto", padding: 8, borderRadius: 16,
            background: flyoutBg, color: textColor, border: `1px solid ${borderColor}`,
            boxShadow: "0 20px 48px -8px rgba(0,0,0,0.55)",
          }}
        >
          <div style={{ padding: "6px 10px 8px", fontSize: 11, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: mutedTextColor, borderBottom: `1px solid ${borderColor}`, marginBottom: 6 }}>{title}</div>
          {(sec.groups ?? []).map(g => (
            <div key={g.groupLabel}>
              <div style={{ padding: "8px 10px 2px", fontSize: 9, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: mutedTextColor }}>{g.groupLabel}</div>
              {g.items.map(it => <FlyoutItem key={it.href} item={it} active={matchesItem(it, pathname)} isNew={isNew(it)} onGo={go} textColor={textColor} mutedTextColor={mutedTextColor} />)}
            </div>
          ))}
          {(sec.items ?? []).map(it => <FlyoutItem key={it.href} item={it} active={matchesItem(it, pathname)} isNew={isNew(it)} onGo={go} textColor={textColor} mutedTextColor={mutedTextColor} />)}
        </div>,
        document.body
      )}
    </div>
  )
}

function FlyoutItem({ item, active, isNew, onGo, textColor, mutedTextColor }: {
  item: NavItem; active: boolean; isNew: boolean; onGo: (i: NavItem) => void; textColor: string; mutedTextColor: string
}) {
  return (
    <a
      href={item.href}
      role="menuitem"
      onClick={(e) => { e.preventDefault(); onGo(item) }}
      onMouseEnter={(e) => { if (!active) e.currentTarget.style.background = "rgba(255,255,255,0.07)" }}
      onMouseLeave={(e) => { if (!active) e.currentTarget.style.background = "transparent" }}
      style={{
        display: "flex", alignItems: "center", gap: 10, height: 38, padding: "0 10px", borderRadius: 10,
        textDecoration: "none", fontSize: 13, fontWeight: active ? 600 : 500, marginBottom: 1,
        color: active ? textColor : mutedTextColor,
        background: active ? "var(--nav-active-bg, rgba(255,255,255,0.12))" : "transparent",
      }}
    >
      <span style={{ width: 20, textAlign: "center", flexShrink: 0, fontSize: 15 }}>{item.icon}</span>
      <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.label}</span>
      {isNew && <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#F97316", flexShrink: 0 }} />}
    </a>
  )
}
