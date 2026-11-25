"use client"

import { ChevronLeft, ChevronRight } from "lucide-react"

// Page controls for server-side lists. Colours come only from theme variables.
type Props = {
  page: number            // 0-based
  pageSize: number
  total: number
  fetching?: boolean
  onPage: (page: number) => void
  onPageSize: (size: number) => void
}

export default function ListPager({ page, pageSize, total, fetching, onPage, onPageSize }: Props) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const first = total === 0 ? 0 : page * pageSize + 1
  const last = Math.min(total, (page + 1) * pageSize)
  const btn: React.CSSProperties = {
    display: "inline-flex", alignItems: "center", justifyContent: "center",
    width: 36, height: 36, padding: 0, boxSizing: "border-box", borderRadius: 8, border: "1.5px solid var(--border)",
    background: "var(--card)", color: "var(--text)", cursor: "pointer", flexShrink: 0,
  }
  return (
    <div style={{
      display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between",
      gap: 10, marginTop: 14, fontSize: 13, color: "var(--text-muted)",
    }}>
      <label style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
        Rows per page
        <select
          value={pageSize}
          onChange={(e) => onPageSize(Number(e.target.value))}
          aria-label="Rows per page"
          style={{ height: 34, borderRadius: 8, border: "1.5px solid var(--border)", background: "var(--card)", color: "var(--text)", padding: "0 8px" }}
        >
          {[25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      <div style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
        <span style={{ fontVariantNumeric: "tabular-nums" }}>
          {first}–{last} of {total}{fetching ? " …" : ""}
        </span>
        <button type="button" style={{ ...btn, opacity: page === 0 || fetching ? 0.5 : 1 }}
          disabled={page === 0 || fetching} onClick={() => onPage(page - 1)} aria-label="Previous page" title="Previous page">
          <ChevronLeft size={16} />
        </button>
        <button type="button" style={{ ...btn, opacity: page + 1 >= totalPages || fetching ? 0.5 : 1 }}
          disabled={page + 1 >= totalPages || fetching} onClick={() => onPage(page + 1)} aria-label="Next page" title="Next page">
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  )
}
