"use client"

import NumberInput from "@/components/NumberInput"
import DateField from "@/components/DateField"
import { useCompany } from "@/contexts/CompanyContext"
import { useState, useEffect, useRef } from "react"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
import Cur from "@/components/Cur"
import { useCompanyTime } from "@/hooks/useCompanyTime"
import { focusFirstField, isProgrammaticFocus } from "@/lib/saveAndStay"
import AccountPicker from "@/components/AccountPicker"
import BackButton from "@/components/BackButton"
import { useRouter, useSearchParams } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { Search, X, CheckCircle, RefreshCw, Paperclip, ChevronDown, FileText, Upload } from "lucide-react"
import { useTheme } from "@/contexts/ThemeContext"
import { usePlan } from "@/contexts/PlanContext"
import { useDocOfficer } from "@/lib/useDocOfficer"
import SalesOfficerField from "@/components/SalesOfficerField"
import { round2, fmtMoney } from "@/lib/money"
import { normBase, baseFactor, fetchTaxTotals } from "@/lib/wht"
import CurrencyTag from "@/components/CurrencyTag"
import { useFreshList } from "@/hooks/useFreshList"
import { useCashFx } from "@/lib/useCashFx"
import FxCashBox from "@/components/FxCashBox"
import PaymentMethodField, { methodFor } from "@/components/PaymentMethodField"

// ── WHT math helpers (same rule as the Payments screen and the database: tax = gross x rate, 2 decimals) ──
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

