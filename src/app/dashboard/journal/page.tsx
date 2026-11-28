"use client"

import { useState, useEffect, useRef } from "react"
import React from "react"
import { createBrowserClient } from "@supabase/ssr"
import { useRouter } from "next/navigation"
import { Plus, Eye, Pencil, ChevronDown, ChevronRight, ChevronLeft, Search, ArrowUpDown, ArrowUp, ArrowDown } from "lucide-react"
import { useRole } from "@/contexts/RoleContext"
import { useCompany } from "@/contexts/CompanyContext"

interface JournalEntry {
  id: number
  entry_no: string
  date: string
  description: string
  lines?: any[]
  total_debit?: number
  total_credit?: number
  source?: string
}

type SortField = "entry_no" | "date" | "description" | "source" | "total_debit" | "total_credit"
type SortDir = "asc" | "desc"

const PAGE_SIZES = [25, 50, 100]

// The database labels an entry posted from the Journal screen "manual_journal"; show it as "Manual".
const sourceLabel = (s?: string) => (s === "manual_journal" ? "Manual" : s)

function SkeletonRow() {
  return (
    <tr>
      {[60, 50, 70, 60, 50, 60, 80].map((w, i) => (
        <td key={i} style={{ padding: "12px 16px" }}>
          <div style={{
            width: `${w}%`,
            height: 12,
            background: "var(--bg-soft)",
            borderRadius: 4,
            animation: "shimmer 1.5s ease-in-out infinite"
          }} />
        </td>
      ))}
    </tr>
  )
}

