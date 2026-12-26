"use client"

import { showDate } from "@/lib/dates"
import { fmtQty } from "@/lib/format-number"
import { useState, useEffect } from "react"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
import Cur from "@/components/Cur"
import { ilikeOrFilters } from "@/lib/searchMatch"
import { usePersistedState } from "@/hooks/useReportFilters"
import { createBrowserClient } from "@supabase/ssr"
import { useRouter } from "next/navigation"
import { useRole } from "@/contexts/RoleContext"
import { Plus, Edit, Trash2, Eye, ArrowUpDown, ArrowUp, ArrowDown, Search, Upload } from "lucide-react"
import { usePlan } from "@/contexts/PlanContext"
import ActionSlots from "@/components/ActionSlots"
import ColumnPicker from "@/components/ColumnPicker"
import { useColumnPicker } from "@/lib/useColumnPicker"
import ExcelButton from "@/components/ExcelButton"
import { downloadExcel, xToday, type XCol } from "@/lib/excelExport"

// COLUMN-PICKER: the original columns are ON by default (some still only appear when they apply, as before)
const PROD_COLS = [
  { key: "code", label: "Code", defaultOn: true },
  { key: "name", label: "Name", defaultOn: true },
  { key: "alt_name", label: "Alt Name / SKU", defaultOn: true },
  { key: "cost_price", label: "Cost", defaultOn: true },
  { key: "sale_price", label: "Sale", defaultOn: true },
  { key: "opening_qty", label: "Opening", defaultOn: true },
  { key: "total_inflow", label: "Inflow", defaultOn: true },
  { key: "total_outflow", label: "Outflow", defaultOn: true },
  { key: "scrapped", label: "Scrapped", defaultOn: true },
  { key: "qty_on_hand", label: "Closing", defaultOn: true },
  { key: "image", label: "Image", defaultOn: true },
  { key: "category", label: "Category", defaultOn: false },
  { key: "unit", label: "Unit", defaultOn: false },
  { key: "stock_value", label: "Stock value (closing x cost)", defaultOn: false },
  { key: "created_by", label: "Created by", defaultOn: false },
]
const PROD_EXTRA = ["category", "unit", "stock_value", "created_by"]

interface Product {
  id: number
  code: string
  name: string
  category: string | null
  alt_name?: string | null
  cost_price: number
  sale_price: number
  opening_qty: number
  qty_on_hand: number
  unit: string
  total_inflow: number
  total_outflow: number
  total_scrapped?: number
  image_path: string
  created_by?: string | null
  updated_by?: string | null
}

type SortField = "code" | "name" | "cost_price" | "sale_price" | "opening_qty" | "qty_on_hand" | "total_inflow" | "total_outflow"
type SortDir = "asc" | "desc"

