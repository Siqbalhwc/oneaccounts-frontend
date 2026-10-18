"use client"

import { useState, useEffect } from "react"

// ---------- who ----------
async function resolveUserEmail(userId: string): Promise<string | null> {
  if (userId.includes("@")) return userId
  try {
    const res = await fetch("/api/admin/user-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId }),
    })
    const data = await res.json()
    return data.email || null
  } catch {
    return null
  }
}

// ---------- which fields are worth showing ----------
const HIDDEN_FIELDS = new Set([
  "id", "company_id", "created_by", "updated_by", "deleted_by",
  "created_at", "updated_at", "deleted_at",
])
function isHidden(key: string) {
  return HIDDEN_FIELDS.has(key) || key.endsWith("_id") || key.endsWith("_at")
}

const LABELS: Record<string, string> = {
  total_tax: "Tax",
  total_cogs: "Cost of goods",
  due_date: "Due date",
  invoice_no: "Number",
  qty_on_hand: "Stock quantity",
  opening_qty: "Opening quantity",
  opening_balance: "Opening balance",
  wht_amount: "Withholding tax",
  gross_amount: "Gross amount",
}
function labelFor(key: string) {
  if (LABELS[key]) return LABELS[key]
  const s = key.replace(/_/g, " ").trim()
  return s.charAt(0).toUpperCase() + s.slice(1)
}

const KEEP_AS_TEXT = /(code|no|number|phone|mobile|cnic|ntn|strn|reference|ref)$/i

function fmtDate(d: Date) {
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
}
function fmtDateTime(iso: string) {
  const d = new Date(iso)
  const date = fmtDate(d)
  const time = d.toLocaleTimeString("en-GB", { hour: "numeric", minute: "2-digit", hour12: true })
  return `${date}, ${time}`
}
function fmtValue(key: string, v: any): string {
  if (v === null || v === undefined || v === "") return "empty"
  if (typeof v === "boolean") return v ? "Yes" : "No"
  if (typeof v === "object") return "updated"
  const s = String(v)
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const d = new Date(s)
    if (!isNaN(d.getTime())) return fmtDate(d)
  }
  if (!KEEP_AS_TEXT.test(key) && /^-?\d+(\.\d+)?$/.test(s)) {
    return Number(s).toLocaleString("en-US", { maximumFractionDigits: 2 })
  }
  return s
}

function parse(v: any) {
  if (!v) return null
  if (typeof v === "string") { try { return JSON.parse(v) } catch { return null } }
  return v
}

// ---------- group raw log rows into readable events ----------
type Change = { key: string; from: any; to: any }
type Event = { id: string; kind: "created" | "edited" | "deleted"; who: string | null; at: string; changes: Change[] }

function buildEvents(rows: any[]): Event[] {
  const asc = [...rows].sort(
    (a, b) => new Date(a.changed_at).getTime() - new Date(b.changed_at).getTime()
  )
  const groups: any[][] = []
  for (const r of asc) {
    const last = groups[groups.length - 1]
    const prev = last?.[last.length - 1]
    // Same person, or one of the two entries has no name (database trigger run by a server route)
    const sameWho = prev && (!prev.changed_by || !r.changed_by || prev.changed_by === r.changed_by)
    const close = prev && Math.abs(new Date(r.changed_at).getTime() - new Date(prev.changed_at).getTime()) <= 10000
    if (last && sameWho && close) last.push(r)
    else groups.push([r])
  }

  const events: Event[] = []
  for (const g of groups) {
    const first = g[0]
    const kind: Event["kind"] =
      g.some(r => r.action === "INSERT") ? "created"
      : g.some(r => r.action === "DELETE") ? "deleted"
      : "edited"

    const changes: Change[] = []
    if (kind === "edited") {
      const map: Record<string, { from: any; to: any }> = {}
      for (const r of g) {
        if (r.action !== "UPDATE") continue
        const o = parse(r.old_values) || {}
        const n = parse(r.new_values) || {}
        for (const key of Object.keys(n)) {
          if (isHidden(key)) continue
          if (JSON.stringify(o[key]) === JSON.stringify(n[key])) continue
          if (!map[key]) map[key] = { from: o[key], to: n[key] }
          else map[key].to = n[key]
        }
      }
      for (const [key, v] of Object.entries(map)) {
        if (JSON.stringify(v.from) !== JSON.stringify(v.to)) changes.push({ key, from: v.from, to: v.to })
      }
      // an "edit" that only touched hidden/system fields is not shown
      if (changes.length === 0) continue
    }

    events.push({
      id: String(first.id),
      kind,
      who: g.map(r => r.changed_by).find(Boolean) || null,
      at: first.changed_at,
      changes,
    })
  }
  return events.reverse() // newest first
}

// ---------- screen ----------
export default function RecordHistory({
  tableName,
  recordId,
}: {
  tableName: string
  recordId: string
}) {
  const [events, setEvents] = useState<Event[]>([])
  const [loading, setLoading] = useState(true)
  const [names, setNames] = useState<Record<string, string | null>>({})

  useEffect(() => {
    if (!tableName || !recordId) return
    let cancelled = false
    setLoading(true)

    fetch(
      `/api/audit-logs?tableName=${encodeURIComponent(tableName)}&recordId=${encodeURIComponent(recordId)}`
    )
      .then(res => res.json())
      .then(async (data) => {
        const rows = Array.isArray(data) ? data : []
        const evs = buildEvents(rows)
        const ids = [...new Set(evs.map(e => e.who).filter(Boolean))] as string[]
        const resolved: Record<string, string | null> = {}
        await Promise.all(ids.map(async id => { resolved[id] = await resolveUserEmail(id) }))
        if (cancelled) return
        setEvents(evs)
        setNames(resolved)
        setLoading(false)
      })
      .catch(() => { if (!cancelled) setLoading(false) })

    return () => { cancelled = true }
  }, [tableName, recordId])

  if (loading) return <p style={{ padding: 12, color: "var(--text-muted)" }}>Loading history…</p>
  if (events.length === 0)
    return <p style={{ padding: 12, color: "var(--text-muted)" }}>No changes recorded yet.</p>

  return (
    <div style={{ fontSize: 13 }}>
      {events.map((ev) => {
        const verb = ev.kind === "created" ? "Created" : ev.kind === "deleted" ? "Deleted" : "Edited"
        const who = ev.who ? (names[ev.who] || "a team member") : null
        return (
          <div key={ev.id} style={{ borderBottom: "1px solid var(--border)", padding: "10px 0" }}>
            <div style={{ color: "var(--text)" }}>
              <strong>{verb}</strong>
              {who && <> by <strong>{who}</strong></>}
              <span style={{ color: "var(--text-muted)" }}> · {fmtDateTime(ev.at)}</span>
            </div>
            {ev.changes.length > 0 && (
              <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 3 }}>
                {ev.changes.map((c) => (
                  <div key={c.key} style={{ color: "var(--text-soft)" }}>
                    {labelFor(c.key)}:{" "}
                    <span style={{ color: "var(--text-muted)", textDecoration: "line-through" }}>
                      {fmtValue(c.key, c.from)}
                    </span>
                    {" → "}
                    <strong style={{ color: "var(--text)" }}>{fmtValue(c.key, c.to)}</strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}