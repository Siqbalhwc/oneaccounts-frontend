"use client"

import { useDocLabels } from "@/hooks/useDocLabels"
import { showDate } from "@/lib/dates"
import { useState, useEffect, useRef, useCallback } from "react"
import { diffLines, diffUpdatedLine, type LineChange } from "@/lib/lineDiff"

// Which changes are shown is decided on the server (src/lib/auditFields.ts).
// Here we only keep a second safety net for technical-looking names.
const HIDDEN_FIELDS = new Set([
  "id", "company_id", "created_by", "updated_by", "deleted_by",
  "created_at", "updated_at",
])
const SHOWN_EXCEPTIONS = new Set(["archived_at", "deleted_at"])
function isHidden(key: string) {
  if (SHOWN_EXCEPTIONS.has(key)) return false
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
  archived_at: "Archived on",
  deleted_at: "Deleted on",
  ntn: "NTN",
  strn: "STRN",
}
const LINE_LABELS: Record<string, string> = {
  description: "Item", qty: "Qty", unit_price: "Rate", total: "Total",
  tax_amount: "Tax", tax_rate: "Tax %", price: "Rate", rate: "Rate", name: "Item",
}
function lineLabel(key: string) {
  return LINE_LABELS[key] || labelFor(key)
}
function labelFor(key: string) {
  if (LABELS[key]) return LABELS[key]
  const s = key.replace(/_/g, " ").trim()
  return s.charAt(0).toUpperCase() + s.slice(1)
}

const KEEP_AS_TEXT = /(code|no|number|phone|mobile|cnic|ntn|strn|reference|ref)$/i

