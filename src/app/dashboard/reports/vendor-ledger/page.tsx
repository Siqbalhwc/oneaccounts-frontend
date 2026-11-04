"use client"

import { useState, useEffect, useMemo } from "react"
import { usePersistedState } from "@/hooks/useReportFilters"
import BackButton from "@/components/BackButton"
import { createBrowserClient } from "@supabase/ssr"
import { useRouter, useSearchParams } from "next/navigation"
import { ArrowUpDown, ArrowUp, ArrowDown, Printer, Download } from "lucide-react"
import { useRole } from "@/contexts/RoleContext"
import { useCompany } from "@/contexts/CompanyContext"
import { getCompanyContact } from "@/lib/pdf/reportCommon"
import { generateVendorLedgerPDF } from "@/lib/pdf/vendorLedgerPDF"
import { round2, fmtMoney } from "@/lib/money"
import CurrencyTag from "@/components/CurrencyTag"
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

  const now = new Date()
  const [startDate, setStartDate] = usePersistedState("startDate", searchParams.get("startDate") || `${now.getFullYear()}-01-01`)
  const [endDate, setEndDate] = usePersistedState("endDate", searchParams.get("endDate") || now.toISOString().split("T")[0])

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
      .select("id, code, name, balance, opening_balance")   // ← now includes opening_balance
      .eq("id", selectedSupplierId)
      .eq("company_id", companyId)
      .single()
      .then(({ data }) => data && setSupplier(data))
  }, [selectedSupplierId, companyId])

  const fetchLedger = async () => {
    if (!selectedSupplierId || !companyId || !supplier) return
    setLoading(true)
    setErrorMsg("")

    try {
      // 1. Find the AP account for this company
      const { data: apAccount } = await supabase
        .from("accounts")
        .select("id")
        .eq("company_id", companyId)
        .eq("code", "2000")
        .single()

      // 2. Fetch ALL purchase bills for this supplier
      const { data: allBills } = await supabase
        .from("invoices")
        .select("id, total, invoice_no, date, type")
        .eq("party_id", selectedSupplierId)
        .in("type", ["purchase", "purchase_return"])
        .is("deleted_at", null)
        .order("date", { ascending: true })

      // 3. Get all payment IDs that belong to this supplier
      const { data: supplierPayments } = await supabase
        .from("payments")
        .select("id, payment_no")
        .eq("party_id", selectedSupplierId)

      const paymentIds = (supplierPayments || []).map(p => p.id)
      const paymentNoById = new Map((supplierPayments || []).map(p => [p.id, p.payment_no]))

      // Real creation timestamps for bill journal lines posted to AP â€”
      // used purely as a same-day tiebreaker so entries sort in true creation order.
      const billIds = (allBills || []).map(b => b.id)
      const { data: billJournalLines } = apAccount && billIds.length
        ? await supabase
            .from("journal_lines")
            .select(`
              source_id, entry_id,
              journal_entries ( created_at )
            `)
            .eq("company_id", companyId)
            .eq("account_id", apAccount.id)
            .in("source_id", billIds)
            .not("source_type", "in", "(payment,payment_reversal,supplier_opening,customer_vendor_offset,customer_vendor_offset_reversal)")
        : { data: [] as any[] }

      const billCreatedAtById = new Map<number, string>()
      const billEntryIdById = new Map<number, number>()
      for (const line of billJournalLines || []) {
        const je = (line as any).journal_entries
        if (je?.created_at && line.source_id != null) {
          billCreatedAtById.set(line.source_id, je.created_at)
        }
        if ((line as any).entry_id && line.source_id != null) {
          billEntryIdById.set(line.source_id, (line as any).entry_id)
        }
      }

      // 4. Fetch ALL journal lines for the AP account that are linked to those payments
      const { data: paymentJournalLines } = apAccount && paymentIds.length
        ? await supabase
            .from("journal_lines")
            .select(`
              id, debit, credit, entry_id, source_type, source_id,
              journal_entries ( date, description, entry_no, created_at )
            `)
            .eq("company_id", companyId)
            .eq("account_id", apAccount.id)
            .in("source_type", ["payment", "payment_reversal"])
            .in("source_id", paymentIds)
            .order("entry_id", { ascending: true })
        : { data: [] as any[] }

      // 4b. Opening balance journal lines tagged directly to this supplier
      const { data: openingBalanceLines } = apAccount
      ? await supabase
      .from("journal_lines")
      .select(`
      id, debit, credit, entry_id, source_type, source_id,
      journal_entries ( date, description, entry_no, created_at )
      `)
      .eq("company_id", companyId)
      .eq("account_id", apAccount.id)
      .eq("source_type", "supplier_opening")
      .eq("source_id", selectedSupplierId)
      : { data: [] as any[] }

      // 4c. Advance refunds returned to us by this supplier (and their reversals)
      const { data: supplierRefunds } = await supabase
        .from("advance_refunds")
        .select("id, refund_no")
        .eq("company_id", companyId)
        .eq("party_type", "supplier")
        .eq("party_id", selectedSupplierId)

      const refundIds = (supplierRefunds || []).map(r => r.id)
      const refundNoById = new Map((supplierRefunds || []).map(r => [r.id, r.refund_no]))

      const { data: refundLines } = apAccount && refundIds.length
        ? await supabase
            .from("journal_lines")
            .select(`
              id, debit, credit, entry_id, source_type, source_id,
              journal_entries ( date, description, entry_no, created_at )
            `)
            .eq("company_id", companyId)
            .eq("account_id", apAccount.id)
            .in("source_type", ["supplier_refund", "supplier_refund_reversal"])
            .in("source_id", refundIds)
            .order("entry_id", { ascending: true })
        : { data: [] as any[] }

      // 4f. Customer/Vendor offsets (Net Position settle) against this supplier's linked customer,
      //     and their reversals. These journal lines carry the OFFSET id as source_id.
      const { data: supplierOffsets } = await supabase
        .from("customer_vendor_offsets")
        .select("id, customer_id")
        .eq("company_id", companyId)
        .eq("supplier_id", selectedSupplierId)

      const offsetIds = (supplierOffsets || []).map((o: any) => o.id)
      const offsetCustomerIds = Array.from(new Set((supplierOffsets || []).map((o: any) => o.customer_id)))
      const { data: offsetCustomers } = offsetCustomerIds.length
        ? await supabase.from("customers").select("id, name").eq("company_id", companyId).in("id", offsetCustomerIds)
        : { data: [] as any[] }
      const customerNameById = new Map((offsetCustomers || []).map((x: any) => [x.id, x.name]))
      const offsetCustomerById = new Map((supplierOffsets || []).map((o: any) => [o.id, o.customer_id]))

      const { data: offsetLines } = apAccount && offsetIds.length
        ? await supabase
            .from("journal_lines")
            .select(`
              id, debit, credit, entry_id, source_type, source_id,
              journal_entries ( date, description, entry_no, created_at )
            `)
            .eq("company_id", companyId)
            .eq("account_id", apAccount.id)
            .in("source_type", ["customer_vendor_offset", "customer_vendor_offset_reversal"])
            .in("source_id", offsetIds)
            .order("entry_id", { ascending: true })
        : { data: [] as any[] }

      // 5. Build ledger lines
      const periodLines: any[] = []
      let openingDebit = 0
      let openingCredit = 0

      // Bills
      for (const bill of allBills || []) {
        // A purchase return reverses the bill: it is a DEBIT on the supplier (reduces what we owe)
        const isReturn = bill.type === "purchase_return"
        const credit = isReturn ? 0 : (bill.total || 0)
        const debit = isReturn ? (bill.total || 0) : 0
        if (bill.date < startDate) {
          openingCredit += credit
          openingDebit += debit
          continue
        }
        if (bill.date > endDate) continue

        periodLines.push({
          id: isReturn ? `pret-${bill.id}` : `bill-${bill.id}`,
          entry_no: isReturn ? bill.invoice_no : `BILL-${bill.invoice_no}`,
          date: bill.date,
          created_at: billCreatedAtById.get(bill.id) || `${bill.date}T00:00:00`,
          entry_id: billEntryIdById.get(bill.id) || null,
          href: isReturn ? `/dashboard/purchase-returns/${bill.id}` : `/dashboard/bills/${bill.id}`,
          description: isReturn ? `Purchase Return ${bill.invoice_no}` : `Purchase Bill ${bill.invoice_no}`,
          debit,
          credit,
          running_balance: 0,
        })
      }

      // Payment journal lines
      for (const line of paymentJournalLines || []) {
        const je = (line as any).journal_entries
        const lineDate: string | undefined = je?.date
        if (!lineDate) continue

        const debit = line.debit || 0
        const credit = line.credit || 0

        if (lineDate < startDate) {
          openingDebit += debit
          openingCredit += credit
          continue
        }
        if (lineDate > endDate) continue

        const paymentNo = paymentNoById.get(line.source_id) || "PAY"
        const isReversal = line.source_type === "payment_reversal"

        periodLines.push({
          id: `pay-${line.id}`,
          entry_id: (line as any).entry_id || null,
          href: `/dashboard/payments/${line.source_id}`,
          entry_no: isReversal ? `Rev-${paymentNo}` : `PAY-${paymentNo}`,
          date: lineDate,
          created_at: je?.created_at || `${lineDate}T00:00:00`,
          description: isReversal ? `Payment Reversal - ${paymentNo}` : `Payment ${paymentNo}`,
          debit,
          credit,
          running_balance: 0,
        })
      }

      for (const line of openingBalanceLines || []) {
      const je = (line as any).journal_entries
      const lineDate: string | undefined = je?.date
      if (!lineDate) continue
      const debit = line.debit || 0
      const credit = line.credit || 0
      if (lineDate < startDate) {
      openingDebit += debit
      openingCredit += credit
      continue
      }
      if (lineDate > endDate) continue
      periodLines.push({
      id: `ob-${line.id}`,
      entry_id: (line as any).entry_id || null,
      entry_no: je?.entry_no || "OB",
      date: lineDate,
      created_at: je?.created_at || `${lineDate}T00:00:00`,
      description: je?.description || "Opening Balance Entry",
      debit,
      credit,
      running_balance: 0,
      })
      }

      for (const line of refundLines || []) {
        const je = (line as any).journal_entries
        const lineDate: string | undefined = je?.date
        if (!lineDate) continue

        const debit = line.debit || 0
        const credit = line.credit || 0

        if (lineDate < startDate) {
          openingDebit += debit
          openingCredit += credit
          continue
        }
        if (lineDate > endDate) continue

        const refundNo = refundNoById.get(line.source_id) || "SRF"
        const isReversal = line.source_type === "supplier_refund_reversal"

        periodLines.push({
          id: `srf-${line.id}`,
          entry_id: (line as any).entry_id || null,
          entry_no: isReversal ? `Rev-${refundNo}` : refundNo,
          date: lineDate,
          created_at: je?.created_at || `${lineDate}T00:00:00`,
          description: isReversal ? `Advance Refund Reversal - ${refundNo}` : `Advance Refund - ${refundNo}`,
          debit,
          credit,
          running_balance: 0,
        })
      }

      for (const line of offsetLines || []) {
        const je = (line as any).journal_entries
        const lineDate: string | undefined = je?.date
        if (!lineDate) continue

        const debit = line.debit || 0
        const credit = line.credit || 0

        if (lineDate < startDate) {
          openingDebit += debit
          openingCredit += credit
          continue
        }
        if (lineDate > endDate) continue

        const customerName = customerNameById.get(offsetCustomerById.get(line.source_id) as any) || "customer"
        const isReversal = line.source_type === "customer_vendor_offset_reversal"

        periodLines.push({
          id: `cvo-${line.id}`,
          entry_id: (line as any).entry_id || null,
          entry_no: je?.entry_no || (isReversal ? `JE-OFFSET-REV-${line.source_id}` : `JE-OFFSET-${line.source_id}`),
          date: lineDate,
          created_at: je?.created_at || `${lineDate}T00:00:00`,
          description: isReversal ? `Offset Reversal - against customer ${customerName}` : `Offset against customer ${customerName}`,
          debit,
          credit,
          running_balance: 0,
        })
      }

      periodLines.sort((a, b) => {
        const dateCompare = a.date.localeCompare(b.date)
        if (dateCompare !== 0) return dateCompare
        return (a.created_at || "").localeCompare(b.created_at || "")
      })

      // 6. Opening balance = net of transactions before startDate + supplier's manual opening_balance
      //    (opening_balance is a credit from the supplier's perspective – money owed to them)
      const hasTaggedOpeningEntry = (openingBalanceLines || []).length > 0
      const openingNet = openingDebit - openingCredit - (hasTaggedOpeningEntry ? 0 : (supplier.opening_balance || 0))
      const openingLine = {
        id: "opening-calc",
        entry_no: "",
        date: startDate,
        description: "Opening Balance",
        debit: openingNet > 0 ? openingNet : 0,
        credit: openingNet < 0 ? -openingNet : 0,
        running_balance: 0,
        isOpening: true,
      }

      const allLines: any[] = openingNet !== 0 ? [openingLine, ...periodLines] : [...periodLines]

      let running = 0
      for (const line of allLines) {
        running += (line.debit || 0) - (line.credit || 0)
        line.running_balance = running
      }

      setLedgerLines(allLines)
    } catch (e: any) {
      setErrorMsg(e.message || "Failed to load ledger")
    } finally {
      setLoading(false)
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
      ledgerLines:    sortedLines,
    }
    const doc = await generateVendorLedgerPDF(pdfData)
    doc.save(`Vendor_Ledger_${supplier.code}.pdf`)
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
        </div>
        </div>
      </div>

      {errorMsg && (
        <div style={{ background: "var(--card)", color: "#FCA5A5", padding: "10px 14px", borderRadius: 8, marginBottom: 12, fontSize: 13, border: "1px solid #FECACA" }}>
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
              <div className="summary-value" style={{ color: "#EF4444", fontVariantNumeric: "tabular-nums" }}><CurrencyTag size={12} />{fmtMoney(totalDebit)}</div>
            </div>
            <div className="summary-item">
              <div className="summary-label">Total Credits</div>
              <div className="summary-value" style={{ color: "#10B981", fontVariantNumeric: "tabular-nums" }}><CurrencyTag size={12} />{fmtMoney(totalCredit)}</div>
            </div>
            <div className="summary-item">
              <div className="summary-label">Closing Balance</div>
              <div className="summary-value" style={{ color: closingBalance >= 0 ? "#10B981" : "#EF4444" }}>
                <CurrencyTag size={12} />{fmtMoney(closingBalance)}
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
                <button className="sort-btn" onClick={() => handleSort("debit")} style={{ textAlign: "right", justifyContent: "flex-end" }}>Debit (PKR) {getSortIcon("debit")}</button>
                <button className="sort-btn" onClick={() => handleSort("credit")} style={{ textAlign: "right", justifyContent: "flex-end" }}>Credit (PKR) {getSortIcon("credit")}</button>
                <span className="sort-btn" style={{ textAlign: "right", justifyContent: "flex-end", cursor: "default" }}>Balance (PKR)</span>
              </div>
              {sortedLines.map((line, idx) => (
                <div key={line.id || idx} className={`ledger-row ${line.isOpening ? "opening-row" : ""}`}>
                  <span className="cell-no-wrap" style={{ fontSize: 12 }}>{line.date}</span>
                  <span className="cell-no-wrap" style={{ color: "var(--primary)", fontSize: 12 }} title={line.entry_no || ""}>
                    <DrillLink href={journalHref(line.entry_id)} title="Open journal entry">{line.entry_no || "—"}</DrillLink>
                  </span>
                  <span className="cell-no-wrap" title={line.description} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    <DrillLink href={line.href} title="Open document">{line.description}</DrillLink>
                  </span>
                  <span className="cell-no-wrap" style={{ textAlign: "right", color: line.debit > 0 ? "#EF4444" : "var(--text-muted)", fontWeight: line.debit > 0 ? 600 : 400 }}>
                    {line.debit > 0 ? fmtMoney(line.debit) : "—"}
                  </span>
                  <span className="cell-no-wrap" style={{ textAlign: "right", color: line.credit > 0 ? "#10B981" : "var(--text-muted)", fontWeight: line.credit > 0 ? 600 : 400 }}>
                    {line.credit > 0 ? fmtMoney(line.credit) : "—"}
                  </span>
                  <span className="cell-no-wrap" style={{ textAlign: "right", fontWeight: 600, color: line.running_balance >= 0 ? "#10B981" : "#EF4444" }}>
                    {fmtMoney(line.running_balance)}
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