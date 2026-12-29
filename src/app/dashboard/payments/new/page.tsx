"use client"

import NumberInput from "@/components/NumberInput"
import DateField from "@/components/DateField"
import { useCompany } from "@/contexts/CompanyContext"
import { useState, useEffect, useRef } from "react"
import Cur from "@/components/Cur"
import { useCompanyTime } from "@/hooks/useCompanyTime"
import { focusFirstField, isProgrammaticFocus } from "@/lib/saveAndStay"
import AccountPicker from "@/components/AccountPicker"
import BackButton from "@/components/BackButton"
import { useRouter, useSearchParams } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { Search, X, CheckCircle, RefreshCw, Paperclip, ChevronDown, FileText, Upload } from "lucide-react"
import { round2, fmtMoney } from "@/lib/money"
import { normBase, baseFactor, fetchTaxTotals } from "@/lib/wht"
import CurrencyTag from "@/components/CurrencyTag"
import { useFreshList } from "@/hooks/useFreshList"
import { useCashFx } from "@/lib/useCashFx"
import FxCashBox from "@/components/FxCashBox"
import PaymentMethodField, { methodFor } from "@/components/PaymentMethodField"

// ── WHT math helpers ──────────────────────────────────────
// Rounding policy: WHT is calculated to 2 decimals (paisa) - the same maths as the database.
function whtFromGross(gross: number, rate: number) {
  return round2(gross * (rate / 100))
}
function netFromGross(gross: number, rate: number) {
  return round2(gross - whtFromGross(gross, rate))
}
function grossFromNet(net: number, rate: number) {
  if (rate <= 0) return round2(net)
  let gross = round2(net / (1 - rate / 100))
  for (let i = 0; i < 6; i++) {
    const impliedNet = netFromGross(gross, rate)
    if (Math.abs(impliedNet - net) < 0.005) break
    gross = round2(gross + (impliedNet < net ? 0.01 : -0.01))
  }
  return gross
}

