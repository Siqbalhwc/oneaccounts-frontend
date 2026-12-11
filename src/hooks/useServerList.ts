"use client"

// General server-side list: one page of rows plus a separate summary call.
// Search, filters, sorting and paging run in the database; the screen holds one page only.
// Used by Receipts, Payments and Cash Sales.

import { useEffect, useRef, useState } from "react"
import { searchTokens } from "@/lib/searchMatch"

type Opts = {
  supabase: any
  enabled: boolean
  pageFn: string                      // database function returning { total, rows }
  summaryFn: string                   // database function returning the summary object
  filters: Record<string, any>        // extra arguments sent to BOTH functions (kind, dates, status ...)
  search: string
  sort: string
  dir: "asc" | "desc"
  initialPageSize?: number
}

// Typed words become LIKE patterns; % _ and \ typed by the user are matched literally.
const escapeLike = (t: string) => t.replace(/[\\%_]/g, (m) => "\\" + m)
function toPatterns(search: string): string[] | null {
  const tokens = searchTokens(search)
  return tokens.length ? tokens.map((t) => `%${escapeLike(t)}%`) : null
}

export function useServerList(o: Opts) {
  const sbRef = useRef(o.supabase)
  sbRef.current = o.supabase

  const [debounced, setDebounced] = useState(o.search.trim())
  useEffect(() => {
    const t = setTimeout(() => setDebounced(o.search.trim()), 350)
    return () => clearTimeout(t)
  }, [o.search])

  const [pageSize, setPageSize] = useState(o.initialPageSize || 25)
  const [reloadKey, setReloadKey] = useState(0)

  // The page number belongs to one combination of filters; a new combination starts at page 0.
  const filtersKey = JSON.stringify(o.filters)
  const filterKey = JSON.stringify([o.pageFn, filtersKey, debounced, o.sort, o.dir, pageSize])
  const [pg, setPg] = useState({ key: filterKey, page: 0 })
  const page = pg.key === filterKey ? pg.page : 0
  const setPage = (n: number) => setPg({ key: filterKey, page: Math.max(0, n) })

  const [rows, setRows] = useState<any[]>([])
  const [total, setTotal] = useState(0)
  const [summary, setSummary] = useState<any | null>(null)
  const [loading, setLoading] = useState(true)
  const [fetching, setFetching] = useState(false)
  const [error, setError] = useState("")
  const reqPage = useRef(0)
  const reqSummary = useRef(0)

  const patterns = toPatterns(debounced)

  useEffect(() => {
    if (!o.enabled) return
    const my = ++reqPage.current
    setFetching(true)
    setError("")
    sbRef.current
      .rpc(o.pageFn, {
        ...o.filters,
        p_patterns: patterns,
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
  }, [o.enabled, filterKey, page, reloadKey])

  useEffect(() => {
    if (!o.enabled) return
    const my = ++reqSummary.current
    sbRef.current
      .rpc(o.summaryFn, { ...o.filters, p_patterns: patterns })
      .then(({ data }: any) => {
        if (my !== reqSummary.current || !data) return
        setSummary(data)
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o.enabled, o.summaryFn, filtersKey, debounced, reloadKey])

  const reload = () => setReloadKey((k) => k + 1)

  // EXCEL-EXPORT: every row that matches the current search / filters / sort (not only this page), fetched in batches
  const fetchAll = async (progress?: (text: string) => void): Promise<any[]> => {
    const out: any[] = []
    const batch = 200
    for (let i = 0; i < 500; i++) {
      const { data, error: err } = await sbRef.current.rpc(o.pageFn, {
        ...o.filters, p_patterns: patterns, p_sort: o.sort, p_dir: o.dir, p_limit: batch, p_offset: out.length,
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

  return { rows, total, summary, loading, fetching, error, page, setPage, pageSize, setPageSize, reload, fetchAll }
}
