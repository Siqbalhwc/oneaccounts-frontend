"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
import Cur from "@/components/Cur"
import { useCompanyTime } from "@/hooks/useCompanyTime"
import { UserCheck, RefreshCw } from "lucide-react"
import { usePersistedState } from "@/hooks/useReportFilters"
import { createClient } from "@/lib/supabase/client"
import { useCompany } from "@/contexts/CompanyContext"
import { usePlan } from "@/contexts/PlanContext"
import { useTagsOff, NO_TAGS } from "@/hooks/useTagsOff"
import ExcelButton from "@/components/ExcelButton"
import { downloadExcel } from "@/lib/excelExport"
import { fmtMoney } from "@/lib/money"
import { generateTableReportPDF } from "@/lib/pdf/tableReportPDF"
import { fetchCompanyContact } from "@/lib/pdf/reportCommon"


type Opt = { id: number; name: string }
type SRow = { officerId: number | null; officerName: string; locId: number | null; locName: string; sn: number; st: number; rn: number; rt: number }
type RRow = { officerId: number | null; officerName: string; count: number; amount: number }
type Line = { key: string; label: string; level: 0 | 1; strong?: boolean; total?: boolean; muted?: boolean;
              sales: number; returns: number; net: number; tax: number; gross: number }
type GroupMode = "officer" | "location" | "both"
type Snapshot = { from: string; to: string; mode: GroupMode; customer: string; officer: string; location: string; locLabel: string }

const sumRows = (rows: SRow[]) => rows.reduce((a, r) => ({ sn: a.sn + r.sn, st: a.st + r.st, rn: a.rn + r.rn, rt: a.rt + r.rt }),
  { sn: 0, st: 0, rn: 0, rt: 0 })
const mkLine = (key: string, label: string, level: 0 | 1, t: { sn: number; st: number; rn: number; rt: number }, extra: Partial<Line> = {}): Line => ({
  key, label, level, sales: t.sn, returns: t.rn, net: t.sn - t.rn, tax: t.st - t.rt, gross: (t.sn + t.st) - (t.rn + t.rt), ...extra,
})

function buildLines(rows: SRow[], mode: GroupMode): Line[] {
  const lines: Line[] = []
  const byOfficer = new Map<string, SRow[]>()
  const byLoc = new Map<string, SRow[]>()
  rows.forEach(r => {
    const ok = r.officerId === null ? "none" : String(r.officerId)
    const lk = r.locId === null ? "none" : String(r.locId)
    byOfficer.set(ok, [...(byOfficer.get(ok) || []), r])
    byLoc.set(lk, [...(byLoc.get(lk) || []), r])
  })
  const sortKeys = (m: Map<string, SRow[]>, name: (r: SRow) => string) =>
    [...m.entries()].sort((a, b) => (a[0] === "none" ? 1 : 0) - (b[0] === "none" ? 1 : 0) || name(a[1][0]).localeCompare(name(b[1][0])))
  if (mode === "officer") {
    sortKeys(byOfficer, r => r.officerName).forEach(([k, rs]) => lines.push(mkLine("o" + k, rs[0].officerName, 0, sumRows(rs), { muted: k === "none" })))
  } else if (mode === "location") {
    sortKeys(byLoc, r => r.locName).forEach(([k, rs]) => lines.push(mkLine("l" + k, rs[0].locName, 0, sumRows(rs), { muted: k === "none" })))
  } else {
    sortKeys(byOfficer, r => r.officerName).forEach(([k, rs]) => {
      lines.push(mkLine("o" + k, rs[0].officerName, 0, sumRows(rs), { strong: true, muted: k === "none" }))
      ;[...rs].sort((a, b) => (a.locId === null ? 1 : 0) - (b.locId === null ? 1 : 0) || a.locName.localeCompare(b.locName))
        .forEach(r => lines.push(mkLine("o" + k + "l" + (r.locId ?? "none"), r.locName, 1, sumRows([r]), { muted: r.locId === null })))
    })
  }
  lines.push(mkLine("total", "Total", 0, sumRows(rows), { strong: true, total: true }))
  return lines
}

