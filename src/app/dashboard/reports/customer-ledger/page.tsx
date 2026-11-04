"use client"

import { useState, useEffect, useMemo } from "react"
import { createBrowserClient } from "@supabase/ssr"
import { useRouter, useSearchParams } from "next/navigation"
import { ArrowUpDown, ArrowUp, ArrowDown, Printer, Download } from "lucide-react"
import { useRole } from "@/contexts/RoleContext"
import { useCompany } from "@/contexts/CompanyContext"
import { getCompanyContact } from "@/lib/pdf/reportCommon"
import { generateCustomerLedgerPDF } from "@/lib/pdf/customerLedgerPDF"
import { round2, fmtMoney } from "@/lib/money"
import CurrencyTag from "@/components/CurrencyTag"
import BackButton from "@/components/BackButton"
import { usePersistedState } from "@/hooks/useReportFilters"
import DrillLink from "@/components/DrillLink"
import { journalHref } from "@/lib/drilldown"

type SortField = "date" | "entry_no" | "description" | "debit" | "credit" | "running_balance"
type SortDir = "asc" | "desc"

export default function CustomerLedgerPage() {
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  const router = useRouter()
  const searchParams = useSearchParams()
  const { role } = useRole()
  const { companyId: ctxCompanyId, companyName, companyTagline, logoUrl } = useCompany()
  const canView = role === "admin" || role === "accountant"

  const urlCustomerId = searchParams.get("customerId")
  const [selectedCustomerId, setSelectedCustomerId] = usePersistedState<string>("customerId", urlCustomerId || "")
  const [customers, setCustomers] = useState<any[]>([])
  const [customer, setCustomer] = useState<any>(null)
  const [companyId, setCompanyId] = useState<string>("")

  const now = new Date()
  const [startDate, setStartDate] = usePersistedState<string>("startDate", searchParams.get("startDate") || `${now.getFullYear()}-01-01`)
  const [endDate, setEndDate] = usePersistedState<string>("endDate", searchParams.get("endDate") || now.toISOString().split("T")[0])

  const [ledgerLines, setLedgerLines] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState("")

  const [sortField, setSortField] = usePersistedState<SortField>("sortField", "date")
  const [sortDir, setSortDir] = usePersistedState<SortDir>("sortDir", "asc")

  // Fetch company ID and all customers
  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) {
        setCompanyId(cid)
        supabase
          .from("customers")
          .select("id, code, name")
          .eq("company_id", cid)
          .is("deleted_at", null)
          .order("name")
          .then(({ data }) => data && setCustomers(data))
      }
    })
  }, [])

  useEffect(() => {
    if (urlCustomerId && customers.length > 0) {
      setSelectedCustomerId(urlCustomerId)
    }
  }, [urlCustomerId, customers])

  useEffect(() => {
    if (!selectedCustomerId || !companyId) {
      setCustomer(null)
      return
    }
    supabase
      .from("customers")
      .select("id, code, name, balance, opening_balance")   // ← now includes opening_balance
      .eq("id", selectedCustomerId)
      .eq("company_id", companyId)
      .single()
      .then(({ data }) => data && setCustomer(data))
  }, [selectedCustomerId, companyId])

  // ── LEDGER FETCH ──
  const fetchLedger = async () => {
    if (!selectedCustomerId || !companyId || !customer) return
    setLoading(true)
    setErrorMsg("")

    try {
      // 1. Find the AR account for this company
      const { data: arAccount } = await supabase
        .from("accounts")
        .select("id")
        .eq("company_id", companyId)
        .eq("code", "1100")
        .single()

      // 2. Sale invoices & returns for this customer — ALL of them, no date filter here.
      //    We need pre-startDate rows to compute a correct opening balance.
      const { data: allInvoices } = await supabase
        .from("invoices")
        .select("id, total, invoice_no, date, type")
        .eq("party_id", selectedCustomerId)
        .in("type", ["sale", "sale_return"])
        .is("deleted_at", null)
        .order("date", { ascending: true })

      // 3. Every receipt ID ever created for this customer (id + receipt_no only —
      //    the receipts table gets overwritten in place on edit, so we don't trust
      //    amount/date/status on it for history)
      const { data: customerReceipts } = await supabase
        .from("receipts")
        .select("id, receipt_no")
        .eq("party_id", selectedCustomerId)

      const receiptIds = (customerReceipts || []).map(r => r.id)
      const receiptNoById = new Map((customerReceipts || []).map(r => [r.id, r.receipt_no]))

      // 3b. Real creation timestamps for invoice/return journal lines posted to AR â€”
      // used purely as a same-day tiebreaker so entries sort in true creation order,
      // not just by their (time-less) transaction date.
      const invoiceIds = (allInvoices || []).map(inv => inv.id)
      const { data: invoiceJournalLines } = arAccount && invoiceIds.length
        ? await supabase
            .from("journal_lines")
            .select(`
              source_id, entry_id,
              journal_entries ( created_at )
            `)
            .eq("company_id", companyId)
            .eq("account_id", arAccount.id)
            .in("source_id", invoiceIds)
            .not("source_type", "in", "(receipt,receipt_reversal,customer_opening,opening_balance,customer_vendor_offset,customer_vendor_offset_reversal)")
        : { data: [] as any[] }

      const invoiceCreatedAtById = new Map<number, string>()
      const invoiceEntryIdById = new Map<number, number>()
      for (const line of invoiceJournalLines || []) {
        const je = (line as any).journal_entries
        if (je?.created_at && line.source_id != null) {
          invoiceCreatedAtById.set(line.source_id, je.created_at)
        }
        if ((line as any).entry_id && line.source_id != null) {
          invoiceEntryIdById.set(line.source_id, (line as any).entry_id)
        }
      }

      // 4. EVERY journal line ever posted to AR for those receipts — original posting,
      //    reversal, and any re-posted edit — each with its real date. No date filter;
      //    we bucket them into opening vs period below.
      const { data: receiptJournalLines } = arAccount && receiptIds.length
        ? await supabase
            .from("journal_lines")
            .select(`
              id, debit, credit, entry_id, source_type, source_id,
              journal_entries ( date, description, entry_no, created_at )
            `)
            .eq("company_id", companyId)
            .eq("account_id", arAccount.id)
            .in("source_type", ["receipt", "receipt_reversal"])
            .in("source_id", receiptIds)
            .order("entry_id", { ascending: true })
        : { data: [] as any[] }
      // 4b. Opening balance journal lines tagged directly to this customer
      const { data: openingEntryLines } = arAccount
        ? await supabase
            .from("journal_lines")
            .select(`
              id, debit, credit, entry_id, source_type, source_id,
              journal_entries ( date, description, entry_no, created_at )
            `)
            .eq("company_id", companyId)
            .eq("account_id", arAccount.id)
            .in("source_type", ["customer_opening", "opening_balance"])
            .eq("source_id", selectedCustomerId)
        : { data: [] as any[] }

      // 4c. Cash sales for this customer that ever posted an AR debit (partial cash sales)
      const { data: customerCashSales } = await supabase
        .from("cash_sales")
        .select("id, sale_no")
        .eq("party_id", selectedCustomerId)
        .eq("company_id", companyId)

      const cashSaleIds = (customerCashSales || []).map(cs => cs.id)
      const cashSaleNoById = new Map((customerCashSales || []).map(cs => [cs.id, cs.sale_no]))

      const { data: cashSaleArLines } = arAccount && cashSaleIds.length
        ? await supabase
            .from("journal_lines")
            .select(`
              id, debit, credit, entry_id, source_type, source_id,
              journal_entries ( date, description, entry_no, created_at )
            `)
            .eq("company_id", companyId)
            .eq("account_id", arAccount.id)
            .in("source_type", ["cash_sale", "cash_sale_reversal", "cash_sale_return", "cash_sale_item_return"])
            .in("source_id", cashSaleIds)
            .order("entry_id", { ascending: true })
        : { data: [] as any[] }

      // 4d. Balance payments received against this customer's cash sales (and their reversals)
      const { data: customerCashSalePayments } = cashSaleIds.length
        ? await supabase
            .from("cash_sale_payments")
            .select("id, cash_sale_id")
            .in("cash_sale_id", cashSaleIds)
        : { data: [] as any[] }

      const csPaymentIds = (customerCashSalePayments || []).map(p => p.id)
      const csSaleNoByPaymentId = new Map(
        (customerCashSalePayments || []).map(p => [p.id, cashSaleNoById.get(p.cash_sale_id) || "CS"])
      )

      const { data: cashSaleBalanceLines } = arAccount && csPaymentIds.length
        ? await supabase
            .from("journal_lines")
            .select(`
              id, debit, credit, entry_id, source_type, source_id,
              journal_entries ( date, description, entry_no, created_at )
            `)
            .eq("company_id", companyId)
            .eq("account_id", arAccount.id)
            .in("source_type", ["cash_sale_balance", "cash_sale_balance_reversal"])
            .in("source_id", csPaymentIds)
            .order("entry_id", { ascending: true })
        : { data: [] as any[] }

      // 4e. Advance refunds returned to this customer (and their reversals)
      const { data: customerRefunds } = await supabase
        .from("advance_refunds")
        .select("id, refund_no")
        .eq("company_id", companyId)
        .eq("party_type", "customer")
        .eq("party_id", selectedCustomerId)

      const refundIds = (customerRefunds || []).map(r => r.id)
      const refundNoById = new Map((customerRefunds || []).map(r => [r.id, r.refund_no]))

      const { data: refundLines } = arAccount && refundIds.length
        ? await supabase
            .from("journal_lines")
            .select(`
              id, debit, credit, entry_id, source_type, source_id,
              journal_entries ( date, description, entry_no, created_at )
            `)
            .eq("company_id", companyId)
            .eq("account_id", arAccount.id)
            .in("source_type", ["customer_refund", "customer_refund_reversal"])
            .in("source_id", refundIds)
            .order("entry_id", { ascending: true })
        : { data: [] as any[] }

      // 4f. Customer/Vendor offsets (Net Position settle) against this customer's linked vendor,
      //     and their reversals. These journal lines carry the OFFSET id as source_id.
      const { data: customerOffsets } = await supabase
        .from("customer_vendor_offsets")
        .select("id, supplier_id")
        .eq("company_id", companyId)
        .eq("customer_id", selectedCustomerId)

      const offsetIds = (customerOffsets || []).map((o: any) => o.id)
      const offsetSupplierIds = Array.from(new Set((customerOffsets || []).map((o: any) => o.supplier_id)))
      const { data: offsetSuppliers } = offsetSupplierIds.length
        ? await supabase.from("suppliers").select("id, name").eq("company_id", companyId).in("id", offsetSupplierIds)
        : { data: [] as any[] }
      const supplierNameById = new Map((offsetSuppliers || []).map((x: any) => [x.id, x.name]))
      const offsetSupplierById = new Map((customerOffsets || []).map((o: any) => [o.id, o.supplier_id]))

      const { data: offsetLines } = arAccount && offsetIds.length
        ? await supabase
            .from("journal_lines")
            .select(`
              id, debit, credit, entry_id, source_type, source_id,
              journal_entries ( date, description, entry_no, created_at )
            `)
            .eq("company_id", companyId)
            .eq("account_id", arAccount.id)
            .in("source_type", ["customer_vendor_offset", "customer_vendor_offset_reversal"])
            .in("source_id", offsetIds)
            .order("entry_id", { ascending: true })
        : { data: [] as any[] }

      // 5. Walk every line once, bucketing into "opening" (before startDate) or
      //    "period" (within [startDate, endDate]). Anything after endDate is dropped.
      const periodLines: any[] = []
      let openingDebit = 0
      let openingCredit = 0

      for (const inv of allInvoices || []) {
        const debit = inv.type === "sale" ? (inv.total || 0) : 0
        const credit = inv.type === "sale_return" ? (inv.total || 0) : 0

        if (inv.date < startDate) {
          openingDebit += debit
          openingCredit += credit
          continue
        }
        if (inv.date > endDate) continue

        periodLines.push({
          id: inv.type === "sale" ? `inv-${inv.id}` : `ret-${inv.id}`,
          entry_no: inv.type === "sale" ? `INV-${inv.invoice_no}` : `SR-${inv.invoice_no}`,
          date: inv.date,
          created_at: invoiceCreatedAtById.get(inv.id) || `${inv.date}T00:00:00`,
          entry_id: invoiceEntryIdById.get(inv.id) || null,
          href: inv.type === "sale" ? `/dashboard/invoices/${inv.id}` : `/dashboard/sales-returns/${inv.id}`,
          description: inv.type === "sale" ? `Sales Invoice ${inv.invoice_no}` : `Sales Return ${inv.invoice_no}`,
          debit,
          credit,
          running_balance: 0,
        })
      }

      for (const line of receiptJournalLines || []) {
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

        const receiptNo = receiptNoById.get(line.source_id) || "REC"
        const isReversal = line.source_type === "receipt_reversal"

        periodLines.push({
          id: `rec-${line.id}`,
          entry_id: (line as any).entry_id || null,
          href: `/dashboard/receipts/${line.source_id}`,
          entry_no: isReversal ? `Rev-${receiptNo}` : `REC-${receiptNo}`,
          date: lineDate,
          created_at: je?.created_at || `${lineDate}T00:00:00`,
          description: isReversal ? `Receipt Reversal - ${receiptNo}` : `Receipt ${receiptNo}`,
          debit,
          credit,
          running_balance: 0,
        })
      }

      for (const line of openingEntryLines || []) {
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
          id: `op-${line.id}`,
          entry_id: (line as any).entry_id || null,
          entry_no: "OB",
          date: lineDate,
          created_at: je?.created_at || `${lineDate}T00:00:00`,
          description: "Opening Balance Entry",
          debit,
          credit,
          running_balance: 0,
        })
      }
      for (const line of cashSaleArLines || []) {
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

        const saleNo = cashSaleNoById.get(line.source_id) || "CS"
        const isReversal = line.source_type === "cash_sale_reversal"
        const isFullReturn = line.source_type === "cash_sale_return"        // older full return
        const isItemReturn = line.source_type === "cash_sale_item_return"   // new full / partial return
        // The return number is part of the journal entry number: JE-CSR-CSR/202610/0001
        const retNo = String(je?.entry_no || "").replace(/^JE-CSR-/, "") || `Return-${saleNo}`

        periodLines.push({
          id: `cs-${line.id}`,
          entry_id: (line as any).entry_id || null,
          href: `/dashboard/cash-sales/${line.source_id}`,
          entry_no: isItemReturn ? retNo : isFullReturn ? `Ret-CS-${saleNo}` : isReversal ? `Rev-CS-${saleNo}` : `CS-${saleNo}`,
          date: lineDate,
          created_at: je?.created_at || `${lineDate}T00:00:00`,
          description: isItemReturn
            ? `Cash Sale Return ${retNo} (against ${saleNo})`
            : isFullReturn ? `Cash Sale ${saleNo} (Returned)`
            : isReversal ? `Cash Sale ${saleNo} (Edit Reversal)` : `Cash Sale ${saleNo} (Due)`,
          debit,
          credit,
          running_balance: 0,
        })
      }

      for (const line of cashSaleBalanceLines || []) {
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

        const saleNo = csSaleNoByPaymentId.get(line.source_id) || "CS"
        const isReversal = line.source_type === "cash_sale_balance_reversal"

        periodLines.push({
          id: `csbal-${line.id}`,
          entry_id: (line as any).entry_id || null,
          entry_no: isReversal ? `Rev-CSBAL-${saleNo}` : `CSBAL-${saleNo}`,
          date: lineDate,
          created_at: je?.created_at || `${lineDate}T00:00:00`,
          description: isReversal ? `Cash Sale Balance Reversal - ${saleNo}` : `Cash Sale Balance Received - ${saleNo}`,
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

        const refundNo = refundNoById.get(line.source_id) || "CRF"
        const isReversal = line.source_type === "customer_refund_reversal"

        periodLines.push({
          id: `crf-${line.id}`,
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

        const vendorName = supplierNameById.get(offsetSupplierById.get(line.source_id) as any) || "vendor"
        const isReversal = line.source_type === "customer_vendor_offset_reversal"

        periodLines.push({
          id: `cvo-${line.id}`,
          entry_id: (line as any).entry_id || null,
          entry_no: je?.entry_no || (isReversal ? `JE-OFFSET-REV-${line.source_id}` : `JE-OFFSET-${line.source_id}`),
          date: lineDate,
          created_at: je?.created_at || `${lineDate}T00:00:00`,
          description: isReversal ? `Offset Reversal - against vendor ${vendorName}` : `Offset against vendor ${vendorName}`,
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

      // 6. Opening balance = net of every AR line before startDate + customer's manual opening_balance
      //    opening_balance is treated as an initial debit (money owed by customer)
      const hasTaggedOpeningEntry = (openingEntryLines || []).length > 0
      const openingNet = openingDebit - openingCredit + (hasTaggedOpeningEntry ? 0 : (customer.opening_balance || 0))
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

      // 7. Combine: opening line first, then period lines
      const allLines: any[] = openingNet !== 0 ? [openingLine, ...periodLines] : [...periodLines]

      // 8. Calculate running balance from zero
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
    if (selectedCustomerId && companyId && customer) fetchLedger()
  }, [selectedCustomerId, companyId, startDate, endDate, customer])

  // Sorting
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
    if (!customer || sortedLines.length === 0) return

    const contact = await getCompanyContact(ctxCompanyId)
    const pdfData = {
      companyName:    companyName || "",
      ...contact,
      companyTagline: companyTagline || "",
      logoUrl:        logoUrl,
      customerName:   customer.name,
      customerCode:   customer.code,
      startDate:      startDate,
      endDate:        endDate,
      totalDebit:     totalDebit,
      totalCredit:    totalCredit,
      closingBalance: closingBalance,
      ledgerLines:    sortedLines,
    }

    const doc = await generateCustomerLedgerPDF(pdfData)
    doc.save(`Customer_Ledger_${customer.code}.pdf`)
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
          box-sizing: border-box;
        }
        .ledger-row {
          display: grid;
          grid-template-columns: 90px 170px 1fr 140px 140px 160px;
          padding: 12px 16px;
          border-bottom: 1px solid var(--border);
          font-size: 13px;
          align-items: center;
          transition: background 0.15s;
          white-space: nowrap;
          box-sizing: border-box;
        }
        .ledger-row:hover { background: var(--card-hover); }
        .ledger-row:last-child { border-bottom: none; }
        .opening-row { background: var(--bg-soft); font-weight: 600; }

        .ledger-row span {
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          display: block;
          box-sizing: border-box;
        }

        .sort-btn {
          background: none; border: none; cursor: pointer; font: inherit; color: var(--text-muted);
          display: flex; align-items: center; gap: 4px; padding: 0;
          font-weight: 700; text-transform: uppercase; font-size: 12px;
          letter-spacing: 0.04em;
          height: 100%;
          box-sizing: border-box;
        }
        .sort-btn:hover { color: var(--primary); }

        .date-input {
          height: 34px; border: 1.5px solid var(--border); border-radius: 8px;
          padding: 0 10px; font-size: 12px; background: var(--card); color: var(--text);
          outline: none; font-family: inherit; width: 140px;
        }
        .date-input:focus { border-color: var(--primary); }
        .customer-select {
          height: 34px; border: 1.5px solid var(--border); border-radius: 8px;
          padding: 0 10px; font-size: 12px; background: var(--card); color: var(--text);
          outline: none; font-family: inherit; min-width: 200px;
        }
        .customer-select:focus { border-color: var(--primary); }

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
            👤 Customer Ledger
          </h1>
          <p style={{ color: "var(--text-muted)", fontSize: 13, margin: 0 }}>Transaction history for a specific customer</p>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <select
            className="customer-select"
            value={selectedCustomerId}
            onChange={(e) => setSelectedCustomerId(e.target.value)}
          >
            <option value="">— Select Customer —</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} – {c.name}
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

      {selectedCustomerId && customer ? (
        <>
          <div style={{
            background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12,
            padding: "12px 20px", marginBottom: 20, display: "flex", alignItems: "center", gap: 16
          }}>
            <div style={{ background: "var(--bg-soft)", borderRadius: 8, padding: "6px 12px", fontWeight: 700, fontSize: 14, color: "var(--primary)" }}>
              {customer.code}
            </div>
            <div>
              <div style={{ fontWeight: 700, color: "var(--text)" }}>{customer.name}</div>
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
                <button className="sort-btn" onClick={() => handleSort("description")} style={{ justifyContent: "flex-start" }}>Description {getSortIcon("description")}</button>
                <button className="sort-btn" onClick={() => handleSort("debit")} style={{ justifyContent: "flex-end" }}>Debit (PKR) {getSortIcon("debit")}</button>
                <button className="sort-btn" onClick={() => handleSort("credit")} style={{ justifyContent: "flex-end" }}>Credit (PKR) {getSortIcon("credit")}</button>
                <span className="sort-btn" style={{ justifyContent: "flex-end", cursor: "default" }}>Balance (PKR)</span>
              </div>
              {sortedLines.map((line, idx) => (
                <div key={line.id || idx} className={`ledger-row ${line.isOpening ? "opening-row" : ""}`}>
                  <span style={{ fontSize: 12 }}>{line.date}</span>
                  <span style={{ color: "var(--primary)", fontSize: 12 }} title={line.entry_no || ""}>
                    <DrillLink href={journalHref(line.entry_id)} title="Open journal entry">{line.entry_no || "—"}</DrillLink>
                  </span>
                  <span title={line.description}>
                    <DrillLink href={line.href} title="Open document">{line.description}</DrillLink>
                  </span>
                  <span style={{ textAlign: "right", color: line.debit > 0 ? "#EF4444" : "var(--text-muted)", fontWeight: line.debit > 0 ? 600 : 400 }}>
                    {line.debit > 0 ? fmtMoney(line.debit) : "—"}
                  </span>
                  <span style={{ textAlign: "right", color: line.credit > 0 ? "#10B981" : "var(--text-muted)", fontWeight: line.credit > 0 ? 600 : 400 }}>
                    {line.credit > 0 ? fmtMoney(line.credit) : "—"}
                  </span>
                  <span style={{ textAlign: "right", fontWeight: 600, color: line.running_balance >= 0 ? "#10B981" : "#EF4444" }}>
                    {fmtMoney(line.running_balance)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <div style={{ textAlign: "center", padding: 60, color: "var(--text-muted)" }}>
          <p style={{ fontSize: 16 }}>Select a customer above to view their ledger.</p>
        </div>
      )}
    </div>
  )
}