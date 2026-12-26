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
import { ArrowUpDown, ArrowUp, ArrowDown, Printer, Download } from "lucide-react"
import { useRole } from "@/contexts/RoleContext"
import { useCompany } from "@/contexts/CompanyContext"
import { getCompanyContact } from "@/lib/pdf/reportCommon"
import { generateGeneralLedgerPDF } from "@/lib/pdf/generalLedgerPDF"
import ExcelButton from "@/components/ExcelButton"
import { exportLedgerExcel } from "@/lib/excelExport"
import { round2, fmtMoney } from "@/lib/money"
import CurrencyTag from "@/components/CurrencyTag"
import OpeningDrillLink from "@/components/OpeningDrillLink"
import { openingDrillHref } from "@/lib/openingDrill"
import DrillLink from "@/components/DrillLink"
import { sourceHref } from "@/lib/drilldown"
import { sourceLabel } from "@/lib/reportDrill"
import { X } from "lucide-react"

type SortField = "date" | "entry_no" | "description" | "debit" | "credit" | "running_balance"
type SortDir   = "asc" | "desc"

export default function LedgerPage() {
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
  const [accounts,   setAccounts]   = useState<any[]>([])
  const [account,    setAccount]    = useState<any>(null)
  const [companyId,  setCompanyId]  = useState<string>("")

  const { today } = useCompanyTime()
  const now = new Date(`${today()}T12:00:00`)   // noon of the company date
  const [startDate, setStartDate] = usePersistedState("startDate", searchParams.get("startDate") || `${now.getFullYear()}-01-01`)
  const [endDate,   setEndDate]   = usePersistedState("endDate", searchParams.get("endDate")   || today())

  // Drill-down filters coming from a report (Profit & Loss etc.): a numeric id, or "none" = lines with no tag
  const [tagProject,  setTagProject]  = useState(searchParams.get("projectId")  || "")
  const [tagLocation, setTagLocation] = useState(searchParams.get("locationId") || "")
  const [tagActivity, setTagActivity] = useState(searchParams.get("activityId") || "")
  const [periodOnly,  setPeriodOnly]  = useState(searchParams.get("periodOnly") === "1" || !!searchParams.get("accountIds"))
  // Several accounts at once (a section total opened from a report)
  const [multiIds, setMultiIds] = useState(searchParams.get("accountIds") || "")
  const [multiTitle, setMultiTitle] = useState(searchParams.get("title") || "")
  const [tagNames, setTagNames] = useState<Record<string, string>>({})
  const [apiTotals, setApiTotals] = useState<{ debit: number; credit: number } | null>(null)
  const urlKey = searchParams.toString()
  useEffect(() => {
    setTagProject(searchParams.get("projectId") || "")
    setTagLocation(searchParams.get("locationId") || "")
    setTagActivity(searchParams.get("activityId") || "")
    setPeriodOnly(searchParams.get("periodOnly") === "1" || !!searchParams.get("accountIds"))
    setMultiIds(searchParams.get("accountIds") || "")
    setMultiTitle(searchParams.get("title") || "")
  }, [urlKey])
  const multi = !!multiIds
  const multiCount = multiIds ? multiIds.split(",").filter(Boolean).length : 0

  // Names for the filter chips (small lookups; failure just shows the id)
  useEffect(() => {
    const cid = ctxCompanyId || companyId
    if (!cid) return
    const look = (key: string, table: string, id: string) => {
      if (!id || id === "none") return
      supabase.from(table).select("name").eq("id", Number(id)).eq("company_id", cid).maybeSingle()
        .then(({ data }) => { if (data) setTagNames(n => ({ ...n, [key]: (data as any).name })) })
    }
    look("project", "projects", tagProject)
    look("location", "locations", tagLocation)
    look("activity", "activities", tagActivity)
  }, [tagProject, tagLocation, tagActivity, ctxCompanyId, companyId])

  const [ledgerLines, setLedgerLines] = useState<any[]>([])
  const [loading,     setLoading]     = useState(true)
  const [errorMsg,    setErrorMsg]    = useState("")
  const [sortField,   setSortField]   = usePersistedState<SortField>("sortField", "date")
  const [sortDir,     setSortDir]     = usePersistedState<SortDir>("sortDir", "asc")

  // Boot: load accounts
  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      const cid = (user?.app_metadata as any)?.company_id
      if (!cid) return
      setCompanyId(cid)
      supabase.from("accounts").select("id, code, name, type").eq("company_id", cid).order("code")
        .then(({ data }) => data && setAccounts(data))
    })
  }, [])

  useEffect(() => {
    if (urlAccountId && accounts.length > 0) setSelectedAccountId(urlAccountId)
  }, [urlAccountId, accounts])

  useEffect(() => {
    if (multi) { setAccount({ id: 0, code: "Multi", name: multiTitle || "Selected accounts", type: `${multiCount} accounts` }); return }
    if (!selectedAccountId || !companyId) { setAccount(null); return }
    supabase.from("accounts")
      .select("id, code, name, type")
      .eq("id", selectedAccountId)
      .eq("company_id", companyId)
      .single()
      .then(({ data }) => data && setAccount(data))
  }, [selectedAccountId, companyId, multi, multiTitle, multiCount])

  // ── Fetch ledger via secure API ──────────────────────────────────
  const fetchLedger = async () => {
    if ((!selectedAccountId && !multi) || !companyId) return
    setLoading(true)
    setErrorMsg("")

    const params = new URLSearchParams({ startDate, endDate })
    if (multi) params.set("accountIds", multiIds)
    else params.set("accountId", selectedAccountId)
    if (tagProject)  params.set("projectId",  tagProject)
    if (tagLocation) params.set("locationId", tagLocation)
    if (tagActivity) params.set("activityId", tagActivity)
    if (periodOnly)  params.set("periodOnly", "1")

    try {
      const res  = await fetch(`/api/general-ledger?${params.toString()}`)
      const data = await res.json()
      if (!res.ok || data.error) {
        setErrorMsg(data.error || "Failed to load ledger")
        setLedgerLines([])
      } else {
        setLedgerLines(data.lines || [])
        setApiTotals(data.totals || null)
      }
    } catch (e: any) {
      setErrorMsg(e.message || "Failed to load ledger")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if ((selectedAccountId || multi) && companyId) fetchLedger()
  }, [selectedAccountId, companyId, startDate, endDate, tagProject, tagLocation, tagActivity, periodOnly, multiIds])

  // ── Sorting – now includes entry_no separately ─────────────────
  const sortedLines = useMemo(() => {
    const list = [...ledgerLines]
    list.sort((a, b) => {
      if (a.isOpening && !b.isOpening) return -1
      if (!a.isOpening && b.isOpening) return 1
      let valA: any, valB: any
      if (["debit","credit","running_balance"].includes(sortField)) {
        valA = a[sortField] || 0
        valB = b[sortField] || 0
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

  const handleSort = (field: SortField) => {
    if (sortField === field) setSortDir(p => p === "asc" ? "desc" : "asc")
    else { setSortField(field); setSortDir("asc") }
  }
  const getSortIcon = (field: SortField) => {
    if (sortField !== field) return <ArrowUpDown size={12} style={{ opacity: 0.5 }} />
    return sortDir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />
  }

  const totalDebit    = sortedLines.filter(l => !l.isOpening).reduce((s,l) => s + l.debit,  0)
  const totalCredit   = sortedLines.filter(l => !l.isOpening).reduce((s,l) => s + l.credit, 0)
  const closingBalance = sortedLines.length > 0 ? sortedLines[sortedLines.length - 1].running_balance : 0

  // Exports carry the account code in front of the description when several accounts are shown
  const exportLines = multi ? sortedLines.map(l => (l.account_code ? { ...l, description: `${l.account_code} · ${l.description}` } : l)) : sortedLines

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
      startDate, endDate,
      totalDebit, totalCredit, closingBalance,
      ledgerLines: exportLines,
    })
    doc.save(`General_Ledger_${account.code}.pdf`)
  }

  // EXCEL-EXPORT: the same lines as the screen and the PDF
  const handleExcel = () => {
    if (!account || sortedLines.length === 0) return
    exportLedgerExcel({ fileBase: `General_Ledger_${account.code}`, title: "General Ledger", who: `${account.code} - ${account.name}`,
      startDate, endDate, lines: exportLines, withParty: true })
  }

  if (!role)    return <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)" }}>Loading...</div>
  if (!canView) return <div style={{ padding: 24, textAlign: "center", color: "var(--text)" }}><h2>Access Denied</h2><p style={{ color: "var(--text-muted)" }}>You do not have permission to view this page.</p></div>

  return (
    <div style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .ledger-card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 0; box-shadow: var(--shadow-sm); overflow: hidden; }
        .summary-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 20px; }
        .summary-item { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 16px; }
        .summary-label { font-size: 10px; font-weight: 700; text-transform: uppercase; color: var(--text-muted); margin-bottom: 4px; }
        .summary-value { font-size: 22px; font-weight: 800; color: var(--text); }
        .ledger-header { display: grid; grid-template-columns: 90px 130px minmax(140px, 1fr) minmax(120px, 0.7fr) 110px 110px 130px; padding: 14px 24px; background: var(--card); font-size: 10px; font-weight: 700; text-transform: uppercase; color: var(--text-muted); border-bottom: 1px solid var(--border); }
        .ledger-row { display: grid; grid-template-columns: 90px 130px minmax(140px, 1fr) minmax(120px, 0.7fr) 110px 110px 130px; padding: 12px 24px; border-bottom: 1px solid var(--border); font-size: 13px; align-items: center; transition: background 0.15s; cursor: pointer; }
        .ledger-row:hover { background: var(--card-hover); }
        .ledger-row:last-child { border-bottom: none; }
        .opening-row { background: var(--bg-soft); font-weight: 600; cursor: default; }
        .sort-btn { background: none; border: none; cursor: pointer; font: inherit; color: var(--text-muted); display: inline-flex; align-items: center; gap: 4px; padding: 0; font-weight: 700; text-transform: uppercase; font-size: 10px; }
        .sort-btn:hover { color: var(--primary); }
        .date-input { height: 34px; border: 1.5px solid var(--border); border-radius: 8px; padding: 0 10px; font-size: 12px; background: var(--card); color: var(--text); outline: none; font-family: inherit; width: 140px; }
        .date-input:focus { border-color: var(--primary); }
        .account-select { height: 34px; border: 1.5px solid var(--border); border-radius: 8px; padding: 0 10px; font-size: 12px; background: var(--card); color: var(--text); outline: none; font-family: inherit; min-width: 200px; }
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
          <p style={{ color: "var(--text-muted)", fontSize: 13, margin: 0 }}>Full transaction history for a selected account</p>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <AccountPicker className="account-select" style={{ width: 300, maxWidth: "100%" }} accounts={accounts} value={selectedAccountId} onChange={(v: string) => { if (multi) { setMultiIds(""); setMultiTitle(""); router.replace("/dashboard/reports/ledger") } setSelectedAccountId(v) }} placeholder="— Select Account —" />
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

      {errorMsg && (
        <div style={{ background: "var(--card)", color: "var(--danger)", padding: "10px 14px", borderRadius: 8, marginBottom: 12, fontSize: 13, border: "1px solid var(--danger-border)" }}>
          {errorMsg}
        </div>
      )}

      {(tagProject || tagLocation || tagActivity || periodOnly || multi) && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 14, fontSize: 12 }}>
          {[
            { label: "Project", value: tagProject, name: tagNames.project, clear: () => setTagProject("") },
            { label: "Location", value: tagLocation, name: tagNames.location, clear: () => setTagLocation("") },
            { label: "Activity", value: tagActivity, name: tagNames.activity, clear: () => setTagActivity("") },
          ].filter(c => c.value).map(c => (
            <span key={c.label} style={{ display: "inline-flex", alignItems: "center", gap: 6, background: "var(--primary-bg)", border: "1px solid var(--primary-border)", color: "var(--text)", borderRadius: 999, padding: "4px 6px 4px 12px", fontWeight: 600 }}>
              {c.label}: {c.value === "none" ? "Not tagged" : (c.name || `#${c.value}`)}
              <button type="button" onClick={c.clear} aria-label={`Remove ${c.label} filter`} title="Remove this filter" style={{ display: "flex", background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)", padding: 2 }}><X size={13} /></button>
            </span>
          ))}
          {periodOnly && (
            <span style={{ color: "var(--text-muted)" }}>
              Showing only the activity inside the selected dates, so the total matches the report figure.{" "}
              {!multi && <button type="button" onClick={() => setPeriodOnly(false)} style={{ background: "none", border: "none", cursor: "pointer", color: "var(--primary)", fontSize: 12, padding: 0, textDecoration: "underline" }}>Include opening balance</button>}
            </span>
          )}
        </div>
      )}

      {(selectedAccountId || multi) && account ? (
        <>
          {/* Account info banner */}
          <div style={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, padding: "12px 20px", marginBottom: 20, display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
            <div style={{ background: "var(--bg-soft)", borderRadius: 8, padding: "6px 12px", fontWeight: 700, fontSize: 14, color: "var(--primary)" }}>{account.code}</div>
            <div>
              <div style={{ fontWeight: 700, color: "var(--text)" }}>{account.name}</div>
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{account.type}</div>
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
              <div className="summary-label">{periodOnly ? "Net for Period" : "Closing Balance"}</div>
              <div className="summary-value" style={{ color: closingBalance >= 0 ? "var(--success)" : "var(--danger)" }}>
                <CurrencyTag size={12} />{fmtMoney(Math.abs(closingBalance))}
                <span style={{ fontSize: 13, fontWeight: 500, marginLeft: 4 }}>{closingBalance >= 0 ? "Dr" : "Cr"}</span>
              </div>
            </div>
          </div>

          {/* Ledger table */}
          {loading ? (
            <div style={{ textAlign: "center", padding: 40, color: "var(--text-muted)" }}>Loading ledger entries…</div>
          ) : sortedLines.length === 0 ? (
            <div className="ledger-card" style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>No transactions found for this period.</div>
          ) : (
            <div className="ledger-card">
              <div className="ledger-header">
                <button className="sort-btn" onClick={() => handleSort("date")}>Date {getSortIcon("date")}</button>
                <button className="sort-btn" onClick={() => handleSort("entry_no")}>Entry # {getSortIcon("entry_no")}</button>
                <button className="sort-btn" onClick={() => handleSort("description")}>Description {getSortIcon("description")}</button>
                <span>Party</span>
                <button className="sort-btn" onClick={() => handleSort("debit")}           style={{ justifyContent: "flex-end" }}>Debit (<Cur />) {getSortIcon("debit")}</button>
                <button className="sort-btn" onClick={() => handleSort("credit")}          style={{ justifyContent: "flex-end" }}>Credit (<Cur />) {getSortIcon("credit")}</button>
                <button className="sort-btn" onClick={() => handleSort("running_balance")} style={{ justifyContent: "flex-end" }}>Balance (<Cur />) {getSortIcon("running_balance")}</button>
              </div>
              {sortedLines.map((line, idx) => (
                <div
                  key={line.id || idx}
                  className={`ledger-row ${line.isOpening ? "opening-row" : ""}`}
                  onClick={() => { if (!line.isOpening && line.entry_id) router.push(`/dashboard/journal/${line.entry_id}`) }}
                  title={line.isOpening ? "" : "Click to view journal entry"}
                >
                  <span style={{ fontSize: 12 }}>{line.isOpening ? "" : showDate(line.date)}</span>
                  <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                    <span style={{ color: "var(--primary)", fontSize: 12 }}>{line.entry_no}</span>
                    {!line.isOpening && sourceHref(line.source_type, line.source_id) && (
                      <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                        <DrillLink href={sourceHref(line.source_type, line.source_id)} title="Open the source document">{sourceLabel(line.source_type)} ↗</DrillLink>
                      </span>
                    )}
                  </span>
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{!line.isOpening && multi && line.account_code ? <span style={{ color: "var(--text-muted)" }}>{line.account_code} · </span> : null}{line.isOpening ? <OpeningDrillLink href={openingDrillHref("/dashboard/reports/ledger", { accountId: String(selectedAccountId) }, line.drill)}>{line.description}</OpeningDrillLink> : <>{line.description}</>}</span>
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