export default function SalesOfficerReportPage() {
  const { currency: baseCur } = useBaseCurrency()
  const { today: companyToday } = useCompanyTime()
  const today = () => companyToday()
  const firstOfMonth = () => `${companyToday().slice(0, 8)}01`
  const supabase = useMemo(() => createClient(), [])
  const { companyId, companyName, companyTagline, logoUrl } = useCompany()
  const { hasFeature, loading: planLoading } = usePlan()
  const on = hasFeature("sales_officers")

  const [startDate, setStartDate] = usePersistedState("startDate", firstOfMonth())
  const [endDate, setEndDate] = usePersistedState("endDate", today())
  const [mode, setMode] = usePersistedState<GroupMode>("soGroupMode", "officer")
  const [customer, setCustomer] = usePersistedState<string>("soCustomer", "all")
  const [officer, setOfficer] = usePersistedState<string>("soOfficer", "all")
  const tagsOff = useTagsOff()
  const [savedLocation, setLocation] = usePersistedState<string>("soLocation", "all")
  const location = tagsOff ? "all" : savedLocation

  const [customers, setCustomers] = useState<Opt[]>([])
  const [officers, setOfficers] = useState<Opt[]>([])
  const [savedLocations, setLocations] = useState<Opt[]>([])
  const locations: Opt[] = tagsOff ? NO_TAGS : savedLocations
  const [locLabel, setLocLabel] = useState("Location")

  const [sales, setSales] = useState<SRow[]>([])
  const [receipts, setReceipts] = useState<RRow[]>([])
  const [snap, setSnap] = useState<Snapshot | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")

  const hasLocations = locations.length > 0
  const effMode: GroupMode = !hasLocations && mode !== "officer" ? "officer" : mode

  useEffect(() => {
    if (!companyId) return
    supabase.from("customers").select("id, name, archived_at").eq("company_id", companyId).is("deleted_at", null).order("name")
      .then(({ data }: any) => setCustomers((data || []).filter((c: any) => !c.archived_at).map((c: any) => ({ id: c.id, name: c.name }))))
    supabase.from("sales_officers").select("id, name").eq("company_id", companyId).is("deleted_at", null).order("name")
      .then(({ data }: any) => setOfficers(data || []))
    supabase.from("locations").select("id, name").eq("company_id", companyId).is("deleted_at", null).order("name")
      .then(({ data }: any) => setLocations(data || []))
    supabase.from("companies").select("location_label").eq("id", companyId).single()
      .then(({ data }: any) => { if (data?.location_label) setLocLabel(data.location_label) })
  }, [companyId, supabase])

  const run = useCallback(async () => {
    if (!companyId) return
    setLoading(true); setError("")
    const party = customer === "all" ? null : Number(customer)
    const off = officer === "all" ? null : Number(officer)
    const loc = location === "all" ? null : Number(location)
    try {
      const [s, r] = await Promise.all([
        supabase.rpc("get_sales_officer_report", { p_company_id: companyId, p_from: startDate, p_to: endDate, p_party_id: party, p_officer_id: off, p_location_id: loc }),
        supabase.rpc("get_sales_officer_receipts", { p_company_id: companyId, p_from: startDate, p_to: endDate, p_party_id: party, p_officer_id: off }),
      ])
      if (s.error) throw new Error(s.error.message)
      if (r.error) throw new Error(r.error.message)
      setSales(((s.data as any[]) || []).map(x => ({
        officerId: x.r_officer_id, officerName: x.r_officer_name, locId: x.r_location_id, locName: x.r_location_name,
        sn: Number(x.r_sales_net || 0), st: Number(x.r_sales_tax || 0), rn: Number(x.r_returns_net || 0), rt: Number(x.r_returns_tax || 0),
      })))
      setReceipts(((r.data as any[]) || []).map(x => ({ officerId: x.r_officer_id, officerName: x.r_officer_name, count: Number(x.r_receipts || 0), amount: Number(x.r_amount || 0) })))
      setSnap({ from: startDate, to: endDate, mode: effMode, locLabel,
        customer: party === null ? "All customers" : (customers.find(c => c.id === party)?.name || "Selected customer"),
        officer: off === null ? "All officers" : off === 0 ? "Unassigned" : (officers.find(o => o.id === off)?.name || "Selected officer"),
        location: loc === null ? "All" : loc === 0 ? "No location" : (locations.find(l => l.id === loc)?.name || "Selected") })
    } catch (e: any) {
      setError(e?.message || "The report could not be loaded.")
    } finally {
      setLoading(false)
    }
  }, [companyId, supabase, startDate, endDate, customer, officer, location, effMode, locLabel, customers, officers, locations])

  // first load once the company is known
  const [first, setFirst] = useState(true)
  useEffect(() => { if (first && companyId && on) { setFirst(false); run() } }, [first, companyId, on, run])

  const lines = useMemo(() => buildLines(sales, snap?.mode || effMode), [sales, snap, effMode])
  const total = lines[lines.length - 1]
  const recTotal = receipts.reduce((a, r) => ({ count: a.count + r.count, amount: a.amount + r.amount }), { count: 0, amount: 0 })
  const nameHead = (snap?.mode || effMode) === "officer" ? "Sales Officer" : (snap?.mode || effMode) === "location" ? (snap?.locLabel || locLabel) : "Sales Officer / " + (snap?.locLabel || locLabel)

  const subtitle = snap ? `From ${snap.from} to ${snap.to}   |   Customer: ${snap.customer}   |   Officer: ${snap.officer}   |   ${snap.locLabel}: ${snap.location}` : ""

  const exportExcel = () => {
    if (!snap) return
    downloadExcel({
      fileBase: `Sales_by_Officer_${snap.from}_to_${snap.to}`,
      title: `${companyName || "OneAccounts"} - Sales by Sales Officer`,
      subtitle: subtitle + `   |   Amounts in ${baseCur}, sales before tax, returns netted`,
      sheets: [
        {
          name: "Sales", rows: lines,
          cols: [
            { key: "label", label: nameHead }, { key: "sales", label: "Sales (before tax)", kind: "money" },
            { key: "returns", label: "Returns (before tax)", kind: "money" }, { key: "net", label: "Net sales (before tax)", kind: "money" },
            { key: "tax", label: "Net tax", kind: "money" }, { key: "gross", label: "Net total (incl. tax)", kind: "money" },
          ],
          value: (r: Line, k: string) => k === "label" ? ((r.level === 1 ? "    " : "") + r.label) : (r as any)[k],
        },
        {
          name: "Receipts",
          rows: [...receipts, { officerId: -1, officerName: "Total", count: recTotal.count, amount: recTotal.amount }],
          cols: [{ key: "officerName", label: "Sales Officer" }, { key: "count", label: "Receipts", kind: "number" }, { key: "amount", label: "Amount received", kind: "money" }],
          value: (r: RRow, k: string) => (r as any)[k],
        },
      ],
    })
  }

  const exportPDF = async () => {
    if (!snap) return
    const contact = await fetchCompanyContact(supabase, companyId)
    const body = lines.map(l => [(l.level === 1 ? "    " : "") + l.label, fmtMoney(l.sales), fmtMoney(l.returns), fmtMoney(l.net), fmtMoney(l.tax), fmtMoney(l.gross)])
    const doc = await generateTableReportPDF({
      companyName: companyName || "OneAccounts", companyTagline: companyTagline || "", logoUrl: logoUrl || null, ...contact,
      title: "Sales by Sales Officer",
      subtitleLines: [`${snap.from} to ${snap.to}`, `Customer: ${snap.customer}`, `Officer: ${snap.officer}`, `${snap.locLabel}: ${snap.location}`, `Amounts in ${baseCur}`],
      head: [nameHead, "Sales (before tax)", "Returns (before tax)", "Net sales (before tax)", "Net tax", "Net total (incl. tax)"],
      body, rightAlignCols: [1, 2, 3, 4, 5], lastRowIsTotal: true,
      summary: [
        ...receipts.map(r => ({ label: "Receipts collected - " + r.officerName + " (" + r.count + ")", value: fmtMoney(r.amount) })),
        { label: "Total receipts collected (" + recTotal.count + ")", value: fmtMoney(recTotal.amount), strong: true },
      ],
    })
    doc.save(`sales-by-officer-${snap.from}-to-${snap.to}.pdf`)
  }

  const inputStyle: React.CSSProperties = { padding: "8px 10px", borderRadius: 6, border: "1px solid var(--border)", background: "var(--bg-card, var(--bg))", color: "var(--text)", fontSize: 13, minWidth: 140 }
  const labelStyle: React.CSSProperties = { display: "block", fontSize: 11, fontWeight: 600, color: "var(--text-muted)", marginBottom: 4, textTransform: "uppercase", letterSpacing: 0.4 }
  const th: React.CSSProperties = { padding: "10px 14px", textAlign: "right", fontSize: 12, fontWeight: 700, color: "var(--text-muted)", whiteSpace: "nowrap" }
  const td: React.CSSProperties = { padding: "10px 14px", textAlign: "right", fontSize: 13, color: "var(--text)", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }
  const card: React.CSSProperties = { background: "var(--card, var(--bg-card, var(--bg)))", borderRadius: 10, border: "1px solid var(--border)" }

  if (!planLoading && !on) {
    return <div style={{ padding: 24, color: "var(--text)" }}>The Sales Officers feature is not switched on for this company.</div>
  }

  return (
    <div style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", color: "var(--text)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "0 0 4px" }}>
        <UserCheck size={22} /><h1 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>Sales by Sales Officer</h1>
      </div>
      <p style={{ color: "var(--text-muted)", fontSize: 13, margin: "0 0 18px" }}>
        Sales before tax with returns netted off, by the officer and {locLabel.toLowerCase()} saved on each document. Amounts in <Cur />.
      </p>

      <div style={{ ...card, display: "flex", gap: 12, alignItems: "end", marginBottom: 18, flexWrap: "wrap", padding: 16 }}>
        <div><label style={labelStyle}>Group by</label>
          <select value={effMode} onChange={e => setMode(e.target.value as GroupMode)} style={inputStyle}>
            <option value="officer">Sales Officer</option>
            {hasLocations && <option value="location">{locLabel}</option>}
            {hasLocations && <option value="both">Sales Officer, then {locLabel}</option>}
          </select></div>
        <div><label style={labelStyle}>From</label><input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} style={inputStyle} /></div>
        <div><label style={labelStyle}>To</label><input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} style={inputStyle} /></div>
        <div><label style={labelStyle}>Sales Officer</label>
          <select value={officer} onChange={e => setOfficer(e.target.value)} style={inputStyle}>
            <option value="all">All officers</option><option value="0">Unassigned</option>
            {officers.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select></div>
        {hasLocations && <div><label style={labelStyle}>{locLabel}</label>
          <select value={location} onChange={e => setLocation(e.target.value)} style={inputStyle}>
            <option value="all">All</option><option value="0">No {locLabel.toLowerCase()}</option>
            {locations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select></div>}
        <div><label style={labelStyle}>Customer</label>
          <select value={customer} onChange={e => setCustomer(e.target.value)} style={inputStyle}>
            <option value="all">All customers</option>
            {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></div>
        <button onClick={run} disabled={loading} style={{ padding: "9px 20px", borderRadius: 6, background: "var(--primary)", color: "#fff", border: "none", fontWeight: 600, cursor: "pointer" }}>
          {loading ? "Loading..." : "Run Report"}
        </button>
        <ExcelButton onExport={exportExcel} disabled={loading || !snap} />
        <button onClick={exportPDF} disabled={loading || !snap} style={{ padding: "9px 16px", borderRadius: 6, background: "transparent", color: "var(--text)", border: "1px solid var(--border)", fontWeight: 600, cursor: "pointer" }}>PDF</button>
      </div>

      {error && (
        <div role="alert" style={{ ...card, padding: 16, marginBottom: 16, borderColor: "var(--danger, #EF4444)", display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
          <span>{error}</span>
          <button onClick={run} style={{ display: "inline-flex", gap: 6, alignItems: "center", padding: "6px 12px", borderRadius: 6, border: "1px solid var(--border)", background: "transparent", color: "var(--text)", cursor: "pointer" }}><RefreshCw size={14} /> Retry</button>
        </div>
      )}

      {snap && !error && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12, marginBottom: 18 }}>
            {[{ t: "Net sales (before tax)", v: total.net }, { t: "Returns (before tax)", v: total.returns }, { t: "Receipts collected", v: recTotal.amount }].map(c => (
              <div key={c.t} style={{ ...card, padding: 16 }}>
                <div style={{ fontSize: 12, color: "var(--text-muted)", fontWeight: 600 }}>{c.t}</div>
                <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(c.v)}</div>
              </div>
            ))}
          </div>

          <div style={{ ...card, overflow: "hidden", marginBottom: 22 }}>
            <div style={{ padding: "12px 16px", fontWeight: 700 }}>Sales and returns <span style={{ color: "var(--text-muted)", fontWeight: 400, fontSize: 12 }}> ({snap.from} to {snap.to})</span></div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 760 }}>
                <thead><tr style={{ background: "var(--bg-soft)" }}>
                  <th style={{ ...th, textAlign: "left" }}>{nameHead}</th><th style={th}>Sales (before tax)</th><th style={th}>Returns (before tax)</th>
                  <th style={th}>Net sales (before tax)</th><th style={th}>Net tax</th><th style={th}>Net total (incl. tax)</th>
                </tr></thead>
                <tbody>
                  {sales.length === 0 ? (
                    <tr><td colSpan={6} style={{ ...td, textAlign: "left", color: "var(--text-muted)" }}>No sales or returns in this period for the chosen filters.</td></tr>
                  ) : lines.map(l => (
                    <tr key={l.key} style={{ borderTop: "1px solid var(--border)", background: l.total ? "var(--bg-soft)" : "transparent", fontWeight: l.strong || l.total ? 700 : 400 }}>
                      <td style={{ ...td, textAlign: "left", paddingLeft: l.level === 1 ? 34 : 14, color: l.muted ? "var(--text-muted)" : "var(--text)" }}>{l.label}</td>
                      <td style={td}>{fmtMoney(l.sales)}</td><td style={td}>{fmtMoney(l.returns)}</td><td style={td}>{fmtMoney(l.net)}</td>
                      <td style={td}>{fmtMoney(l.tax)}</td><td style={td}>{fmtMoney(l.gross)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div style={{ ...card, overflow: "hidden" }}>
            <div style={{ padding: "12px 16px", fontWeight: 700 }}>Receipts from customers, by sales officer
              <span style={{ color: "var(--text-muted)", fontWeight: 400, fontSize: 12 }}> (reversed receipts left out; the {locLabel.toLowerCase()} filter does not apply)</span></div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 480 }}>
                <thead><tr style={{ background: "var(--bg-soft)" }}>
                  <th style={{ ...th, textAlign: "left" }}>Sales Officer</th><th style={th}>Receipts</th><th style={th}>Amount received</th>
                </tr></thead>
                <tbody>
                  {receipts.length === 0 ? (
                    <tr><td colSpan={3} style={{ ...td, textAlign: "left", color: "var(--text-muted)" }}>No receipts in this period for the chosen filters.</td></tr>
                  ) : (<>
                    {receipts.map(r => (
                      <tr key={String(r.officerId)} style={{ borderTop: "1px solid var(--border)" }}>
                        <td style={{ ...td, textAlign: "left", color: r.officerId === null ? "var(--text-muted)" : "var(--text)" }}>{r.officerName}</td>
                        <td style={td}>{r.count}</td><td style={td}>{fmtMoney(r.amount)}</td>
                      </tr>
                    ))}
                    <tr style={{ borderTop: "1px solid var(--border)", background: "var(--bg-soft)", fontWeight: 700 }}>
                      <td style={{ ...td, textAlign: "left" }}>Total</td><td style={td}>{recTotal.count}</td><td style={td}>{fmtMoney(recTotal.amount)}</td>
                    </tr>
                  </>)}
                </tbody>
              </table>
            </div>
          </div>
          <p style={{ color: "var(--text-muted)", fontSize: 12, marginTop: 12 }}>
            Net tax and net total are after returns. Documents saved before the Sales Officers feature was switched on show as Unassigned.
          </p>
        </>
      )}
    </div>
  )
}
