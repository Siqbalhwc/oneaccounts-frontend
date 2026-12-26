"use client"

import { showDate } from "@/lib/dates"
import { useState, useEffect, useMemo } from "react"
import Cur from "@/components/Cur"
import { useCompanyTime } from "@/hooks/useCompanyTime"
import { usePersistedState } from "@/hooks/useReportFilters"
import BackButton from "@/components/BackButton"
import AccountPicker from "@/components/AccountPicker"
import { createBrowserClient } from "@supabase/ssr"
import { useRouter, useSearchParams } from "next/navigation"
import { ArrowUpDown, ArrowUp, ArrowDown, Printer, ChevronLeft, ChevronRight, Download } from "lucide-react"
import { useRole } from "@/contexts/RoleContext"
import { useCompany } from "@/contexts/CompanyContext"
import { useTagsOff } from "@/hooks/useTagsOff"
import { getCompanyContact } from "@/lib/pdf/reportCommon"
import { generateGeneralLedgerPDF } from "@/lib/pdf/generalLedgerPDF"
import ExcelButton from "@/components/ExcelButton"
import { exportLedgerExcel } from "@/lib/excelExport"
import { round2, fmtMoney } from "@/lib/money"
import CurrencyTag from "@/components/CurrencyTag"
import OpeningDrillLink from "@/components/OpeningDrillLink"
import { openingDrillHref } from "@/lib/openingDrill"
import DrillLink from "@/components/DrillLink"
import { journalHref, sourceHref } from "@/lib/drilldown"

type SortField = "date" | "description" | "debit" | "credit" | "running_balance"
type SortDir   = "asc" | "desc"

const ROWS_PER_PAGE = 50

