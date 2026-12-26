"use client"

import { showDate } from "@/lib/dates"
import { useState, useEffect, useMemo, useRef } from "react"
import Cur from "@/components/Cur"
import { useCompanyTime } from "@/hooks/useCompanyTime"
import { usePersistedState } from "@/hooks/useReportFilters"
import BackButton from "@/components/BackButton"
import { createBrowserClient } from "@supabase/ssr"
import { useRouter, useSearchParams } from "next/navigation"
import { ArrowUpDown, ArrowUp, ArrowDown, Printer, Download } from "lucide-react"
import { useRole } from "@/contexts/RoleContext"
import { useCompany } from "@/contexts/CompanyContext"
import { getCompanyContact } from "@/lib/pdf/reportCommon"
import { generateVendorLedgerPDF } from "@/lib/pdf/vendorLedgerPDF"
import ExcelButton from "@/components/ExcelButton"
import { exportLedgerExcel } from "@/lib/excelExport"
import { round2, fmtMoney } from "@/lib/money"
import CurrencyTag from "@/components/CurrencyTag"
import OpeningDrillLink from "@/components/OpeningDrillLink"
import { openingDrillHref } from "@/lib/openingDrill"
import DrillLink from "@/components/DrillLink"
import { journalHref } from "@/lib/drilldown"

type SortField = "date" | "entry_no" | "description" | "debit" | "credit" | "running_balance"
type SortDir = "asc" | "desc"

