"use client"
// The one date box of OneAccounts. Shows 26 Dec 2026 on every computer and phone.
// Value in and out stays YYYY-MM-DD, exactly like <input type="date">.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react"
import { createPortal } from "react-dom"
import { showDate } from "@/lib/dates"
import { activeCompanyToday } from "@/lib/companyTime"

type Change = { target: { value: string }; currentTarget: { value: string } }
type Props = {
  value: string
  onChange: (e: Change) => void
  min?: string
  max?: string
  disabled?: boolean
  required?: boolean
  id?: string
  name?: string
  className?: string
  style?: CSSProperties
  compact?: boolean            // narrow box for filter bars
  "aria-label"?: string
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
const DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]
const pad = (n: number) => String(n).padStart(2, "0")
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`
const real = (y: number, m: number, d: number) => {
  const x = new Date(Date.UTC(y, m - 1, d))
  return y >= 1900 && y <= 2200 && x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? iso(y, m, d) : null
}
const addDays = (v: string, n: number) => {
  const x = new Date(v + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10)
}

// Accepts 26 Dec 2026, 26-12-2026, 26/12/26, 2026-12-26, 26122026, 26/12 (this year), 26 (this month). Day comes first.
export function parseTypedDate(text: string, today: string): string | null {
  const t = text.trim().toLowerCase()
  if (!t) return null
  const [ty, tm] = today.split("-").map(Number)
  const year = (s?: string) => (s === undefined ? ty : s.length === 2 ? 2000 + Number(s) : Number(s))
  let m = t.match(/^(\d{4})[-/. ](\d{1,2})[-/. ](\d{1,2})$/)
  if (m) return real(Number(m[1]), Number(m[2]), Number(m[3]))
  m = t.match(/^(\d{2})(\d{2})(\d{2}|\d{4})$/)
  if (m) return real(year(m[3]), Number(m[2]), Number(m[1]))
  m = t.match(/^(\d{1,2})(?:[-/. ]+(\d{1,2}|[a-z]{3,9}))?(?:[-/. ,]+(\d{2}|\d{4}))?$/)
  if (!m) return null
  let month = tm
  if (m[2] !== undefined) month = /^\d/.test(m[2]) ? Number(m[2]) : MONTHS.findIndex(x => m![2].startsWith(x.toLowerCase())) + 1
  return real(year(m[3]), month, Number(m[1]))
}

export default function DateField({ value, onChange, min, max, disabled, required, id, name, className, style, compact, ...rest }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState("")
  const [open, setOpen] = useState(false)
  const [cursor, setCursor] = useState("")
  const [pos, setPos] = useState<{ top: number; left: number; sheet: boolean }>({ top: 0, left: 0, sheet: false })
  const [touch, setTouch] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const pop = useRef<HTMLDivElement>(null)

  useEffect(() => { setTouch(window.matchMedia?.("(pointer: coarse)").matches || false) }, [])
  useEffect(() => { if (!error) return; const t = setTimeout(() => setError(""), 3500); return () => clearTimeout(t) }, [error])

  const allowed = (v: string) => (!min || v >= min) && (!max || v <= max)
  const emit = (v: string) => { if (v !== value) onChange({ target: { value: v }, currentTarget: { value: v } }) }

  const commit = () => {
    if (draft === null) return
    const text = draft.trim()
    setDraft(null)
    if (!text) { emit(""); return }
    const v = parseTypedDate(text, activeCompanyToday())
    if (!v) setError("Type a date such as 26 Dec 2026 or 26-12-2026")
    else if (!allowed(v)) setError(`Choose a date ${min ? "from " + showDate(min) : ""}${max ? " up to " + showDate(max) : ""}`)
    else { setError(""); emit(v) }
  }

  const openCalendar = () => {
    if (disabled) return
    commit()
    let start = value || activeCompanyToday()
    if (min && start < min) start = min
    if (max && start > max) start = max
    setCursor(start)
    setOpen(true)
  }
  const close = () => { setOpen(false); if (!touch) input.current?.focus() }
  const pick = (v: string) => { if (!allowed(v)) return; setDraft(null); setError(""); emit(v); close() }

  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const r = box.current!.getBoundingClientRect()
      const sheet = window.innerWidth < 560
      const h = pop.current?.offsetHeight || 340, w = 288
      const top = r.bottom + h + 8 > window.innerHeight && r.top - h - 8 > 0 ? r.top - h - 6 : r.bottom + 6
      setPos({ top: Math.max(8, Math.min(top, window.innerHeight - h - 8)), left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), sheet })
    }
    place()
    const outside = (e: MouseEvent) => {
      if (!pop.current?.contains(e.target as Node) && !box.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener("resize", place)
    window.addEventListener("scroll", place, true)
    document.addEventListener("mousedown", outside)
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); document.removeEventListener("mousedown", outside) }
  }, [open])

  // keyboard focus follows the highlighted day
  useEffect(() => { if (open) pop.current?.querySelector<HTMLButtonElement>(`[data-d="${cursor}"]`)?.focus() }, [open, cursor])

  const [cy, cm] = (cursor || activeCompanyToday()).split("-").map(Number)
  const first = (new Date(Date.UTC(cy, cm - 1, 1)).getUTCDay() + 6) % 7
  const count = new Date(Date.UTC(cy, cm, 0)).getUTCDate()
  const goMonth = (y: number, m: number) => {
    const d = new Date(Date.UTC(y, m - 1, 1))
    const yy = d.getUTCFullYear(), mm = d.getUTCMonth() + 1
    setCursor(iso(yy, mm, Math.min(Number(cursor.slice(8)), new Date(Date.UTC(yy, mm, 0)).getUTCDate())))
  }
  const thisYear = Number(activeCompanyToday().slice(0, 4))
  const years = Array.from({ length: Math.max(thisYear + 10, cy) - Math.min(2000, cy) + 1 }, (_, i) => Math.min(2000, cy) + i)

  const onGridKey = (e: React.KeyboardEvent) => {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close() }
    else if (step[e.key] && (e.target as HTMLElement).dataset.d) { e.preventDefault(); setCursor(addDays(cursor, step[e.key])) }
  }

  const sel: CSSProperties = { background: "var(--bg)", color: "var(--text)", border: "1px solid var(--border)", borderRadius: 8, padding: "5px 6px", fontSize: 13, fontWeight: 600, cursor: "pointer" }
  const nav: CSSProperties = { ...sel, width: 32, height: 32, padding: 0, fontSize: 16 }
  const link: CSSProperties = { background: "none", border: "none", color: "var(--primary)", fontWeight: 600, fontSize: 13, cursor: "pointer", padding: "6px 8px" }

  return (
    <span ref={box} style={{ position: "relative", display: compact ? "inline-block" : "block", width: style?.width ?? (compact ? 150 : "100%"), maxWidth: "100%", minWidth: compact ? 140 : 0, verticalAlign: "middle" }}>
      <input
        {...rest}
        ref={input}
        id={id}
        name={name}
        type="text"
        autoComplete="off"
        className={className}
        disabled={disabled}
        required={required}
        readOnly={touch}
        placeholder="Select date"
        value={draft ?? showDate(value)}
        aria-invalid={!!error}
        title={error || undefined}
        style={{ ...style, width: "100%", boxSizing: "border-box", paddingRight: 34, ...(error ? { borderColor: "var(--danger)" } : {}) }}
        onChange={e => { setDraft(e.target.value); setError("") }}
        onBlur={commit}
        onClick={() => { if (touch) openCalendar() }}
        onKeyDown={e => {
          if (e.key === "Enter") commit()
          else if (e.key === "ArrowDown") { e.preventDefault(); openCalendar() }
          else if (e.key === "Escape") { setDraft(null); setOpen(false) }
        }}
      />
      <button type="button" tabIndex={-1} disabled={disabled} aria-label="Open calendar" onMouseDown={e => e.preventDefault()}
        onClick={() => (open ? close() : openCalendar())}
        style={{ position: "absolute", right: 4, top: "50%", transform: "translateY(-50%)", width: 26, height: 26, minHeight: 0, padding: 0, border: "none", background: "transparent", color: "var(--text-muted)", cursor: disabled ? "default" : "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>
      </button>
      {error && <span role="alert" style={{ position: "absolute", left: 0, top: "100%", zIndex: 20, marginTop: 2, fontSize: 11, color: "var(--danger)", background: "var(--card)", border: "1px solid var(--border)", borderRadius: 6, padding: "3px 6px", whiteSpace: "nowrap" }}>{error}</span>}
      {open && typeof document !== "undefined" && createPortal(
        // stopPropagation: a click in the calendar must not close a dialog underneath
        <div onClick={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()} onKeyDown={onGridKey}>
          {pos.sheet && <div onClick={() => setOpen(false)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 10000 }} />}
          <div ref={pop} role="dialog" aria-label="Choose a date" style={{
            position: "fixed", zIndex: 10001, background: "var(--card)", color: "var(--text)", border: "1px solid var(--border)", boxShadow: "0 12px 32px rgba(0,0,0,0.22)", padding: 12, boxSizing: "border-box",
            ...(pos.sheet ? { left: 0, right: 0, bottom: 0, borderRadius: "16px 16px 0 0", paddingBottom: "calc(12px + env(safe-area-inset-bottom, 0px))" } : { top: pos.top, left: pos.left, width: 288, borderRadius: 12 }),
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
              <button type="button" style={nav} aria-label="Previous month" onClick={() => goMonth(cy, cm - 1)}>‹</button>
              <select aria-label="Month" style={{ ...sel, flex: 1 }} value={cm} onChange={e => goMonth(cy, Number(e.target.value))}>{MONTHS.map((x, i) => <option key={x} value={i + 1}>{x}</option>)}</select>
              <select aria-label="Year" style={{ ...sel, flex: 1 }} value={cy} onChange={e => goMonth(Number(e.target.value), cm)}>{years.map(y => <option key={y} value={y}>{y}</option>)}</select>
              <button type="button" style={nav} aria-label="Next month" onClick={() => goMonth(cy, cm + 1)}>›</button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2, textAlign: "center" }}>
              {DAYS.map(d => <div key={d} style={{ fontSize: 11, fontWeight: 700, color: "var(--text-muted)", padding: "4px 0" }}>{d}</div>)}
              {Array.from({ length: first }, (_, i) => <div key={"b" + i} />)}
              {Array.from({ length: count }, (_, i) => {
                const d = iso(cy, cm, i + 1), on = d === value, today = d === activeCompanyToday(), ok = allowed(d)
                return (
                  <button key={d} type="button" data-d={d} aria-label={showDate(d)} aria-pressed={on} aria-disabled={!ok} tabIndex={d === cursor ? 0 : -1}
                    onClick={() => pick(d)}
                    style={{ height: pos.sheet ? 42 : 34, minHeight: 0, padding: 0, borderRadius: 8, fontSize: 13, cursor: ok ? "pointer" : "default", opacity: ok ? 1 : 0.35,
                      border: today ? "1px solid var(--primary)" : "1px solid transparent", background: on ? "var(--primary)" : "transparent", color: on ? "var(--primary-text)" : "var(--text)", fontWeight: on || today ? 700 : 500 }}>
                    {i + 1}
                  </button>
                )
              })}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", borderTop: "1px solid var(--border)", marginTop: 8, paddingTop: 6 }}>
              <button type="button" style={link} onClick={() => pick(activeCompanyToday())}>Today</button>
              {!required && <button type="button" style={link} onClick={() => { setDraft(null); emit(""); close() }}>Clear</button>}
              <button type="button" style={{ ...link, color: "var(--text-muted)" }} onClick={close}>Close</button>
            </div>
          </div>
        </div>, document.body)}
    </span>
  )
}
