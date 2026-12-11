"use client"

// Server-side list for Sales Invoices and Bills.
// Search, date range, status, sorting and paging all run in the database
// (get_doc_list_page / get_doc_list_summary), so the screen only ever holds one page.

import { useEffect, useRef, useState } from "react"
import { searchTokens } from "@/lib/searchMatch"

export type DocListSummary = {
  base_count: number
  status_counts: Record<string, number>
  overdue_count: number
  total: number
  sum_total: number
  unpaid_count: number
  unpaid_amount: number
}

type Opts = {
  supabase: any
  docType: "sale" | "purchase"
  enabled: boolean
  search: string
  from: string            // "" = no start date
  to: string              // "" = no end date
  status: string          // "all" | "__overdue" | exact status
  today: string           // local date, YYYY-MM-DD
  sort: string            // invoice_no | date | party | total | status
  dir: "asc" | "desc"
  initialPageSize?: number
}

// Typed words become LIKE patterns; % _ and \ typed by the user are matched literally.
const escapeLike = (t: string) => t.replace(/[\\%_]/g, (m) => "\\" + m)
function toPatterns(search: string): string[] | null {
  const tokens = searchTokens(search)
  return tokens.length ? tokens.map((t) => `%${escapeLike(t)}%`) : null
}

export function useDocList(o: Opts) {
  const sbRef = useRef(o.supabase)
  sbRef.current = o.supabase

  const [debounced, setDebounced] = useState(o.search.trim())
  useEffect(() => {
    const t = setTimeout(() => setDebounced(o.search.trim()), 350)
    return () => clearTimeout(t)
  }, [o.search])

  const [pageSize, setPageSizeState] = useState(o.initialPageSize || 25)
  // The page number belongs to one combination of filters; a new combination starts at page 0.
  const filterKey = JSON.stringify([o.docType, debounced, o.from, o.to, o.status, o.sort, o.dir, pageSize])
  const [pg, setPg] = useState({ key: filterKey, page: 0 })
  const page = pg.key === filterKey ? pg.page : 0
  const setPage = (n: number) => setPg({ key: filterKey, page: Math.max(0, n) })
  const setPageSize = (n: number) => setPageSizeState(n)

  const [rows, setRows] = useState<any[]>([])
  const [total, setTotal] = useState(0)
  const [summary, setSummary] = useState<DocListSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [fetching, setFetching] = useState(false)
  const [error, setError] = useState("")
  const reqPage = useRef(0)
  const reqSummary = useRef(0)

  const patterns = toPatterns(debounced)
  const statusArg = o.status === "all" ? null : o.status

  // One page of rows
  useEffect(() => {
    if (!o.enabled) return
    const my = ++reqPage.current
    setFetching(true)
    setError("")
    sbRef.current
      .rpc("get_doc_list_page", {
        p_type: o.docType,
        p_patterns: patterns,
        p_from: o.from || null,
        p_to: o.to || null,
        p_status: statusArg,
        p_today: o.today,
        p_sort: o.sort,
        p_dir: o.dir,
        p_limit: pageSize,
        p_offset: page * pageSize,
      })
      .then(({ data, error: err }: any) => {
        if (my !== reqPage.current) return // a newer request replaced this one
        if (err || !data) setError("Could not load the list. Please refresh the page.")
        else {
          setRows((data.rows || []) as any[])
          setTotal(Number(data.total) || 0)
        }
        setLoading(false)
        setFetching(false)
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o.enabled, filterKey, page, o.today])

  // Counts and totals: depend on the filters only, not on the page
  useEffect(() => {
    if (!o.enabled) return
    const my = ++reqSummary.current
    sbRef.current
      .rpc("get_doc_list_summary", {
        p_type: o.docType,
        p_patterns: patterns,
        p_from: o.from || null,
        p_to: o.to || null,
        p_status: statusArg,
        p_today: o.today,
      })
      .then(({ data }: any) => {
        if (my !== reqSummary.current || !data) return
        setSummary(data as DocListSummary)
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o.enabled, o.docType, debounced, o.from, o.to, o.status, o.today])

  // EXCEL-EXPORT: every row that matches the current search / dates / status / sort (not only this page), fetched in batches
  const fetchAll = async (progress?: (text: string) => void): Promise<any[]> => {
    const out: any[] = []
    const batch = 200
    for (let i = 0; i < 500; i++) {
      const { data, error: err } = await sbRef.current.rpc("get_doc_list_page", {
        p_type: o.docType, p_patterns: patterns, p_from: o.from || null, p_to: o.to || null,
        p_status: statusArg, p_today: o.today, p_sort: o.sort, p_dir: o.dir, p_limit: batch, p_offset: out.length,
      })
      if (err || !data) throw new Error("Could not load the rows for export")
      const got = (data.rows || []) as any[]
      out.push(...got)
      const all = Number(data.total) || 0
      progress?.(`Exporting ${out.length} / ${all}...`)
      if (got.length === 0 || out.length >= all) break
    }
    return out
  }

  return { rows, total, summary, loading, fetching, error, page, setPage, pageSize, setPageSize, fetchAll }
}