export default function NewReceiptPage() {
  const { currency: baseCur } = useBaseCurrency()
  const router = useRouter()
  const { hasFeature } = usePlan()
  const taxEnabled = hasFeature("tax_management")
  const searchParams = useSearchParams()
  const editId = searchParams.get("id")

  const isPkCompany = useCompany().countryCode === "PK"   // Pakistan-only tax items
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const { theme: themeMode } = useTheme()
  const isDark = themeMode === "dark" || themeMode === "oneaccounts"

  const [companyId, setCompanyId] = useState("")
  const officerOn = hasFeature("sales_officers")
  const officer = useDocOfficer(supabase, companyId, officerOn)
  const [customers, setCustomers] = useState<any[]>([])
  const [customerId, setCustomerId] = useState<number | null>(null)
  const [customerSearch, setCustomerSearch] = useState("")
  const [showCustomerList, setShowCustomerList] = useState(false)
  const [selectedCustomer, setSelectedCustomer] = useState<any>(null)
  const selectedCustomerRef = useRef<any>(null)   // always the CURRENT selection (a timer must not use an old one)
  selectedCustomerRef.current = selectedCustomer
  const customerRef = useRef<HTMLDivElement>(null)
  const [refreshingCustomers, setRefreshingCustomers] = useState(false)

  const [banks, setBanks] = useState<any[]>([])
  const [selectedBankId, setSelectedBankId] = useState<number | null>(null)
  const [chosenMethod, setChosenMethod] = useState<string | null>(null)   // null = follow the account

  const [incomeAccounts, setIncomeAccounts] = useState<any[]>([])
  const [selectedIncomeAccountId, setSelectedIncomeAccountId] = useState<number | null>(null)
  const [isDonation, setIsDonation] = useState(false)

  const [invoices, setInvoices] = useState<any[]>([])
  const [allocations, setAllocations] = useState<Record<string, number>>({})

  // Withholding tax the customer deducted. whtInfo = the code/rate expected per invoice (from the invoice estimate or the saved receipt),
  // whtEdits = amounts typed by the user (or loaded from the saved receipt), preWht = rows of the receipt being edited.
  const [whtInfo, setWhtInfo] = useState<Record<string, { codeId: string; code: string; rate: number; accountOk: boolean; base: string }>>({})
  const [whtEdits, setWhtEdits] = useState<Record<string, number>>({})
  const [preWht, setPreWht] = useState<Record<string, { codeId: string; amount: number }>>({})
  const [invTax, setInvTax] = useState<Record<string, number>>({})   // GST per invoice (to find the net total for "net" WHT codes)
  const [rateEdits, setRateEdits] = useState<Record<string, number>>({})   // WHT rate typed by the user for one invoice

  const { today } = useCompanyTime()

  const [receiptDate, setReceiptDate] = useState(today)
  const [receiptAmount, setReceiptAmount] = useState<number | "">("")
  const [notes, setNotes] = useState("")
  const [reference, setReference] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [flash, setFlash] = useState<string | null>(null)

  const [customerOpeningBalance, setCustomerOpeningBalance] = useState(0)
  const [customerOpeningTotal, setCustomerOpeningTotal] = useState(0)
  const [customerOpeningPaid, setCustomerOpeningPaid] = useState(0)
  const [ownOpeningAllocation, setOwnOpeningAllocation] = useState(0)
  const [openingPkrRemaining, setOpeningPkrRemaining] = useState(0)
  // Multi-Currency: the receipt currency is the customer's currency (nothing changes for PKR customers)
  const fx = useCashFx(companyId, isDonation ? null : selectedCustomer, receiptDate, editId, Number(receiptAmount || 0))
  const [attachments, setAttachments] = useState<any[]>([])
  const [attachPanelOpen, setAttachPanelOpen] = useState(false)
  const [uploadingAttachment, setUploadingAttachment] = useState(false)
  const [tempAttachKey, setTempAttachKey] = useState(() => `temp-${Date.now()}-${Math.random().toString(36).slice(2)}`)

  // ── Load company ID and master data ──
  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) setCompanyId(cid)
    })
  }, [])

  // FRESH-LISTS: listOnly reloads the list without touching the chosen customer or anything typed on the form
  const loadCustomers = async (listOnly = false) => {
    if (!companyId) return
    setRefreshingCustomers(true)
    try {
      const { data } = await supabase
        .from("customers")
        .select("id, code, old_customer_id, name, phone, balance, opening_balance, country_code, currency_code, opening_fc, opening_rate, archived_at, default_sales_officer_id")
        .eq("company_id", companyId)
        .is("deleted_at", null)
        .order("name")
      if (data) {
        setCustomers(data)
        if (listOnly) return
        const currentCustomer = selectedCustomerRef.current
        if (currentCustomer) {
          const updated = data.find((c: any) => c.id === currentCustomer.id)
          if (updated) {
            setSelectedCustomer(updated)
            setCustomerOpeningBalance(updated.opening_balance || 0)
          }
        }
      }
    } catch (err) {
      console.error("Refresh failed", err)
    } finally {
      setRefreshingCustomers(false)
    }
  }

  useEffect(() => {
    if (!companyId) return
    supabase.from("bank_accounts").select("id, bank_name, currency_code, accounts(code)")
      .eq("company_id", companyId).order("bank_name")
      .then(r => r.data && setBanks(r.data.map((b: any) => ({ id: b.id, name: b.bank_name, glCode: b.accounts?.code, ccy: b.currency_code || "PKR" }))))
    loadCustomers()
    supabase.from("accounts").select("id, code, name")
      .in("type", ["Revenue","Income"]).eq("company_id", companyId).order("code")
      .then(r => r.data && setIncomeAccounts(r.data))
  }, [companyId])

  useFreshList(showCustomerList, () => loadCustomers(true))

  // ── Load existing receipt data when editing ──
  useEffect(() => {
    if (!editId || !companyId) return
    supabase.from("receipts")
      .select("*, receipt_allocations(invoice_id, amount, amount_fc)")
      .eq("id", editId)
      .eq("company_id", companyId)
      .single()
      .then(({ data }) => {
        if (!data) return
        setReceiptAmount(data.currency_code && data.currency_code !== "PKR" ? data.amount_fc : data.amount)
        fx.loadStored(data)
        setReceiptDate(data.date)
        setReference(data.reference || "")
        setNotes(data.notes || "")
        setSelectedBankId(data.bank_account_id)
        setChosenMethod(data.payment_method || null)
        setSelectedIncomeAccountId(data.income_account_id)
        setIsDonation(!!data.income_account_id)

        if (data.party_id) {
          setCustomerId(data.party_id)
          supabase.from("customers")
            .select("id,code,old_customer_id,name,phone,balance,opening_balance,country_code,currency_code,opening_fc,opening_rate,default_sales_officer_id")
            .eq("id", data.party_id)
            .single()
            .then(({ data: cust }) => {
              if (cust) {
                setSelectedCustomer(cust)
                setCustomerSearch(cust.name)
                setCustomerOpeningBalance(cust.opening_balance || 0)
              }
            })
        }

        const allocs: Record<string, number> = {}
        data.receipt_allocations?.forEach((a: any) => {
          allocs[String(a.invoice_id)] = (data.currency_code && data.currency_code !== "PKR") ? a.amount_fc : a.amount
        })
        setAllocations(allocs)

        supabase.from("receipt_withholding")
          .select("invoice_id, wht_tax_code_id, amount")
          .eq("receipt_id", editId)
          .eq("company_id", companyId)
          .then(({ data: whtRows }) => {
            const pre: Record<string, { codeId: string; amount: number }> = {}
            // an existing receipt keeps exactly the tax it had (0 when none), so editing never adds WHT by surprise
            const edits: Record<string, number> = {}
            Object.keys(allocs).forEach(k => { edits[k] = 0 })
            ;(whtRows || []).forEach((r: any) => {
              const k = String(r.invoice_id)
              pre[k] = { codeId: String(r.wht_tax_code_id), amount: round2((pre[k]?.amount || 0) + Number(r.amount || 0)) }
              edits[k] = pre[k].amount
            })
            setPreWht(pre)
            setWhtEdits(edits)
          })

        supabase.from("customer_opening_allocations")
          .select("amount, amount_fc")
          .eq("receipt_id", editId)
          .eq("company_id", companyId)
          .then(({ data: openingAllocs }) => {
            const amt = (openingAllocs || []).reduce((s: number, r: any) => s + ((data.currency_code && data.currency_code !== "PKR") ? (r.amount_fc || 0) : (r.amount || 0)), 0)
            if (amt > 0) {
              setOwnOpeningAllocation(amt)
              setAllocations(prev => ({ ...prev, opening: amt }))
            }
          })
      })
  }, [editId, companyId])

  // ── Fetch invoices when customer is selected ──
  useEffect(() => {
    if (!companyId || !customerId || isDonation) {
      setInvoices([])
      setAllocations(prev => {
        const copy = { ...prev }
        delete copy["opening"]
        return copy
      })
      return
    }

    const fetchInvoicesWithPaid = async () => {
      // RECEIPT-EDIT-PAID-FIX: when editing, keep the invoices this receipt already paid visible
      let ownIds: number[] = []
      const ownPaid: Record<number, number> = {} // OFFSET-PAID: what this receipt itself settled
      if (editId) {
        const { data: own } = await supabase
          .from("receipt_allocations")
          .select("invoice_id, amount")
          .eq("receipt_id", parseInt(editId))
        ownIds = (own || []).map((a: any) => a.invoice_id).filter(Boolean)
        ;(own || []).forEach((a: any) => { ownPaid[a.invoice_id] = (ownPaid[a.invoice_id] || 0) + Number(a.amount || 0) })
      }

      const { data: invs } = await supabase
        .from("invoices")
        .select("id, invoice_no, date, due_date, total, paid, status, currency_code, total_fc, paid_fc, exchange_rate")
        .eq("company_id", companyId)
        .eq("party_id", customerId)
        .eq("type", "sale")
        .or(ownIds.length > 0 ? `status.in.(Unpaid,Partial),id.in.(${ownIds.join(",")})` : "status.in.(Unpaid,Partial)")
        .neq("status", "Returned")
        .order("date")

      if (!invs || invs.length === 0) {
        setInvoices([])
        setAllocations(prev => {
          const copy = { ...prev }
          delete copy["opening"]
          return copy
        })
        return
      }

      const invoiceIds = invs.map(inv => inv.id)
      let allocQuery = supabase
        .from("receipt_allocations")
        .select("invoice_id, amount, amount_fc, receipt_id")
        .in("invoice_id", invoiceIds)
      if (editId) {
        allocQuery = allocQuery.neq("receipt_id", parseInt(editId))
      }
      const { data: allocationsData } = await allocQuery
      const paidMap: Record<number, number> = {}
      const paidMapFc: Record<number, number> = {}
      if (allocationsData) {
        allocationsData.forEach((a: any) => {
          paidMap[a.invoice_id] = (paidMap[a.invoice_id] || 0) + (a.amount || 0)
          paidMapFc[a.invoice_id] = (paidMapFc[a.invoice_id] || 0) + (a.amount_fc || 0)
        })
      }
      const enriched = invs.map((inv: any) => {
        if (inv.currency_code && inv.currency_code !== "PKR") {
          // foreign-currency invoice: shown and allocated in its own currency (PKR value kept for the gain/loss preview)
          return {
            ...inv,
            total: Number(inv.total_fc || 0),
            paid: editId ? (paidMapFc[inv.id] || 0) : Math.max(Number(inv.paid_fc || 0), paidMapFc[inv.id] || 0),
            pkr_total: inv.total,
            pkr_paid: editId ? (paidMap[inv.id] || 0) : Math.max(inv.paid || 0, paidMap[inv.id] || 0),
          }
        }
        return { ...inv, paid: editId ? Math.max(0, Number(inv.paid || 0) - (ownPaid[inv.id] || 0)) : Math.max(inv.paid || 0, paidMap[inv.id] || 0) }
      })
      const stillDue = enriched.filter(inv => inv.total - inv.paid > 0.001)

      if (!editId) {
        const initAlloc: Record<string, number> = { opening: 0 }
        stillDue.forEach(inv => { initAlloc[String(inv.id)] = 0 })
        setAllocations(prev => ({ ...initAlloc, ...prev }))
      }

      setInvoices(stillDue)
    }

    fetchInvoicesWithPaid()
  }, [companyId, customerId, isDonation, editId])

  useEffect(() => {
    if (!companyId || !customerId || isDonation) {
      setCustomerOpeningTotal(0)
      setCustomerOpeningPaid(0)
      setCustomerOpeningBalance(0)
      return
    }
    if (fx.isForeign) {
      // foreign-currency opening balance: shown in its own currency; the PKR still carried is kept for the gain/loss preview
      Promise.all([
        supabase.rpc("get_customer_opening_total", { p_company_id: companyId, p_customer_id: customerId }),
        supabase.from("customer_opening_allocations").select("amount, amount_fc, receipt_id").eq("customer_id", customerId).eq("company_id", companyId),
      ]).then(([totalRes, allocRes]) => {
        const rows: any[] = allocRes.data || []
        const others = rows.filter((r: any) => !(editId && String(r.receipt_id) === String(editId)))
        const paidFc = others.reduce((s: number, r: any) => s + (r.amount_fc || 0), 0)
        const paidPkr = others.reduce((s: number, r: any) => s + (r.amount || 0), 0)
        const totalFc = Number(selectedCustomer?.opening_fc || 0)
        setCustomerOpeningTotal(totalFc)
        setCustomerOpeningPaid(round2(paidFc))
        setCustomerOpeningBalance(Math.max(0, round2(totalFc - paidFc)))
        setOpeningPkrRemaining(Math.max(0, round2(Number(totalRes.data || 0) - paidPkr)))
      })
      return
    }
    Promise.all([
      supabase.rpc("get_customer_opening_total", { p_company_id: companyId, p_customer_id: customerId }),
      supabase.rpc("get_customer_opening_paid", { p_company_id: companyId, p_customer_id: customerId }),
    ]).then(([totalRes, paidRes]) => {
      const total = totalRes.data || 0
      const rawPaid = paidRes.data || 0
      const paid = editId ? Math.max(0, rawPaid - ownOpeningAllocation) : rawPaid
      setCustomerOpeningTotal(total)
      setCustomerOpeningPaid(paid)
      setCustomerOpeningBalance(Math.max(0, total - paid))
    })
  }, [companyId, customerId, isDonation, editId, ownOpeningAllocation, fx.isForeign, selectedCustomer])

  // Which invoices carry a withholding tax code (invoice estimate, or the saved receipt when editing)
  useEffect(() => {
    if (!companyId) return
    const ids = invoices.map((i: any) => i.id)
    const preKeys = Object.keys(preWht)
    if (!taxEnabled && preKeys.length === 0) { setWhtInfo({}); return }
    if (ids.length === 0 && preKeys.length === 0) { setWhtInfo({}); return }
    let cancelled = false
    const run = async () => {
      let est: any[] = []
      if (taxEnabled && ids.length > 0) {
        const { data } = await supabase.from("invoice_withholding")
          .select("invoice_id, wht_tax_code_id, wht_rate")
          .eq("company_id", companyId)
          .in("invoice_id", ids)
        est = data || []
      }
      const codeIds = Array.from(new Set<string>([
        ...est.map((e: any) => String(e.wht_tax_code_id)),
        ...preKeys.map(k => preWht[k].codeId),
      ]))
      if (codeIds.length === 0) { if (!cancelled) setWhtInfo({}); return }
      const { data: codes } = await supabase.from("tax_codes")
        .select("id, code, rate, sales_wht_account_id, wht_base")
        .eq("company_id", companyId)
        .in("id", codeIds)
      const byId: Record<string, any> = {}
      ;(codes || []).forEach((c: any) => { byId[String(c.id)] = c })
      const info: Record<string, { codeId: string; code: string; rate: number; accountOk: boolean; base: string }> = {}
      preKeys.forEach(k => {
        const c = byId[preWht[k].codeId]
        if (c) info[k] = { codeId: String(c.id), code: c.code, rate: Number(c.rate || 0), accountOk: !!c.sales_wht_account_id, base: normBase(c.wht_base) }
      })
      est.forEach((e: any) => {
        const c = byId[String(e.wht_tax_code_id)]
        if (c) info[String(e.invoice_id)] = { codeId: String(c.id), code: c.code, rate: Number(e.wht_rate || c.rate || 0), accountOk: !!c.sales_wht_account_id, base: normBase(c.wht_base) }
      })
      if (!cancelled) setWhtInfo(info)
    }
    run()
    return () => { cancelled = true }
  }, [companyId, invoices, taxEnabled, preWht])

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (customerRef.current && !customerRef.current.contains(e.target as Node)) {
        setShowCustomerList(false)
      }
    }
    document.addEventListener("mousedown", handler)
    return () => document.removeEventListener("mousedown", handler)
  }, [])

  // ── Customer selection ──
  const filteredCustomers = customers.filter(c => !c.archived_at || Math.abs(Number(c.balance) || 0) > 0.005).filter(c =>
    c.name.toLowerCase().includes(customerSearch.toLowerCase()) ||
    c.code.toLowerCase().includes(customerSearch.toLowerCase()) ||
    (c.old_customer_id || "").toLowerCase().includes(customerSearch.toLowerCase()) ||
    (c.phone || "").includes(customerSearch)
  )

  const selectCustomer = (c: any) => {
    setCustomerId(c.id)
    setSelectedCustomer(c)
    officer.fromCustomer(c)
    setCustomerSearch(c.name)
    setShowCustomerList(false)
    setCustomerOpeningBalance(c.opening_balance || 0)
  }

  const clearCustomer = () => {
    setCustomerId(null)
    setSelectedCustomer(null)
    officer.fromCustomer(null)
    setCustomerSearch("")
    setShowCustomerList(true)
    setInvoices([])
    setAllocations({})
    setCustomerOpeningBalance(0)
  }

  // GST per invoice, needed when a WHT code is calculated on the net amount
  useEffect(() => {
    const ids = invoices.map((i: any) => i.id)
    if (ids.length === 0) { setInvTax({}); return }
    let cancelled = false
    fetchTaxTotals(supabase, ids).then(t => { if (!cancelled) setInvTax(t) })
    return () => { cancelled = true }
  }, [invoices])

  // ── Allocation helpers ──
  // Each invoice row works like the Payments screen: you work in NET cash received; gross (amount settled on the invoice)
  // and the tax withheld are calculated from it. allocations[key] always holds the GROSS amount settled.
  const rateFor = (key: string): number => {
    if (rateEdits[key] !== undefined) return rateEdits[key]
    return whtInfo[key]?.rate || 0
  }
  // share of the invoice total the rate applies to (1 = gross; less than 1 when the code is calculated on net)
  const factorFor = (key: string): number => {
    const inv = invoices.find((i: any) => String(i.id) === key)
    return baseFactor(whtInfo[key]?.base, inv?.total, invTax[key])
  }
  const effRateFor = (key: string): number => rateFor(key) * factorFor(key)
  const clearWhtEdit = (key: string) => setWhtEdits(prev => { const c = { ...prev }; delete c[key]; return c })

  const toggleInvoice = (invId: number, due: number) => {
    const key = String(invId)
    setAllocations(prev => {
      const current = prev[key] || 0
      const newVal = current > 0 ? 0 : round2(due)
      return { ...prev, [key]: newVal }
    })
    clearWhtEdit(key)
  }

  // user typed the NET cash received for this invoice -> work out the gross settled (never more than due)
  const updateNetAllocation = (invId: number, typedNet: number, due: number) => {
    const key = String(invId)
    const gross = Math.min(grossFromNet(Math.max(typedNet, 0), effRateFor(key)), due)
    setAllocations(prev => ({ ...prev, [key]: round2(gross) }))
    clearWhtEdit(key)
  }

  // user changed the tax rate actually withheld: keep the net cash, recalculate gross and tax
  const updateRate = (invId: number, typedRate: number, due: number) => {
    const key = String(invId)
    const newRate = Math.min(Math.max(typedRate, 0), 100)
    const curNet = round2((allocations[key] || 0) - whtFor(key))
    setRateEdits(prev => ({ ...prev, [key]: newRate }))
    if (curNet > 0) {
      const gross = Math.min(grossFromNet(curNet, newRate * factorFor(key)), due)
      setAllocations(prev => ({ ...prev, [key]: round2(gross) }))
    }
    clearWhtEdit(key)
  }

  // Tax withheld for one invoice: a saved/typed amount if there is one, otherwise gross x rate (never more than the gross)
  const whtFor = (key: string): number => {
    const alloc = allocations[key] || 0
    if (alloc <= 0) return 0
    const typed = whtEdits[key]
    if (typed !== undefined) return round2(Math.min(Math.max(typed, 0), alloc))
    const rate = rateFor(key)
    if (rate <= 0) return 0
    return round2(Math.min(whtFromGross(alloc, rate * factorFor(key)), alloc))
  }
  const whtCodeFor = (key: string): string | null => whtInfo[key]?.codeId || preWht[key]?.codeId || null

  const toggleOpeningAllocation = () => {
    setAllocations(prev => {
      const current = prev["opening"] || 0
      const newVal = current > 0 ? 0 : round2(customerOpeningBalance)
      return { ...prev, opening: newVal }
    })
  }
  const updateOpeningAllocation = (value: number) => {
    const clamped = round2(Math.min(Math.max(value, 0), customerOpeningBalance))
    setAllocations(prev => ({ ...prev, opening: clamped }))
  }

  const totalAllocatedToInvoices = Object.entries(allocations)
    .filter(([key]) => key !== "opening")
    .reduce((s, [_, v]) => s + v, 0)

  const openingAllocation = allocations["opening"] || 0
  const totalAllocated = round2(totalAllocatedToInvoices + openingAllocation)
  const totalAmount = round2(Number(receiptAmount || 0))
  const totalWht = isDonation ? 0 : round2(Object.keys(allocations).filter(k => k !== "opening").reduce((s, k) => s + whtFor(k), 0))
  // cash that the allocations actually need from the bank = amount settled minus tax withheld by the customer
  const cashAllocated = round2(totalAllocated - totalWht)
  const unallocated = round2(totalAmount - cashAllocated)
  // Allocation can never exceed the amount received in the bank (blocked, never treated as advance)
  const overAllocatedBy = isDonation ? 0 : round2(cashAllocated - totalAmount)
  const isOverAllocated = overAllocatedBy > 0.005
  // Multi-Currency: what each allocation settles, for the exchange gain / loss preview
  const fxLines = fx.isForeign ? [
    ...invoices.map((inv: any) => ({ fc: allocations[String(inv.id)] || 0, due: round2(inv.total - (inv.paid || 0)), rate: Number(inv.exchange_rate || 1), pkrRemaining: round2((inv.pkr_total || 0) - (inv.pkr_paid || 0)) })),
    { fc: allocations["opening"] || 0, due: customerOpeningBalance, rate: Number(selectedCustomer?.opening_rate || 1), pkrRemaining: openingPkrRemaining },
  ] : []

  // ── Save / Update ──
  const uploadAttachment = async (file: File) => {
    if (!companyId) return
    setUploadingAttachment(true)
    try {
      const path = `${companyId}/receipts/${Date.now()}-${file.name}`
      const { error: uploadErr } = await supabase.storage.from('attachments').upload(path, file)
      if (uploadErr) { setError(uploadErr.message); setUploadingAttachment(false); return }
      const { data: publicData } = supabase.storage.from('attachments').getPublicUrl(path)
      const { data: inserted, error: insertErr } = await supabase.rpc('insert_receipt_attachment', {
        p_company_id: companyId,
        p_receipt_id: editId ? Number(editId) : null,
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
    await supabase.rpc('delete_receipt_attachment', { p_company_id: companyId, p_attachment_id: att.id })
    setAttachments(prev => prev.filter(a => a.id !== att.id))
  }

  useEffect(() => {
    if (!editId || !companyId) return
    supabase.rpc('get_receipt_attachments', { p_company_id: companyId, p_receipt_id: Number(editId) }).then(({ data }) => { if (data) setAttachments(data) })
  }, [editId, companyId])

  useEffect(() => {
    if (editId) return
    setAttachments([])
    setTempAttachKey(`temp-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  }, [editId])

  const handleSubmit = async () => {
    if (!companyId) { setError("Company not loaded"); return }
    if (!selectedBankId) { setError("Please select the account the money was received into"); return }
    if (totalAmount <= 0) { setError("Enter a valid receipt amount"); return }
    const fxError = fx.validate()
    if (fxError) { setError(fxError); return }
    if (!isDonation && round2(cashAllocated - totalAmount) > 0.005) {
      setError(`Allocated amount (${baseCur} ${fmtMoney(cashAllocated)}${totalWht > 0 ? " after tax withheld" : ""}) is more than the receipt amount (${fx.label} ${fmtMoney(totalAmount)}). Reduce the allocation or increase the amount.`)
      return
    }
    if (!isDonation) {
      const noAcct = Object.keys(allocations).filter(k => k !== "opening" && whtFor(k) > 0 && whtInfo[k] && !whtInfo[k].accountOk)
      if (noAcct.length > 0) {
        setError(`Set the "WHT Receivable Account" for tax code ${whtInfo[noAcct[0]].code} in Settings → Tax first, then record this receipt.`)
        return
      }
    }
    if (!customerId && !isDonation) {
      setError("Please select a customer. To record a donation, enable the Donation / Other Income checkbox.")
      return
    }
    if (isDonation && !selectedIncomeAccountId) {
      setError("Please select an income account for the donation.")
      return
    }

    setLoading(true); setError("")

    const allocationsArray = Object.entries(allocations)
      .filter(([key, amount]) => key !== "opening" && amount > 0)
      .map(([invId, amount]) => {
        const w = isDonation ? 0 : whtFor(invId)
        const code = w > 0 ? whtCodeFor(invId) : null
        return w > 0 && code
          ? { invoice_id: parseInt(invId), amount: round2(amount), wht: w, wht_tax_code_id: code, wht_rate: rateFor(invId) }
          : { invoice_id: parseInt(invId), amount: round2(amount) }
      })

    const openingAllocAmount = round2(allocations["opening"] || 0)

    try {
      if (editId) {
        // Edit: call update RPC
        const { data, error: rpcError } = await supabase.rpc('update_receipt_transaction', {
          p_receipt_id: parseInt(editId),
          p_company_id: companyId,
          p_party_id: customerId,
          p_receipt_date: receiptDate,
          p_amount: fx.isForeign ? fx.cashEstimate : totalAmount,
          p_bank_account_id: selectedBankId,
          p_income_account_id: isDonation ? selectedIncomeAccountId : null,
          p_reference: reference || null,
          p_notes: notes || null,
          p_allocations: allocationsArray,
          p_user_email: 'system',
          p_is_donation: isDonation,
          p_opening_allocation: openingAllocAmount,
        ...fx.payload(totalAmount),
        })
        if (rpcError || !data?.success) {
          setError(rpcError?.message || data?.error || "Update failed")
          setLoading(false)
          return
        }
        const { error: mErr } = await supabase.rpc('set_receipt_method', { p_receipt_id: parseInt(editId), p_method: method })
        if (mErr) { setError("Receipt updated, but the method was not saved: " + mErr.message); setLoading(false); return }
        setFlash("✅ Receipt updated successfully!")
        setTimeout(() => router.push("/dashboard/receipts"), 1500)
      } else {
        // Create: call create RPC (existing)
        const { data, error: rpcError } = await supabase.rpc('create_receipt_transaction', {
          p_company_id: companyId,
          p_party_id: customerId,
          p_receipt_date: receiptDate,
          p_amount: fx.isForeign ? fx.cashEstimate : totalAmount,
          p_bank_account_id: selectedBankId,
          p_income_account_id: isDonation ? selectedIncomeAccountId : null,
          p_reference: reference || null,
          p_notes: notes || null,
          p_allocations: allocationsArray,
          p_user_email: 'system',
          p_is_donation: isDonation,
          p_opening_allocation: openingAllocAmount,
        ...fx.payload(totalAmount),
        })
        if (rpcError || !data?.success) {
          setError(rpcError?.message || data?.error || "Failed to save")
          setLoading(false)
          return
        }
        setFlash("✅ Receipt saved successfully!")
        const { error: mErr } = await supabase.rpc('set_receipt_method', { p_receipt_id: data.receipt_id, p_method: method })
        if (mErr) setError("Receipt saved, but the method was not saved: " + mErr.message)
        {
          const offErr = await officer.save("receipt", data?.receipt_id)
          if (offErr) setFlash("Receipt saved. BUT the sales officer could not be set (" + offErr + "). An admin can change it from the receipt.")
          officer.reset()
        }
        if (data?.receipt_id) {
          try {
            await supabase.rpc('link_receipt_attachments', { p_company_id: companyId, p_temp_key: tempAttachKey, p_receipt_id: data.receipt_id })
          } catch (linkErr) {
            console.error('Attachment linking failed (receipt already saved successfully):', linkErr)
          }
        }
        setAttachments([])
        setTempAttachKey(`temp-${Date.now()}-${Math.random().toString(36).slice(2)}`)
        // Reset form
        setCustomerId(null); setSelectedCustomer(null); setCustomerSearch(""); setShowCustomerList(false)
        setInvoices([]); setAllocations({}); setReceiptAmount(""); setNotes(""); setReference(""); setChosenMethod(null)
        setCustomerOpeningBalance(0)
        setLoading(false)
        setTimeout(() => loadCustomers(), 500)
        focusFirstField()
      }
      setTimeout(() => setFlash(null), 4000)
    } catch (err: any) {
      setError(err.message || "Network error")
      setLoading(false)
    }
  }

  const method = methodFor(chosenMethod, banks.find((b: any) => b.id === selectedBankId)?.name)

  if (!companyId) return <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading company data…</div>

  const showWht = isPkCompany || Object.keys(whtInfo).length > 0

  return (
    <div className="page-wrap" style={{ padding: "16px", background: "var(--bg)", minHeight: "100%", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .inv-shell { width: 100%; margin: 0; }
        .inv-title { font-size: 18px; font-weight: 700; color: var(--text); }
        .inv-card {
          background: var(--card); border-radius: 12px; border: 1px solid var(--border);
          padding: 16px 20px; box-shadow: var(--shadow-sm); margin-bottom: 12px;
        }
        .inv-label { font-size: 10px; font-weight: 600; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 4px; display: block; }
        .inv-input, .inv-select {
          width: 100%; height: 38px; border: 1.5px solid var(--border); border-radius: 8px;
          padding: 0 12px; font-size: 13px; font-family: inherit;
          background: var(--bg); color: var(--text); outline: none; box-sizing: border-box;
        }
        .inv-input:focus, .inv-select:focus { border-color: var(--primary); box-shadow: 0 0 0 3px rgba(37,99,235,0.1); }
        .inv-row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
        .inv-btn {
          display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 8px;
          font-size: 13px; font-weight: 600; cursor: pointer; border: 1.5px solid var(--border);
          background: transparent; color: var(--text-muted); font-family: inherit;
          transition: all 0.15s; white-space: nowrap; text-decoration: none;
        }
        .inv-btn:hover { background: var(--card-hover); }
        .inv-btn:disabled { opacity: 0.5; cursor: not-allowed; }
        .cust-wrap { position: relative; }
        .cust-input-row { position: relative; display: flex; align-items: center; }
        .cust-dropdown {
          position: absolute; top: calc(100% + 4px); left: 0; right: 0;
          background: var(--card); border: 1.5px solid var(--border); border-radius: 10px;
          max-height: 220px; overflow-y: auto; z-index: 100;
          box-shadow: 0 8px 24px rgba(0,0,0,0.15);
        }
        .cust-option {
          padding: 8px 12px; cursor: pointer; border-bottom: 1px solid var(--border);
          display: flex; justify-content: space-between; align-items: center;
        }
        .cust-option:last-child { border-bottom: none; }
        .cust-option:hover { background: var(--card-hover); }
        .cust-option-name { font-size: 13px; font-weight: 600; color: var(--text); }
        .cust-option-meta { font-size: 11px; color: var(--text-muted); }
        .cust-option-bal { font-size: 12px; font-weight: 600; color: var(--primary); white-space: nowrap; }
        .cust-selected-badge {
          display: inline-flex; align-items: center; gap: 6px;
          background: var(--card); border: 1.5px solid var(--border);
          border-radius: 8px; padding: 6px 12px; font-size: 13px;
          font-weight: 600; color: var(--text); width: 100%; cursor: pointer;
        }
        .header-grid { display: grid; grid-template-columns: 1fr 280px; gap: 16px; align-items: start; }
        @media (max-width: 900px) { .header-grid { grid-template-columns: 1fr; } }
        .chk-box { width: 18px; height: 18px; cursor: pointer; accent-color: var(--primary); }
        .wht-line { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 6px 10px; font-size: 12px; color: var(--text-muted); }
        .wht-line .wht-net { font-weight: 600; color: var(--text); font-variant-numeric: tabular-nums; }
        .hint-text { font-size: 11px; color: var(--text-muted); margin-top: 2px; }
        .derived-cell { font-size: 11px; color: var(--text-muted); }
        .badge-full { font-size: 10px; font-weight: 700; color: var(--success); background: var(--success-bg); padding: 2px 6px; border-radius: 4px; }
        .badge-partial { font-size: 10px; font-weight: 700; color: var(--warning); background: var(--warning-bg); padding: 2px 6px; border-radius: 4px; }
        .rate-input { width: 62px; height: 28px; border: 1px solid var(--border); border-radius: 4px; padding: 2px 6px; text-align: right; background: var(--bg); color: var(--text); }
        .alloc-input { width: 90px; height: 28px; border: 1px solid var(--border); border-radius: 4px; padding: 2px 6px; text-align: right; background: var(--bg); color: var(--text); }
        table { width: 100%; border-collapse: collapse; font-size: 13px; }
        th { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted); text-align: left; padding: 8px 6px; border-bottom: 1px solid var(--border); }
        td { padding: 8px 6px; border-bottom: 1px solid var(--border); vertical-align: middle; }
        input[type="date"].inv-input { color-scheme: ${isDark ? 'dark' : 'light'}; }

        /* Mobile save bar: hidden on desktop, shown + sticky to bottom on mobile */
        .mobile-save-bar { display: none; }

        @media (max-width: 640px) {
          .page-wrap { padding: 12px !important; }
          .inv-input, .inv-select, .alloc-input, .rate-input { font-size: 16px; }
          .desktop-save { display: none; }
          .alloc-scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; }
          .alloc-scroll table { min-width: 680px; }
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

      <div className="inv-shell oa-doc">
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
          <BackButton fallbackHref="/dashboard/receipts" className="inv-btn" />
          <div style={{ flex: 1 }}>
            <div className="inv-title">{editId ? "✏️ Edit Receipt" : "📥 New Receipt"}</div>
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 1 }}>
              {editId ? "Modify receipt details and allocations" : "Record customer payment or donation"}
            </div>
          </div>
        </div>

        {error && <div className="oa-alert oa-alert-error">{error}</div>}
        {flash && <div className="oa-alert oa-alert-success"><CheckCircle size={16} /> {flash}</div>}

        <div className="header-grid">
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="inv-card">
              <div style={{ marginBottom: 14, display: "flex", alignItems: "center", gap: 8 }}>
                <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, cursor: "pointer", color: "var(--text)" }}>
                  <input type="checkbox" checked={isDonation} onChange={e => { setIsDonation(e.target.checked); clearCustomer(); }} />
                  Donation / Other Income
                </label>
              </div>

              {!isDonation ? (
                <>
                  <label className="inv-label">Customer <span style={{ color: "var(--danger)" }}>*</span></label>
                  <div className="cust-wrap" ref={customerRef}>
                    {selectedCustomer ? (
                      <div className="cust-selected-badge" onClick={clearCustomer}>
                        <span>👤</span><span style={{ flex: 1 }}>{selectedCustomer.code} — {selectedCustomer.name}{selectedCustomer.old_customer_id ? ` (Old ID: ${selectedCustomer.old_customer_id})` : ""}</span>
                        <span style={{ fontSize: 11, color: "var(--text-muted)" }}>Bal: <Cur /> {fmtMoney((customers.find((c: any) => c.id === selectedCustomer.id) || selectedCustomer).balance || 0)}</span>
                        <button style={{ marginLeft: 4, background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer" }} onClick={(e) => { e.stopPropagation(); clearCustomer(); }}><X size={14} /></button>
                        <button
                          style={{ marginLeft: 2, background: "none", border: "none", color: "var(--primary)", cursor: "pointer", opacity: refreshingCustomers ? 0.5 : 1 }}
                          onClick={(e) => { e.stopPropagation(); loadCustomers(); }}
                          disabled={refreshingCustomers}
                          title="Refresh customer list"
                        >
                          <RefreshCw size={13} style={{ animation: refreshingCustomers ? 'spin 1s linear infinite' : 'none' }} />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="cust-input-row">
                          <Search size={14} style={{ position: "absolute", left: 10, color: "var(--text-muted)" }} />
                          <input data-first-field className="inv-input" style={{ paddingLeft: 32, paddingRight: 32 }} placeholder="Search by name, code, old ID or phone..." value={customerSearch}
                            onChange={e => { setCustomerSearch(e.target.value); setShowCustomerList(true) }}
                            onFocus={() => { if (!isProgrammaticFocus()) setShowCustomerList(true) }} autoComplete="off"
                          />
                          {customerSearch && <button onClick={() => setCustomerSearch("")} style={{ background: "none", border: "none", color: "var(--text-muted)", cursor: "pointer" }}><X size={13} /></button>}
                        </div>
                        {showCustomerList && (
                          <div className="cust-dropdown">
                            {filteredCustomers.length === 0 ? (
                              <div style={{ padding: "10px 14px", color: "var(--text-muted)", fontSize: 13 }}>No customers found</div>
                            ) : (
                              filteredCustomers.map(c => (
                                <div key={c.id} className="cust-option" onMouseDown={() => selectCustomer(c)}>
                                  <div><div className="cust-option-name">{c.name}</div><div className="cust-option-meta">{c.code}{c.old_customer_id ? ` · Old ID: ${c.old_customer_id}` : ""}{c.phone ? ` · ${c.phone}` : ""}</div></div>
                                  <div className="cust-option-bal">{fmtMoney(c.balance || 0)}</div>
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
                  <label className="inv-label">Income Account <span style={{ color: "var(--danger)" }}>*</span></label>
                  <AccountPicker className="inv-select" accounts={incomeAccounts} value={selectedIncomeAccountId ?? ""} onChange={v => setSelectedIncomeAccountId(v ? Number(v) : null)} placeholder="— Select Income Account —" />
                </div>
              )}

              <div style={{ marginTop: 10 }}>
                <label className="inv-label">Received Into <span style={{ color: "var(--danger)" }}>*</span></label>
                <select className="inv-select" value={selectedBankId ?? ""} onChange={e => { setSelectedBankId(e.target.value ? Number(e.target.value) : null); setChosenMethod(null) }}>
                  <option value="">— Select Account —</option>
                  {banks.filter((b: any) => b.ccy === "PKR" || (fx.isForeign && b.ccy === fx.code)).map((b: any) => <option key={b.id} value={b.id}>{b.name}{b.ccy !== "PKR" ? ` [${b.ccy}]` : ""}{b.glCode ? ` (${b.glCode})` : ""}</option>)}
                </select>
              </div>

              <PaymentMethodField value={method} onChange={setChosenMethod} />

              <div className="inv-row" style={{ marginTop: 10 }}>
                <div>
                  <label className="inv-label">Amount{fx.isForeign ? ` (${fx.label})` : ""} <span style={{ color: "var(--danger)" }}>*</span></label>
                  <NumberInput className="inv-input" min="0" step={fx.isForeign ? "0.01" : "100"} value={receiptAmount} onChange={e => setReceiptAmount(e.target.value ? Number(e.target.value) : "")} placeholder="0" />
                </div>
                <div>
                  <label className="inv-label">Date</label>
                  <DateField className="inv-input" value={receiptDate} onChange={e => setReceiptDate(e.target.value)} />
                </div>
              </div>
              <FxCashBox fx={fx} kind="receipt" amount={totalAmount} lines={fxLines} rowClass="inv-row" labelClass="inv-label" inputClass="inv-input" />
              {officerOn && !editId && !isDonation && (
                <div className="inv-row" style={{ marginTop: 10 }}>
                  <SalesOfficerField officers={officer.officers} value={officer.officerId} onChange={officer.choose} labelClass="inv-label" inputClass="inv-input" />
                </div>
              )}
              <div className="inv-row" style={{ marginTop: 10 }}>
                <div>
                  <label className="inv-label">Reference</label>
                  <input className="inv-input" value={reference} onChange={e => setReference(e.target.value)} placeholder="Optional" />
                </div>
                <div>
                  <label className="inv-label">Notes</label>
                  <input className="inv-input" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Optional" />
                </div>
              </div>
            </div>

          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="inv-card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", margin: "0 0 10px" }}><h3 style={{ fontSize: 15, fontWeight: 700, color: "var(--text)", margin: 0 }}>Summary</h3><span style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)", letterSpacing: 0.4 }}>{fx.label}</span></div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, fontWeight: 600 }}>
                <span>Amount</span><span style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(totalAmount)}</span>
              </div>
              {!isDonation && (
                <>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginTop: 4 }}>
                    <span>Allocated (Gross)</span><span style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(totalAllocated)}</span>
                  </div>
                  {totalWht > 0 && (
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginTop: 4, color: "var(--text-muted)" }}>
                      <span>Tax withheld</span><span style={{ fontVariantNumeric: "tabular-nums" }}>- {fmtMoney(totalWht)}</span>
                    </div>
                  )}
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: unallocated > 0 ? "var(--danger)" : "var(--text-muted)" }}>
                    <span>Advance</span><span style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(Math.max(unallocated, 0))}</span>
                  </div>
                  {isOverAllocated && (
                    <div style={{ fontSize: 12, color: "var(--danger)", fontWeight: 600, marginTop: 4 }}>
                      ⚠️ Allocated is more than the amount by {fx.label} {fmtMoney(overAllocatedBy)}. Cannot save.
                    </div>
                  )}
                </>
              )}
            </div>
            <div className="inv-card desktop-save">
              <button className="inv-btn" style={{ justifyContent: "center", padding: 10, width: "100%" }} onClick={handleSubmit} disabled={loading || isOverAllocated}>
                {loading ? "Posting..." : editId ? "💾 Update Receipt" : "💾 Save Receipt"}
              </button>
            </div>
            <div className="inv-card" style={{ padding: 0, overflow: "hidden" }}>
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
            {customerId && !isDonation && (
              <div className="inv-card">
                <h3 style={{ fontSize: 15, fontWeight: 700, color: "var(--text)", margin: "0 0 12px 0" }}>Allocate to Invoices & Opening</h3>
                <div className="hint-text" style={{ marginBottom: 10 }}>
                  Tick an invoice to auto-fill the net cash that fully settles it, or type the net cash you received for it. The invoice amount settled (gross) and the tax withheld by the customer are calculated automatically.
                </div>
                <div className="alloc-scroll">
                <table>
                  <thead>
                    <tr>
                      <th style={{ width: 30 }}></th>
                      <th>Invoice</th>
                      <th>Gross Due</th>
                      {showWht && <th>WHT Rate</th>}
                      <th style={{ textAlign: "right" }}>Net to Receive</th>
                      <th style={{ textAlign: "right" }}>{showWht ? "Gross / WHT Applied" : "Gross Applied"}</th>
                      <th style={{ textAlign: "right" }}>Balance After</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {customerOpeningBalance > 0 && (
                      <tr style={{ background: "var(--bg-soft)" }}>
                        <td>
                          <input className="chk-box" type="checkbox"
                            checked={(allocations["opening"] || 0) > 0}
                            onChange={toggleOpeningAllocation}
                          />
                        </td>
                        <td colSpan={showWht ? 3 : 2}>
                          <span style={{ fontWeight: 600 }}>Opening Balance</span>
                          <span style={{ marginLeft: 8, fontSize: 12, color: "var(--text-muted)" }}>
                            {showWht ? "(no WHT applies) - " : ""}Total {fmtMoney(customerOpeningTotal)} / Paid {fmtMoney(customerOpeningPaid)} / Due {fmtMoney(customerOpeningBalance)}
                          </span>
                        </td>
                        <td style={{ textAlign: "right" }}>
                          <NumberInput className="alloc-input" min="0" max={customerOpeningBalance} value={allocations["opening"] || 0} onChange={e => updateOpeningAllocation(parseFloat(e.target.value) || 0)} />
                        </td>
                        <td style={{ textAlign: "right" }} className="derived-cell">—</td>
                        <td style={{ textAlign: "right" }} className="derived-cell">
                          {fmtMoney(round2(customerOpeningBalance - (allocations["opening"] || 0)))}
                        </td>
                        <td></td>
                      </tr>
                    )}
                    {invoices.map(inv => {
                      const key = String(inv.id)
                      const due = round2(inv.total - (inv.paid || 0))
                      const gross = allocations[key] || 0
                      const wAmt = whtFor(key)
                      const net = round2(gross - wAmt)
                      const hasWht = !!whtInfo[key]
                      const rate = rateFor(key)
                      const remainingGross = round2(due - gross)
                      const remainingWht = rate > 0 ? whtFromGross(remainingGross, rate * factorFor(key)) : 0
                      const fullySettled = gross >= due && due > 0
                      return (
                        <tr key={inv.id}>
                          <td><input className="chk-box" type="checkbox" checked={gross > 0} onChange={() => toggleInvoice(inv.id, due)} /></td>
                          <td>
                            {inv.invoice_no}
                            <div className="hint-text">Total {fmtMoney(inv.total)} / Paid {fmtMoney(inv.paid || 0)}</div>
                          </td>
                          <td style={{ fontWeight: 600 }}>{fmtMoney(due)}</td>
                          {showWht && <td>
                            {hasWht
                              ? <span style={{ whiteSpace: "nowrap" }}><NumberInput className="rate-input" step="0.01" min="0" max="100" value={rate} onChange={e => updateRate(inv.id, parseFloat(e.target.value) || 0, due)} /> %</span>
                              : "—"}
                          </td>}
                          <td style={{ textAlign: "right" }}>
                            <NumberInput className="alloc-input" min="0" value={net} onChange={e => updateNetAllocation(inv.id, parseFloat(e.target.value) || 0, due)} />
                          </td>
                          <td style={{ textAlign: "right" }} className="derived-cell">
                            {fmtMoney(gross)}{showWht ? ` / ${fmtMoney(wAmt)}` : ""}
                          </td>
                          <td style={{ textAlign: "right" }} className="derived-cell">
                            {fmtMoney(remainingGross)}
                            {rate > 0 ? ` (WHT ${fmtMoney(remainingWht)})` : ""}
                          </td>
                          <td>
                            {gross > 0 && (fullySettled
                              ? <span className="badge-full">Full</span>
                              : <span className="badge-partial">Partial</span>)}
                          </td>
                        </tr>
                      )
                    })}
                    <tr style={{ borderTop: "2px solid var(--border)", fontWeight: 700 }}>
                      <td colSpan={showWht ? 5 : 4} style={{ textAlign: "right" }}>Allocated (Gross)</td>
                      <td colSpan={3} style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fx.label} {fmtMoney(totalAllocated)}</td>
                    </tr>
                    {totalWht > 0 && (
                      <tr style={{ color: "var(--text-muted)" }}>
                        <td colSpan={showWht ? 5 : 4} style={{ textAlign: "right" }}>Tax withheld by customers → WHT Receivable</td>
                        <td colSpan={3} style={{ textAlign: "right", fontVariantNumeric: "tabular-nums" }}>- {fmtMoney(totalWht)}</td>
                      </tr>
                    )}
                    <tr style={{ fontWeight: 600 }}>
                      <td colSpan={showWht ? 5 : 4} style={{ textAlign: "right" }}>Net Receipt in Bank</td>
                      <td colSpan={3} style={{ textAlign: "right", color: "var(--success)", fontVariantNumeric: "tabular-nums" }}>{fx.label} {fmtMoney(cashAllocated)}</td>
                    </tr>
                    {(() => {
                      const bad = Object.keys(allocations).filter(k => k !== "opening" && whtFor(k) > 0 && whtInfo[k] && !whtInfo[k].accountOk)
                      return bad.length > 0 ? (
                        <tr style={{ fontSize: 12, color: "var(--danger)", fontWeight: 600 }}>
                          <td colSpan={showWht ? 8 : 7} style={{ textAlign: "right", paddingTop: 4 }}>
                            ⚠️ Set the "WHT Receivable Account" for tax code {whtInfo[bad[0]].code} in Settings → Tax before saving.
                          </td>
                        </tr>
                      ) : null
                    })()}
                    {isOverAllocated && (
                      <tr style={{ fontSize: 12, color: "var(--danger)", fontWeight: 600 }}>
                        <td colSpan={showWht ? 8 : 7} style={{ textAlign: "right", paddingTop: 4 }}>
                          ⚠️ Net receipt exceeds the amount received by {fx.label} {fmtMoney(overAllocatedBy)}. Reduce the allocation or increase the amount.
                        </td>
                      </tr>
                    )}
                    {unallocated > 0 && (
                      <tr style={{ fontSize: 12, color: "var(--text-muted)" }}>
                        <td colSpan={showWht ? 8 : 7} style={{ textAlign: "right", paddingTop: 4 }}>
                          Unallocated (advance): {fx.label} {fmtMoney(unallocated)}
                        </td>
                      </tr>
                    )}
                    {totalAmount > 0 && unallocated === 0 && (
                      <tr style={{ fontSize: 12, color: "var(--success)" }}>
                        <td colSpan={showWht ? 8 : 7} style={{ textAlign: "right", paddingTop: 4 }}>
                          ✅ Fully allocated
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
                </div>
                {invoices.length === 0 && customerOpeningBalance === 0 && (
                  <div style={{ textAlign: "center", color: "var(--text-muted)" }}>
                    No unpaid invoices or opening balance for this customer. The full amount will be recorded as an advance.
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
                ⚠️ Allocated is more than the amount by {fx.label} {fmtMoney(overAllocatedBy)}
              </div>
            )}
            <button className="inv-btn" style={{ justifyContent: "center", padding: 10, width: "100%" }} onClick={handleSubmit} disabled={loading || isOverAllocated}>
              {loading ? "Posting..." : editId ? "💾 Update Receipt" : "💾 Save Receipt"}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
// stage3b-sales-officer
// STAGE-B2