function SkeletonRow({ colCount }: { colCount: number }) {
  const widths = [60, 70, 40, 40, 50, 50, 50, 50, 60, 60, 60].slice(0, colCount)
  return (
    <tr>
      {widths.map((w, i) => (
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

export default function StockRegisterPage() {
  const { currency: baseCur } = useBaseCurrency()
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  const router = useRouter()
  const { role, loading: roleLoading } = useRole()
  const { hasFeature } = usePlan()
  const canEdit = role === "admin" || role === "accountant"
  const canView = role === "admin" || role === "accountant"

  const [companyId, setCompanyId] = useState<string>("")
  const [expandedCostId, setExpandedCostId] = useState<number | null>(null)
  const [costBreakdown, setCostBreakdown] = useState<Record<number, any[]>>({})
  const [breakdownLoading, setBreakdownLoading] = useState<Record<number, boolean>>({})

  const toggleCostBreakdown = async (productId: number) => {
    if (expandedCostId === productId) {
      setExpandedCostId(null)
      return
    }
    setExpandedCostId(productId)
    if (!costBreakdown[productId]) {
      setBreakdownLoading(prev => ({ ...prev, [productId]: true }))
      const { data } = await supabase.rpc('get_product_cost_breakdown', {
        p_product_id: productId,
        p_company_id: companyId,
      })
      setCostBreakdown(prev => ({ ...prev, [productId]: data || [] }))
      setBreakdownLoading(prev => ({ ...prev, [productId]: false }))
    }
  }
  // ✅ Defaults to "" (falsy / non-construction) until fetched, so every
  // existing business type behaves exactly as before with zero delay —
  // only once we positively confirm businessType === 'construction' does
  // any label or column change take effect.
  const [businessType, setBusinessType] = useState<string>("")
  const isConstruction = businessType === "construction"

  const [loading, setLoading] = useState(true)
  const [products, setProducts] = useState<Product[]>([])
  const [search, setSearch] = usePersistedState("search", "")
  const [categoryFilter, setCategoryFilter] = usePersistedState<string>("categoryFilter", "")
  const [categories, setCategories] = useState<string[]>([])
  const [page, setPage] = usePersistedState("page", 1)
  const [total, setTotal] = useState(0)
  const pageSize = 25

  // âœ… New: true stock value across ALL products (all pages), separate
  // from the existing per-page "Closing Stock Value" card. null = not
  // yet loaded (card shows "..." briefly instead of a misleading 0).
  const [allProductsValue, setAllProductsValue] = useState<number | null>(null)

  const [sortField, setSortField] = usePersistedState<SortField>("sortField", "name")
  const [sortDir, setSortDir] = usePersistedState<SortDir>("sortDir", "asc")
  const [flash, setFlash] = useState("")

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) setCompanyId(cid)
    })
  }, [])

  // ✅ New: fetch business_type, same pattern as every other page in the app.
  useEffect(() => {
    if (!companyId) return
    supabase.from("companies").select("business_type").eq("id", companyId).single()
      .then(({ data }) => { if (data) setBusinessType(data.business_type || "") })
  }, [companyId])

  useEffect(() => {
    if (!companyId) return
    supabase
      .from("products")
      .select("category")
      .eq("company_id", companyId)
      .is("deleted_at", null)
      .not("category", "is", null)
      .then(({ data }) => {
        if (data) {
          const unique = Array.from(new Set(data.map(item => item.category).filter(Boolean))) as string[]
          setCategories(unique.sort())
        }
      })
  }, [companyId])

  const fetchProducts = () => {
    if (!companyId) return
    setLoading(true)
    const start = (page - 1) * pageSize
    const end = start + pageSize - 1

    let query = supabase
      .from("products")
      .select("*", { count: "exact" })
      .eq("company_id", companyId)
      .is("deleted_at", null)

    if (search.trim()) {
      for (const f of ilikeOrFilters(search, ["name", "code"])) query = query.or(f)
    }
    if (categoryFilter) {
      query = query.eq("category", categoryFilter)
    }

    query = query.order(sortField, { ascending: sortDir === "asc" })
    query.range(start, end).then(async ({ data, count }) => {
      if (!data || data.length === 0) {
        setProducts([])
        setTotal(0)
        setLoading(false)
        return
      }

      const productIds = data.map((p: any) => p.id)
      // Totals are summed inside the database (no 1000-row limit, no big downloads)
      const { data: stockRows } = await supabase.rpc("get_product_stock_summary", { p_product_ids: productIds })

      const inflowMap: Record<number, number> = {}
      const outflowMap: Record<number, number> = {}
      const scrapMap: Record<number, number> = {}
      ;((stockRows as any[]) || []).forEach((m: any) => {
        inflowMap[m.product_id] = Number(m.inflow) || 0
        outflowMap[m.product_id] = Number(m.outflow) || 0
        scrapMap[m.product_id] = Number(m.scrapped) || 0
      })

      const enriched = data.map((p: any) => {
        const inflow = inflowMap[p.id] || 0
        const outflow = outflowMap[p.id] || 0
        return {
          ...p,
          total_inflow: inflow,
          total_outflow: outflow,
          total_scrapped: scrapMap[p.id] || 0,
          qty_on_hand: (p.opening_qty || 0) + inflow - outflow,
        }
      })

      setProducts(enriched)
      setTotal(count || 0)
      setLoading(false)
    })
  }

  useEffect(() => { fetchProducts() }, [companyId, search, categoryFilter, page, sortField, sortDir])

  // âœ… New: fetch every (non-deleted) product's opening_qty/cost_price plus
  // every stock_move for the company, compute qty_on_hand per product using
  // the exact same formula fetchProducts() already uses per-page, and sum
  // the value across ALL of them. Read-only, no pagination, independent of
  // search/category/page filters so it always reflects the true company total.
  const fetchAllProductsValue = () => {
    if (!companyId) return
    supabase.rpc("get_stock_value").then(({ data, error }) => {
      if (!error) setAllProductsValue(Number(data) || 0)
    })
  }

  useEffect(() => { fetchAllProductsValue() }, [companyId])

  const handleSort = (col: SortField) => {
    if (sortField === col) {
      setSortDir(prev => prev === "asc" ? "desc" : "asc")
    } else {
      setSortField(col)
      setSortDir("asc")
    }
  }

  const getSortIcon = (col: SortField) => {
    if (sortField !== col) return <ArrowUpDown size={12} style={{ opacity: 0.5 }} />
    return sortDir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />
  }

  const handleDelete = async (id: number) => {
    const label = isConstruction ? "unit/plot" : "product"
    if (!confirm(`Delete this ${label}?`)) return
    await supabase.from("products").update({ deleted_at: new Date().toISOString() }).eq("id", id).eq("company_id", companyId)
    setFlash(`${isConstruction ? "Unit/plot" : "Product"} deleted.`)
    fetchProducts()
    fetchAllProductsValue()
    setTimeout(() => setFlash(""), 3000)
  }

  const totalStockValue = products.reduce((sum, p) => sum + (p.qty_on_hand * (p.cost_price || 0)), 0)
  const totalProducts = total

  // ✅ Construction hides the Inflow/Outflow columns (pure stock-movement
  // language that doesn't fit one-off unit/plot sales) and relabels
  // Opening -> "Qty" and Closing -> "Available". Column count adjusts
  // accordingly so the skeleton loader and colgroup stay in sync.
  // Optional "Alt Name / SKU" column: only appears when at least one product on this page has a value.
  const hasAlt = products.some(p => !!(p.alt_name && p.alt_name.trim()))
  const showScrap = !isConstruction && products.some(p => Number(p.total_scrapped || 0) > 0)
  // COLUMN-PICKER: a column shows when it is ticked AND it applies (same rules as before for Alt Name, Scrapped, Construction)
  const pickCols = PROD_COLS
    .filter(c => !(isConstruction && (c.key === "total_inflow" || c.key === "total_outflow" || c.key === "scrapped")))
    .map(c => isConstruction && c.key === "opening_qty" ? { ...c, label: "Qty" } : isConstruction && c.key === "qty_on_hand" ? { ...c, label: "Available" } : c)
  const colPick = useColumnPicker("products", PROD_COLS, companyId)
  const isOn = colPick.isOn
  const applies = (k: string) => k === "alt_name" ? hasAlt : k === "scrapped" ? showScrap : (k === "total_inflow" || k === "total_outflow") ? !isConstruction : true
  const show = (k: string) => isOn(k) && applies(k)
  const extraOn = PROD_COLS.filter(c => PROD_EXTRA.includes(c.key) && isOn(c.key))
  const colCount = PROD_COLS.filter(c => !PROD_EXTRA.includes(c.key) && show(c.key)).length + extraOn.length + 1
  const prodValue = (p: any, key: string): string | number => {
    switch (key) {
      case "scrapped": return Number(p.total_scrapped || 0)
      case "qty_on_hand": return Number(p.qty_on_hand || 0)
      case "stock_value": return Math.round(Number(p.qty_on_hand || 0) * Number(p.cost_price || 0) * 100) / 100
      case "unit": return p.unit || "PCS"
      case "image": return p.image_path ? "Yes" : ""
      case "cost_price": case "sale_price": case "opening_qty": case "total_inflow": case "total_outflow": return Number(p[key] || 0)
      default: return p[key] ?? ""
    }
  }
  // EXCEL-EXPORT: every product matching search + category (all pages), with live stock figures
  const exportExcel = async (progress: (t: string) => void) => {
    const rows: any[] = []
    for (let i = 0; i < 500; i++) {
      let q: any = supabase.from("products").select("*").eq("company_id", companyId).is("deleted_at", null)
      if (search.trim()) { for (const f of ilikeOrFilters(search, ["name", "code"])) q = q.or(f) }
      if (categoryFilter) q = q.eq("category", categoryFilter)
      const dbSort = sortField === "total_inflow" || sortField === "total_outflow" ? "name" : sortField   // inflow / outflow are calculated, not stored
      const { data, error } = await q.order(dbSort, { ascending: sortDir === "asc" }).order("id").range(rows.length, rows.length + 499)
      if (error) throw new Error("Could not load products")
      rows.push(...(data || []))
      progress(`Exporting ${rows.length}...`)
      if (!data || data.length < 500) break
    }
    if (rows.length === 0) { alert("No products to export"); return }
    const sums: Record<number, any> = {}
    for (let i = 0; i < rows.length; i += 200) {
      progress(`Stock ${Math.min(i + 200, rows.length)} / ${rows.length}...`)
      const { data: st, error } = await supabase.rpc("get_product_stock_summary", { p_product_ids: rows.slice(i, i + 200).map((p: any) => p.id) })
      if (error) throw new Error("Could not load stock figures")
      ;((st as any[]) || []).forEach((m: any) => { sums[m.product_id] = m })
    }
    const full = rows.map((p: any) => {
      const m = sums[p.id] || {}
      const inflow = Number(m.inflow) || 0, outflow = Number(m.outflow) || 0
      return { ...p, total_inflow: inflow, total_outflow: outflow, total_scrapped: Number(m.scrapped) || 0, qty_on_hand: (p.opening_qty || 0) + inflow - outflow }
    })
    const anyAlt = full.some((p: any) => !!(p.alt_name && String(p.alt_name).trim()))
    const anyScrap = !isConstruction && full.some((p: any) => Number(p.total_scrapped || 0) > 0)
    const okFor = (k: string) => k === "alt_name" ? anyAlt : k === "scrapped" ? anyScrap : (k === "total_inflow" || k === "total_outflow") ? !isConstruction : true
    const kind: Record<string, any> = { cost_price: "money", sale_price: "money", stock_value: "money", opening_qty: "qty", total_inflow: "qty", total_outflow: "qty", scrapped: "qty", qty_on_hand: "qty" }
    const cols: XCol[] = pickCols.filter(c => isOn(c.key) && okFor(c.key))
      .map(c => ({ key: c.key, label: c.key === "cost_price" ? `Cost (${baseCur})` : c.key === "sale_price" ? `Sale (${baseCur})` : c.label, kind: kind[c.key] || "text", total: c.key === "stock_value" }))
    const parts: string[] = []
    if (categoryFilter) parts.push("Category: " + categoryFilter)
    if (search.trim()) parts.push("Search: " + search.trim())
    downloadExcel({
      fileBase: (isConstruction ? "Units_" : "Products_") + xToday(), title: isConstruction ? "Units / Plots" : "Products / Stock Register",
      subtitle: parts.join("   |   ") || "All products",
      sheets: [{ name: isConstruction ? "Units" : "Products", cols, rows: full, value: prodValue }],
    })
  }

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

  // Shared "average cost working" panel content, used by both the desktop
  // table's expandable row and the mobile card's expandable section.
  const renderCostBreakdown = (prod: Product) => (
    <>
      {breakdownLoading[prod.id] ? (
        <div style={{ fontSize: 12, color: "var(--text-muted)" }}>Loading...</div>
      ) : (costBreakdown[prod.id] || []).length === 0 ? (
        <div style={{ fontSize: 12, color: "var(--text-muted)" }}>No opening balance or purchases recorded yet.</div>
      ) : (
        <table style={{ width: "100%", minWidth: 460, fontSize: 12, borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={{ textAlign: "left", padding: "4px 8px", color: "var(--text-muted)" }}>Step</th>
              <th style={{ textAlign: "left", padding: "4px 8px", color: "var(--text-muted)" }}>Date</th>
              <th style={{ textAlign: "right", padding: "4px 8px", color: "var(--text-muted)" }}>Qty</th>
              <th style={{ textAlign: "right", padding: "4px 8px", color: "var(--text-muted)" }}>Price</th>
              <th style={{ textAlign: "right", padding: "4px 8px", color: "var(--text-muted)" }}>Running Qty</th>
              <th style={{ textAlign: "right", padding: "4px 8px", color: "var(--text-muted)" }}>Running Avg Cost</th>
            </tr>
          </thead>
          <tbody>
            {(costBreakdown[prod.id] || []).map((row: any, idx: number) => (
              <tr key={idx}>
                <td style={{ padding: "4px 8px" }}>{row.step_label}</td>
                <td style={{ padding: "4px 8px" }}>{row.step_date ? showDate(row.step_date) : "-"}</td>
                <td style={{ padding: "4px 8px", textAlign: "right" }}>{fmtQty(row.qty)}</td>
                <td style={{ padding: "4px 8px", textAlign: "right" }}>{fmtQty(row.unit_price)}</td>
                <td style={{ padding: "4px 8px", textAlign: "right" }}>{fmtQty(row.running_qty)}</td>
                <td style={{ padding: "4px 8px", textAlign: "right", fontWeight: 600 }}>{row.running_avg_cost}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {(costBreakdown[prod.id] || []).length > 0 && (() => {
        const rows = costBreakdown[prod.id] || []
        const totalQty = rows.reduce((s: number, r: any) => s + Number(r.qty || 0), 0)
        const totalValue = rows.reduce((s: number, r: any) => s + Number(r.qty || 0) * Number(r.unit_price || 0), 0)
        const finalAvg = totalQty > 0 ? totalValue / totalQty : 0
        const formula = rows.map((r: any) => "(" + fmtQty(r.qty) + " x " + Number(r.unit_price).toFixed(2) + ")").join(" + ")
        return (
          <div style={{ marginTop: 8, paddingTop: 8, borderTop: "1px dashed var(--border)", fontSize: 12 }}>
            <div>{formula} = {totalValue.toFixed(2)}</div>
            <div>{totalValue.toFixed(2)} / {fmtQty(totalQty)} = <b>{finalAvg.toFixed(2)}</b></div>
            <div style={{ marginTop: 4, color: "var(--text-muted)" }}>Current Average Cost (as of last recorded event, {fmtQty(totalQty)} units): <b>{finalAvg.toFixed(2)}</b></div>
          </div>
        )
      })()}
    </>
  )

  if (roleLoading || !role) {
    return <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading...</div>
  }
  if (!canView) {
    return <div style={{ padding: 40, textAlign: "center", color: "var(--text)" }}><h2>Access Denied</h2></div>
  }
  if (!companyId) {
    return <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading company data...</div>
  }

  return (
    <div className="page-wrap" style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        @keyframes shimmer {
          0%   { opacity: 0.4; }
          50%  { opacity: 0.8; }
          100% { opacity: 0.4; }
        }
        .stock-table { width: 100%; border-collapse: collapse; }
        .stock-table tbody tr:last-child td { border-bottom: none; }
        .stock-table tbody tr:hover td { background: var(--card-hover); }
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
        .filter-select {
          height: 38px;
          border: 1.5px solid var(--border);
          border-radius: 8px;
          padding: 0 12px;
          font-size: 13px;
          background: var(--card);
          color: var(--text);
        }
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
        .summary-value { font-size: 20px; font-weight: 800; color: var(--text); display: flex; align-items: baseline; gap: 4px; }
        .summary-value sup { font-size: 0.7em; font-weight: 600; color: var(--text-muted); }
        .card {
          background: var(--card); border: 1px solid var(--border);
          border-radius: 12px; overflow: hidden;
          box-shadow: var(--shadow-sm);
        }

        .table-scroll {
          overflow-x: auto;
          -webkit-overflow-scrolling: touch;
          scrollbar-width: thin;
          scrollbar-color: var(--border) var(--bg);
          width: 100%;
        }
        .table-scroll::-webkit-scrollbar { height: 8px; }
        .table-scroll::-webkit-scrollbar-track { background: var(--bg); border-radius: 4px; }
        .table-scroll::-webkit-scrollbar-thumb { background: var(--border); border-radius: 4px; }
        .table-scroll::-webkit-scrollbar-thumb:hover { background: var(--text-muted); }
        .stock-table { min-width: 1200px; }

        /* -- DESKTOP HEADER -- */
        .header-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 20px;
          flex-wrap: wrap;
          gap: 12px;
        }
        .header-row .title-area {
          flex: 1;
        }

        /* search + category row */
        .filter-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          margin-bottom: 16px;
        }
        .filter-row .search-group {
          flex: 1;
          max-width: 320px;
          position: relative;
        }
        .filter-row .filter-group {
          display: flex;
          align-items: center;
          gap: 8px;
        }

        /* -- MOBILE -- */
        @media (max-width: 640px) {
          .page-wrap { padding: 12px !important; }
          .summary-grid { grid-template-columns: repeat(2, 1fr) !important; }
          .header-row {
            flex-direction: column;
            align-items: stretch;
          }
          .header-row .title-area {
            margin-bottom: 8px;
          }
          /* search and category stay on ONE row to save vertical space */
          .filter-row {
            flex-direction: row;
            flex-wrap: nowrap;
            align-items: center;
            gap: 8px;
          }
          .filter-row .search-group {
            flex: 1 1 0;
            min-width: 0;
            max-width: none;
          }
          .filter-row .filter-group {
            flex: 0 0 auto;
            width: auto;
          }
          .filter-row .filter-select {
            min-width: 0 !important;
            width: 120px;
            max-width: 120px;
          }
          .prod-card-prices, .prod-card-flow { flex-wrap: wrap; row-gap: 2px; }
        }

        /* -- Mobile card list: hidden by default (desktop/tablet shows the table) -- */
        .prod-cards { display: none; flex-direction: column; gap: 10px; }
        .prod-card {
          background: var(--card); border: 1px solid var(--border); border-radius: 12px;
          padding: 14px 16px; box-shadow: var(--shadow-sm);
        }
        .prod-card-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
        .prod-card-name { font-size: 15px; font-weight: 700; color: var(--text); line-height: 1.3; }
        .prod-card-code { font-size: 12px; font-weight: 600; color: var(--primary); margin-top: 2px; }
        .prod-card-closing { font-size: 15px; font-weight: 800; white-space: nowrap; text-align: right; }
        .prod-card-prices { display: flex; gap: 14px; font-size: 13px; color: var(--text-muted); margin-top: 8px; }
        .prod-card-prices b { color: var(--text); font-weight: 600; }
        .prod-card-flow { display: flex; gap: 14px; font-size: 12px; color: var(--text-muted); margin-top: 4px; }
        .prod-card-actions { display: flex; justify-content: flex-end; gap: 4px; margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--border); }
        .prod-card-empty { text-align: center; color: var(--text-muted); padding: 32px 16px; background: var(--card); border: 1px solid var(--border); border-radius: 12px; }
        .prod-card-breakdown { margin-top: 10px; padding-top: 10px; border-top: 1px dashed var(--border); font-size: 12px; overflow-x: auto; }

        /* -- Below 640px: switch from horizontal-scroll table to stacked cards -- */
        @media (max-width: 640px) {
          .desktop-table { display: none; }
          .prod-cards { display: flex; }
        }
      `}</style>

      {/* Header: title left, Add Product right */}
      <div className="oa-list-header">
        <div className="title-area">
          <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>
            {isConstruction ? "🏗️ Units & Plots" : "📦 Stock Register"}
          </h1>
          <p style={{ fontSize: 13, color: "var(--text-muted)", margin: 0 }}>
            {isConstruction
              ? "Manage the rooms, units, or plots you sell"
              : "Manage inventory, view opening / inflow / outflow / closing"}
          </p>
        </div>
        {canEdit && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {!isConstruction && hasFeature("csv_import_export") && (
              <button className="oa-btn oa-btn-outline" onClick={() => router.push("/dashboard/import-products")} title="Import from Excel or CSV">
                <Upload size={14} /> Import
              </button>
            )}
            <button className="oa-btn oa-btn-primary" onClick={() => router.push("/dashboard/products/new")}>
              <Plus size={16} /> {isConstruction ? "Add Unit / Plot" : "Add Product"}
            </button>
          </div>
        )}
      </div>

      {/* Summary cards */}
      <div className="summary-grid">
        <div className="summary-item">
          <div className="summary-label">{isConstruction ? "Total Units" : "Total Products"}</div>
          <div className="summary-value">{totalProducts}</div>
        </div>
        <div className="summary-item">
          <div className="summary-label">{isConstruction ? "Unsold Units Value" : "Closing Stock Value"}</div>
          <div className="summary-value" style={{ color: "#10B981" }}>
            <sup><Cur /></sup> {totalStockValue.toLocaleString()}
          </div>
        </div>
        <div className="summary-item">
          <div className="summary-label">{isConstruction ? "Unsold Units Value (All Pages)" : "Total Stock Value (All Products, All Pages)"}</div>
          <div className="summary-value" style={{ color: "#10B981" }}>
            {allProductsValue === null ? (
              <span style={{ fontSize: 14, color: "var(--text-muted)" }}>Loading...</span>
            ) : (
              <><sup><Cur /></sup> {allProductsValue.toLocaleString()}</>
            )}
          </div>
        </div>
      </div>

      {flash && (
        <div style={{ background: "var(--card)", border: flash.startsWith("Error") ? "1px solid #EF4444" : "1px solid #065F46", color: flash.startsWith("Error") ? "#FCA5A5" : "#6EE7B7", padding: "10px 14px", borderRadius: 8, marginBottom: 12, fontSize: 13 }}>
          {flash}
        </div>
      )}

      {/* Search + Category filter row: search left, category right */}
      <div className="filter-row">
        <div className="search-group">
          <Search size={16} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
          <input className="search-input" placeholder={isConstruction ? "Search by unit name or code..." : "Search by name or code..."} value={search} onChange={e => { setSearch(e.target.value); setPage(1) }} style={{ width: "100%" }} />
        </div>
        <div className="filter-group" style={{ flexWrap: "wrap" }}>
          <ColumnPicker cols={pickCols} isOn={isOn} onToggle={colPick.toggle} onReset={colPick.reset} isDefault={colPick.isDefault} />
          <ExcelButton onExport={exportExcel} disabled={loading || total === 0} />
          <select className="filter-select" value={categoryFilter} onChange={e => { setCategoryFilter(e.target.value); setPage(1) }} style={{ minWidth: 160 }}>
            <option value="">All Categories</option>
            {categories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
          </select>
          {categoryFilter && (
            <button className="oa-btn oa-btn-outline" onClick={() => { setCategoryFilter(""); setPage(1); }} style={{ padding: "6px 12px", whiteSpace: "nowrap" }}>
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Table (desktop / tablet) */}
      <div className="card desktop-table" style={{ overflowX: "auto" }}>
        <div className="table-scroll">
          <table className="stock-table" style={isConstruction ? { minWidth: 950 } : undefined}>
            <colgroup>
              {show("code") && <col style={{ minWidth: "150px" }} />}
              {show("name") && <col style={{ minWidth: "250px" }} />}
              {show("alt_name") && <col style={{ minWidth: "140px" }} />}
              {show("cost_price") && <col style={{ minWidth: "100px" }} />}
              {show("sale_price") && <col style={{ minWidth: "100px" }} />}
              {show("opening_qty") && <col style={{ minWidth: "90px" }} />}
              {show("total_inflow") && <col style={{ minWidth: "90px" }} />}
              {show("total_outflow") && <col style={{ minWidth: "90px" }} />}
              {show("scrapped") && <col style={{ minWidth: "90px" }} />}
              {show("qty_on_hand") && <col style={{ minWidth: "100px" }} />}
              {show("image") && <col style={{ minWidth: "60px" }} />}
              {extraOn.map(c => <col key={c.key} style={{ minWidth: "130px" }} />)}
              <col style={{ minWidth: "150px" }} />
            </colgroup>
            <thead>
              <tr>
                {show("code") && <SortTh field="code">Code</SortTh>}
                {show("name") && <SortTh field="name" style={{ textAlign: "left" }}>Name</SortTh>}
                {show("alt_name") && <th style={{ ...thStyle, textAlign: "left" }}>Alt Name / SKU</th>}
                {show("cost_price") && <SortTh field="cost_price" style={{ textAlign: "right" }}>Cost</SortTh>}
                {show("sale_price") && <SortTh field="sale_price" style={{ textAlign: "right" }}>Sale</SortTh>}
                {show("opening_qty") && <SortTh field="opening_qty" style={{ textAlign: "right" }}>{isConstruction ? "Qty" : "Opening"}</SortTh>}
                {show("total_inflow") && <SortTh field="total_inflow" style={{ textAlign: "right" }}>Inflow</SortTh>}
                {show("total_outflow") && <SortTh field="total_outflow" style={{ textAlign: "right" }}>Outflow</SortTh>}
                {show("scrapped") && <th style={{ ...thStyle, textAlign: "right" }} title="Units returned by customers and scrapped. Not part of Inflow or Outflow.">Scrapped</th>}
                {show("qty_on_hand") && <SortTh field="qty_on_hand" style={{ textAlign: "right" }}>{isConstruction ? "Available" : "Closing"}</SortTh>}
                {show("image") && <th style={{ ...thStyle, textAlign: "center" }}>Img</th>}
                {extraOn.map(c => <th key={c.key} style={{ ...thStyle, textAlign: c.key === "stock_value" ? "right" : "left" }}>{c.key === "stock_value" ? "Stock value" : c.label}</th>)}
                <th style={{ ...thStyle, textAlign: "center" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                [1, 2, 3, 4, 5].map(i => <SkeletonRow key={i} colCount={colCount} />)
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={colCount} style={{ ...tdStyle, textAlign: "center", color: "var(--text-muted)", padding: 40 }}>
                    {isConstruction ? "No units/plots found. " : "No products found. "}
                    {canEdit && (isConstruction ? "Add a unit/plot to get started." : "Add a product to get started.")}
                  </td>
                </tr>
              ) : (
                products.map((prod) => {
                  const inflow = prod.total_inflow
                  const outflow = prod.total_outflow
                  const closing = prod.qty_on_hand
  const productUnit = prod.unit || "PCS"
                  return (
                    <>
                    <tr key={prod.id}>
                      {show("code") && <td style={tdStyle}><span style={{ fontWeight: 600, color: "var(--primary)" }}>{prod.code}</span></td>}
                      {show("name") && <td style={{ ...tdStyle, maxWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{prod.name}</td>}
                      {show("alt_name") && <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>{prod.alt_name || "-"}</td>}
                      {show("cost_price") && (
                      <td style={{ ...tdStyle, textAlign: "right", whiteSpace: "nowrap" }}>
                        <span
                          onClick={() => toggleCostBreakdown(prod.id)}
                          style={{ cursor: "pointer", borderBottom: "1px dashed var(--text-muted)" }}
                          title="Click to see average cost working"
                        >
                          <Cur /> {prod.cost_price?.toLocaleString()}
                        </span>
                      </td>
                      )}
                      {show("sale_price") && <td style={{ ...tdStyle, textAlign: "right", whiteSpace: "nowrap" }}><Cur /> {prod.sale_price?.toLocaleString()}</td>}
                      {show("opening_qty") && <td style={{ ...tdStyle, textAlign: "right", whiteSpace: "nowrap" }}>{fmtQty(prod.opening_qty)}</td>}
                      {show("total_inflow") && <td style={{ ...tdStyle, textAlign: "right", whiteSpace: "nowrap", color: "#10B981" }}>{fmtQty(inflow)}</td>}
                      {show("total_outflow") && <td style={{ ...tdStyle, textAlign: "right", whiteSpace: "nowrap", color: "#EF4444" }}>{fmtQty(outflow)}</td>}
                      {show("scrapped") && <td style={{ ...tdStyle, textAlign: "right", whiteSpace: "nowrap", color: "var(--text-muted)" }}>{Number(prod.total_scrapped || 0) > 0 ? fmtQty(prod.total_scrapped) : "-"}</td>}
                      {show("qty_on_hand") && <td style={{ ...tdStyle, textAlign: "right", whiteSpace: "nowrap", fontWeight: 600 }}>{fmtQty(closing)} {productUnit}</td>}
                      {show("image") && (
                      <td style={{ ...tdStyle, textAlign: "center" }}>
                        {prod.image_path ? (
                          <img src={prod.image_path} alt="" style={{ width: 24, height: 24, objectFit: "cover", borderRadius: 4 }} />
                        ) : "-"}
                      </td>
                      )}
                      {extraOn.map(c => { const v = prodValue(prod, c.key); const s = c.key === "stock_value" ? `${baseCur} ` + Number(v).toLocaleString() : String(v); return <td key={c.key} title={s} style={{ ...tdStyle, textAlign: c.key === "stock_value" ? "right" : "left", maxWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s || "-"}</td> })}
                      <td style={{ ...tdStyle, textAlign: "center" }}>
                        <ActionSlots
                          slot1={{
                            icon: <Eye size={13} />,
                            title: "View Ledger",
                            onClick: () => router.push(`/dashboard/reports/product-ledger?productId=${prod.id}`),
                          }}
                          slot2={{
                            icon: <Edit size={13} />,
                            title: "Edit",
                            onClick: () => router.push(`/dashboard/products/new?id=${prod.id}`),
                          }}
                          overflow={[
                            {
                              key: "delete",
                              label: "Delete",
                              icon: <Trash2 size={14} />,
                              color: "#EF4444",
                              onClick: () => handleDelete(prod.id),
                            },
                          ]}
                        />
                      </td>
                    </tr>
                    {expandedCostId === prod.id && (
                      <tr key={"breakdown-" + prod.id}>
                        <td colSpan={colCount} style={{ padding: "12px 20px", background: "var(--card)", borderTop: "1px solid var(--border)" }}>
                          <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 8 }}>
                            Average Cost Working - {prod.name}
                          </div>
                          {renderCostBreakdown(prod)}
                        </td>
                      </tr>
                    )}
                    </>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* -- MOBILE: card list, shown instead of the table below 640px -- */}
      <div className="prod-cards">
        {loading ? (
          [1, 2, 3, 4].map(i => (
            <div className="prod-card" key={i}>
              <div style={{ width: "55%", height: 14, background: "var(--bg-soft)", borderRadius: 4, animation: "shimmer 1.5s ease-in-out infinite", marginBottom: 8 }} />
              <div style={{ width: "35%", height: 12, background: "var(--bg-soft)", borderRadius: 4, animation: "shimmer 1.5s ease-in-out infinite" }} />
            </div>
          ))
        ) : products.length === 0 ? (
          <div className="prod-card-empty">
            {isConstruction ? "No units/plots found. " : "No products found. "}
            {canEdit && (isConstruction ? "Add a unit/plot to get started." : "Add a product to get started.")}
          </div>
        ) : (
          products.map((prod) => {
            const closing = prod.qty_on_hand
            const productUnit = prod.unit || "PCS"
            return (
              <div key={prod.id} className="prod-card">
                <div className="prod-card-top">
                  <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                    {prod.image_path && (
                      <img src={prod.image_path} alt="" style={{ width: 36, height: 36, objectFit: "cover", borderRadius: 6, flexShrink: 0 }} />
                    )}
                    <div>
                      <div className="prod-card-name">{prod.name}</div>
                      <div className="prod-card-code">{prod.code}</div>
                      {prod.alt_name && prod.alt_name.trim() && <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 2 }}>{prod.alt_name}</div>}
                    </div>
                  </div>
                  <div className="prod-card-closing">{fmtQty(closing)} {productUnit}</div>
                </div>
                <div className="prod-card-prices">
                  <span onClick={() => toggleCostBreakdown(prod.id)} style={{ cursor: "pointer", borderBottom: "1px dashed var(--text-muted)" }} title="Tap to see average cost working">
                    Cost: <b><Cur /> {prod.cost_price?.toLocaleString()}</b>
                  </span>
                  <span>Sale: <b><Cur /> {prod.sale_price?.toLocaleString()}</b></span>
                </div>
                {!isConstruction && (
                  <div className="prod-card-flow">
                    <span>Opening: {fmtQty(prod.opening_qty)}</span>
                    <span style={{ color: "#10B981" }}>In: {fmtQty(prod.total_inflow)}</span>
                    <span style={{ color: "#EF4444" }}>Out: {fmtQty(prod.total_outflow)}</span>
                    {Number(prod.total_scrapped || 0) > 0 && <span style={{ color: "var(--text-muted)" }}>Scrapped: {fmtQty(prod.total_scrapped)}</span>}
                  </div>
                )}
                {expandedCostId === prod.id && (
                  <div className="prod-card-breakdown">
                    <div style={{ fontWeight: 600, marginBottom: 6 }}>Average Cost Working</div>
                    {renderCostBreakdown(prod)}
                  </div>
                )}
                <div className="prod-card-actions">
                  <ActionSlots
                    slot1={{
                      icon: <Eye size={13} />,
                      title: "View Ledger",
                      onClick: () => router.push(`/dashboard/reports/product-ledger?productId=${prod.id}`),
                    }}
                    slot2={{
                      icon: <Edit size={13} />,
                      title: "Edit",
                      onClick: () => router.push(`/dashboard/products/new?id=${prod.id}`),
                    }}
                    overflow={[
                      {
                        key: "delete",
                        label: "Delete",
                        icon: <Trash2 size={14} />,
                        color: "#EF4444",
                        onClick: () => handleDelete(prod.id),
                      },
                    ]}
                  />
                </div>
              </div>
            )
          })
        )}
      </div>

      {total > pageSize && (
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 16, fontSize: 13, color: "var(--text-muted)" }}>
          <span>Showing {Math.min(pageSize, total - (page-1)*pageSize)} of {total}</span>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="oa-btn oa-btn-outline" disabled={page === 1} onClick={() => setPage(p => p - 1)}>Previous</button>
            <button className="oa-btn oa-btn-outline" disabled={page * pageSize >= total} onClick={() => setPage(p => p + 1)}>Next</button>
          </div>
        </div>
      )}
    </div>
  )
}