export default function JournalPage() {
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  const router = useRouter()
  const { role } = useRole()
  const canView = role === "admin" || role === "accountant"
  const canEdit = role === "admin" || role === "accountant"

  const { companyId: ctxCompanyId } = useCompany()
  const [fallbackCompanyId, setFallbackCompanyId] = useState("")
  const companyId = ctxCompanyId || fallbackCompanyId

  const [entries, setEntries] = useState<JournalEntry[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [summary, setSummary] = useState<{ entries: number; debits: number; credits: number } | null>(null)
  const [loading, setLoading] = useState(true)
  const [fetching, setFetching] = useState(false)
  const [errorMsg, setErrorMsg] = useState("")
  const [search, setSearch] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(50)
  const [expandedId, setExpandedId] = useState<number | null>(null)
  const [expandedLines, setExpandedLines] = useState<any[]>([])
  const [loadingLines, setLoadingLines] = useState(false)

  const [sortField, setSortField] = useState<SortField>("date")
  const [sortDir, setSortDir] = useState<SortDir>("desc")
  const requestId = useRef(0)

  // Company id normally comes from the dashboard layout (no extra requests).
  // Only if it is missing do we fall back to looking it up.
  useEffect(() => {
    if (ctxCompanyId) return
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) return
      const { data: roleRow } = await supabase
        .from("user_roles")
        .select("company_id")
        .eq("user_id", user.id)
        .eq("is_active", true)
        .single()
      if (roleRow?.company_id) setFallbackCompanyId(roleRow.company_id)
    })
  }, [ctxCompanyId])

  // Wait for the user to stop typing before searching, and go back to page 1.
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim())
      setPage(0)
    }, 350)
    return () => clearTimeout(t)
  }, [search])

  // Header totals: one lightweight call, independent of paging.
  useEffect(() => {
    if (!role || !canView || !companyId) return
    supabase.rpc("get_journal_summary", { p_company_id: companyId }).then(({ data }) => {
      if (data) {
        setSummary({
          entries: Number(data.entries) || 0,
          debits: Number(data.debits) || 0,
          credits: Number(data.credits) || 0,
        })
      }
    })
  }, [role, canView, companyId])

  // One page of entries (with totals and source) in a single call.
  useEffect(() => {
    if (!role) return
    if (!canView || !companyId) {
      setLoading(false)
      return
    }
    const myRequest = ++requestId.current
    setFetching(true)
    setErrorMsg("")
    supabase
      .rpc("get_journal_page", {
        p_company_id: companyId,
        p_search: debouncedSearch || null,
        p_sort: sortField,
        p_dir: sortDir,
        p_limit: pageSize,
        p_offset: page * pageSize,
      })
      .then(({ data, error }) => {
        if (myRequest !== requestId.current) return // a newer request replaced this one
        if (error || !data) {
          setErrorMsg("Could not load journal entries. Please refresh the page.")
        } else {
          setEntries((data.rows || []) as JournalEntry[])
          setTotalCount(Number(data.total_count) || 0)
        }
        setLoading(false)
        setFetching(false)
      })
  }, [role, canView, companyId, page, pageSize, sortField, sortDir, debouncedSearch])

  const toggleExpand = async (id: number) => {
    if (expandedId === id) {
      setExpandedId(null)
      setExpandedLines([])
      return
    }
    setExpandedId(id)
    setLoadingLines(true)
    const { data } = await supabase
      .from("journal_lines")
      .select("debit, credit, accounts(code, name)")
      .eq("entry_id", id)
      .order("id")
    setExpandedLines(data || [])
    setLoadingLines(false)
  }

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir(prev => prev === "asc" ? "desc" : "asc")
    } else {
      setSortField(field)
      setSortDir("asc")
    }
    setPage(0)
    setExpandedId(null)
  }

  const getSortIcon = (field: SortField) => {
    if (sortField !== field) return <ArrowUpDown size={12} style={{ opacity: 0.5 }} />
    return sortDir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />
  }

  const goToPage = (p: number) => {
    setPage(p)
    setExpandedId(null)
    setExpandedLines([])
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize))
  const firstShown = totalCount === 0 ? 0 : page * pageSize + 1
  const lastShown = Math.min(totalCount, (page + 1) * pageSize)

  const totalEntries = summary ? summary.entries : "…"
  const totalDebits = summary ? summary.debits : 0
  const totalCredits = summary ? summary.credits : 0

  // Shared th/td styles
  const thStyle: React.CSSProperties = {
    padding: "12px 16px",
    background: "var(--card-hover)",
    borderBottom: "1px solid var(--border)",
    fontSize: 12,
    fontWeight: 700,
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    color: "var(--text-muted)",
    whiteSpace: "nowrap",
    userSelect: "none",
  }
  const tdStyle: React.CSSProperties = {
    padding: "12px 16px",
    borderBottom: "1px solid var(--border)",
    fontSize: 13,
    verticalAlign: "middle",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
  }

  const SortTh = ({ field, children, style }: { field: SortField; children: React.ReactNode; style?: React.CSSProperties }) => (
    <th style={{ ...thStyle, ...style }}>
      <button
        onClick={() => handleSort(field)}
        style={{
          background: "none", border: "none", cursor: "pointer",
          font: "inherit", fontSize: 12, fontWeight: 700,
          textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--text-muted)",
          display: "inline-flex", alignItems: "center", gap: 4, padding: 0,
          whiteSpace: "nowrap",
        }}
      >
        {children} {getSortIcon(field)}
      </button>
    </th>
  )

  if (!role) return <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)" }}>Loading...</div>
  if (!canView) {
    return (
      <div style={{ padding: 24, textAlign: "center", color: "var(--text)" }}>
        <h2>Access Denied</h2>
        <p style={{ color: "var(--text-muted)" }}>You do not have permission to view this page.</p>
      </div>
    )
  }

  return (
    <div className="page-wrap" style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        @keyframes shimmer {
          0%   { opacity: 0.4; }
          50%  { opacity: 0.8; }
          100% { opacity: 0.4; }
        }
        .journal-table { width: 100%; border-collapse: collapse; }
        .journal-table tbody tr:last-child td { border-bottom: none; }
        .journal-table tbody tr:hover td { background: var(--card-hover); }
        .btn-icon {
          background: transparent; border: 1.5px solid var(--border);
          color: var(--text-muted); padding: 5px; border-radius: 6px;
          cursor: pointer; display: inline-flex; align-items: center;
          justify-content: center; flex-shrink: 0; line-height: 1;
        }
        .btn-icon:hover { background: var(--card-hover); }
        .search-input {
          width: 100%; height: 38px; border: 1.5px solid var(--border);
          border-radius: 8px; padding: 0 12px 0 36px; font-size: 13px;
          background: var(--card); color: var(--text); outline: none;
          box-sizing: border-box;
        }
        .search-input:focus { border-color: var(--primary); }
        .summary-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
          gap: 12px; margin-bottom: 20px;
        }
        .summary-item {
          background: var(--card); border: 1px solid var(--border);
          border-radius: 12px; padding: 16px;
        }
        .summary-label { font-size: 10px; font-weight: 700; text-transform: uppercase; color: var(--text-muted); margin-bottom: 4px; }
        .summary-value { font-size: 22px; font-weight: 800; color: var(--text); }
        .card {
          background: var(--card); border: 1px solid var(--border);
          border-radius: 12px; overflow: hidden;
          box-shadow: var(--shadow-sm);
        }
        .table-scroll {
          overflow-x: auto;
          -webkit-overflow-scrolling: touch;
          scrollbar-width: thin;
          scrollbar-color: var(--border) transparent;
        }
        .table-scroll::-webkit-scrollbar { height: 4px; }
        .table-scroll::-webkit-scrollbar-thumb { background: var(--border); border-radius: 2px; }
        .journal-table { min-width: 800px; }

        @media (max-width: 480px) {
          .page-wrap { padding: 12px !important; }
          .summary-grid { grid-template-columns: repeat(2, 1fr) !important; }
        }
        .lines-container {
          background: var(--bg-soft);
          margin: 0 16px 8px;
          border-radius: 8px;
          overflow: hidden;
        }
        .lines-header {
          display: grid; grid-template-columns: 1fr 100px 100px;
          padding: 8px 16px; font-size: 9px; font-weight: 700;
          text-transform: uppercase; color: var(--text-muted); background: var(--card-hover);
        }
        .line-item {
          display: grid; grid-template-columns: 1fr 100px 100px;
          padding: 6px 16px; font-size: 12px; border-bottom: 1px solid var(--border);
        }
        .line-item:last-child { border-bottom: none; }
        /* -- Mobile card list: hidden by default (desktop/tablet shows the table) -- */
        .je-cards { display: none; flex-direction: column; gap: 10px; }
        .je-card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; box-shadow: var(--shadow-sm); cursor: pointer; }
        .je-card-top { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
        .je-card-no { font-size: 13px; font-weight: 700; color: var(--primary); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .je-card-date { font-size: 12px; color: var(--text-muted); white-space: nowrap; }
        .je-card-desc { font-size: 14px; color: var(--text); margin-top: 6px; line-height: 1.35; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
        .je-card-meta { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-top: 8px; font-size: 12px; }
        .je-card-source { color: var(--text-muted); }
        .je-card-amt { display: flex; gap: 12px; font-weight: 700; }
        .je-card-foot { display: flex; justify-content: space-between; align-items: center; margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--border); font-size: 12px; color: var(--text-muted); }
        .je-card-lines { margin: 10px 0 0; }
        .je-card-lines .lines-header, .je-card-lines .line-item { grid-template-columns: 1fr 84px 84px; padding: 6px 10px; gap: 6px; }
        .je-card-lines .line-item { font-size: 11px; }
        .je-card-empty { text-align: center; color: var(--text-muted); padding: 32px 16px; background: var(--card); border: 1px solid var(--border); border-radius: 12px; }


        .je-pager { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-top: 14px; font-size: 13px; color: var(--text-muted); }
        .je-pager-controls { display: flex; align-items: center; gap: 10px; }
        .je-pager-select { height: 34px; border: 1.5px solid var(--border); border-radius: 8px; background: var(--card); color: var(--text); font-size: 13px; padding: 0 8px; }
        .je-pager-page { white-space: nowrap; color: var(--text); }
        .btn-icon:disabled { opacity: 0.4; cursor: not-allowed; }
        @media (max-width: 480px) { .je-pager { justify-content: center; } }

        /* -- Below 640px: switch from horizontal-scroll table to stacked cards -- */
        @media (max-width: 640px) {
          .desktop-table { display: none; }
          .je-cards { display: flex; }
          .summary-grid { grid-template-columns: 1fr 1fr !important; }
          .summary-item:first-child { grid-column: 1 / -1; }
          .summary-item { padding: 12px; }
        }
      `}</style>

      <div className="oa-list-header">
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>📓 Journal Entries</h1>
          <p style={{ color: "var(--text-muted)", fontSize: 13, margin: 0 }}>{canEdit ? "Manage double‑entry transactions" : "View journal entries"}</p>
        </div>
        {canEdit && (
          <button className="oa-btn oa-btn-primary" onClick={() => router.push("/dashboard/journal/new")}>
            <Plus size={16} /> New Entry
          </button>
        )}
      </div>

      <div className="summary-grid">
        <div className="summary-item"><div className="summary-label">Total Entries</div><div className="summary-value">{totalEntries}</div></div>
        <div className="summary-item"><div className="summary-label">Total Debits</div><div className="summary-value" style={{ color: "#EF4444" }}>{summary ? `PKR ${totalDebits.toLocaleString()}` : "…"}</div></div>
        <div className="summary-item"><div className="summary-label">Total Credits</div><div className="summary-value" style={{ color: "#10B981" }}>{summary ? `PKR ${totalCredits.toLocaleString()}` : "…"}</div></div>
      </div>

      <div style={{ position: "relative", marginBottom: 16, maxWidth: 320 }}>
        <Search size={16} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
        <input className="search-input" placeholder="Search by entry number, description, or source..." value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      {errorMsg && (
        <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, padding: "10px 14px", marginBottom: 12, fontSize: 13, color: "#EF4444" }}>{errorMsg}</div>
      )}

      <div className="card desktop-table" style={{ opacity: fetching && !loading ? 0.6 : 1, transition: "opacity 0.15s" }}>
        <div className="table-scroll">
          <table className="journal-table">
            <colgroup>
              <col style={{ width: 30 }} />   {/* Chevron */}
              <col style={{ width: 100 }} />  {/* Date */}
              <col style={{ width: 190 }} />  {/* Entry # */}
              <col />                         {/* Description */}
              <col style={{ width: 130 }} />  {/* Source */}
              <col style={{ width: 110 }} />  {/* Debit */}
              <col style={{ width: 110 }} />  {/* Credit */}
              <col style={{ width: 50 }} />   {/* Actions */}
            </colgroup>
            <thead>
              <tr>
                <th style={thStyle}></th>
                <SortTh field="date">Date</SortTh>
                <SortTh field="entry_no">Entry #</SortTh>
                <SortTh field="description" style={{ textAlign: "left" }}>Description</SortTh>
                <SortTh field="source" style={{ textAlign: "left" }}>Source</SortTh>
                <SortTh field="total_debit" style={{ textAlign: "right" }}>Debit</SortTh>
                <SortTh field="total_credit" style={{ textAlign: "right" }}>Credit</SortTh>
                <th style={thStyle}></th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                [1, 2, 3, 4, 5].map(i => <SkeletonRow key={i} />)
              ) : entries.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ ...tdStyle, textAlign: "center", color: "var(--text-muted)", padding: 40 }}>
                    No journal entries found. {canEdit && 'Click "New Entry" to create one.'}
                  </td>
                </tr>
              ) : (
                entries.map((je) => {
                  const isExpanded = expandedId === je.id
                  return (
                    <React.Fragment key={je.id}>
                      <tr onClick={() => toggleExpand(je.id)} style={{ cursor: "pointer" }}>
                        <td style={tdStyle}>
                          {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        </td>
                        <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>{je.date}</td>
                        <td title={je.entry_no} style={{ ...tdStyle, fontWeight: 600, color: "var(--primary)", maxWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{je.entry_no}</td>
                        <td style={{ ...tdStyle, maxWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{je.description || "—"}</td>
                        <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>{sourceLabel(je.source) || "—"}</td>
                        <td style={{ ...tdStyle, textAlign: "right", whiteSpace: "nowrap", color: "#EF4444", fontWeight: 600 }}>
                          {(je.total_debit ?? 0) > 0 ? `PKR ${(je.total_debit ?? 0).toLocaleString()}` : "—"}
                        </td>
                        <td style={{ ...tdStyle, textAlign: "right", whiteSpace: "nowrap", color: "#10B981", fontWeight: 600 }}>
                          {(je.total_credit ?? 0) > 0 ? `PKR ${(je.total_credit ?? 0).toLocaleString()}` : "—"}
                        </td>
                        <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>
                          {canEdit && je.source === "manual_journal" && (
                            <button
                              className="btn-icon"
                              onClick={(e) => { e.stopPropagation(); router.push(`/dashboard/journal/${je.id}/edit`) }}
                              title="Edit entry"
                            >
                              <Pencil size={13} />
                            </button>
                          )}
                          <button
                            className="btn-icon"
                            onClick={(e) => { e.stopPropagation(); router.push(`/dashboard/journal/${je.id}`) }}
                            title="View details"
                          >
                            <Eye size={13} />
                          </button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr>
                          <td colSpan={8} style={{ padding: 0 }}>
                            <div className="lines-container">
                              <div className="lines-header">
                                <span>Account</span>
                                <span style={{ textAlign: "right" }}>Debit</span>
                                <span style={{ textAlign: "right" }}>Credit</span>
                              </div>
                              {loadingLines ? (
                                <div className="line-item"><span style={{ color: "var(--text-muted)" }}>Loading…</span></div>
                              ) : expandedLines.length === 0 ? (
                                <div className="line-item"><span style={{ color: "var(--text-muted)" }}>No lines found.</span></div>
                              ) : (
                                expandedLines.map((l, idx) => (
                                  <div key={idx} className="line-item">
                                    <span style={{ color: "var(--text)" }}>{l.accounts?.code} – {l.accounts?.name}</span>
                                    <span style={{ textAlign: "right", color: l.debit > 0 ? "#EF4444" : "var(--text-muted)", fontWeight: l.debit > 0 ? 600 : 400 }}>
                                      {l.debit > 0 ? `PKR ${l.debit.toLocaleString()}` : "—"}
                                    </span>
                                    <span style={{ textAlign: "right", color: l.credit > 0 ? "#10B981" : "var(--text-muted)", fontWeight: l.credit > 0 ? 600 : 400 }}>
                                      {l.credit > 0 ? `PKR ${l.credit.toLocaleString()}` : "—"}
                                    </span>
                                  </div>
                                ))
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      {/* -- MOBILE: card list, shown instead of the table below 640px -- */}
      <div className="je-cards" style={{ opacity: fetching && !loading ? 0.6 : 1, transition: "opacity 0.15s" }}>
        {loading ? (
          [1, 2, 3, 4].map(i => (
            <div className="je-card" key={i}>
              <div style={{ width: "55%", height: 14, background: "var(--bg-soft)", borderRadius: 4, animation: "shimmer 1.5s ease-in-out infinite", marginBottom: 8 }} />
              <div style={{ width: "35%", height: 12, background: "var(--bg-soft)", borderRadius: 4, animation: "shimmer 1.5s ease-in-out infinite" }} />
            </div>
          ))
        ) : entries.length === 0 ? (
          <div className="je-card-empty">No journal entries found.</div>
        ) : (
          entries.map((je) => {
            const isExpanded = expandedId === je.id
            return (
              <div key={je.id} className="je-card" onClick={() => toggleExpand(je.id)}>
                <div className="je-card-top">
                  <div className="je-card-no" title={je.entry_no}>{je.entry_no}</div>
                  <div className="je-card-date">{je.date}</div>
                </div>
                <div className="je-card-desc">{je.description || "--"}</div>
                <div className="je-card-meta">
                  <span className="je-card-source">{sourceLabel(je.source) || "--"}</span>
                  <span className="je-card-amt">
                    <span style={{ color: "#EF4444" }}>Dr {(je.total_debit ?? 0) > 0 ? (je.total_debit ?? 0).toLocaleString() : "--"}</span>
                    <span style={{ color: "#10B981" }}>Cr {(je.total_credit ?? 0) > 0 ? (je.total_credit ?? 0).toLocaleString() : "--"}</span>
                  </span>
                </div>
                <div className="je-card-foot">
                  <span>{isExpanded ? "Hide lines" : "Show lines"}</span>
                  <span style={{ display: "inline-flex", gap: 4 }}>
                  {canEdit && je.source === "manual_journal" && (
                    <button
                      className="btn-icon"
                      onClick={(e) => { e.stopPropagation(); router.push(`/dashboard/journal/${je.id}/edit`) }}
                      title="Edit entry"
                    >
                      <Pencil size={13} />
                    </button>
                  )}
                  <button
                    className="btn-icon"
                    onClick={(e) => { e.stopPropagation(); router.push(`/dashboard/journal/${je.id}`) }}
                    title="View details"
                  >
                    <Eye size={13} />
                  </button>
                  </span>
                </div>
                {isExpanded && (
                  <div className="lines-container je-card-lines" onClick={(e) => e.stopPropagation()}>
                    <div className="lines-header">
                      <span>Account</span>
                      <span style={{ textAlign: "right" }}>Debit (PKR)</span>
                      <span style={{ textAlign: "right" }}>Credit (PKR)</span>
                    </div>
                    {loadingLines ? (
                      <div className="line-item"><span style={{ color: "var(--text-muted)" }}>Loading...</span></div>
                    ) : expandedLines.length === 0 ? (
                      <div className="line-item"><span style={{ color: "var(--text-muted)" }}>No lines found.</span></div>
                    ) : (
                      expandedLines.map((l, idx) => (
                        <div key={idx} className="line-item">
                          <span style={{ color: "var(--text)" }}>{l.accounts?.code} - {l.accounts?.name}</span>
                          <span style={{ textAlign: "right", color: l.debit > 0 ? "#EF4444" : "var(--text-muted)", fontWeight: l.debit > 0 ? 600 : 400 }}>
                            {l.debit > 0 ? l.debit.toLocaleString() : "--"}
                          </span>
                          <span style={{ textAlign: "right", color: l.credit > 0 ? "#10B981" : "var(--text-muted)", fontWeight: l.credit > 0 ? 600 : 400 }}>
                            {l.credit > 0 ? l.credit.toLocaleString() : "--"}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>

      {!loading && totalCount > 0 && (
        <div className="je-pager">
          <span className="je-pager-info">Showing {firstShown}–{lastShown} of {totalCount}</span>
          <div className="je-pager-controls">
            <select
              className="je-pager-select"
              value={pageSize}
              onChange={(e) => { setPageSize(Number(e.target.value)); setPage(0); setExpandedId(null) }}
              aria-label="Rows per page"
            >
              {PAGE_SIZES.map(n => <option key={n} value={n}>{n} per page</option>)}
            </select>
            <button className="btn-icon" disabled={page === 0 || fetching} onClick={() => goToPage(page - 1)} title="Previous page" aria-label="Previous page">
              <ChevronLeft size={16} />
            </button>
            <span className="je-pager-page">Page {page + 1} of {totalPages}</span>
            <button className="btn-icon" disabled={page + 1 >= totalPages || fetching} onClick={() => goToPage(page + 1)} title="Next page" aria-label="Next page">
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}