function fmtDate(d: Date) {
  return showDate(d)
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
type Event = { id: string; kind: "created" | "edited" | "deleted"; who: string | null; at: string; changes: Change[]; lines: LineChange[]; summary: string | null }

function whoOf(r: any): string | null {
  return r.changed_by_email || (r.changed_by ? "a team member" : null)
}

export function buildEvents(rows: any[]): Event[] {
  // oldest first; rows saved in the same moment keep their true order by log number
  const asc = [...rows].sort((a, b) => {
    const t = new Date(a.changed_at).getTime() - new Date(b.changed_at).getTime()
    return t !== 0 ? t : Number(a.id) - Number(b.id)
  })
  const groups: any[][] = []
  for (const r of asc) {
    const last = groups[groups.length - 1]
    const prev = last?.[last.length - 1]
    let together = false
    if (prev) {
      if (prev.txid != null && r.txid != null) {
        together = String(prev.txid) === String(r.txid)          // same database transaction = same save
      } else {
        const sameWho = !prev.changed_by || !r.changed_by || prev.changed_by === r.changed_by
        const close = Math.abs(new Date(r.changed_at).getTime() - new Date(prev.changed_at).getTime()) <= 10000
        together = sameWho && close                               // older rows without txid
      }
    }
    if (last && together) last.push(r)
    else groups.push([r])
  }

  const events: Event[] = []
  for (const g of groups) {
    const first = g[0]
    const header = g.filter(r => !r.parent_table)
    const lineRows = g.filter(r => r.parent_table)
    const kind: Event["kind"] =
      header.some(r => r.action === "INSERT") ? "created"
      : header.some(r => r.action === "DELETE") ? "deleted"
      : "edited"

    const changes: Change[] = []
    let lines: LineChange[] = []
    let summary: string | null = null

    if (kind === "edited") {
      const map: Record<string, { from: any; to: any }> = {}
      for (const r of header) {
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
      // the document total goes last, after the line changes
      changes.sort((a, b) => (a.key === "total" ? 1 : 0) - (b.key === "total" ? 1 : 0))

      const oldLines = lineRows.filter(r => r.action === "DELETE").map(r => parse(r.old_values)).filter(Boolean)
      const newLines = lineRows.filter(r => r.action === "INSERT").map(r => parse(r.new_values)).filter(Boolean)
      lines = diffLines(oldLines, newLines)
      for (const r of lineRows) {
        if (r.action !== "UPDATE") continue
        const d = diffUpdatedLine(parse(r.old_values) || {}, parse(r.new_values) || {})
        if (d) lines.push(d)
      }
      if (changes.length === 0 && lines.length === 0) continue
    } else if (kind === "created") {
      const ins = lineRows.filter(r => r.action === "INSERT").map(r => parse(r.new_values)).filter(Boolean)
      const head = header.find(r => r.action === "INSERT")
      const hv: any = {}
      for (const r of header) {                       // the final total of the save (a later update overrides the insert)
        const v = parse(r.new_values) || {}
        if (v.total !== undefined) hv.total = v.total
        if (v.amount !== undefined) hv.amount = v.amount
      }
      void head
      const total = hv.total ?? hv.amount ?? (ins.length ? ins.reduce((t: number, l: any) => t + (Number(l.total) || 0), 0) : null)
      const parts: string[] = []
      if (ins.length) parts.push(`${ins.length} line${ins.length === 1 ? "" : "s"}`)
      if (total !== null && total !== undefined && total !== "") parts.push(`Total ${fmtValue("total", total)}`)
      summary = parts.length ? parts.join(" · ") : null
    }

    events.push({
      id: String(first.id),
      kind,
      who: g.map(whoOf).find(Boolean) || null,
      at: first.changed_at,
      changes,
      lines,
      summary,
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
  const dl = useDocLabels() // STAGE-B
  LABELS.ntn = dl.reg1 || "Registration 1"
  LABELS.strn = dl.reg2 || "Registration 2"
  const [rows, setRows] = useState<any[]>([])
  const [next, setNext] = useState<number | null>(null)
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const boxRef = useRef<HTMLDivElement | null>(null)

  const load = useCallback(async (before: number | null, reset: boolean) => {
    if (!tableName || !recordId) return
    setLoading(true)
    setFailed(false)
    try {
      const qs = new URLSearchParams({ tableName, recordId, paged: "1", limit: "20" })
      if (before) qs.set("before", String(before))
      const res = await fetch(`/api/audit-logs?${qs.toString()}`)
      const data = await res.json()
      const got = Array.isArray(data?.rows) ? data.rows : []
      setRows(prev => (reset ? got : [...prev, ...got]))
      setNext(typeof data?.next === "number" ? data.next : null)
      if (data?.error) setFailed(true)
    } catch {
      setFailed(true)
    }
    setLoading(false)
    setLoaded(true)
  }, [tableName, recordId])

  // Load only when the history area comes into view (saves time when the form opens)
  useEffect(() => {
    setRows([]); setNext(null); setLoaded(false)
    const el = boxRef.current
    if (!el || typeof IntersectionObserver === "undefined") { load(null, true); return }
    const io = new IntersectionObserver((entries) => {
      if (entries.some(e => e.isIntersecting)) { io.disconnect(); load(null, true) }
    }, { rootMargin: "200px" })
    io.observe(el)
    return () => io.disconnect()
  }, [tableName, recordId, load])

  const events = buildEvents(rows)

  return (
    <div ref={boxRef} style={{ fontSize: 13 }}>
      {!loaded && loading && <p style={{ padding: 12, color: "var(--text-muted)" }}>Loading history…</p>}
      {loaded && failed && events.length === 0 && (
        <p style={{ padding: 12, color: "var(--danger)" }}>Could not load history. Please refresh the page.</p>
      )}
      {loaded && !failed && events.length === 0 && next === null && (
        <p style={{ padding: 12, color: "var(--text-muted)" }}>No changes recorded yet.</p>
      )}

      {events.map((ev) => {
        const verb = ev.kind === "created" ? "Created" : ev.kind === "deleted" ? "Deleted" : "Edited"
        return (
          <div key={ev.id} style={{ borderBottom: "1px solid var(--border)", padding: "10px 0" }}>
            <div style={{ color: "var(--text)" }}>
              <strong>{verb}</strong>
              {ev.who && <> by <strong>{ev.who}</strong></>}
              <span style={{ color: "var(--text-muted)" }}> · {fmtDateTime(ev.at)}</span>
            </div>
            {ev.summary && (
              <div style={{ marginTop: 6, color: "var(--text-soft)" }}>{ev.summary}</div>
            )}
            {(ev.lines.length > 0 || ev.changes.length > 0) && (
              <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 3 }}>
                {ev.lines.map((l, i) => (
                  <div key={`l${i}`} style={{ color: "var(--text-soft)" }}>
                    <strong style={{ color: "var(--text)" }}>
                      {l.kind === "removed"
                        ? `${l.label} (was row ${l.row})`
                        : `${l.row > 0 ? `Row ${l.row}` : "Row"} (${l.label})`}
                    </strong>
                    {": "}
                    {l.kind === "changed" && l.changes.map((c, j) => (
                      <span key={c.key}>
                        {j > 0 && " · "}
                        {lineLabel(c.key)}{" "}
                        <span style={{ color: "var(--text-muted)", textDecoration: "line-through" }}>{fmtValue(c.key, c.from)}</span>
                        {" → "}
                        <strong style={{ color: "var(--text)" }}>{fmtValue(c.key, c.to)}</strong>
                      </span>
                    ))}
                    {l.kind !== "changed" && (
                      <span>
                        <strong style={{ color: l.kind === "removed" ? "var(--danger)" : "var(--success)" }}>
                          {l.kind === "added" ? "added" : "removed"}
                        </strong>
                        {l.info.map(c => <span key={c.key}> · {lineLabel(c.key)} {fmtValue(c.key, c.to)}</span>)}
                      </span>
                    )}
                  </div>
                ))}
                {ev.changes.map((c) => (
                  <div key={c.key} style={{ color: "var(--text-soft)" }}>
                    {c.key === "total" ? "Document total" : labelFor(c.key)}:{" "}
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

      {loaded && next !== null && (
        <div style={{ paddingTop: 10 }}>
          <button
            type="button"
            onClick={() => load(next, false)}
            disabled={loading}
            style={{
              padding: "7px 14px", borderRadius: 8, border: "1px solid var(--border)",
              background: "var(--card, transparent)", color: "var(--text)", fontSize: 13,
              fontWeight: 600, cursor: loading ? "default" : "pointer", fontFamily: "inherit",
            }}
          >
            {loading ? "Loading…" : "Load older history"}
          </button>
        </div>
      )}
    </div>
  )
}