export default function NewPaymentPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const editId = searchParams.get("id")   // null for new, string for edit

  const isPkCompany = useCompany().countryCode === "PK"   // Pakistan-only tax items
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const [companyId, setCompanyId] = useState("")
  const [suppliers, setSuppliers] = useState<any[]>([])
  const [supplierId, setSupplierId] = useState<number | null>(null)
  const [supplierSearch, setSupplierSearch] = useState("")
  const [showSupplierList, setShowSupplierList] = useState(false)
  const [selectedSupplier, setSelectedSupplier] = useState<any>(null)
  const selectedSupplierRef = useRef<any>(null)   // always the CURRENT selection (a timer must not use an old one)
  selectedSupplierRef.current = selectedSupplier
  const supplierRef = useRef<HTMLDivElement>(null)
  const [refreshingSuppliers, setRefreshingSuppliers] = useState(false)

  const [banks, setBanks] = useState<any[]>([])
  const [selectedBankId, setSelectedBankId] = useState<number | null>(null)
  const [chosenMethod, setChosenMethod] = useState<string | null>(null)   // null = follow the account

  const [isDonation, setIsDonation] = useState(false)
  const [expenseAccounts, setExpenseAccounts] = useState<any[]>([])
  const [selectedExpenseAccountId, setSelectedExpenseAccountId] = useState<number | null>(null)

  const [bills, setBills] = useState<any[]>([])
  const [netAllocations, setNetAllocations] = useState<Record<string, number>>({})

  const { today } = useCompanyTime()

  const [paymentDate, setPaymentDate] = useState(today)
  const [paymentAmount, setPaymentAmount] = useState<number | "">("")
  const [openingPkrRemaining, setOpeningPkrRemaining] = useState(0)
  // Multi-Currency: the payment currency is the vendor's currency (nothing changes for PKR vendors)
  const fx = useCashFx(companyId, isDonation ? null : selectedSupplier, paymentDate, editId, Number(paymentAmount || 0))
  const [notes, setNotes] = useState("")
  const [reference, setReference] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [flash, setFlash] = useState<string | null>(null)

  const [rateEdits, setRateEdits] = useState<Record<string, number>>({})   // WHT rate typed per bill (0 = exempt)
  const [supplierOpeningBalance, setSupplierOpeningBalance] = useState(0)
  const [supplierOpeningTotal, setSupplierOpeningTotal] = useState(0)
  const [supplierOpeningPaid, setSupplierOpeningPaid] = useState(0)
  const [ownOpeningAllocation, setOwnOpeningAllocation] = useState(0)
  const [ownOpeningLoaded, setOwnOpeningLoaded] = useState(false)
  const [attachments, setAttachments] = useState<any[]>([])
  const [attachPanelOpen, setAttachPanelOpen] = useState(false)
  const [uploadingAttachment, setUploadingAttachment] = useState(false)
  const [tempAttachKey, setTempAttachKey] = useState(() => `temp-${Date.now()}-${Math.random().toString(36).slice(2)}`)

  // ── Load company / master data ──────────────────────
  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) setCompanyId(cid)
    })
  }, [])

  // FRESH-LISTS: listOnly reloads the list without touching the chosen supplier or anything typed on the form
  const loadSuppliers = async (listOnly = false) => {
    if (!companyId) return
    setRefreshingSuppliers(true)
    try {
      const { data } = await supabase
        .from("suppliers")
        .select("id, code, name, phone, balance, opening_balance, currency_code, opening_fc, opening_rate, archived_at, deleted_at")
        .eq("company_id", companyId)
        .order("name")
      if (data) {
        setSuppliers(data)
        if (listOnly) return
        const currentSupplier = selectedSupplierRef.current
        if (currentSupplier) {
          const updated = data.find((s: any) => s.id === currentSupplier.id)
          if (updated) {
            setSelectedSupplier(updated)
            /* opening balance now comes from the supplier opening RPC effect */
          }
        }
      }
    } catch (err) { console.error("Refresh failed", err) }
    finally { setRefreshingSuppliers(false) }
  }

  useEffect(() => {
    if (!companyId) return
    supabase.from("bank_accounts").select("id, bank_name, currency_code, accounts(code)")
      .eq("company_id", companyId).order("bank_name")
      .then(r => r.data && setBanks(r.data.map((b: any) => ({ id: b.id, name: b.bank_name, glCode: b.accounts?.code, ccy: b.currency_code || "PKR" }))))
    loadSuppliers()
    supabase.from("accounts").select("id, code, name")
      .in("type", ["Expense", "Asset"]).eq("company_id", companyId).order("code")
      .then(r => r.data && setExpenseAccounts(r.data))
  }, [companyId])

  useFreshList(showSupplierList, () => loadSuppliers(true))

  // ── Load existing payment data when editing ──────────
  useEffect(() => {
    if (!editId || !companyId) return

    const loadExisting = async () => {
      const { data: payment, error: payErr } = await supabase
        .from("payments")
        .select("*")
        .eq("id", editId)
        .eq("company_id", companyId)
        .single()

      if (payErr || !payment) return

      setSupplierId(payment.party_id)
      setPaymentDate(payment.payment_date)
      setPaymentAmount(payment.currency_code && payment.currency_code !== "PKR" ? payment.amount_fc : payment.amount)
      fx.loadStored(payment)
      setNotes(payment.notes || "")
      setReference(payment.reference || "")
      setSelectedBankId(payment.bank_account_id)
      setChosenMethod(payment.payment_method || null)
      setIsDonation(!!payment.expense_account_id)
      setSelectedExpenseAccountId(payment.expense_account_id || null)

      if (payment.party_id) {
        const { data: supp } = await supabase
          .from("suppliers")
          .select("id, code, name, phone, balance, opening_balance, currency_code, opening_fc, opening_rate")
          .eq("id", payment.party_id)
          .single()
        if (supp) {
          setSelectedSupplier(supp)
          setSupplierSearch(supp.name)
          /* opening balance now comes from the supplier opening RPC effect */
        }
      }

      // Load this payment's own opening-balance allocation
      const { data: ownOpenData, error: ownOpenErr } = await supabase.rpc("get_payment_opening_allocation", { p_company_id: companyId, p_payment_id: Number(editId) })
      if (!ownOpenErr) {
        let ownOpenAmt = Number(ownOpenData || 0)
        if (payment.currency_code && payment.currency_code !== "PKR") {
          const { data: oa } = await supabase.from("supplier_opening_allocations").select("amount_fc").eq("payment_id", editId).eq("company_id", companyId)
          ownOpenAmt = (oa || []).reduce((s: number, r: any) => s + (r.amount_fc || 0), 0)
        }
        setOwnOpeningAllocation(ownOpenAmt)
        setOwnOpeningLoaded(true)
        if (ownOpenAmt > 0) setNetAllocations(prev => ({ ...prev, opening: ownOpenAmt }))
      }

      // Load allocations
      const { data: allocs } = await supabase
        .from("payment_allocations")
        .select("invoice_id, allocated_amount, allocated_amount_fc")
        .eq("payment_id", editId)
        .eq("company_id", companyId)

      if (allocs) {
        const netMap: Record<string, number> = {}
        const rateMap: Record<string, number> = {}
        const { data: pwRows } = await supabase.from("payment_withholding").select("bill_id, amount, wht_rate").eq("payment_id", editId).eq("company_id", companyId)
        const pw: Record<string, any> = {}
        ;(pwRows || []).forEach((r: any) => { pw[String(r.bill_id)] = r })
        for (const a of allocs) {
          const { data: bill } = await supabase
            .from("invoices")
            .select("id, total, paid, invoice_no, date, due_date")
            .eq("id", a.invoice_id)
            .single()

          if (!bill) continue

          const { data: wht } = await supabase
            .from("bill_withholding")
            .select("wht_rate")
            .eq("bill_id", a.invoice_id)
            .maybeSingle()

          const rate = wht?.wht_rate || 0
          const gross = (payment.currency_code && payment.currency_code !== "PKR") ? a.allocated_amount_fc : a.allocated_amount
          const saved = pw[String(a.invoice_id)]
          if (saved && saved.wht_rate !== null && saved.wht_rate !== undefined) rateMap[String(a.invoice_id)] = Number(saved.wht_rate)
          const net = saved ? round2(gross - Number(saved.amount || 0)) : netFromGross(gross, rate)
          netMap[String(a.invoice_id)] = net
        }
        setNetAllocations(prev => ({ ...prev, ...netMap }))
        setRateEdits(prev => ({ ...prev, ...rateMap }))
      }
    }

    loadExisting()
  }, [editId, companyId])

  // ── Fetch bills when supplier is selected ─────────────
  useEffect(() => {
    if (!companyId || !supplierId || isDonation) {
      setBills([])
      setNetAllocations(prev => {
        const copy = { ...prev }
        delete copy["opening"]
        return copy
      })
      return
    }
    // PAYMENT-EDIT-FIX-1: when editing, also list the bills this payment already paid (they may now be "Paid")
    ;(async () => {
      const ownRows: any[] = editId
        ? ((await supabase.from("payment_allocations").select("invoice_id").eq("payment_id", editId).eq("company_id", companyId)).data || [])
        : []
      const ownIds = Array.from(new Set<number>(ownRows.map((a: any) => Number(a.invoice_id)).filter((n: number) => Number.isFinite(n))))
      let q: any = supabase.from("invoices")
        .select("id, invoice_no, date, due_date, total, paid, status, currency_code, total_fc, paid_fc, exchange_rate")
        .eq("company_id", companyId).eq("party_id", supplierId)
        .eq("type", "purchase")
      q = ownIds.length ? q.or(`status.in.(Unpaid,Partial),id.in.(${ownIds.join(",")})`) : q.in("status", ["Unpaid", "Partial"])
      return await q.order("date")
    })()
      .then(async (r: any) => {
        const invs: any[] = r.data || []
        const billIds = invs.map(b => b.id)
        const { data: whtData } = await supabase
          .from("bill_withholding")
          .select("bill_id, wht_tax_code_id, wht_rate, wht_amount")
          .in("bill_id", billIds)
          .eq("company_id", companyId)

        const whtMap: Record<number, any> = {}
        if (whtData) { whtData.forEach((w: any) => { whtMap[w.bill_id] = w }) }
        const codeIds = Array.from(new Set<string>((whtData || []).map((w: any) => String(w.wht_tax_code_id)).filter(Boolean)))
        const codeMap: Record<string, any> = {}
        if (codeIds.length > 0) {
          const { data: codeRows } = await supabase.from("tax_codes").select("id, code, wht_base").eq("company_id", companyId).in("id", codeIds)
          ;(codeRows || []).forEach((c: any) => { codeMap[String(c.id)] = c })
        }
        const taxTotals = await fetchTaxTotals(supabase, billIds)

        // Multi-Currency: foreign-currency bills are shown and paid in their own currency
        // (an edited payment gives back its own allocation first; the PKR value is kept for the gain/loss preview)
        const ownAlloc: Record<number, { fc: number; pkr: number }> = {}
        if (editId) {
          const { data: oa } = await supabase.from("payment_allocations")
            .select("invoice_id, allocated_amount, allocated_amount_fc")
            .eq("payment_id", editId).eq("company_id", companyId)
          ;(oa || []).forEach((a: any) => {
            const cur = ownAlloc[a.invoice_id] || { fc: 0, pkr: 0 }
            ownAlloc[a.invoice_id] = { fc: cur.fc + (a.allocated_amount_fc || 0), pkr: cur.pkr + (a.allocated_amount || 0) }
          })
        }
        const enriched = invs.map((inv: any) => {
          const base = {
            ...inv,
            wht_rate: whtMap[inv.id]?.wht_rate || 0,
            wht_tax_code_id: whtMap[inv.id]?.wht_tax_code_id || null,
            wht_base: normBase(codeMap[String(whtMap[inv.id]?.wht_tax_code_id)]?.wht_base),
            tax_total: taxTotals[String(inv.id)] || 0,
          }
          if (inv.currency_code && inv.currency_code !== "PKR") {
            const own = ownAlloc[inv.id] || { fc: 0, pkr: 0 }
            return { ...base, wht_rate: 0, total: Number(inv.total_fc || 0), paid: round2(Number(inv.paid_fc || 0) - own.fc),
                     pkr_total: inv.total, pkr_paid: round2((inv.paid || 0) - own.pkr) }
          }
          const ownP = ownAlloc[inv.id]
          // PAYMENT-EDIT-FIX-1: an edited payment gives back its own allocation, so "due" includes what it already paid
          return ownP ? { ...base, paid: round2((inv.paid || 0) - ownP.pkr) } : base
        })

        setBills(enriched)
        const initAlloc: Record<string, number> = { opening: 0 }
        enriched.forEach(inv => { initAlloc[String(inv.id)] = 0 })
        setNetAllocations(prev => ({ ...initAlloc, ...prev }))
      })
  }, [companyId, supplierId, isDonation])

  // ── Supplier search & click away ─────────────────────
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (supplierRef.current && !supplierRef.current.contains(e.target as Node)) {
        setShowSupplierList(false)
      }
    }
    document.addEventListener("mousedown", handler)
    return () => document.removeEventListener("mousedown", handler)
  }, [])

  const filteredSuppliers = suppliers.filter(s => !s.deleted_at && (!s.archived_at || Math.abs(Number(s.balance) || 0) > 0.005)).filter(s =>
    s.name.toLowerCase().includes(supplierSearch.toLowerCase()) ||
    s.code.toLowerCase().includes(supplierSearch.toLowerCase()) ||
    (s.phone || "").includes(supplierSearch)
  )

  useEffect(() => {
    if (!companyId || !supplierId || isDonation) {
      setSupplierOpeningTotal(0)
      setSupplierOpeningPaid(0)
      setSupplierOpeningBalance(0)
      return
    }
    let cancelled = false
    if (fx.isForeign) {
      // foreign-currency opening balance: shown in its own currency; the PKR still carried is kept for the gain/loss preview
      Promise.all([
        supabase.rpc("get_supplier_opening_total", { p_company_id: companyId, p_supplier_id: supplierId }),
        supabase.from("supplier_opening_allocations").select("amount, amount_fc, payment_id").eq("supplier_id", supplierId).eq("company_id", companyId),
      ]).then(([totalRes, allocRes]) => {
        if (cancelled) return
        const rows: any[] = allocRes.data || []
        const others = rows.filter((r: any) => !(editId && String(r.payment_id) === String(editId)))
        const paidFc = others.reduce((s: number, r: any) => s + (r.amount_fc || 0), 0)
        const paidPkr = others.reduce((s: number, r: any) => s + (r.amount || 0), 0)
        const totalFc = Number(selectedSupplier?.opening_fc || 0)
        setSupplierOpeningTotal(totalFc)
        setSupplierOpeningPaid(round2(paidFc))
        setSupplierOpeningBalance(Math.max(0, round2(totalFc - paidFc)))
        setOpeningPkrRemaining(Math.max(0, round2(Number(totalRes.data || 0) - paidPkr)))
      })
      return () => { cancelled = true }
    }
    Promise.all([
      supabase.rpc("get_supplier_opening_total", { p_company_id: companyId, p_supplier_id: supplierId }),
      supabase.rpc("get_supplier_opening_paid", { p_company_id: companyId, p_supplier_id: supplierId }),
    ]).then(([totalRes, paidRes]) => {
      if (cancelled) return
      const total = Number(totalRes.data || 0)
      const rawPaid = Number(paidRes.data || 0)
      const paid = editId ? Math.max(0, rawPaid - ownOpeningAllocation) : rawPaid
      setSupplierOpeningTotal(total)
      setSupplierOpeningPaid(paid)
      setSupplierOpeningBalance(Math.max(0, total - paid))
    })
    return () => { cancelled = true }
  }, [companyId, supplierId, isDonation, editId, ownOpeningAllocation, fx.isForeign, selectedSupplier])

  const selectSupplier = (s: any) => {
    setSupplierId(s.id)
    setSelectedSupplier(s)
    setSupplierSearch(s.name)
    setShowSupplierList(false)
    /* opening balance now comes from the supplier opening RPC effect */
  }

  const clearSupplier = () => {
    setSupplierId(null)
    setSelectedSupplier(null)
    setSupplierSearch("")
    setShowSupplierList(true)
    setBills([])
    setNetAllocations({})
    setSupplierOpeningBalance(0)
  }

  // ── Allocation helpers ────────────────────────────────
  const effRateOf = (bill: any): number => {
    const k = String(bill.id)
    const nominal = rateEdits[k] !== undefined ? rateEdits[k] : (bill.wht_rate || 0)
    return nominal * baseFactor(bill.wht_base, bill.total, bill.tax_total)
  }
  const toggleBill = (bill: any) => {
    const due = round2(bill.total - (bill.paid || 0))
    const key = String(bill.id)
    setNetAllocations(prev => {
      const current = prev[key] || 0
      const fullNet = netFromGross(due, effRateOf(bill))
      const newVal = current > 0 ? 0 : fullNet
      return { ...prev, [key]: newVal }
    })
  }

  const updateNetAllocation = (bill: any, typedNet: number) => {
    const due = round2(bill.total - (bill.paid || 0))
    const rate = effRateOf(bill)
    const safeNet = Math.max(typedNet, 0)
    let gross = grossFromNet(safeNet, rate)
    gross = Math.min(gross, due)
    const clampedNet = netFromGross(gross, rate)
    setNetAllocations(prev => ({ ...prev, [String(bill.id)]: clampedNet }))
  }

  // user changed the tax rate actually withheld on this bill (0 = exempt): keep the net cash, recalculate gross and tax
  const updateRate = (bill: any, typedRate: number) => {
    const key = String(bill.id)
    const due = round2(bill.total - (bill.paid || 0))
    const newNominal = Math.min(Math.max(typedRate, 0), 100)
    const eff = newNominal * baseFactor(bill.wht_base, bill.total, bill.tax_total)
    const curNet = netAllocations[key] || 0
    setRateEdits(prev => ({ ...prev, [key]: newNominal }))
    if (curNet > 0) {
      const gross = Math.min(grossFromNet(curNet, eff), due)
      setNetAllocations(prev => ({ ...prev, [key]: netFromGross(gross, eff) }))
    }
  }

  const toggleOpeningAllocation = () => {
    setNetAllocations(prev => {
      const current = prev["opening"] || 0
      const newVal = current > 0 ? 0 : round2(supplierOpeningBalance)
      return { ...prev, opening: newVal }
    })
  }
  const updateOpeningAllocation = (value: number) => {
    const clamped = round2(Math.min(Math.max(value, 0), supplierOpeningBalance))
    setNetAllocations(prev => ({ ...prev, opening: clamped }))
  }

  // ── Derived totals ────────────────────────────────────
  const billRows = bills.map(bill => {
    const due = round2(bill.total - (bill.paid || 0))
    const rate = effRateOf(bill)
    const net = netAllocations[String(bill.id)] || 0
    const gross = net > 0 ? Math.min(grossFromNet(net, rate), due) : 0
    const wht = whtFromGross(gross, rate)
    const remainingGross = round2(due - gross)
    const remainingWht = whtFromGross(remainingGross, rate)
    const isFullySettled = gross >= due && due > 0
    const nominalRate = rateEdits[String(bill.id)] !== undefined ? rateEdits[String(bill.id)] : (bill.wht_rate || 0)
    return { ...bill, due, rate, nominalRate, net, gross, wht, remainingGross, remainingWht, isFullySettled }
  })

  const openingNet = netAllocations["opening"] || 0

  const totalGrossAllocated = round2(billRows.reduce((s, b) => s + b.gross, 0) + openingNet)
  const totalWhtDeducted = round2(billRows.reduce((s, b) => s + b.wht, 0))
  const totalNetAllocated = round2(billRows.reduce((s, b) => s + b.net, 0) + openingNet)

  const totalAmount = round2(Number(paymentAmount || 0))
  const difference = round2(totalAmount - totalNetAllocated)
  // Net cash entered must cover everything being settled (bank amount + WHT): never settle more than was paid
  const overAllocatedBy = isDonation ? 0 : round2(totalNetAllocated - totalAmount)
  const isOverAllocated = overAllocatedBy > 0.005
  // Multi-Currency: what each payment line settles, for the exchange gain / loss preview
  const fxLines = fx.isForeign ? [
    ...billRows.map((b: any) => ({ fc: b.gross, due: b.due, rate: Number(b.exchange_rate || 1), pkrRemaining: round2((b.pkr_total || 0) - (b.pkr_paid || 0)) })),
    { fc: openingNet, due: supplierOpeningBalance, rate: Number(selectedSupplier?.opening_rate || 1), pkrRemaining: openingPkrRemaining },
  ] : []

  // ── Submit (create or update) ─────────────────────────
  const uploadAttachment = async (file: File) => {
    if (!companyId) return
    setUploadingAttachment(true)
    try {
      const path = `${companyId}/payments/${Date.now()}-${file.name}`
      const { error: uploadErr } = await supabase.storage.from('attachments').upload(path, file)
      if (uploadErr) { setError(uploadErr.message); setUploadingAttachment(false); return }
      const { data: publicData } = supabase.storage.from('attachments').getPublicUrl(path)
      const { data: inserted, error: insertErr } = await supabase.rpc('insert_payment_attachment', {
        p_company_id: companyId,
        p_payment_id: editId ? Number(editId) : null,
        p_temp_key: editId ? null : tempAttachKey,
        p_file_name: file.name,
        p_file_url: publicData.publicUrl,
        p_file_size: file.size,
        p_user_email: 'system',
      })
      if (!insertErr && inserted) setAttachments(prev => [...prev, inserted])
    } catch (e) {}
    setUploadingAttachment(false)
  }

  const handleAttachmentFiles = (files: FileList | null) => {
    if (!files) return
    Array.from(files).forEach(f => uploadAttachment(f))
  }

  const removeAttachment = async (att: any) => {
    await supabase.rpc('delete_payment_attachment', { p_company_id: companyId, p_attachment_id: att.id })
    setAttachments(prev => prev.filter(a => a.id !== att.id))
  }

  useEffect(() => {
    if (!editId || !companyId) return
    supabase.rpc('get_payment_attachments', { p_company_id: companyId, p_payment_id: Number(editId) }).then(({ data }) => { if (data) setAttachments(data) })
  }, [editId, companyId])

  useEffect(() => {
    if (editId) return
    setAttachments([])
    setTempAttachKey(`temp-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  }, [editId])

  const handleSubmit = async () => {
    if (!companyId) { setError("Company not loaded"); return }
    if (!selectedBankId) { setError("Please select a bank account"); return }
    if (totalAmount <= 0) { setError("Enter a valid payment amount"); return }
    const fxError = fx.validate()
    if (fxError) { setError(fxError); return }
    if (!isDonation && round2(totalNetAllocated - totalAmount) > 0.005) {
      setError(`Net amount allocated (${fx.label} ${fmtMoney(totalNetAllocated)}) is more than the payment amount (${fx.label} ${fmtMoney(totalAmount)}). Reduce the allocation or increase the payment amount.`)
      return
    }
    if (!supplierId && !isDonation) {
      setError("Please select a supplier or enable Donation / Other Expense.")
      return
    }
    if (isDonation && !selectedExpenseAccountId) {
      setError("Please select an expense account for the donation / other expense.")
      return
    }

    setLoading(true); setError("")

    const allocationsPayload = billRows
      .filter(b => b.gross > 0)
      .map(b => ({
        invoice_id: b.id,
        allocated_amount: b.gross,
        ...(fx.isForeign ? {} : { wht: b.wht, wht_tax_code_id: b.wht_tax_code_id || null, wht_rate: b.nominalRate }),
      }))

    try {
      if (editId) {
        // Update existing payment
        const { data, error: rpcError } = await supabase.rpc('update_vendor_payment', {
          p_payment_id: parseInt(editId),
          p_company_id: companyId,
          p_party_id: supplierId,
          p_payment_date: paymentDate,
          p_amount: fx.isForeign ? fx.cashEstimate : totalAmount,
          p_payment_method: method,
          p_bank_account_id: selectedBankId,
          p_allocations: allocationsPayload,
          p_opening_allocation: ownOpeningLoaded ? round2(openingNet || 0) : null,
          ...fx.payload(totalAmount),
          p_reference: reference || null,
          p_notes: notes || null,
          p_user_email: 'system',
        })
        if (rpcError) {
          setError(rpcError.message || "Update failed")
          setLoading(false)
          return
        }
        if (!data?.success) {
          setError(data?.error || "Update failed")
          setLoading(false)
          return
        }
        setFlash(`✅ Payment updated!`)
        setTimeout(() => router.push("/dashboard/payments"), 1500)
      } else {
        // Create new payment
        const res = await fetch("/api/payments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            party_id: supplierId,
            amount: fx.isForeign ? fx.cashEstimate : totalAmount,
            payment_method: method,
            bank_account_id: selectedBankId,
            expense_account_id: isDonation ? selectedExpenseAccountId : null,
            date: paymentDate,
            reference,
            notes,
            allocations: allocationsPayload.map(a => ({
              bill_id: a.invoice_id,
              amount: a.allocated_amount,
              ...(a.wht !== undefined ? { wht: a.wht, wht_tax_code_id: a.wht_tax_code_id, wht_rate: a.wht_rate } : {}),
            })),
            opening_allocation: round2(openingNet || 0),
            ...fx.routeBody(totalAmount),
          }),
        })
        const result = await res.json()
        if (!result.success) {
          setError(result.error || "Failed")
          setLoading(false)
          return
        }
        setFlash(`✅ Payment ${result.payment_no} saved!`)
        if (result.payment?.id) {
          try {
            await supabase.rpc('link_payment_attachments', { p_company_id: companyId, p_temp_key: tempAttachKey, p_payment_id: result.payment.id })
          } catch (linkErr) {
            console.error('Attachment linking failed (payment already saved successfully):', linkErr)
          }
        }
        setAttachments([])
        setTempAttachKey(`temp-${Date.now()}-${Math.random().toString(36).slice(2)}`)
        // Reset form
        setSupplierId(null); setSelectedSupplier(null); setSupplierSearch("")
        setBills([]); setNetAllocations({}); setRateEdits({}); setPaymentAmount(""); setNotes(""); setReference(""); setChosenMethod(null)
        setSupplierOpeningBalance(0)
        setLoading(false)
        setTimeout(() => loadSuppliers(), 500)
        focusFirstField()
        setTimeout(() => setFlash(null), 4000)
      }
    } catch {
      setError("Network error")
      setLoading(false)
    }
  }

  const method = methodFor(chosenMethod, banks.find((b: any) => b.id === selectedBankId)?.name)

  if (!companyId) return <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading company data…</div>

  const showWht = isPkCompany || billRows.some((b: any) => !!b.wht_tax_code_id)

  return (
    <div className="page-wrap oa-form" style={{ padding: "16px", background: "var(--bg)", minHeight: "100%", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .sup-wrap { position: relative; }
        .sup-input-row { position: relative; display: flex; align-items: center; }
        .sup-dropdown {
          position: absolute; top: calc(100% + 4px); left: 0; right: 0;
          background: var(--card); border: 1.5px solid var(--border); border-radius: 10px;
          max-height: 220px; overflow-y: auto; z-index: 100;
          box-shadow: 0 8px 24px rgba(0,0,0,0.15);
        }
        .sup-option {
          padding: 8px 12px; cursor: pointer; border-bottom: 1px solid var(--border);
          display: flex; justify-content: space-between; align-items: center;
        }
        .sup-option:last-child { border-bottom: none; }
        .sup-option:hover { background: var(--card-hover); }
        .sup-option-name { font-size: 13px; font-weight: 600; color: var(--text); }
        .sup-option-meta { font-size: 11px; color: var(--text-muted); margin-top: 2px; }
        .sup-option-bal { font-size: 12px; font-weight: 600; color: var(--primary); white-space: nowrap; }
        .sup-selected-badge {
          display: inline-flex; align-items: center; gap: 6px;
          background: var(--card); border: 1.5px solid var(--border);
          border-radius: 8px; padding: 6px 12px; font-size: 13px;
          font-weight: 600; color: var(--text); width: 100%; cursor: pointer;
        }
        .chk-box { width: 18px; height: 18px; cursor: pointer; accent-color: var(--primary); }
        .alloc-input { width: 96px; height: 28px; border: 1px solid var(--border); border-radius: 4px; padding: 2px 6px; text-align: right; background: var(--bg); color: var(--text); }
        .oa-form table { width: 100%; border-collapse: collapse; font-size: 13px; }
        .oa-form th { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted); text-align: left; padding: 8px 6px; border-bottom: 1px solid var(--border); }
        .oa-form td { padding: 8px 6px; border-bottom: 1px solid var(--border); vertical-align: middle; }
        .hint-text { font-size: 11px; color: var(--text-muted); margin-top: 2px; }
        .badge-full { font-size: 10px; font-weight: 700; color: var(--success); background: var(--success-bg); padding: 2px 6px; border-radius: 4px; }
        .badge-partial { font-size: 10px; font-weight: 700; color: var(--warning); background: var(--warning-bg); padding: 2px 6px; border-radius: 4px; }
        .derived-cell { font-size: 11px; color: var(--text-muted); }

        /* Mobile save bar: hidden on desktop, shown + sticky to bottom on mobile */
        .mobile-save-bar { display: none; }

        @media (max-width: 640px) {
          .page-wrap { padding: 12px !important; }
          .pay-input, .pay-select, .alloc-input { font-size: 16px; }
          .desktop-save { display: none; }
          .mobile-save-bar {
            display: flex;
            position: sticky;
            bottom: 0;
            background: var(--card);
            border-top: 1px solid var(--border);
            padding: 10px 12px;
            margin: 16px -12px -12px -12px;
            z-index: 50;
          }
        }
      `}</style>

      <div className="pay-shell">
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
          <BackButton fallbackHref="/dashboard/payments" className="pay-btn" />
          <div style={{ flex: 1 }}>
            <div className="pay-title">{editId ? "✏️ Edit Payment" : "💳 New Payment"}</div>
            <div style={{ fontSize: 13, color: "var(--text-muted)", marginTop: 1 }}>{editId ? "Modify payment details" : "Pay a supplier or record other expense"}</div>
          </div>
        </div>

        {error && <div className="oa-alert oa-alert-error">{error}</div>}
        {flash && <div className="oa-alert oa-alert-success"><CheckCircle size={16} /> {flash}</div>}

        <div className="header-grid">
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="pay-card">
              <div style={{ marginBottom: 14, display: "flex", alignItems: "center", gap: 8 }}>
                <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, cursor: "pointer", color: "var(--text)" }}>
                  <input type="checkbox" checked={isDonation} onChange={e => { setIsDonation(e.target.checked); clearSupplier(); }} />
                  Donation / Other Expense
                </label>
              </div>

              {!isDonation ? (
                <>
                  <label className="pay-label">Supplier *</label>
                  <div className="sup-wrap" ref={supplierRef}>
                    {selectedSupplier ? (
                      <div className="sup-selected-badge" onClick={clearSupplier}>
                        <span>🚚</span><span style={{ flex: 1 }}>{selectedSupplier.code} — {selectedSupplier.name}</span>
                        <span style={{ fontSize: 11, color: "var(--text-muted)" }}>Bal: <Cur /> {fmtMoney((suppliers.find((s: any) => s.id === selectedSupplier.id) || selectedSupplier).balance || 0)}</span>
                        <button style={{ marginLeft: 4, background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer" }} onClick={(e) => { e.stopPropagation(); clearSupplier(); }}><X size={14} /></button>
                        <button
                          style={{ marginLeft: 2, background: "none", border: "none", color: "var(--primary)", cursor: "pointer", opacity: refreshingSuppliers ? 0.5 : 1 }}
                          onClick={(e) => { e.stopPropagation(); loadSuppliers(); }}
                          disabled={refreshingSuppliers}
                          title="Refresh supplier list"
                        >
                          <RefreshCw size={13} style={{ animation: refreshingSuppliers ? 'spin 1s linear infinite' : 'none' }} />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="sup-input-row">
                          <Search size={14} style={{ position: "absolute", left: 10, color: "var(--text-muted)" }} />
                          <input data-first-field className="pay-input" style={{ paddingLeft: 32, paddingRight: 32 }} placeholder="Search by name, code or phone..." value={supplierSearch}
                            onChange={e => { setSupplierSearch(e.target.value); setShowSupplierList(true) }}
                            onFocus={() => { if (!isProgrammaticFocus()) setShowSupplierList(true) }} autoComplete="off"
                          />
                          {supplierSearch && <button onClick={() => setSupplierSearch("")} style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer" }}><X size={13} /></button>}
                        </div>
                        {showSupplierList && (
                          <div className="sup-dropdown">
                            {filteredSuppliers.length === 0 ? (
                              <div style={{ padding: "10px 14px", color: "var(--text-muted)", fontSize: 13 }}>No suppliers found</div>
                            ) : (
                              filteredSuppliers.map(s => (
                                <div key={s.id} className="sup-option" onMouseDown={() => selectSupplier(s)}>
                                  <div><div className="sup-option-name">{s.name}</div><div className="sup-option-meta">{s.code}{s.phone ? ` · ${s.phone}` : ""}</div></div>
                                  <div className="sup-option-bal">{fmtMoney(s.balance || 0)}</div>
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </>
              ) : (
                <div>
                  <label className="pay-label">Expense Account <span style={{ color: "var(--danger)" }}>*</span></label>
                  <AccountPicker className="pay-select" accounts={expenseAccounts} value={selectedExpenseAccountId ?? ""} onChange={v => setSelectedExpenseAccountId(v ? Number(v) : null)} placeholder="— Select Expense Account —" />
                </div>
              )}

              <div style={{ marginTop: 10 }}>
                <label className="pay-label">Paid From *</label>
                <select className="pay-select" value={selectedBankId ?? ""} onChange={e => { setSelectedBankId(e.target.value ? Number(e.target.value) : null); setChosenMethod(null) }}>
                  <option value="">— Select Account —</option>
                  {banks.filter((b: any) => b.ccy === "PKR" || (fx.isForeign && b.ccy === fx.code)).map((b: any) => <option key={b.id} value={b.id}>{b.name}{b.ccy !== "PKR" ? ` [${b.ccy}]` : ""}{b.glCode ? ` (${b.glCode})` : ""}</option>)}
                </select>
              </div>

              <PaymentMethodField value={method} onChange={setChosenMethod} />

              <div className="pay-row" style={{ marginTop: 10 }}>
                <div>
                  <label className="pay-label">Amount{fx.isForeign ? ` (${fx.label})` : ""} *</label>
                  <NumberInput className="pay-input" min="0" step={fx.isForeign ? "0.01" : "100"} value={paymentAmount} onChange={e => setPaymentAmount(e.target.value ? Number(e.target.value) : "")} placeholder="0" />
                  {!isDonation && totalNetAllocated > 0 && (
                    <div className="hint-text">
                      {fx.isForeign ? "Total being settled" : "Net payable after WHT"}: <strong>{fx.label} {fmtMoney(totalNetAllocated)}</strong>
                    </div>
                  )}
                </div>
                <div><label className="pay-label">Date</label><DateField className="pay-input" value={paymentDate} onChange={e => setPaymentDate(e.target.value)} /></div>
              </div>
              <FxCashBox fx={fx} kind="payment" amount={totalAmount} lines={fxLines} rowClass="pay-row" labelClass="pay-label" inputClass="pay-input" />
              <div className="pay-row" style={{ marginTop: 10 }}>
                <div><label className="pay-label">Reference</label><input className="pay-input" value={reference} onChange={e => setReference(e.target.value)} placeholder="Optional" /></div>
                <div><label className="pay-label">Notes</label><input className="pay-input" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Optional" /></div>
              </div>
            </div>

          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 12, position: "sticky", top: 16 }}>
            <div className="pay-card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", margin: "0 0 10px" }}><h3 style={{ fontSize: 15, fontWeight: 700, color: "var(--text)", margin: 0 }}>Summary</h3><span style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)", letterSpacing: 0.4 }}>{fx.label}</span></div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, fontWeight: 600 }}>
                <span>Payment Entered</span><span style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(totalAmount)}</span>
              </div>
              {!isDonation && (
                <>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginTop: 4 }}>
                    <span>Bills/Opening Settled (Gross)</span><span style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(totalGrossAllocated)}</span>
                  </div>
                  {totalWhtDeducted > 0 && (
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--text-muted)" }}>
                      <span>→ WHT to Tax Payable</span><span style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(totalWhtDeducted)}</span>
                    </div>
                  )}
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, fontWeight: 600 }}>
                    <span>{fx.isForeign ? "→ Settled" : "→ Net from Bank"}</span><span style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(totalNetAllocated)}</span>
                  </div>
                  {totalAmount > 0 && Math.abs(difference) >= 0.01 && (
                    <div style={{ fontSize: 12, color: "var(--danger)", marginTop: 4 }}>
                      ⚠️ {difference > 0 ? `Overpaid by ${fx.label} ${fmtMoney(difference)}` : `Underpaid by ${fx.label} ${fmtMoney(Math.abs(difference))}`}
                    </div>
                  )}
                  {isOverAllocated && (
                    <div style={{ fontSize: 12, color: "var(--danger)", fontWeight: 600, marginTop: 4 }}>
                      ⚠️ Allocation is more than the payment by {fx.label} {fmtMoney(overAllocatedBy)}. Cannot save.
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="pay-card desktop-save">
              <button className="pay-btn pay-btn-primary" style={{ justifyContent: "center", padding: 10, width: "100%" }} onClick={handleSubmit} disabled={loading || isOverAllocated}>
                {loading ? "Posting..." : editId ? "💾 Update Payment" : "💾 Save Payment"}
              </button>
            </div>
            <div className="pay-card" style={{ padding: 0, overflow: "hidden" }}>
              <button
                onClick={() => setAttachPanelOpen(!attachPanelOpen)}
                style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, padding: "10px 14px", background: "none", border: "none", cursor: "pointer", textAlign: "left", color: "var(--text)" }}
              >
                <Paperclip size={16} style={{ color: "var(--text-muted)" }} />
                <span style={{ fontSize: 13, flex: 1 }}>Attachments</span>
                {attachments.length > 0 && (
                  <span style={{ fontSize: 11, color: "var(--text-muted)", background: "var(--bg)", borderRadius: 10, padding: "1px 7px" }}>{attachments.length}</span>
                )}
                <ChevronDown size={16} style={{ color: "var(--text-muted)", transform: attachPanelOpen ? "rotate(180deg)" : "none", transition: "transform 0.15s" }} />
              </button>
              {attachPanelOpen && (
                <div style={{ borderTop: "1px solid var(--border)", padding: "12px 14px" }}>
                  {attachments.length > 0 && (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 10 }}>
                      {attachments.map((att: any) => (
                        <div key={att.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: 8, border: "1px solid var(--border)", borderRadius: 6 }}>
                          <FileText size={16} style={{ color: "var(--primary)", flexShrink: 0 }} />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <a href={att.file_url} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12, color: "var(--text)", textDecoration: "none", display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{att.file_name}</a>
                          </div>
                          <button onClick={() => removeAttachment(att)} style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)", flexShrink: 0 }}>
                            <X size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <label style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, border: "1px dashed var(--border)", borderRadius: 6, padding: 10, cursor: "pointer" }}>
                    <Upload size={14} style={{ color: "var(--text-muted)" }} />
                    <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{uploadingAttachment ? "Uploading..." : "Add file"}</span>
                    <input type="file" multiple style={{ display: "none" }} onChange={e => { handleAttachmentFiles(e.target.files); e.target.value = "" }} disabled={uploadingAttachment} />
                  </label>
                </div>
              )}
            </div>
          </div>
        </div>
            {supplierId && !isDonation && (
              <div className="pay-card">
                <h3 style={{ fontSize: 15, fontWeight: 700, color: "var(--text)", margin: "0 0 4px 0" }}>Allocate to Bills & Opening</h3>
                <div className="hint-text" style={{ marginBottom: 10 }}>
                  Tick a bill to auto-fill the net amount that fully settles it, or type a net amount yourself for a partial payment — gross and WHT are calculated automatically.
                </div>
                <div style={{ overflowX: "auto" }}>
                  <table>
                    <thead>
                      <tr>
                        <th style={{ width: 30 }}></th>
                        <th>Bill</th>
                        <th>Gross Due</th>
                        {showWht && <th>WHT Rate</th>}
                        <th style={{ textAlign: "right" }}>Net to Pay</th>
                        <th style={{ textAlign: "right" }}>{showWht ? "Gross / WHT Applied" : "Gross Applied"}</th>
                        <th style={{ textAlign: "right" }}>Balance After</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {supplierOpeningBalance > 0 && (
                        <tr style={{ background: "var(--bg-soft)" }}>
                          <td>
                            <input className="chk-box" type="checkbox"
                              checked={openingNet > 0}
                              onChange={toggleOpeningAllocation}
                            />
                          </td>
                          <td colSpan={showWht ? 3 : 2}>
                            <span style={{ fontWeight: 600 }}>Opening Balance</span>
                            <span style={{ marginLeft: 8, fontSize: 12, color: "var(--text-muted)" }}>
                              {showWht ? "(no WHT applies) - " : ""}Total {fmtMoney(supplierOpeningTotal)} / Paid {fmtMoney(supplierOpeningPaid)} / Due {fmtMoney(supplierOpeningBalance)}
                            </span>
                          </td>
                          <td style={{ textAlign: "right" }}>
                            <NumberInput className="alloc-input" min="0" max={supplierOpeningBalance} value={openingNet} onChange={e => updateOpeningAllocation(parseFloat(e.target.value) || 0)} />
                          </td>
                          <td style={{ textAlign: "right" }} className="derived-cell">—</td>
                          <td style={{ textAlign: "right" }} className="derived-cell">
                            {fmtMoney(round2(supplierOpeningBalance - openingNet))}
                          </td>
                          <td></td>
                        </tr>
                      )}
                      {billRows.map(bill => (
                        <tr key={bill.id}>
                          <td><input className="chk-box" type="checkbox" checked={bill.gross > 0} onChange={() => toggleBill(bill)} /></td>
                          <td>{bill.invoice_no}</td>
                          <td style={{ fontWeight: 600 }}>{fmtMoney(bill.due)}</td>
                          {showWht && <td>
                            {bill.wht_tax_code_id
                              ? <span style={{ whiteSpace: "nowrap" }}><NumberInput step="0.01" min="0" max="100" value={bill.nominalRate} onChange={e => updateRate(bill, parseFloat(e.target.value) || 0)} style={{ width: 62, height: 28, border: "1px solid var(--border)", borderRadius: 4, padding: "2px 6px", textAlign: "right", background: "var(--bg)", color: "var(--text)" }} /> %{bill.wht_base === "net" ? <span style={{ fontSize: 10, color: "var(--text-muted)", marginLeft: 4 }}>on net</span> : null}</span>
                              : "—"}
                          </td>}
                          <td style={{ textAlign: "right" }}>
                            <NumberInput
                              className="alloc-input"
                             
                              min="0"
                              value={bill.net}
                              onChange={e => updateNetAllocation(bill, parseFloat(e.target.value) || 0)}
                            />
                          </td>
                          <td style={{ textAlign: "right" }} className="derived-cell">
                            {fmtMoney(bill.gross)}{showWht ? ` / ${fmtMoney(bill.wht)}` : ""}
                          </td>
                          <td style={{ textAlign: "right" }} className="derived-cell">
                            {fmtMoney(bill.remainingGross)}
                            {bill.rate > 0 ? ` (WHT ${fmtMoney(bill.remainingWht)})` : ""}
                          </td>
                          <td>
                            {bill.gross > 0 && (
                              bill.isFullySettled
                                ? <span className="badge-full">Full</span>
                                : <span className="badge-partial">Partial</span>
                            )}
                          </td>
                        </tr>
                      ))}
                      <tr style={{ borderTop: "2px solid var(--border)", fontWeight: 700 }}>
                        <td colSpan={showWht ? 5 : 4} style={{ textAlign: "right" }}>Allocated (Gross)</td>
                        <td colSpan={3} style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtMoney(totalGrossAllocated)}</td>
                      </tr>
                      {totalWhtDeducted > 0 && (
                        <tr style={{ color: "var(--text-muted)" }}>
                          <td colSpan={showWht ? 5 : 4} style={{ textAlign: "right" }}>WHT → Withholding Tax Payable</td>
                          <td colSpan={3} style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtMoney(totalWhtDeducted)}</td>
                        </tr>
                      )}
                      <tr style={{ fontWeight: 600 }}>
                        <td colSpan={showWht ? 5 : 4} style={{ textAlign: "right" }}>Net Payment from Bank</td>
                        <td colSpan={3} style={{ textAlign: "right", color: "var(--success)", fontVariantNumeric: "tabular-nums" }}>{fx.label} {fmtMoney(totalNetAllocated)}</td>
                      </tr>
                      {totalAmount > 0 && Math.abs(difference) >= 0.01 && (
                        <tr style={{ fontSize: 12, color: "var(--danger)" }}>
                          <td colSpan={showWht ? 5 : 4} style={{ textAlign: "right", paddingTop: 4 }}>
                            ⚠️ Payment amount {difference > 0 ? `exceeds net payable by` : `is short by`} {fx.label} {fmtMoney(Math.abs(difference))}
                          </td>
                          <td colSpan={3} style={{ textAlign: "right", paddingTop: 4, fontWeight: 600 }}>
                            {difference > 0 ? `Overpaid` : `Underpaid`}
                          </td>
                        </tr>
                      )}
                      {isOverAllocated && (
                        <tr style={{ fontSize: 12, color: "var(--danger)", fontWeight: 600 }}>
                          <td colSpan={showWht ? 8 : 7} style={{ textAlign: "right", paddingTop: 4 }}>
                            ⚠️ Allocation exceeds the payment amount by {fx.label} {fmtMoney(overAllocatedBy)}. Reduce the allocation or increase the payment amount.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                {bills.length === 0 && supplierOpeningBalance === 0 && (
                  <div style={{ textAlign: "center", color: "var(--text-muted)" }}>
                    No unpaid purchase bills or opening balance for this supplier. The full amount will be recorded as unallocated.
                  </div>
                )}
              </div>
            )}

        {/* Mobile-only: Save stays reachable at the bottom of the screen while
            scrolling through the form and the allocation table, instead of
            being stranded above them. */}
        <div className="mobile-save-bar">
          <div style={{ width: "100%" }}>
            {isOverAllocated && (
              <div style={{ fontSize: 12, color: "var(--danger)", fontWeight: 600, marginBottom: 6, textAlign: "center" }}>
                ⚠️ Allocation is more than the payment by {fx.label} {fmtMoney(overAllocatedBy)}
              </div>
            )}
            <button className="pay-btn pay-btn-primary" style={{ justifyContent: "center", padding: 10, width: "100%" }} onClick={handleSubmit} disabled={loading || isOverAllocated}>
              {loading ? "Posting..." : editId ? "💾 Update Payment" : "💾 Save Payment"}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
// STAGE-B2