export default function GeneralLedgerPage() {
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  const router       = useRouter()
  const searchParams = useSearchParams()
  const { role }     = useRole()
  const { companyId: ctxCompanyId, companyName, companyTagline, logoUrl } = useCompany()
  const canView = role === "admin" || role === "accountant"

  const urlAccountId = searchParams.get("accountId")
  const [selectedAccountId, setSelectedAccountId] = usePersistedState<string>("selectedAccountId", urlAccountId || "")
  const [accounts, setAccounts]   = useState<any[]>([])
  const [account,  setAccount]    = useState<any>(null)
  const [companyId, setCompanyId] = useState<string>("")

  const { today } = useCompanyTime()
  const now = new Date(`${today()}T12:00:00`)   // noon of the company date
  const [startDate, setStartDate] = usePersistedState("startDate", searchParams.get("startDate") || `${now.getFullYear()}-01-01`)
  const [endDate,   setEndDate]   = usePersistedState("endDate", searchParams.get("endDate")   || today())

  // Tag filter options
  const [projects,   setProjects]   = useState<any[]>([])
  const [donors,     setDonors]     = useState<any[]>([])
  const [activities, setActivities] = useState<any[]>([])
  const [locations,  setLocations]  = useState<any[]>([])

  // Selected tag filter values
  const [projectId,  setProjectId]  = usePersistedState("projectId", "")
  const [donorId,    setDonorId]    = usePersistedState("donorId", "")
  const tagsOff = useTagsOff()
  const [savedActivityId, setActivityId] = usePersistedState("activityId", "")
  const activityId = tagsOff ? "" : savedActivityId
  const [savedLocationId, setLocationId] = usePersistedState("locationId", "")
  const locationId = tagsOff ? "" : savedLocationId

  const [ledgerLines, setLedgerLines] = useState<any[]>([])
  const [tagLabels,   setTagLabels]   = useState<Record<string, string>>({})
  const [loading,     setLoading]     = useState(true)
  const [errorMsg,    setErrorMsg]    = useState("")

  const [sortField, setSortField] = usePersistedState<SortField>("sortField", "date")
  const [sortDir,   setSortDir]   = usePersistedState<SortDir>("sortDir", "asc")

  // Pagination state
  const [currentPage, setCurrentPage] = usePersistedState("currentPage", 1)

  // ── Fetch company ID, accounts, and tag options ───────────────────
  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      const cid = (user?.app_metadata as any)?.company_id
      if (!cid) return
      setCompanyId(cid)
      supabase.from("accounts")   .select("id, code, name, type").eq("company_id", cid).order("code")
        .then(({ data }) => data && setAccounts(data))
      supabase.from("projects")   .select("id, name").eq("company_id", cid).is("deleted_at", null).order("name")
        .then(({ data }) => data && setProjects(data))
      supabase.from("donors")     .select("id, name").eq("company_id", cid).is("deleted_at", null).order("name")
        .then(({ data }) => data && setDonors(data))
      supabase.from("activities") .select("id, name").eq("company_id", cid).is("deleted_at", null).order("name")
        .then(({ data }) => data && setActivities(data))
      supabase.from("locations")  .select("id, name").eq("company_id", cid).order("name")
        .then(({ data }) => data && setLocations(data))
    })
  }, [])

  useEffect(() => {
    if (urlAccountId && accounts.length > 0) setSelectedAccountId(urlAccountId)
  }, [urlAccountId, accounts])

  useEffect(() => {
    if (!selectedAccountId || !companyId) { setAccount(null); return }
    supabase.from("accounts")
      .select("id, code, name, type")
      .eq("id", selectedAccountId)
      .eq("company_id", companyId)
      .single()
      .then(({ data }) => data && setAccount(data))
  }, [selectedAccountId, companyId])

  // ── Fetch ledger via secure API ───────────────────────────────────
  const fetchLedger = async () => {
    if (!selectedAccountId || !companyId) return
    setLoading(true)
    setErrorMsg("")
    setCurrentPage(1)

    const params = new URLSearchParams({ accountId: selectedAccountId, startDate, endDate })
    if (projectId)  params.append("projectId",  projectId)
    if (donorId)    params.append("donorId",    donorId)
    if (activityId) params.append("activityId", activityId)
    if (locationId) params.append("locationId", locationId)

    try {
      const res  = await fetch(`/api/general-ledger?${params.toString()}`)
      const data = await res.json()
      if (data.error) {
        setErrorMsg(data.error)
        setLedgerLines([])
        setTagLabels({})
      } else {
        setLedgerLines(data.lines   || [])
        setTagLabels(data.tagLabels || {})
      }
    } catch (e: any) {
      setErrorMsg(e.message || "Failed to load ledger")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (selectedAccountId && companyId) fetchLedger()
  }, [selectedAccountId, companyId, startDate, endDate, projectId, donorId, activityId, locationId])

  // ── Sorting ───────────────────────────────────────────────────────
  const sortedLines = useMemo(() => {
    const list = [...ledgerLines]
    list.sort((a, b) => {
      if (a.isOpening && !b.isOpening) return -1
      if (!a.isOpening && b.isOpening) return 1
      let valA: any, valB: any
      if (["debit", "credit", "running_balance"].includes(sortField)) {
        valA = a[sortField] || 0; valB = b[sortField] || 0
      } else {
        valA = (a[sortField] || "").toString().toLowerCase()
        valB = (b[sortField] || "").toString().toLowerCase()
      }
      if (valA < valB) return sortDir === "asc" ? -1 : 1
      if (valA > valB) return sortDir === "asc" ?  1 : -1
      return 0
    })
    return list
  }, [ledgerLines, sortField, sortDir])

  // Pagination slicing
  const totalRows = sortedLines.length
  const totalPages = Math.ceil(totalRows / ROWS_PER_PAGE)
  const startIdx = (currentPage - 1) * ROWS_PER_PAGE
  const paginatedLines = sortedLines.slice(startIdx, startIdx + ROWS_PER_PAGE)

  const handleSort = (field: SortField) => {
    if (sortField === field) setSortDir(prev => prev === "asc" ? "desc" : "asc")
    else { setSortField(field); setSortDir("asc") }
    setCurrentPage(1)
  }
  const getSortIcon = (field: SortField) => {
    if (sortField !== field) return <ArrowUpDown size={12} style={{ opacity: 0.5 }} />
    return sortDir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />
  }

  const totalDebit    = sortedLines.filter(l => !l.isOpening).reduce((s, l) => s + l.debit,  0)
  const totalCredit   = sortedLines.filter(l => !l.isOpening).reduce((s, l) => s + l.credit, 0)
  const closingBalance = sortedLines.length > 0
    ? sortedLines[sortedLines.length - 1].running_balance
    : 0

  // ── PDF ───────────────────────────────────────────────────────────
  const handlePrintPDF = async () => {
    if (!account || sortedLines.length === 0) return
    const contact = await getCompanyContact(ctxCompanyId)
    const doc = await generateGeneralLedgerPDF({
      companyName:    companyName    || "",
      ...contact,
      companyTagline: companyTagline || "",
      logoUrl,
      accountName:    account.name,
      accountCode:    account.code,
      startDate,
      endDate,
      totalDebit,
      totalCredit,
      closingBalance,
      ledgerLines:    sortedLines,
      tagLabels,
    })
    doc.save(`General_Ledger_${account.code}.pdf`)
  }

  // EXCEL-EXPORT: the same lines as the screen and the PDF
  const handleExcel = () => {
    if (!account || sortedLines.length === 0) return
    exportLedgerExcel({ fileBase: `General_Ledger_${account.code}`, title: "General Ledger", who: `${account.code} - ${account.name}`,
      startDate, endDate, lines: sortedLines, withParty: true, notes: tagLabels && Object.keys(tagLabels).length ? [Object.entries(tagLabels).map(([k, v]) => `${k}: ${v}`).join("  |  ")] : undefined })
  }

  if (!role)     return <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)" }}>Loading...</div>
  if (!canView)  return <div style={{ padding: 24, textAlign: "center", color: "var(--text)" }}><h2>Access Denied</h2></div>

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
          grid-template-columns: 90px 100px minmax(140px, 1fr) minmax(120px, 0.7fr) 110px 110px 130px;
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
          grid-template-columns: 90px 100px minmax(140px, 1fr) minmax(120px, 0.7fr) 110px 110px 130px;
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
        .date-input, .select-input { height: 34px; border: 1.5px solid var(--border); border-radius: 8px; padding: 0 10px; font-size: 12px; background: var(--card); color: var(--text); outline: none; font-family: inherit; width: 140px; }
        .date-input:focus, .select-input:focus { border-color: var(--primary); }
        .btn-pagination { padding: 4px 12px; font-size: 12px; }
        .account-select { height: 34px; border: 1.5px solid var(--border); border-radius: 8px; padding: 0 10px; font-size: 12px; background: var(--card); color: var(--text); outline: none; font-family: inherit; min-width: 220px; }
        .account-select:focus { border-color: var(--primary); }
        @media (max-width: 640px) {
          .ledger-header { display: none; }
          .ledger-row { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px 10px; padding: 12px 14px; }
          .ledger-row > :nth-child(1) { grid-column: 1 / 3; }
          .ledger-row > :nth-child(2) { grid-column: 3; text-align: right; }
          .ledger-row > :nth-child(3) { grid-column: 1 / -1; white-space: normal !important; overflow: visible !important; text-overflow: clip !important; word-break: break-word; }
          .ledger-row > :nth-child(4) { grid-column: 1 / -1; }
          .ledger-row > :nth-child(5)::before { content: 'Debit'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
          .ledger-row > :nth-child(6)::before { content: 'Credit'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
          .ledger-row > :nth-child(7)::before { content: 'Balance'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
        }
      `}</style>

      {/* ── Toolbar ── */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20, flexWrap: "wrap" }}>
        <BackButton fallbackHref="/dashboard/reports" />
        <div style={{ flex: 1, minWidth: 200 }}>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>📒 General Ledger</h1>
          <p style={{ color: "var(--text-muted)", fontSize: 13, margin: 0 }}>Transaction history for a specific account</p>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <AccountPicker className="account-select" style={{ width: 300, maxWidth: "100%" }} accounts={accounts} value={selectedAccountId} onChange={setSelectedAccountId} placeholder="— Select Account —" />
          <input type="date" className="date-input" value={startDate} onChange={e => setStartDate(e.target.value)} />
          <span style={{ color: "var(--text-muted)", fontSize: 12 }}>to</span>
          <input type="date" className="date-input" value={endDate}   onChange={e => setEndDate(e.target.value)} />
          <div className="oa-export-group">
          <button className="oa-btn oa-btn-outline" onClick={fetchLedger}>Refresh</button>
          <button className="oa-btn oa-btn-outline" onClick={handlePrintPDF}><Download size={14} /> PDF</button>
          <ExcelButton onExport={handleExcel} disabled={!account || sortedLines.length === 0} />
        </div>
        </div>
      </div>

      {/* ── Tag filters ── */}
      <div style={{ display: "flex", gap: 10, marginBottom: 16, flexWrap: "wrap" }}>
        <select className="select-input" value={projectId}  onChange={e => setProjectId(e.target.value)}>
          <option value="">All Projects</option>
          {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select className="select-input" value={donorId}    onChange={e => setDonorId(e.target.value)}>
          <option value="">All Donors</option>
          {donors.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <select className="select-input" style={tagsOff ? { display: "none" } : undefined} value={activityId} onChange={e => setActivityId(e.target.value)}>
          <option value="">All Activities</option>
          {activities.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <select className="select-input" style={tagsOff ? { display: "none" } : undefined} value={locationId} onChange={e => setLocationId(e.target.value)}>
          <option value="">All Locations</option>
          {locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </div>

      {errorMsg && (
        <div style={{ background: "var(--card)", color: "var(--danger)", padding: "10px 14px", borderRadius: 8, marginBottom: 12, fontSize: 13, border: "1px solid var(--danger-border)" }}>
          {errorMsg}
        </div>
      )}

      {selectedAccountId && account ? (
        <>
          {/* Account badge */}
          <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, padding: "12px 20px", marginBottom: 20, display: "flex", alignItems: "center", gap: 16 }}>
            <div style={{ background: "var(--bg-soft)", borderRadius: 8, padding: "6px 12px", fontWeight: 700, fontSize: 14, color: "var(--primary)" }}>{account.code}</div>
            <div>
              <div style={{ fontWeight: 700, color: "var(--text)" }}>{account.name}</div>
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{account.type}</div>
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginLeft: "auto" }}>
              {tagLabels.project  && <span style={{ fontSize: 11, padding: "3px 8px", borderRadius: 6, background: "var(--bg-soft)", color: "var(--text-muted)" }}>Project: {tagLabels.project}</span>}
              {tagLabels.donor    && <span style={{ fontSize: 11, padding: "3px 8px", borderRadius: 6, background: "var(--bg-soft)", color: "var(--text-muted)" }}>Donor: {tagLabels.donor}</span>}
              {tagLabels.activity && <span style={{ fontSize: 11, padding: "3px 8px", borderRadius: 6, background: "var(--bg-soft)", color: "var(--text-muted)" }}>Activity: {tagLabels.activity}</span>}
              {tagLabels.location && <span style={{ fontSize: 11, padding: "3px 8px", borderRadius: 6, background: "var(--bg-soft)", color: "var(--text-muted)" }}>Location: {tagLabels.location}</span>}
            </div>
          </div>

          {/* Summary cards */}
          <div className="summary-grid">
            <div className="summary-item">
              <div className="summary-label">Total Debits</div>
              <div className="summary-value" style={{ color: "var(--danger)", fontVariantNumeric: "tabular-nums" }}><CurrencyTag size={12} />{fmtMoney(totalDebit)}</div>
            </div>
            <div className="summary-item">
              <div className="summary-label">Total Credits</div>
              <div className="summary-value" style={{ color: "var(--success)", fontVariantNumeric: "tabular-nums" }}><CurrencyTag size={12} />{fmtMoney(totalCredit)}</div>
            </div>
            <div className="summary-item">
              <div className="summary-label">Closing Balance</div>
              <div className="summary-value" style={{ color: closingBalance >= 0 ? "var(--success)" : "var(--danger)" }}>
                <CurrencyTag size={12} />{fmtMoney(Math.abs(closingBalance))}
                <span style={{ fontSize: 12, fontWeight: 400, marginLeft: 4 }}>{closingBalance >= 0 ? "Dr" : "Cr"}</span>
              </div>
            </div>
          </div>

          {/* Ledger table with pagination */}
          {loading ? (
            <div style={{ textAlign: "center", padding: 40, color: "var(--text-muted)" }}>Loading ledger entries…</div>
          ) : sortedLines.length === 0 ? (
            <div className="ledger-card" style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>No transactions found for this period.</div>
          ) : (
            <>
              <div className="ledger-card">
                <div className="ledger-header">
                  <button className="sort-btn" onClick={() => handleSort("date")}>Date {getSortIcon("date")}</button>
                  <button className="sort-btn" onClick={() => handleSort("description")}>Entry #{getSortIcon("description")}</button>
                  <span>Description</span>
                  <span>Party</span>
                  <button className="sort-btn" onClick={() => handleSort("debit")}            style={{ textAlign: "right", justifyContent: "flex-end" }}>Debit (<Cur />) {getSortIcon("debit")}</button>
                  <button className="sort-btn" onClick={() => handleSort("credit")}           style={{ textAlign: "right", justifyContent: "flex-end" }}>Credit (<Cur />) {getSortIcon("credit")}</button>
                  <span className="sort-btn" style={{ textAlign: "right", justifyContent: "flex-end", cursor: "default" }}>Balance (<Cur />)</span>
                </div>
                {paginatedLines.map((line, idx) => (
                  <div key={line.id || idx} className={`ledger-row ${line.isOpening ? "opening-row" : ""}`}>
                    <span style={{ fontSize: 12 }}>{line.isOpening ? "" : showDate(line.date)}</span>
                    <span style={{ color: "var(--primary)", fontSize: 12 }}><DrillLink href={journalHref(line.entry_id)} title="Open journal entry">{line.entry_no}</DrillLink></span>
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{line.isOpening
                      ? <OpeningDrillLink href={openingDrillHref("/dashboard/reports/general-ledger", { accountId: String(selectedAccountId) }, line.drill)}>{line.description}</OpeningDrillLink>
                      : <DrillLink href={sourceHref(line.source_type, line.source_id)} title="Open document">{line.description}</DrillLink>}</span>
                    <span title={line.party_name ? ((line.party_kind === "supplier" ? "Vendor: " : "Customer: ") + line.party_name) : ""} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 12, color: "var(--text-muted)" }}>{line.party_name || ""}</span>
                    <span style={{ textAlign: "right", color: line.debit  > 0 ? "var(--danger)" : "var(--text-muted)", fontWeight: line.debit  > 0 ? 600 : 400 }}>{line.debit  > 0 ? fmtMoney(line.debit)  : "—"}</span>
                    <span style={{ textAlign: "right", color: line.credit > 0 ? "var(--success)" : "var(--text-muted)", fontWeight: line.credit > 0 ? 600 : 400 }}>{line.credit > 0 ? fmtMoney(line.credit) : "—"}</span>
                    <span style={{ textAlign: "right", fontWeight: 600, color: line.running_balance >= 0 ? "var(--success)" : "var(--danger)" }}>
                      {fmtMoney(Math.abs(line.running_balance))}
                      <span style={{ fontSize: 10, marginLeft: 2 }}>{line.running_balance >= 0 ? "Dr" : "Cr"}</span>
                    </span>
                  </div>
                ))}
              </div>

              {/* Pagination controls */}
              {totalPages > 1 && (
                <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8, marginTop: 16 }}>
                  <button
                    className="oa-btn oa-btn-outline btn-pagination"
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                  >
                    <ChevronLeft size={14} /> Previous
                  </button>
                  <span style={{ fontSize: 13, color: "var(--text-muted)" }}>
                    Page {currentPage} of {totalPages}
                  </span>
                  <button
                    className="oa-btn oa-btn-outline btn-pagination"
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    disabled={currentPage === totalPages}
                  >
                    Next <ChevronRight size={14} />
                  </button>
                </div>
              )}
            </>
          )}
        </>
      ) : (
        <div style={{ textAlign: "center", padding: 60, color: "var(--text-muted)" }}>
          <p style={{ fontSize: 16 }}>Select an account above to view its ledger.</p>
        </div>
      )}
    </div>
  )
}