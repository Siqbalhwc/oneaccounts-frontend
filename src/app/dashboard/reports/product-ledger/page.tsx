"use client"

import { showDate } from "@/lib/dates"
import { fmtQty } from "@/lib/format-number"
import { useState, useEffect } from "react"
import { useCompanyTime } from "@/hooks/useCompanyTime"
import { usePersistedState } from "@/hooks/useReportFilters"
import BackButton from "@/components/BackButton"
import { useRouter, useSearchParams } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { ArrowUpDown, ArrowUp, ArrowDown, Printer, Download } from "lucide-react"
import { useCompany } from "@/contexts/CompanyContext"
import { getCompanyContact } from "@/lib/pdf/reportCommon"
import { generateProductLedgerPDF } from "@/lib/pdf/productLedgerPDF"
import ExcelButton from "@/components/ExcelButton"
import { downloadExcel } from "@/lib/excelExport"
import DrillLink from "@/components/DrillLink"
import { stockMoveHref } from "@/lib/drilldown"
import { resolveParties, partyKey, type PartyInfo } from "@/lib/partyLookup"

type SortField = "date" | "type" | "ref" | "qty_in" | "qty_out" | "balance"
type SortDir = "asc" | "desc"

export default function ProductLedgerPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const productId = searchParams.get("productId")
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const { companyId: ctxCompanyId, companyName, companyTagline, logoUrl } = useCompany()

  const [companyId, setCompanyId] = useState<string>("")
  const [product, setProduct] = useState<any>(null)
  const [ledgerLines, setLedgerLines] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  const { today } = useCompanyTime()
  const now = new Date(`${today()}T12:00:00`)   // noon of the company date
  const [startDate, setStartDate] = usePersistedState("startDate", `${now.getFullYear()}-01-01`)
  const [endDate, setEndDate] = usePersistedState("endDate", today())

  const [sortField, setSortField] = usePersistedState<SortField>("sortField", "date")
  const [sortDir, setSortDir] = usePersistedState<SortDir>("sortDir", "asc")

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) setCompanyId(cid)
    })
  }, [])

  const fetchLedger = async () => {
    if (!productId || !companyId) return
    setLoading(true)

    const { data: prod } = await supabase
      .from("products")
      .select("*")
      .eq("id", productId)
      .eq("company_id", companyId)
      .single()
    setProduct(prod)
    if (!prod) { setLoading(false); return }

    const { data: moves } = await supabase
      .from("stock_moves")
      .select("*")
      .eq("product_id", productId)
      .eq("company_id", prod.company_id)
      .order("date", { ascending: true })

    // Customer / vendor behind each movement (optional - never blocks the ledger)
    let partyByMove: Map<string, PartyInfo> = new Map()
    try { if (moves && moves.length) partyByMove = await resolveParties(supabase, moves) } catch { /* party is optional */ }

    const allLines: any[] = []
    if (moves) {
      moves.forEach((move: any) => {
        const qty = move.qty || 0
        allLines.push({
          id: `move-${move.id}`,
          moveId: move.id,
          date: move.date,
          type: move.move_type || "Movement",
          ref: move.ref || move.reason || "",
          href: stockMoveHref(move.move_type, move.source_type, move.source_id),
          party_name: partyByMove.get(partyKey(move.source_type, move.source_id))?.name || "",
          party_kind: partyByMove.get(partyKey(move.source_type, move.source_id))?.kind || "",
          qty_in: qty > 0 ? qty : 0,
          qty_out: qty < 0 ? -qty : 0,
        })
      })
    }

    // Sort by date first, then by the move's own id as a same-day tiebreaker
    // (ids are auto-incrementing, so a higher id was created later).
    allLines.sort((a, b) => {
      const dateCompare = a.date.localeCompare(b.date)
      if (dateCompare !== 0) return dateCompare
      return (a.moveId || 0) - (b.moveId || 0)
    })

    const opening = prod.opening_qty || 0
    let runningQty = opening
    for (const line of allLines) {
      if (line.date < startDate) {
        runningQty = runningQty + line.qty_in - line.qty_out
      }
    }
    const openingBalanceQty = runningQty

    const periodLines: any[] = []
    periodLines.push({
      id: "opening",
      date: startDate,
      type: "Opening",
      ref: "",
      qty_in: openingBalanceQty,
      qty_out: 0,
      balance: openingBalanceQty,
      isOpening: true,
    })

    runningQty = openingBalanceQty
    for (const line of allLines) {
      const lineDate = line.date.toString().substring(0, 10)
      if (lineDate >= startDate && lineDate <= endDate) {
        runningQty = runningQty + line.qty_in - line.qty_out
        periodLines.push({ ...line, balance: runningQty, isOpening: false })
      }
    }

    setLedgerLines(periodLines)
    setLoading(false)
  }

  useEffect(() => { if (productId && companyId) fetchLedger() }, [productId, startDate, endDate, companyId])

  const sortedLines = [...ledgerLines].sort((a, b) => {
    if (a.isOpening && !b.isOpening) return -1
    if (!a.isOpening && b.isOpening) return 1
    let valA: any, valB: any
    if (["qty_in","qty_out","balance"].includes(sortField)) {
      valA = a[sortField] || 0; valB = b[sortField] || 0
    } else {
      valA = (a[sortField] || "").toString().toLowerCase()
      valB = (b[sortField] || "").toString().toLowerCase()
    }
    if (valA < valB) return sortDir === "asc" ? -1 : 1
    if (valA > valB) return sortDir === "asc" ? 1 : -1
    return 0
  })

  const handleSort = (field: SortField) => {
    if (sortField === field) setSortDir(prev => prev === "asc" ? "desc" : "asc")
    else { setSortField(field); setSortDir("asc") }
  }
  const getSortIcon = (field: SortField) => {
    if (sortField !== field) return <ArrowUpDown size={12} style={{ opacity: 0.5 }} />
    return sortDir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />
  }

  const totalInflow = ledgerLines.filter(l => !l.isOpening).reduce((s, l) => s + l.qty_in, 0)
  const totalOutflow = ledgerLines.filter(l => !l.isOpening).reduce((s, l) => s + l.qty_out, 0)
  const closingBalance = ledgerLines.length > 0 ? ledgerLines[ledgerLines.length - 1].balance : 0

  const handlePrintPDF = async () => {
    if (!product || sortedLines.length === 0) return
    const contact = await getCompanyContact(ctxCompanyId)
    const pdfData = {
      companyName, 
      ...contact,
      companyTagline: companyTagline || "", logoUrl,
      productName: product.name, productCode: product.code,
      startDate, endDate,
      totalInflow, totalOutflow, closingBalance,
      unit: product?.unit || "PCS",
      ledgerLines: sortedLines,
    }
    const doc = await generateProductLedgerPDF(pdfData)
    doc.save(`Product_Ledger_${product.code}.pdf`)
  }

  // EXCEL-EXPORT: the same lines as the screen and the PDF
  const handleExcel = () => {
    if (!product || sortedLines.length === 0) return
    const unit = product?.unit || "PCS"
    downloadExcel({
      fileBase: `Product_Ledger_${product.code}`, title: "Product Ledger",
      subtitle: `${product.code} - ${product.name} (${unit})   |   Period: ${showDate(startDate)} to ${showDate(endDate)}`,
      sheets: [{ name: "Ledger", rows: sortedLines, totalsLabel: "Total (period)", countInTotal: (l: any) => !l.isOpening,
        cols: [
          { key: "date", label: "Date", kind: "date" }, { key: "type", label: "Type" }, { key: "invoice_no", label: "Document #" },
          { key: "ref", label: "Reference" }, { key: "party_name", label: "Party" },
          { key: "qty_in", label: "In (" + unit + ")", kind: "qty", total: true }, { key: "qty_out", label: "Out (" + unit + ")", kind: "qty", total: true },
          { key: "balance", label: "Balance (" + unit + ")", kind: "qty" },
        ],
        value: (l: any, k: string) => (k === "qty_in" || k === "qty_out" || k === "balance") ? Number(l[k] || 0) : (k === "type" && l.isOpening ? (l.type || "Opening") : (l[k] ?? "")) }],
    })
  }

  if (!productId) return <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>No product selected.</div>
  if (!companyId) return <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading...</div>

  return (
    <div style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 0; box-shadow: var(--shadow-sm); overflow: hidden; }
        .summary-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 20px; }
        .summary-item { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 16px; }
        .summary-label { font-size: 10px; font-weight: 700; text-transform: uppercase; color: var(--text-muted); margin-bottom: 4px; }
        .summary-value { font-size: 22px; font-weight: 800; color: var(--text); }
        .ledger-header {
          display: grid;
          grid-template-columns: 90px 100px minmax(120px, 1fr) minmax(130px, 1fr) 80px 80px 110px;
          padding: 12px 16px;
          background: var(--card-hover);
          font-size: 12px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: var(--text-muted);
          border-bottom: 1px solid var(--border);
          white-space: nowrap;
          user-select: none;
        }
        .ledger-row {
          display: grid;
          grid-template-columns: 90px 100px minmax(120px, 1fr) minmax(130px, 1fr) 80px 80px 110px;
          padding: 12px 16px;
          border-bottom: 1px solid var(--border);
          font-size: 13px; align-items: center;
          transition: background 0.15s;
        }
        .ledger-row:hover { background: var(--card-hover); }
        .ledger-row:last-child { border-bottom: none; }
        .opening-row { background: var(--bg-soft); font-weight: 600; }
        .sort-btn {
          background: none; border: none; cursor: pointer; font: inherit; color: var(--text-muted);
          display: inline-flex; align-items: center; gap: 4px; padding: 0;
          font-weight: 700; text-transform: uppercase; font-size: 12px;
          letter-spacing: 0.04em;
        }
        .sort-btn:hover { color: var(--primary); }
        .date-input {
          height: 34px; border: 1.5px solid var(--border); border-radius: 8px;
          padding: 0 10px; font-size: 12px; background: var(--card); color: var(--text);
          outline: none; font-family: inherit; width: 140px;
        }
        .date-input:focus { border-color: var(--primary); }
        @media (max-width: 640px) {
          .ledger-header { display: none; }
          .ledger-row { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px 10px; padding: 12px 14px; }
          .ledger-row > :nth-child(1) { grid-column: 1 / 3; }
          .ledger-row > :nth-child(2) { grid-column: 3; text-align: right; }
          .ledger-row > :nth-child(3) { grid-column: 1 / -1; white-space: normal !important; overflow: visible !important; text-overflow: clip !important; word-break: break-word; }
          .ledger-row > :nth-child(4) { grid-column: 1 / -1; }
          .ledger-row > :nth-child(5)::before { content: 'Inflow'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
          .ledger-row > :nth-child(6)::before { content: 'Outflow'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
          .ledger-row > :nth-child(7)::before { content: 'Balance'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
        }
      `}</style>

      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20, flexWrap: "wrap" }}>
        <BackButton fallbackHref="/dashboard/products" />
        <div style={{ flex: 1, minWidth: 200 }}>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>
            📦 Product Ledger: {product ? `${product.code} – ${product.name}` : "Loading..."}
          </h1>
          <p style={{ color: "var(--text-muted)", fontSize: 13, margin: 0 }}>Quantity movement tracking</p>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input type="date" className="date-input" value={startDate} onChange={e => setStartDate(e.target.value)} />
          <span style={{ color: "var(--text-muted)", fontSize: 12 }}>to</span>
          <input type="date" className="date-input" value={endDate} onChange={e => setEndDate(e.target.value)} />
          <div className="oa-export-group">
          <button className="oa-btn oa-btn-outline" onClick={fetchLedger}>Refresh</button>
          <button className="oa-btn oa-btn-outline" onClick={handlePrintPDF}><Download size={14} /> PDF</button>
          <ExcelButton onExport={handleExcel} disabled={!product || sortedLines.length === 0} />
        </div>
        </div>
      </div>

      <div className="summary-grid">
        <div className="summary-item">
          <div className="summary-label">Total Inflow</div>
          <div className="summary-value" style={{ color: "var(--success)" }}>{totalInflow}</div>
        </div>
        <div className="summary-item">
          <div className="summary-label">Total Outflow</div>
          <div className="summary-value" style={{ color: "var(--danger)" }}>{totalOutflow}</div>
        </div>
        <div className="summary-item">
          <div className="summary-label">Closing Balance</div>
          <div className="summary-value" style={{ color: closingBalance >= 0 ? "var(--success)" : "var(--danger)" }}>
            {fmtQty(closingBalance)} {product?.unit || "PCS"}
          </div>
        </div>
      </div>

      {loading ? (
        <div style={{ textAlign: "center", padding: 40, color: "var(--text-muted)" }}>Loading ledger entries…</div>
      ) : sortedLines.length === 0 ? (
        <div className="card" style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>
          No transactions found for this period.
        </div>
      ) : (
        <div className="card">
          <div className="ledger-header">
            <button className="sort-btn" onClick={() => handleSort("date")}>Date {getSortIcon("date")}</button>
            <button className="sort-btn" onClick={() => handleSort("type")}>Type {getSortIcon("type")}</button>
            <button className="sort-btn" onClick={() => handleSort("ref")}>Ref # {getSortIcon("ref")}</button>
            <span>Party</span>
            <button className="sort-btn" onClick={() => handleSort("qty_in")} style={{ textAlign: "right", justifyContent: "flex-end" }}>Inflow {getSortIcon("qty_in")}</button>
            <button className="sort-btn" onClick={() => handleSort("qty_out")} style={{ textAlign: "right", justifyContent: "flex-end" }}>Outflow {getSortIcon("qty_out")}</button>
            <span className="sort-btn" style={{ textAlign: "right", justifyContent: "flex-end", cursor: "default" }}>Balance</span>
          </div>
          {sortedLines.map((line, idx) => (
            <div key={line.id || idx} className={`ledger-row ${line.isOpening ? "opening-row" : ""}`}>
              <span style={{ fontSize: 12 }}>
                {line.isOpening ? "" : showDate(line.date)}
              </span>
              <span>{line.type}</span>
              <span style={{ color: line.ref ? "var(--primary)" : "var(--text-muted)" }}>
                <DrillLink href={line.href} title="Open document">{line.ref || "Opening Balance"}</DrillLink>
              </span>
              <span title={line.party_name ? ((line.party_kind === "supplier" ? "Vendor: " : "Customer: ") + line.party_name) : ""} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 12, color: "var(--text-muted)" }}>{line.party_name || ""}</span>
              <span style={{ textAlign: "right", color: line.qty_in > 0 ? "var(--success)" : "var(--text-muted)", fontWeight: line.qty_in > 0 ? 600 : 400 }}>
                {line.qty_in > 0 ? fmtQty(line.qty_in) : "—"}
              </span>
              <span style={{ textAlign: "right", color: line.qty_out > 0 ? "var(--danger)" : "var(--text-muted)", fontWeight: line.qty_out > 0 ? 600 : 400 }}>
                {line.qty_out > 0 ? fmtQty(line.qty_out) : "—"}
              </span>
              <span style={{ textAlign: "right", fontWeight: 600, color: line.balance >= 0 ? "var(--success)" : "var(--danger)" }}>
                {fmtQty(line.balance)} {product?.unit || "PCS"}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}