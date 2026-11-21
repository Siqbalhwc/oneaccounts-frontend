"use client"
// Searchable account selector - replaces the plain <select> of GL accounts.
// Type any part of the code or the name ("514", "rent", "bank hbl"); every word must match.
// Keyboard: Arrow keys, Enter to choose, Esc to close. Colours come from theme variables only.
import { useState, useRef, useEffect, useMemo, useCallback, type CSSProperties } from "react"
import { filterAccounts, searchTokens, type AccountLike } from "@/lib/searchMatch"

type Props = {
  accounts: AccountLike[]
  value: string | number | null | undefined
  onChange: (id: string) => void          // "" when cleared
  placeholder?: string                    // also the text of the "none" row
  className?: string                      // reuse the page's own select/input class so it looks the same
  style?: CSSProperties
  disabled?: boolean
  allowClear?: boolean
  id?: string
}

const labelOf = (a?: AccountLike | null) => (a ? `${a.code ? a.code + " – " : ""}${a.name ?? ""}` : "")

function Highlight({ text, tokens }: { text: string; tokens: string[] }) {
  if (tokens.length === 0 || !text) return <>{text}</>
  const escaped = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  const parts = text.split(new RegExp("(" + escaped.join("|") + ")", "ig"))
  return (
    <>
      {parts.map((p, i) =>
        tokens.some((t) => p.toLowerCase() === t)
          ? <span key={i} style={{ color: "var(--primary)", fontWeight: 700 }}>{p}</span>
          : <span key={i}>{p}</span>
      )}
    </>
  )
}

export default function AccountPicker({
  accounts, value, onChange, placeholder = "Select account...", className, style, disabled, allowClear = true, id,
}: Props) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [active, setActive] = useState(0)
  const [rect, setRect] = useState<{ left: number; top: number; width: number; up: boolean } | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  const selected = useMemo(
    () => accounts.find((a) => String(a.id) === String(value ?? "")) || null,
    [accounts, value]
  )
  const tokens = useMemo(() => searchTokens(query), [query])
  const results = useMemo(() => filterAccounts(accounts, query), [accounts, query])
  // Row 0 is the "none" row when clearing is allowed
  const rows = useMemo(() => (allowClear ? [null, ...results] : results) as (AccountLike | null)[], [allowClear, results])

  const measure = useCallback(() => {
    const el = inputRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    const room = window.innerHeight - r.bottom
    setRect({ left: r.left, top: room < 260 && r.top > room ? r.top : r.bottom, width: Math.max(r.width, 260), up: room < 260 && r.top > room })
  }, [])

  const openList = () => {
    if (disabled) return
    measure()
    setQuery("")
    setActive(0)
    setOpen(true)
  }
  const close = () => { setOpen(false); setQuery("") }
  const choose = (a: AccountLike | null) => { onChange(a ? String(a.id) : ""); close() }

  // Keep the list attached to the box while the page scrolls or resizes
  useEffect(() => {
    if (!open) return
    const on = () => measure()
    window.addEventListener("scroll", on, true)
    window.addEventListener("resize", on)
    return () => { window.removeEventListener("scroll", on, true); window.removeEventListener("resize", on) }
  }, [open, measure])

  // Click outside closes
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (inputRef.current?.contains(t) || listRef.current?.contains(t)) return
      close()
    }
    document.addEventListener("mousedown", onDown)
    return () => document.removeEventListener("mousedown", onDown)
  }, [open])

  // Keep the highlighted row in view
  useEffect(() => {
    if (!open) return
    listRef.current?.querySelector<HTMLElement>(`[data-row="${active}"]`)?.scrollIntoView({ block: "nearest" })
  }, [active, open])

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "Enter") { e.preventDefault(); openList() }
      return
    }
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(i + 1, rows.length - 1)) }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)) }
    else if (e.key === "Enter") { e.preventDefault(); if (rows.length) choose(rows[Math.min(active, rows.length - 1)]) }
    else if (e.key === "Escape") { e.preventDefault(); close() }
    else if (e.key === "Tab") close()
  }

  return (
    <>
      <input
        ref={inputRef}
        id={id}
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        autoComplete="off"
        disabled={disabled}
        className={className}
        style={{ width: "100%", textOverflow: "ellipsis", ...style }}
        value={open ? query : labelOf(selected)}
        placeholder={open && selected ? labelOf(selected) : placeholder}
        onFocus={(e) => { openList(); e.currentTarget.select() }}
        onClick={() => { if (!open) openList() }}
        onChange={(e) => { setQuery(e.target.value); setActive(allowClear ? 1 : 0); if (!open) setOpen(true) }}
        onKeyDown={onKeyDown}
      />
      {open && rect && (
        <div
          ref={listRef}
          role="listbox"
          style={{
            position: "fixed", left: rect.left, width: rect.width, zIndex: 1200,
            ...(rect.up ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.top + 4 }),
            maxHeight: 260, overflowY: "auto", background: "var(--card)", color: "var(--text)",
            border: "1px solid var(--border-strong)", borderRadius: 10, boxShadow: "var(--shadow-lg)", padding: 4,
          }}
        >
          {rows.map((a, i) => {
            const isActive = i === active
            const isSelected = a ? String(a.id) === String(value ?? "") : !selected
            return (
              <div
                key={a ? String(a.id) : "__none"}
                role="option"
                aria-selected={isSelected}
                data-row={i}
                onMouseDown={(e) => { e.preventDefault(); choose(a) }}
                onMouseEnter={() => setActive(i)}
                style={{
                  display: "flex", alignItems: "baseline", gap: 8, padding: "8px 10px", borderRadius: 7, cursor: "pointer", fontSize: 13,
                  background: isActive ? "var(--card-hover)" : "transparent",
                  borderLeft: isSelected ? "3px solid var(--primary)" : "3px solid transparent",
                }}
              >
                {a ? (
                  <>
                    <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 600, minWidth: 54, color: "var(--text-muted)" }}>
                      <Highlight text={String(a.code ?? "")} tokens={tokens} />
                    </span>
                    <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      <Highlight text={String(a.name ?? "")} tokens={tokens} />
                    </span>
                    {a.type ? <span style={{ fontSize: 11, color: "var(--text-soft)" }}>{a.type}</span> : null}
                  </>
                ) : (
                  <span style={{ color: "var(--text-soft)" }}>{placeholder}</span>
                )}
              </div>
            )
          })}
          {results.length === 0 && (
            <div style={{ padding: "10px 12px", fontSize: 13, color: "var(--text-muted)" }}>
              No account matches “{query}”
            </div>
          )}
        </div>
      )}
    </>
  )
}