export default function VendorLedgerPage() {
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  const router = useRouter()
  const searchParams = useSearchParams()
  const { role } = useRole()
  const { companyId: ctxCompanyId, companyName, companyTagline, logoUrl } = useCompany()
  const canView = role === "admin" || role === "accountant"

  const urlSupplierId = searchParams.get("supplierId")
  const [selectedSupplierId, setSelectedSupplierId] = usePersistedState<string>("selectedSupplierId", urlSupplierId || "")
  const [suppliers, setSuppliers] = useState<any[]>([])
  const [supplier, setSupplier] = useState<any>(null)
  const [companyId, setCompanyId] = useState<string>("")

  const { today } = useCompanyTime()
  const now = new Date(`${today()}T12:00:00`)   // noon of the company date
  const [startDate, setStartDate] = usePersistedState("startDate", searchParams.get("startDate") || `${now.getFullYear()}-01-01`)
  const [endDate, setEndDate] = usePersistedState("endDate", searchParams.get("endDate") || today())

  const [ledgerLines, setLedgerLines] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState("")

  const [sortField, setSortField] = usePersistedState<SortField>("sortField", "date")
  const [sortDir, setSortDir] = usePersistedState<SortDir>("sortDir", "asc")

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) {
        setCompanyId(cid)
        supabase
          .from("suppliers")
          .select("id, code, name")
          .eq("company_id", cid)
          .is("deleted_at", null)
          .order("name")
          .then(({ data }) => data && setSuppliers(data))
      }
    })
  }, [])

  useEffect(() => {
    if (urlSupplierId && suppliers.length > 0) {
      setSelectedSupplierId(urlSupplierId)
    }
  }, [urlSupplierId, suppliers])

  useEffect(() => {
    if (!selectedSupplierId || !companyId) {
      setSupplier(null)
      return
    }
    supabase
      .from("suppliers")
      .select("id, code, name, balance, opening_balance, currency_code")   // ← now includes opening_balance
      .eq("id", selectedSupplierId)
      .eq("company_id", companyId)
      .single()
      .then(({ data }) => data && setSupplier(data))
  }, [selectedSupplierId, companyId])

  const ledgerReq = useRef(0)
  const fetchLedger = async () => {
    if (!selectedSupplierId || !companyId || !supplier) return
    const myReq = ++ledgerReq.current
    setLoading(true)
    setErrorMsg("")

    try {
      const qs = new URLSearchParams({ supplierId: String(selectedSupplierId), startDate, endDate })
      const res = await fetch(`/api/reports/vendor-ledger?${qs.toString()}`, { cache: "no-store" })
      const data = await res.json().catch(() => ({}))
      if (myReq !== ledgerReq.current) return   // a newer request has started; ignore this answer
      if (!res.ok) throw new Error(data?.error || "Failed to load ledger")
      setLedgerLines(data.lines || [])
    } catch (e: any) {
      if (myReq === ledgerReq.current) setErrorMsg(e.message || "Failed to load ledger")
    } finally {
      if (myReq === ledgerReq.current) setLoading(false)
    }
  }

  useEffect(() => {
    if (selectedSupplierId && companyId && supplier) fetchLedger()
  }, [selectedSupplierId, companyId, startDate, endDate, supplier])

  const sortedLines = useMemo(() => {
    const list = [...ledgerLines]
    list.sort((a, b) => {
      if (a.isOpening && !b.isOpening) return -1
      if (!a.isOpening && b.isOpening) return 1
      let valA: any, valB: any
      if (sortField === "debit" || sortField === "credit" || sortField === "running_balance") {
        valA = a[sortField] || 0
        valB = b[sortField] || 0
      } else {
        valA = (a[sortField] || "").toString().toLowerCase()
        valB = (b[sortField] || "").toString().toLowerCase()
      }
      if (valA < valB) return sortDir === "asc" ? -1 : 1
      if (valA > valB) return sortDir === "asc" ? 1 : -1
      return 0
    })
    return list
  }, [ledgerLines, sortField, sortDir])

  const handleSort = (field: SortField) => {
    if (sortField === field) setSortDir(prev => prev === "asc" ? "desc" : "asc")
    else { setSortField(field); setSortDir("asc") }
  }
  const getSortIcon = (field: SortField) => {
    if (sortField !== field) return <ArrowUpDown size={12} style={{ opacity: 0.5 }} />
    return sortDir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />
  }

  const totalDebit = sortedLines.filter(l => !l.isOpening).reduce((s, l) => s + l.debit, 0)
  const totalCredit = sortedLines.filter(l => !l.isOpening).reduce((s, l) => s + l.credit, 0)
  const closingBalance = sortedLines.length > 0 ? sortedLines[sortedLines.length - 1].running_balance : 0
  // Multi-Currency: a foreign supplier is shown in its own currency first, the PKR book value underneath
  const fc = !!supplier?.currency_code && supplier.currency_code !== "PKR"
  const ccy: string = fc ? supplier.currency_code : "PKR"
  const sumFc = (k: string) => sortedLines.filter(l => !l.isOpening).reduce((s, l) => s + (l[k] || 0), 0)
  const totalDebitFc = fc ? sumFc("debitFc") : 0
  const totalCreditFc = fc ? sumFc("creditFc") : 0
  const closingBalanceFc = fc && sortedLines.length > 0 ? (sortedLines[sortedLines.length - 1].runningFc || 0) : 0

  const handlePrintPDF = async () => {
    if (!supplier || sortedLines.length === 0) return
    const contact = await getCompanyContact(ctxCompanyId)
    const pdfData = {
      companyName:    companyName || "",
      ...contact,
      companyTagline: companyTagline || "",
      logoUrl:        logoUrl,
      supplierName:   supplier.name,
      supplierCode:   supplier.code,
      startDate:      startDate,
      endDate:        endDate,
      totalDebit:     totalDebit,
      totalCredit:    totalCredit,
      closingBalance: closingBalance,
      currency:       ccy,
      totalDebitFc:   totalDebitFc,
      totalCreditFc:  totalCreditFc,
      closingBalanceFc: closingBalanceFc,
      ledgerLines:    sortedLines,
    }
    const doc = await generateVendorLedgerPDF(pdfData)
    doc.save(`Vendor_Ledger_${supplier.code}.pdf`)
  }

  // EXCEL-EXPORT: the same lines as the screen and the PDF
  const handleExcel = () => {
    if (!supplier || sortedLines.length === 0) return
    exportLedgerExcel({ fileBase: `Vendor_Ledger_${supplier.code}`, title: "Vendor Ledger", who: `${supplier.code} - ${supplier.name}`,
      startDate, endDate, lines: sortedLines, fcCurrency: ccy })
  }

  if (!role) return <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)" }}>Loading...</div>
  if (!canView) return <div style={{ padding: 24, textAlign: "center", color: "var(--text)" }}><h2>Access Denied</h2></div>

  return (
    <div style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .ledger-card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 0; box-shadow: var(--shadow-sm); overflow: hidden; }
        .summary-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 20px; }
        .summary-item { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 16px; }
        .summary-label { font-size: 10px; font-weight: 700; text-transform: uppercase; color: var(--text-muted); margin-bottom: 4px; }
        .summary-value { font-size: 22px; font-weight: 800; color: var(--text); }

        .ledger-header {
          display: grid;
          grid-template-columns: 90px 170px 1fr 140px 140px 160px;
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
          grid-template-columns: 90px 170px 1fr 140px 140px 160px;
          padding: 12px 16px;
          border-bottom: 1px solid var(--border);
          font-size: 13px;
          align-items: center;
          transition: background 0.15s;
        }
        .ledger-row:hover { background: var(--card-hover); }
        .ledger-row:last-child { border-bottom: none; }
        .opening-row { background: var(--bg-soft); font-weight: 600; }

        .ledger-row .cell-no-wrap {
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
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
        .supplier-select {
          height: 34px; border: 1.5px solid var(--border); border-radius: 8px;
          padding: 0 10px; font-size: 12px; background: var(--card); color: var(--text);
          outline: none; font-family: inherit; min-width: 200px;
        }
        .supplier-select:focus { border-color: var(--primary); }

        @media (max-width: 640px) {
          .ledger-header { display: none; }
          .ledger-row { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px 10px; padding: 12px 14px; }
          .ledger-row > :nth-child(1) { grid-column: 1 / 3; }
          .ledger-row > :nth-child(2) { grid-column: 3; text-align: right; }
          .ledger-row > :nth-child(3) { grid-column: 1 / -1; white-space: normal !important; overflow: visible !important; text-overflow: clip !important; word-break: break-word; }
          .ledger-row > :nth-child(4)::before { content: 'Debit'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
          .ledger-row > :nth-child(5)::before { content: 'Credit'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
          .ledger-row > :nth-child(6)::before { content: 'Balance'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
        }
      `}</style>

      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20, flexWrap: "wrap" }}>
        <BackButton fallbackHref="/dashboard/reports" />
        <div style={{ flex: 1, minWidth: 200 }}>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>
            🚚 Vendor Ledger
          </h1>
          <p style={{ color: "var(--text-muted)", fontSize: 13, margin: 0 }}>Transaction history for a specific supplier</p>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <select
            className="supplier-select"
            value={selectedSupplierId}
            onChange={(e) => setSelectedSupplierId(e.target.value)}
          >
            <option value="">— Select Supplier —</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.code} – {s.name}
              </option>
            ))}
          </select>
          <input type="date" className="date-input" value={startDate} onChange={e => setStartDate(e.target.value)} />
          <span style={{ color: "var(--text-muted)", fontSize: 12 }}>to</span>
          <input type="date" className="date-input" value={endDate} onChange={e => setEndDate(e.target.value)} />
          <div className="oa-export-group">
          <button className="oa-btn oa-btn-outline" onClick={fetchLedger}>Refresh</button>
          <button className="oa-btn oa-btn-outline" onClick={handlePrintPDF}><Download size={14} /> PDF</button>
          <ExcelButton onExport={handleExcel} disabled={!supplier || sortedLines.length === 0} />
        </div>
        </div>
      </div>

      {errorMsg && (
        <div style={{ background: "var(--card)", color: "var(--danger)", padding: "10px 14px", borderRadius: 8, marginBottom: 12, fontSize: 13, border: "1px solid var(--danger-border)" }}>
          {errorMsg}
        </div>
      )}

      {selectedSupplierId && supplier ? (
        <>
          <div style={{
            background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12,
            padding: "12px 20px", marginBottom: 20, display: "flex", alignItems: "center", gap: 16
          }}>
            <div style={{ background: "var(--bg-soft)", borderRadius: 8, padding: "6px 12px", fontWeight: 700, fontSize: 14, color: "var(--primary)" }}>
              {supplier.code}
            </div>
            <div>
              <div style={{ fontWeight: 700, color: "var(--text)" }}>{supplier.name}</div>
            </div>
          </div>

          <div className="summary-grid">
            <div className="summary-item">
              <div className="summary-label">Total Debits</div>
              <div className="summary-value" style={{ color: "var(--danger)", fontVariantNumeric: "tabular-nums" }}>{fc ? <><CurrencyTag size={12} code={ccy} />{fmtMoney(totalDebitFc)}<div style={{ fontSize: 11, fontWeight: 500, color: "var(--text-muted)" }}><Cur /> {fmtMoney(totalDebit)}</div></> : <><CurrencyTag size={12} />{fmtMoney(totalDebit)}</>}</div>
            </div>
            <div className="summary-item">
              <div className="summary-label">Total Credits</div>
              <div className="summary-value" style={{ color: "var(--success)", fontVariantNumeric: "tabular-nums" }}>{fc ? <><CurrencyTag size={12} code={ccy} />{fmtMoney(totalCreditFc)}<div style={{ fontSize: 11, fontWeight: 500, color: "var(--text-muted)" }}><Cur /> {fmtMoney(totalCredit)}</div></> : <><CurrencyTag size={12} />{fmtMoney(totalCredit)}</>}</div>
            </div>
            <div className="summary-item">
              <div className="summary-label">Closing Balance</div>
              <div className="summary-value" style={{ color: closingBalance >= 0 ? "var(--success)" : "var(--danger)" }}>
                {fc ? <><CurrencyTag size={12} code={ccy} />{fmtMoney(closingBalanceFc)}<div style={{ fontSize: 11, fontWeight: 500, color: "var(--text-muted)" }}><Cur /> {fmtMoney(closingBalance)}</div></> : <><CurrencyTag size={12} />{fmtMoney(closingBalance)}</>}
              </div>
            </div>
          </div>

          {loading ? (
            <div style={{ textAlign: "center", padding: 40, color: "var(--text-muted)" }}>Loading ledger entries…</div>
          ) : sortedLines.length === 0 ? (
            <div className="ledger-card" style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>
              No transactions found for this period.
            </div>
          ) : (
            <div className="ledger-card">
              <div className="ledger-header">
                <button className="sort-btn" onClick={() => handleSort("date")}>Date {getSortIcon("date")}</button>
                <button className="sort-btn" onClick={() => handleSort("entry_no")}>Entry # {getSortIcon("entry_no")}</button>
                <button className="sort-btn" onClick={() => handleSort("description")} style={{ textAlign: "left", justifyContent: "flex-start" }}>Description {getSortIcon("description")}</button>
                <button className="sort-btn" onClick={() => handleSort("debit")} style={{ textAlign: "right", justifyContent: "flex-end" }}>Debit ({ccy}) {getSortIcon("debit")}</button>
                <button className="sort-btn" onClick={() => handleSort("credit")} style={{ textAlign: "right", justifyContent: "flex-end" }}>Credit ({ccy}) {getSortIcon("credit")}</button>
                <span className="sort-btn" style={{ textAlign: "right", justifyContent: "flex-end", cursor: "default" }}>Balance ({ccy})</span>
              </div>
              {sortedLines.map((line, idx) => (
                <div key={line.id || idx} className={`ledger-row ${line.isOpening ? "opening-row" : ""}`}>
                  <span className="cell-no-wrap" style={{ fontSize: 12 }}>{showDate(line.date)}</span>
                  <span className="cell-no-wrap" style={{ color: "var(--primary)", fontSize: 12 }} title={line.entry_no || ""}>
                    <DrillLink href={journalHref(line.entry_id)} title="Open journal entry">{line.entry_no || "—"}</DrillLink>
                  </span>
                  <span className="cell-no-wrap" title={line.description} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {line.isOpening
                      ? <OpeningDrillLink href={openingDrillHref("/dashboard/reports/vendor-ledger", { supplierId: String(selectedSupplierId) }, line.drill)}>{line.description}</OpeningDrillLink>
                      : <DrillLink href={line.href} title="Open document">{line.description}</DrillLink>}
                  </span>
                  <span className="cell-no-wrap" style={{ textAlign: "right", color: line.debit > 0 ? "var(--danger)" : "var(--text-muted)", fontWeight: line.debit > 0 ? 600 : 400 }}>
                    {fc
                      ? (line.debit > 0 ? <>{line.debitFc > 0 ? fmtMoney(line.debitFc) : "—"}<small style={{ display: "block", fontWeight: 400, fontSize: 11, color: "var(--text-muted)" }}><Cur /> {fmtMoney(line.debit)}</small></> : "—")
                      : (line.debit > 0 ? fmtMoney(line.debit) : "—")}
                  </span>
                  <span className="cell-no-wrap" style={{ textAlign: "right", color: line.credit > 0 ? "var(--success)" : "var(--text-muted)", fontWeight: line.credit > 0 ? 600 : 400 }}>
                    {fc
                      ? (line.credit > 0 ? <>{line.creditFc > 0 ? fmtMoney(line.creditFc) : "—"}<small style={{ display: "block", fontWeight: 400, fontSize: 11, color: "var(--text-muted)" }}><Cur /> {fmtMoney(line.credit)}</small></> : "—")
                      : (line.credit > 0 ? fmtMoney(line.credit) : "—")}
                  </span>
                  <span className="cell-no-wrap" style={{ textAlign: "right", fontWeight: 600, color: line.running_balance >= 0 ? "var(--success)" : "var(--danger)" }}>
                    {fc
                      ? <>{fmtMoney(line.runningFc || 0)}<small style={{ display: "block", fontWeight: 400, fontSize: 11, color: "var(--text-muted)" }}><Cur /> {fmtMoney(line.running_balance)}</small></>
                      : fmtMoney(line.running_balance)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <div style={{ textAlign: "center", padding: 60, color: "var(--text-muted)" }}>
          <p style={{ fontSize: 16 }}>Select a supplier above to view their ledger.</p>
        </div>
      )}
    </div>
  )
}