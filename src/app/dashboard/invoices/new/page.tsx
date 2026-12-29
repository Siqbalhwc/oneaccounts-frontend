"use client"

import NumberInput from "@/components/NumberInput"
import DateField from "@/components/DateField"
import { showDate } from "@/lib/dates"
import { useCompany } from "@/contexts/CompanyContext"
import { currencySign } from "@/lib/baseCurrency"
import { docCurrency } from "@/lib/baseCurrency"
import { composeMessage, getWhatsAppLink } from "@/lib/whatsapp"
import { Suspense } from "react"
import Cur from "@/components/Cur"
import { useCompanyTime } from "@/hooks/useCompanyTime"
import { useState, useEffect, useRef, Fragment } from "react"
import BackButton from "@/components/BackButton"
import { useRouter, useSearchParams } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import {
  Plus, Trash2, Send, Search, X, Download, CheckCircle,
  Image as ImageIcon, RefreshCw, ExternalLink, Paperclip, ChevronDown, FileText, Upload,
} from "lucide-react"
import { generateInvoicePDF } from "@/lib/pdf/invoicePDF"
import { useInvoiceOptions } from "@/lib/useInvoiceOptions"
import RecordHistory from "@/components/RecordHistory"
import { usePlan } from "@/contexts/PlanContext"
import { useDocOfficer } from "@/lib/useDocOfficer"
import SalesOfficerField from "@/components/SalesOfficerField"
import { SHARE_FEATURE, getShareUrl } from "@/lib/shareLinkClient"
import EntityPicker from "@/components/entity-picker/EntityPicker"
import { applyLineEdit, setLineLock, lineDisplay, getLock, type CalcLock } from "@/lib/line-calc"
import LineCalcInput from "@/components/LineCalcInput"
import { useTheme } from "@/contexts/ThemeContext"
import { round2, fmtMoney, fmtRate } from "@/lib/money"
import { whtCodeUsable, normBase } from "@/lib/wht"
import { applyTagNames, getLabelSet, type BusinessType } from "@/lib/labels"
import CurrencyTag from "@/components/CurrencyTag"
import { useDocCurrency } from "@/lib/useDocCurrency"
import DocCurrencyBox from "@/components/DocCurrencyBox"
import { useSoInvoice, soValidateItems } from "@/lib/useSoInvoice"
import { SoInvoiceGate, SoInvoiceBanner } from "@/components/SoInvoice"

// Rounding policy: tax is per line, from the rounded line total, 2 decimals (same maths as the database)
const lineTaxOf = (qty: any, price: any, rate: any) =>
  round2(round2(Number(qty || 0) * Number(price || 0)) * Number(rate || 0) / 100)

function getCreditDays(term?: string | null): number {
  if (!term) return 30
  const s = term.toLowerCase()
  if (s.includes("receipt")) return 0
  if (s.includes("net 7")) return 7
  if (s.includes("net 15")) return 15
  if (s.includes("net 30")) return 30
  if (s.includes("net 60")) return 60
  return 30
}

function NewInvoicePageContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const editId = searchParams.get("id")

  const isPkCompany = useCompany().countryCode === "PK"   // Pakistan-only tax items
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const { hasFeature } = usePlan()
  // STAGE-A: a saved document that already carries tax keeps it, even if the feature is now off
  const taxFeatureOn = hasFeature("tax_management")
  const [docHasTax, setDocHasTax] = useState(false)
  const taxEnabled = taxFeatureOn || docHasTax
  const [defaultTaxId, setDefaultTaxId] = useState("")
  useEffect(() => {
    if (!taxFeatureOn) return
    fetch("/api/settings/tax-settings")
      .then(r => (r.ok ? r.json() : null))
      .then(j => setDefaultTaxId(String(j?.settings?.default_sales_tax_code_id || "")))
      .catch(() => {})
  }, [taxFeatureOn])
  const automationFeatureEnabled = hasFeature("invoice_automation")
  const { theme: themeMode } = useTheme()
  const isDark = themeMode === "dark"

  const [companyId, setCompanyId] = useState("")
  const [businessType, setBusinessType] = useState("")
  const [tagNames, setTagNames] = useState<{ location: string; activity: string }>({ location: "", activity: "" })
  const [locations, setLocations] = useState<any[]>([])
  const [activities, setActivities] = useState<any[]>([])
  const showProducts = hasFeature("inventory") && businessType !== "construction"
  const [loading, setLoading] = useState(true)
  const [company, setCompany] = useState<any>(null)

  const [customers, setCustomers] = useState<any[]>([])
  const [products, setProducts] = useState<any[]>([])
  const [customerId, setCustomerId] = useState<number | null>(null)
  const [customerSearch, setCustomerSearch] = useState("")
  const [showCustomerList, setShowCustomerList] = useState(false)
  const [selectedCustomer, setSelectedCustomer] = useState<any>(null)
  const customerRef = useRef<HTMLDivElement>(null)

  const [projects, setProjects] = useState<any[]>([])
  const [donors, setDonors] = useState<any[]>([])

  const { today } = useCompanyTime()

  const [invoiceDate, setInvoiceDate] = useState(today)
  const [dueDate, setDueDate] = useState("")
  const [reference, setReference] = useState("")
  const [manualNo, setManualNo] = useState("")
  const [origNo, setOrigNo] = useState("")   // the number the document has now (edit mode)
  const invOpts = useInvoiceOptions()
  const [notes, setNotes] = useState("")
  const [items, setItems] = useState<any[]>([])
  const [saving, setSaving] = useState(false)
  const postingRef = useRef(false)   // double-post guard: a post is in progress
  const postedRef = useRef(false)    // double-post guard: this invoice was already posted
  const [error, setError] = useState("")
  const [flash, setFlash] = useState<string | null>(null)
  const [productSearch, setProductSearch] = useState("")
  const [showProductList, setShowProductList] = useState(false)

  const [priceHistory, setPriceHistory] = useState<any[]>([])
  const [showHistory, setShowHistory] = useState(false)
  const [lastSelectedProduct, setLastSelectedProduct] = useState<any>(null)
  const [refreshingCustomers, setRefreshingCustomers] = useState(false)

  const [savedInvoiceId, setSavedInvoiceId] = useState<number | null>(null)
  // Multi-Currency: the invoice currency is the customer's currency (nothing changes for PKR customers)
  const dc = useDocCurrency(companyId, selectedCustomer, invoiceDate, editId)

  const [taxCodes, setTaxCodes] = useState<any[]>([])

  // Withholding tax the customer will deduct when paying (an ESTIMATE; the actual amount is entered on the receipt).
  // Shown only when the tax feature is on and the invoice is in PKR.
  const [whtCodeId, setWhtCodeId] = useState<string>("")
  const [whtRate, setWhtRate] = useState<number>(0)
  const [whtAmount, setWhtAmount] = useState<number>(0)
  const [whtManual, setWhtManual] = useState(false)

  const [bankAccounts, setBankAccounts] = useState<any[]>([])
  const [attachments, setAttachments] = useState<any[]>([])
  const [attachPanelOpen, setAttachPanelOpen] = useState(false)
  const [uploadingAttachment, setUploadingAttachment] = useState(false)
  const [tempAttachKey] = useState(() => `temp-${Date.now()}-${Math.random().toString(36).slice(2)}`)

  // Discount Allowed: the account the discounts are posted to ("" = the company's default "Discount Allowed" account)
  const [discAcc, setDiscAcc] = useState<string>("")
  const [discAccounts, setDiscAccounts] = useState<any[]>([])
  useEffect(() => {
    if (!companyId) return
    supabase.from("accounts").select("id, code, name").eq("company_id", companyId).eq("type", "Expense").order("code")
      .then(({ data }) => setDiscAccounts(data || []))
  }, [companyId])

  const isNGO = businessType === "ngo"
  // Optional-tags mode: Trading / Service companies with the "analytic_tags" feature
  const tagMode = hasFeature("analytic_tags") && businessType !== "" && businessType !== "ngo" && businessType !== "construction"
  const tagLabels = applyTagNames(getLabelSet(businessType as BusinessType), tagNames.location, tagNames.activity)
  const invoiceIdForLink = savedInvoiceId || (editId ? Number(editId) : null)

  const [stockErrors, setStockErrors] = useState<Record<number, string>>({})

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      const cid = (user?.app_metadata as any)?.company_id || '00000000-0000-0000-0000-000000000001'
      setCompanyId(cid)

      supabase.from("companies").select("business_type, location_label, activity_label").eq("id", cid).single()
        .then(({ data }) => { if (data) { setBusinessType(data.business_type || ""); setTagNames({ location: (data as any).location_label || "", activity: (data as any).activity_label || "" }) } })
      supabase.from("locations").select("id, name").eq("company_id", cid).is("deleted_at", null).order("name")
        .then(r => r.data && setLocations(r.data))
      supabase.from("activities").select("id, name").eq("company_id", cid).is("deleted_at", null).order("name")
        .then(r => r.data && setActivities(r.data))

      supabase.from("customers")
        .select("id,code,name,phone,balance,country_code,payment_terms,currency_code,ntn,strn,default_sales_officer_id")
        .eq("company_id", cid)
        .order("name")
        .then(r => { if (r.data) setCustomers(r.data) })

      if (showProducts) {
        supabase.from("products")
          .select("id,code,name,sale_price,cost_price,qty_on_hand,image_path,default_tax_code_id,alt_name")
          .eq("company_id", cid)
          .is("deleted_at", null)
          .order("name")
          .then(r => r.data && setProducts(r.data))
      }

      supabase.from("company_settings")
        .select("*").eq("company_id", cid).single()
        .then(r => {
          if (r.data) setCompany(r.data)
          else {
            supabase.from("companies")
              .select("name, logo_url, tagline, address, business_type")
              .eq("id", cid).single()
              .then(r2 => r2.data && setCompany(r2.data))
          }
        })

      supabase.from("projects").select("id,name,donor_id").eq("company_id", cid).not("donor_id", "is", null).order("name")
        .then(r => r.data && setProjects(r.data))
      supabase.from("donors").select("id,name").eq("company_id", cid).order("name")
        .then(r => r.data && setDonors(r.data))

      if (taxEnabled) {
        supabase.from("tax_codes")
          .select("id, code, name, rate, tax_account_id, tax_category_code, wht_base, is_locked, effective_from, effective_to")
          .eq("company_id", cid)
          .order("code")
          .then(r => r.data && setTaxCodes(r.data))
      }

      supabase.from("bank_accounts")
        .select("bank_name, account_number, show_on_invoice")
        .eq("company_id", cid)
        .eq("show_on_invoice", true)
        .then(({ data: banks }) => {
          if (banks) setBankAccounts(banks)
        })

      setLoading(false)
    })
  }, [showProducts, taxEnabled])

  useEffect(() => {
    const errors: Record<number, string> = {}
    items.forEach((item, idx) => {
      if (item.product_id && item.qty > 0) {
        const product = products.find(p => p.id === item.product_id)
        if (product) {
          const available = (product.qty_on_hand || 0) + (editId ? (item.original_qty || 0) : 0)
          if (item.qty > available) {
            errors[idx] = `Insufficient stock: available ${available}`
          }
        }
      }
    })
    setStockErrors(errors)
  }, [items, products, editId])

  useEffect(() => {
    if (!editId || !companyId) return
    supabase.from("invoices")
      .select("*")
      .eq("id", editId)
      .eq("company_id", companyId)
      .single()
      .then(({ data: bill }) => {
        if (!bill) return
        // A returned invoice is locked: send the user to its read-only page instead
        if (bill.status === "Returned") { router.replace(`/dashboard/invoices/${bill.id}`); return }
        // An invoice made from a sales order is tied to the order: it cannot be edited (reverse it instead)
        if (bill.so_id) { router.replace(`/dashboard/invoices/${bill.id}?locked=so`); return }
        setCustomerId(bill.party_id)
        const cust = customers.find((s: any) => s.id === bill.party_id)
        if (cust) { setSelectedCustomer(cust); setCustomerSearch(cust.name) }
        setInvoiceDate(bill.date)
        setDueDate(bill.due_date)
        setReference(bill.reference || "")
        setNotes(bill.notes || "")
        setOrigNo(bill.invoice_no || "")
        setDiscAcc(bill.discount_account_id ? String(bill.discount_account_id) : "")
        setManualNo(bill.invoice_no || "")
        dc.loadStored(bill)

        // saved withholding tax estimate (if any)
        supabase.from("invoice_withholding")
          .select("wht_tax_code_id, wht_rate, wht_amount")
          .eq("invoice_id", bill.id)
          .eq("company_id", companyId)
          .maybeSingle()
          .then(({ data: w }) => {
            if (!w) return
            setDocHasTax(true)
            const rate = Number(w.wht_rate || 0)
            const amt = Number(w.wht_amount || 0)
            setWhtCodeId(String(w.wht_tax_code_id))
            setWhtRate(rate)
            setWhtAmount(amt)
            setWhtManual(Math.abs(amt - round2(Number(bill.total || 0) * rate / 100)) > 0.005)
          })

        supabase.from("invoice_items")
          .select("*, products(name, image_path, alt_name)")
          .eq("invoice_id", bill.id)
          .order("id")
          .then(({ data: itemsData }) => {
            if (itemsData) {
              const loaded = itemsData.map((item: any) => ({
                product_id: item.product_id,
                description: item.description,
                product_name: item.products?.name || "",
                product_image: item.products?.image_path || null,
                product_alt_name: item.products?.alt_name || null,
                qty: item.qty,
                original_qty: item.qty,
                unit_price: dc.isStoredForeign(bill) ? item.unit_price_fc : item.unit_price,
                cost_price: item.cost_snapshot ?? item.cost_price ?? 0,
                // the line amount before tax and discount (the stored item total already includes tax, so it is rebuilt from qty x rate)
                total: round2(Number(item.qty || 0) * Number(dc.isStoredForeign(bill) ? item.unit_price_fc : item.unit_price)),
                location_id: item.location_id || null,
                activity_id: item.activity_id || null,
                project_id: item.project_id || null,
                donor_id: item.donor_id || null,
                tax_code_id: item.tax_code_id ? String(item.tax_code_id) : null,
                tax_rate: item.tax_rate || 0,
                tax_amount: dc.isStoredForeign(bill) ? round2(Number(item.total_fc || 0) - round2(Number(item.qty || 0) * Number(item.unit_price_fc || 0))) : (item.tax_amount || 0),
                discount_type: item.discount_type || null,
                discount_value: Number(item.discount_value || 0),
              }))
              if (loaded.some((l: any) => Number(l.tax_amount) > 0)) setDocHasTax(true)
              setItems(loaded)
            }
          })
      })
  }, [editId, companyId, customers])

  useEffect(() => {
    if (!invoiceDate || !selectedCustomer) return
    const days = getCreditDays(selectedCustomer.payment_terms)
    const dt = new Date(invoiceDate)
    dt.setDate(dt.getDate() + days)
    setDueDate(dt.toISOString().split("T")[0])
  }, [invoiceDate, selectedCustomer])

  useEffect(() => {
    if (customerId && lastSelectedProduct) {
      fetchPriceHistory(lastSelectedProduct.id, customerId)
    }
  }, [customerId])

  const refreshCustomers = () => {
    if (!companyId) return
    setRefreshingCustomers(true)
    supabase.from("customers")
      .select("id,code,name,phone,balance,country_code,payment_terms,currency_code,ntn,strn,default_sales_officer_id")
      .eq("company_id", companyId)
      .order("name")
      .then(r => {
        if (r.data) setCustomers(r.data)
        setRefreshingCustomers(false)
        if (selectedCustomer) {
          const updated = r.data?.find((c: any) => c.id === selectedCustomer.id)
          if (updated) setSelectedCustomer(updated)
        }
      })
  }

  // ✅ Callback to update parent's product list when EntityPicker refetches
  const handleProductsRefreshed = (records: any[]) => {
    setProducts(records)
  }

  const filteredCustomers = customers.filter(c =>
    c.name.toLowerCase().includes(customerSearch.toLowerCase()) ||
    c.code.toLowerCase().includes(customerSearch.toLowerCase()) ||
    (c.phone || "").includes(customerSearch)
  )

  // Optional tags: fill the customer's default Location / Activity on lines that have none yet
  const applyCustomerTags = (c: any) => {
    if (!tagMode || !c) return
    const loc = c.default_location_id ?? null
    const act = c.default_activity_id ?? null
    if (loc === null && act === null) return
    setItems(prev => prev.map((it: any) => ({ ...it, location_id: it.location_id ?? loc, activity_id: it.activity_id ?? act })))
  }

  const updateItemTag = (idx: number, field: "location_id" | "activity_id", value: number | null) => {
    setItems(prev => prev.map((it: any, i: number) => (i === idx ? { ...it, [field]: value } : it)))
  }

  const selectCustomer = (c: any) => {
    if (so.order) return   // the customer comes from the sales order
    setCustomerId(c.id)
    setSelectedCustomer(c)
    applyCustomerTags(c)
    setCustomerSearch(c.name)
    setShowCustomerList(false)
  }

  const clearCustomer = () => {
    if (so.order) return
    setCustomerId(null)
    setSelectedCustomer(null)
    setCustomerSearch("")
    setShowCustomerList(true)
  }

  const filteredProducts = products.filter((p: any) =>
    p.name.toLowerCase().includes(productSearch.toLowerCase()) ||
    p.code.toLowerCase().includes(productSearch.toLowerCase())
  )

  // the company's default sales tax code, used to pre-fill a new line
  const defaultTax = () => {
    if (!taxFeatureOn || !defaultTaxId) return null
    const tc = taxCodes.find((t: any) => String(t.id) === defaultTaxId)
    return tc && tc.tax_category_code !== "wht" && whtCodeUsable(tc, invoiceDate) ? tc : null
  }

  const addProductItem = (prod: any) => {
    if (so.order) { setError("The items come from the sales order and cannot be added here."); return }
    let newTaxCodeId = prod.default_tax_code_id ? String(prod.default_tax_code_id) : null
    let newTaxRate = 0
    let newTaxAmount = 0

    if (newTaxCodeId && taxEnabled) {
      const taxCode = taxCodes.find((t: any) => String(t.id) === newTaxCodeId)
      if (taxCode && taxCode.tax_category_code !== "wht") {
        newTaxRate = taxCode.rate
        newTaxAmount = 0
      } else if (taxCode) {
        newTaxCodeId = null
      }
    }
    const dflt = newTaxCodeId ? null : defaultTax()
    if (dflt) {
      newTaxCodeId = String(dflt.id)
      newTaxRate = dflt.rate
    }

    setItems([...items, {
      product_id: prod.id,
      description: `${prod.code} - ${prod.name}`,
      product_name: prod.name,
      product_image: prod.image_path || null,
      product_alt_name: prod.alt_name || null,
      qty: "",
      unit_price: prod.sale_price,
      cost_price: prod.cost_price,
      total: 0,
      location_id: tagMode ? (selectedCustomer?.default_location_id ?? null) : null,
      activity_id: tagMode ? (selectedCustomer?.default_activity_id ?? null) : null,
      project_id: null,
      donor_id: null,
      tax_code_id: newTaxCodeId,
      tax_rate: newTaxRate,
      tax_amount: newTaxAmount,
    }])
    setProductSearch("")
    setShowProductList(false)
    setLastSelectedProduct(prod)
    if (customerId) fetchPriceHistory(prod.id, customerId)
    else setShowHistory(false)
  }

  const addManualItem = () => {
    if (so.order) { setError("The items come from the sales order and cannot be added here."); return }
    const dflt = defaultTax()
    setItems([...items, {
      product_id: null,
      description: "",
      product_name: "",
      product_image: null,
      qty: 1,
      unit_price: 0,
      cost_price: 0,
      total: 0,
      location_id: tagMode ? (selectedCustomer?.default_location_id ?? null) : null,
      activity_id: tagMode ? (selectedCustomer?.default_activity_id ?? null) : null,
      project_id: null,
      donor_id: null,
      tax_code_id: dflt ? String(dflt.id) : null,
      tax_rate: dflt ? dflt.rate : 0,
      tax_amount: 0,
    }])
  }

  const updateItem = (idx: number, field: string, value: any) => {
    const updated = [...items]
    updated[idx] = { ...updated[idx], [field]: value }

    if (field === "qty" || field === "unit_price" || field === "total") {
      updated[idx] = applyLineEdit(updated[idx], field, value)
      // a fixed discount on a sales-order line follows the quantity invoiced (e.g. 1,000 on 100 units becomes 600 on 60)
      if (updated[idx].disc_per_unit != null && updated[idx].discount_type === "amount") {
        updated[idx].discount_value = round2(Number(updated[idx].disc_per_unit) * Number(updated[idx].qty || 0))
      }
      if (updated[idx].tax_rate > 0) {
        updated[idx].tax_amount = lineTaxOf(updated[idx].qty, updated[idx].unit_price, updated[idx].tax_rate)
      } else {
        updated[idx].tax_amount = 0
      }
    }
    if (field === "project_id" && value) {
      const project = projects.find(p => p.id == value)
      if (project) {
        updated[idx].donor_id = project.donor_id || null
      } else {
        updated[idx].donor_id = null
      }
    }

    setItems(updated)
  }

  // Line discount: an amount or a percentage. Tax is always worked out on the amount AFTER the discount (see calcItems).
  const setLineDiscount = (idx: number, patch: { discount_type?: string | null; discount_value?: any }) => {
    const updated = [...items]
    const cur: any = { ...updated[idx], ...patch }
    if (cur.so_item_id != null) {
      const q = Number(cur.qty || 0)
      cur.disc_per_unit = cur.discount_type === "amount" && q > 0 ? Number(cur.discount_value || 0) / q : null
    }
    updated[idx] = cur
    setItems(updated)
  }

  const toggleLineLock = (idx: number, lock: CalcLock) => {
    const updated = [...items]
    updated[idx] = setLineLock(updated[idx], lock)
    if (updated[idx].tax_rate > 0) {
      updated[idx].tax_amount = lineTaxOf(updated[idx].qty, updated[idx].unit_price, updated[idx].tax_rate)
    }
    setItems(updated)
  }

  const updateTax = (idx: number, codeId: string | null) => {
    const updated = [...items]
    if (codeId) {
      const taxCode = taxCodes.find((t: any) => String(t.id) === codeId)
      if (taxCode) {
        const taxRate = taxCode.rate
        const taxAmt = lineTaxOf(updated[idx].qty, updated[idx].unit_price, taxRate)
        updated[idx] = {
          ...updated[idx],
          tax_code_id: codeId,
          tax_rate: taxRate,
          tax_amount: taxAmt,
        }
      }
    } else {
      updated[idx] = {
        ...updated[idx],
        tax_code_id: null,
        tax_rate: 0,
        tax_amount: 0,
      }
    }
    setItems(updated)
  }

  const removeItem = (idx: number) => setItems(items.filter((_, i) => i !== idx))

  const fetchPriceHistory = async (productId: number, custId: number) => {
    const { data: items } = await supabase
      .from("invoice_items")
      .select("id, invoice_id, unit_price")
      .eq("product_id", productId)
      .order("id", { ascending: false })
      .limit(20)
    if (!items || items.length === 0) { setPriceHistory([]); setShowHistory(true); return }
    const invoiceIds = [...new Set(items.map((i: any) => i.invoice_id))]
    const { data: invoices } = await supabase
      .from("invoices")
      .select("id, invoice_no, date")
      .in("id", invoiceIds)
      .eq("party_id", custId)
    if (!invoices || invoices.length === 0) { setPriceHistory([]); setShowHistory(true); return }
    const invMap: Record<number, any> = {}
    invoices.forEach((inv: any) => { invMap[inv.id] = inv })
    const history = items
      .filter((item: any) => invMap[item.invoice_id])
      .map((item: any) => ({
        unit_price: item.unit_price,
        invoice_no: invMap[item.invoice_id].invoice_no,
        date: invMap[item.invoice_id].date,
      }))
      .slice(0, 5)
    setPriceHistory(history)
    setShowHistory(true)
  }

  // One calculation for every line: discount first, then tax on the amount after discount.
  // (Foreign-currency invoices do not take a discount yet.)
  const discOn = !dc.isForeign
  const calcItems = items.map((it: any) => {
    const gross = round2(Number(it.qty || 0) * Number(it.unit_price || 0))
    const dType = discOn && (it.discount_type === "percent" || it.discount_type === "amount") ? it.discount_type : null
    const dVal = Math.max(Number(it.discount_value) || 0, 0)
    let disc = 0
    if (dType === "percent") disc = round2(gross * Math.min(dVal, 100) / 100)
    else if (dType === "amount") disc = round2(Math.min(dVal, gross))
    const net = round2(gross - disc)
    const tax = Number(it.tax_rate) > 0 ? round2(net * Number(it.tax_rate) / 100) : 0
    return { ...it, discount_amount: disc, net_amount: net, tax_amount: tax }
  })
  // what is sent to the database for the discount of a line
  const discFields = (i: any) => ({
    discount_type: i.discount_amount > 0 ? i.discount_type : null,
    discount_value: i.discount_amount > 0 ? (Number(i.discount_value) || 0) : 0,
    discount_account_id: i.discount_amount > 0 && discAcc ? Number(discAcc) : null,
  })
  const grossAmount = round2(items.reduce((s, i) => s + round2(i.total || 0), 0))
  const totalDiscount = round2(calcItems.reduce((s, i) => s + (i.discount_amount || 0), 0))
  const totalAmount = round2(grossAmount - totalDiscount)          // amount after discount, before tax
  const totalTaxAmount = round2(calcItems.reduce((s, i) => s + round2(i.tax_amount || 0), 0))
  const grandTotal = round2(totalAmount + totalTaxAmount)

  // Withholding tax estimate (customer deducts it when paying)
  const whtCodes = taxCodes.filter((tc: any) => tc.tax_category_code === "wht" && (whtCodeUsable(tc, invoiceDate) || String(tc.id) === whtCodeId))
  const whtShown = taxEnabled && !dc.isForeign && (isPkCompany || !!whtCodeId)
  const selWhtBase = normBase(((taxCodes.find((tc: any) => String(tc.id) === whtCodeId) || {}) as any).wht_base)
  const whtEst = whtShown && whtCodeId ? Math.min(round2(whtAmount || 0), grandTotal) : 0
  useEffect(() => {
    if (!whtShown || !whtCodeId || whtManual) return
    setWhtAmount(round2((selWhtBase === "net" ? totalAmount : grandTotal) * (whtRate / 100)))
  }, [grandTotal, totalAmount, selWhtBase, whtRate, whtCodeId, whtManual, whtShown])

  // Saves (or removes) the WHT estimate after the invoice itself is saved. Returns an error text, or null when fine.
  const saveWht = async (invoiceId: number): Promise<string | null> => {
    if (!taxEnabled) return null
    const amt = round2(whtAmount || 0)
    const code = (dc.isForeign || !whtCodeId || amt <= 0) ? null : whtCodeId
    if (!editId && !code) return null
    const { data, error: whtError } = await supabase.rpc('set_invoice_withholding', {
      p_company_id: companyId,
      p_invoice_id: invoiceId,
      p_wht_tax_code_id: code,
      p_wht_rate: code ? whtRate : 0,
      p_wht_amount: code ? amt : 0,
    })
    if (whtError) return whtError.message || "unknown error"
    if (data && data.success === false) return data.error || "unknown error"
    return null
  }

  const hasStockErrors = Object.keys(stockErrors).length > 0

  // Invoice made from a sales order (?so=ID): fills the customer and items from the order
  const so = useSoInvoice({
    soParam: searchParams.get("so"), editId, companyId, customers, supabase,
    onPrefill: (p) => {
      setCustomerId(p.customer.id)
      setSelectedCustomer(p.customer)
      setCustomerSearch(p.customer.name)
      setShowCustomerList(false)
      setItems(p.items)
      if (p.reference) setReference(p.reference)
      if (p.notes) setNotes(p.notes)
      if (p.wht) { setWhtCodeId(p.wht.codeId); setWhtRate(p.wht.rate); setWhtManual(false) }
      if (p.discountAccountId) setDiscAcc(String(p.discountAccountId))
    },
  })
  // Sales Officer (optional feature "sales_officers"): the database fills the default; the form offers an override
  const officerOn = hasFeature("sales_officers")
  const officer = useDocOfficer(supabase, companyId, officerOn)
  useEffect(() => {
    if (!officerOn || !so.order || !companyId) return
    ;(async () => {
      const { data: o } = await supabase.from("sales_orders").select("sales_officer_id").eq("id", so.order!.id).eq("company_id", companyId).maybeSingle()
      let id: number | null = (o as any)?.sales_officer_id ?? null
      if (id == null) {
        const { data: c } = await supabase.from("customers").select("default_sales_officer_id").eq("id", so.order!.customer_id).eq("company_id", companyId).maybeSingle()
        id = (c as any)?.default_sales_officer_id ?? null
      }
      officer.setDefault(id)
    })()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [so.order?.id, companyId, officerOn])

  const uploadAttachment = async (file: File) => {
    if (!companyId) return
    setUploadingAttachment(true)
    try {
      const path = `${companyId}/invoices/${Date.now()}-${file.name}`
      const { error: uploadErr } = await supabase.storage.from('attachments').upload(path, file)
      if (uploadErr) { setError(uploadErr.message); setUploadingAttachment(false); return }
      const { data: publicData } = supabase.storage.from('attachments').getPublicUrl(path)
      const { data: inserted, error: insertErr } = await supabase.rpc('insert_invoice_attachment', {
        p_company_id: companyId,
        p_invoice_id: editId ? Number(editId) : null,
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
    await supabase.rpc('delete_invoice_attachment', { p_company_id: companyId, p_attachment_id: att.id })
    setAttachments(prev => prev.filter(a => a.id !== att.id))
  }

  useEffect(() => {
    if (!editId || !companyId) return
    supabase.rpc('get_invoice_attachments', { p_company_id: companyId, p_invoice_id: Number(editId) }).then(({ data }) => { if (data) setAttachments(data) })
  }, [editId, companyId])

  // Double-post guard: ignores a second click while posting, and after a successful post until "New Invoice" is pressed.
  const handleSubmit = async () => {
    if (postingRef.current || postedRef.current) return
    postingRef.current = true
    try { await submitInvoice() } finally { postingRef.current = false }
  }

  const submitInvoice = async () => {
    if (!customerId) { setError("Please select a customer"); return }
    if (items.length === 0) { setError("Add at least one item"); return }
    const soErr = soValidateItems(items, so.order)
    if (soErr) { setError(soErr); return }
    if (items.some((i: any) => i.qty === "" || !Number(i.qty) || i.unit_price === "")) { setError("Enter Qty and Rate for every item"); return }
    if (hasStockErrors) {
      setError("Cannot save: some items have insufficient stock. Please adjust quantities.");
      return
    }

    const dcError = dc.validate(items.some((i: any) => i.product_id))
    if (dcError) { setError(dcError); return }
    if (whtShown && whtCodeId && round2(whtAmount || 0) > grandTotal) {
      setError(`Withholding tax (${fmtMoney(round2(whtAmount || 0))}) cannot be more than the invoice total (${fmtMoney(grandTotal)}).`)
      return
    }

    setSaving(true); setError("")

    if (editId) {
      try {
        let automationConfig = {}
        let automationAllowed = false
        if (automationFeatureEnabled) {
          const { data: settings } = await supabase
            .from("company_settings")
            .select("invoice_automation_config")
            .eq("company_id", companyId)
            .maybeSingle()
          automationConfig = settings?.invoice_automation_config || {}
          automationAllowed = true
        }
        const payloadItems = calcItems.map(i => ({
          product_id: i.product_id || null,
          description: i.description,
          qty: i.qty,
          unit_price: i.unit_price,
          cost_price: i.cost_price || 0,
          location_id: tagMode ? (i.location_id || null) : null,
          activity_id: tagMode ? (i.activity_id || null) : null,
          project_id: i.project_id || null,
          donor_id: i.donor_id || null,
          tax_code_id: taxEnabled ? (i.tax_code_id || null) : null,
          tax_rate: taxEnabled ? (i.tax_rate || 0) : 0,
          tax_amount: taxEnabled ? round2(i.tax_amount || 0) : 0,
          ...discFields(i),
        }))
        const { data, error: rpcError } = await supabase.rpc('update_invoice_transaction', {
          p_invoice_id: Number(editId),
          p_company_id: companyId,
          p_party_id: customerId,
          p_invoice_date: invoiceDate,
          p_due_date: dueDate,
          p_items: payloadItems,
          p_reference: reference || '',
          p_notes: notes || '',
          p_user_email: selectedCustomer?.email || 'system',
          p_tax_enabled: taxEnabled,
          p_automation_config: automationConfig,
          p_automation_allowed: automationAllowed,
          p_business_type: businessType,
          ...dc.payload(),
        })
        if (rpcError) {
          setError(rpcError.message || "Failed to update invoice")
          setSaving(false)
          return
        }
        if (!data || !data.success) {
          setError(data?.error || "Failed to update invoice")
          setSaving(false)
          return
        }
        if (invOpts.manualNo && manualNo.trim() && manualNo.trim() !== origNo) {
          const { error: renErr } = await supabase.rpc('rename_document_no', { p_company_id: companyId, p_invoice_id: Number(editId), p_new_no: manualNo.trim() })
          if (renErr) { setError("Invoice was updated, but the number could not be changed: " + renErr.message); setSaving(false); return }
        }
        const whtErr = await saveWht(Number(editId))
        if (whtErr) {
          setError("Invoice was updated, but the withholding tax could not be saved: " + whtErr)
          setSaving(false)
          return
        }
        setSavedInvoiceId(Number(editId))
        setFlash("Invoice updated successfully.")
        router.push(`/dashboard/invoices/${editId}`)
      } catch (err: any) {
        setError(err.message || "Network error")
        setSaving(false)
      }
      return
    }

    try {
      let automationConfig = {}
      let automationAllowed = false
      if (automationFeatureEnabled) {
        const { data: settings } = await supabase
          .from("company_settings")
          .select("invoice_automation_config")
          .eq("company_id", companyId)
          .maybeSingle()
        automationConfig = settings?.invoice_automation_config || {}
        automationAllowed = true
      }
      const payloadItems = calcItems.map(i => ({
        product_id: i.product_id || null,
        description: i.description,
        qty: i.qty,
        unit_price: i.unit_price,
        cost_price: i.cost_price || 0,
        location_id: tagMode ? (i.location_id || null) : null,
        activity_id: tagMode ? (i.activity_id || null) : null,
        project_id: i.project_id || null,
        donor_id: i.donor_id || null,
        tax_code_id: taxEnabled ? (i.tax_code_id || null) : null,
        tax_rate: taxEnabled ? (i.tax_rate || 0) : 0,
        tax_amount: taxEnabled ? round2(i.tax_amount || 0) : 0,
        so_item_id: i.so_item_id || null,
        ...discFields(i),
      }))
      const { data, error: rpcError } = await supabase.rpc(so.order ? 'create_so_invoice_transaction' : (invOpts.manualNo && manualNo.trim() ? 'create_invoice_with_number' : 'create_invoice_transaction'), {
        p_company_id: companyId,
        p_party_id: customerId,
        p_invoice_date: invoiceDate,
        p_due_date: dueDate,
        p_items: payloadItems,
        p_reference: reference || '',
        p_notes: notes || '',
        p_user_email: selectedCustomer?.email || 'system',
        p_tax_enabled: taxEnabled,
        p_automation_config: automationConfig,
        p_automation_allowed: automationAllowed,
        p_business_type: businessType,
        ...dc.payload(),
        ...(invOpts.manualNo && manualNo.trim() ? { p_invoice_no: manualNo.trim() } : {}),
        ...(so.order ? { p_so_id: so.order.id, p_request_id: so.requestId } : {}),
      })
      if (rpcError) {
        setError(rpcError.message || "Failed to save invoice")
        setSaving(false)
        return
      }
      if (!data || !data.success) {
        setError(data?.error || "Failed to save invoice")
        setSaving(false)
        return
      }
      const newInvoiceId = data.invoice_id
      if (newInvoiceId) {
        try {
          await supabase.rpc('link_invoice_attachments', { p_company_id: companyId, p_temp_key: tempAttachKey, p_invoice_id: newInvoiceId })
        } catch (linkErr) {
          console.error('Attachment linking failed (invoice already saved successfully):', linkErr)
        }
      }
      let whtWarn = ""
      if (newInvoiceId) {
        const whtErr = await saveWht(Number(newInvoiceId))
        if (whtErr) whtWarn = " BUT the withholding tax was not saved (" + whtErr + "). Open this invoice with Edit to add it."
      }
      if (newInvoiceId && !editId) {
        const offErr = await officer.save("invoice", newInvoiceId)
        if (offErr) whtWarn += " BUT the sales officer could not be set (" + offErr + "). It kept the customer's default; an admin can change it from the invoice."
      }
      postedRef.current = true
      setSavedInvoiceId(newInvoiceId || null)
      setFlash("Invoice saved successfully." + whtWarn)
      setTimeout(() => { try { document.getElementById("inv-flash-bar")?.scrollIntoView({ behavior: "smooth", block: "start" }) } catch {} }, 150)
      setSaving(false)
    } catch (err: any) {
      setError(err.message || "Network error")
      setSaving(false)
    }
  }

  const waLink = (secureLink?: string | null) => {
    if (!selectedCustomer) return ""
    const phone = (selectedCustomer.phone || "").replace(/\D/g, "")
    if (!phone) return ""
    const invoiceLink = secureLink || (invoiceIdForLink
      ? `https://app.oneaccountsbysiqbal.com/invoice/${invoiceIdForLink}`
      : null)
    const customerDisplayName = selectedCustomer.name?.trim() || selectedCustomer.phone || "Customer"
    const msg = composeMessage(customerDisplayName, `Your invoice of ${docCurrency(dc.code)} ${fmtMoney(totalAmount)} has been generated.`, [
      invoiceLink ? `View online: ${invoiceLink}` : "(Save the invoice first to get a link.)",
      `Date: ${invoiceDate}`, dueDate && `Due: ${dueDate}`])
    return getWhatsAppLink(selectedCustomer.phone || "", msg, selectedCustomer.country_code)
  }

  const handleWhatsAppWithPDF = async () => {
    if (!selectedCustomer) return
    const phone = (selectedCustomer.phone || "").replace(/\D/g, "")
    if (!phone) { alert("No phone number for this customer."); return }
    let invoiceLink: string | null = invoiceIdForLink
      ? `https://app.oneaccountsbysiqbal.com/invoice/${invoiceIdForLink}`
      : null
    // Secure share links (only when Super Admin switched them on for this company)
    if (invoiceIdForLink && hasFeature(SHARE_FEATURE)) {
      try {
        invoiceLink = await getShareUrl("invoice", invoiceIdForLink, true)
      } catch (e: any) {
        alert(e?.message || "Could not prepare the secure link. Please try again.")
        return
      }
    }
    const customerDisplayName = selectedCustomer.name?.trim() || selectedCustomer.phone || "Customer"
    const actualCompanyName = company?.name || company?.company_name || "OneAccounts"

    const pdfData = {
      currency: dc.code,
      companyName: actualCompanyName,
      companyAddress: company?.address || "",
      companyPhone: company?.phone || "",
      companyEmail: company?.email || "",
      companyTagline: company?.tagline || "",
      logoUrl: company?.logo_url || null, hideLogo: invOpts.hideLogo, showNtnStrn: invOpts.showNtnStrn, companyNtn: invOpts.companyNtn, companyStrn: invOpts.companyStrn,
      businessType: company?.business_type || "",
      invoiceNo: "PREVIEW",
      date: invoiceDate,
      dueDate: dueDate,
      customerName: customerDisplayName,
      customerPhone: selectedCustomer.phone || "",
      customerAddress: selectedCustomer.address || "",
      customerEmail: selectedCustomer.email || "", customerNtn: selectedCustomer.ntn || null, customerStrn: selectedCustomer.strn || null,
      paymentTerms: selectedCustomer.payment_terms || null,
      reference: reference || undefined,
      notes: notes || null,
      items: calcItems.map(i => ({
        description: i.description || "",
        qty: i.qty || 0,
        unit_price: i.unit_price || 0,
        total: i.total || 0,
        image_path: i.product_image || null,
        alt_name: i.product_alt_name || null,
        product_id: i.product_id || null,
        product_name: i.product_name || "",
        tax_rate: i.tax_rate || 0,
        tax_amount: i.tax_amount || 0,
        discount_amount: i.discount_amount || 0,
        discount_pct: i.discount_type === "percent" && i.discount_amount > 0 ? (Number(i.discount_value) || 0) : 0,
        net_amount: i.net_amount,
      })),
      totalDiscount: totalDiscount,
      subtotal: totalAmount,
      total: grandTotal,
      status: "Unpaid",
      paid: 0,
      balanceDue: grandTotal,
      bankAccounts: bankAccounts.map((b: any) => ({
        bankName: b.bank_name,
        accountTitle: b.bank_name,
        accountNumber: b.account_number,
        showOnInvoice: b.show_on_invoice
      }))
    }
    // Account balance summary (as at issue) - shown on the PDF only
    let balanceSummary: { partyType: "customer" | "supplier"; opening: number; current: number; total: number } | null = null
    if (invoiceIdForLink) try {
      const { data: bsum } = await supabase.rpc(dc.isForeign ? "get_document_balance_summary_fc" : "get_document_balance_summary", {
        p_company_id: companyId,
        p_invoice_id: Number(invoiceIdForLink),
      })
      if (bsum) {
        balanceSummary = {
          partyType: bsum.party_type,
          opening: Number(bsum.opening_balance),
          current: Number(bsum.document_amount),
          total: Number(bsum.total),
        }
      }
    } catch {}
    const doc = await generateInvoicePDF({ ...pdfData, balanceSummary })
    const blob = doc.output("blob")
    const filePath = `invoices/${Date.now()}-${Math.random().toString(36).substr(2,5)}.pdf`
    try {
      const { data: uploadData, error: uploadErr } = await supabase.storage
        .from("invoice-pdfs")
        .upload(filePath, blob, { contentType: "application/pdf", upsert: false })
      if (!uploadErr) {
        const { data: publicUrlData } = supabase.storage
          .from("invoice-pdfs")
          .getPublicUrl(filePath)
        const pdfLink = publicUrlData.publicUrl
        const msg = composeMessage(customerDisplayName, `Your invoice of ${docCurrency(dc.code)} ${fmtMoney(grandTotal)} has been generated.`, [
          invoiceLink && `View online: ${invoiceLink}`, `Download PDF: ${pdfLink}`,
          `Date: ${invoiceDate}`, dueDate && `Due: ${dueDate}`])
        const waURL = getWhatsAppLink(selectedCustomer.phone || "", msg, selectedCustomer.country_code)
        window.open(waURL, "_blank")
        return
      }
    } catch (e) { console.warn("Upload failed, fallback to text only") }
    window.open(waLink(invoiceLink), "_blank")
  }

  const handleBeforeSavePdf = async () => {
    if (!selectedCustomer) return
    const pdfData = {
      currency: dc.code,
      companyName: company?.name || company?.company_name || "OneAccounts",
      companyAddress: company?.address || "",
      companyPhone: company?.phone || "",
      companyEmail: company?.email || "",
      companyTagline: company?.tagline || "",
      logoUrl: company?.logo_url || null, hideLogo: invOpts.hideLogo, showNtnStrn: invOpts.showNtnStrn, companyNtn: invOpts.companyNtn, companyStrn: invOpts.companyStrn,
      businessType: company?.business_type || "",
      invoiceNo: "PREVIEW",
      date: invoiceDate,
      dueDate: dueDate,
      customerName: selectedCustomer.name || "Customer",
      customerPhone: selectedCustomer.phone || "",
      customerAddress: selectedCustomer.address || "",
      customerEmail: selectedCustomer.email || "", customerNtn: selectedCustomer.ntn || null, customerStrn: selectedCustomer.strn || null,
      paymentTerms: selectedCustomer.payment_terms || null,
      reference: reference || undefined,
      notes: notes || null,
      items: calcItems.map(i => ({
        description: i.description || "",
        qty: i.qty || 0,
        unit_price: i.unit_price || 0,
        total: i.total || 0,
        image_path: i.product_image || null,
        alt_name: i.product_alt_name || null,
        product_id: i.product_id || null,
        product_name: i.product_name || "",
        tax_rate: i.tax_rate || 0,
        tax_amount: i.tax_amount || 0,
        discount_amount: i.discount_amount || 0,
        discount_pct: i.discount_type === "percent" && i.discount_amount > 0 ? (Number(i.discount_value) || 0) : 0,
        net_amount: i.net_amount,
      })),
      totalDiscount: totalDiscount,
      subtotal: totalAmount,
      total: grandTotal,
      status: "Unpaid",
      paid: 0,
      balanceDue: grandTotal,
      bankAccounts: bankAccounts.map((b: any) => ({
        bankName: b.bank_name,
        accountTitle: b.bank_name,
        accountNumber: b.account_number,
        showOnInvoice: b.show_on_invoice
      }))
    }
    const doc = await generateInvoicePDF(pdfData)
    doc.save(`invoice-preview.pdf`)
  }

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (customerRef.current && !customerRef.current.contains(e.target as Node)) {
        setShowCustomerList(false)
      }
    }
    document.addEventListener("mousedown", handler)
    return () => document.removeEventListener("mousedown", handler)
  }, [])

  if (loading) {
    return <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)", background: "var(--bg)", minHeight: "100vh" }}>Loading invoice form…</div>
  }

  const getProjectName = (projectId: number | null) => {
    if (!projectId) return ""
    const proj = projects.find(p => p.id == projectId)
    return proj?.name || ""
  }
  const getDonorName = (donorId: number | null) => {
    if (!donorId) return ""
    const don = donors.find(d => d.id == donorId)
    return don?.name || ""
  }

  // Responsive column tracks: fixed px for narrow, fixed-width columns (thumbnail, qty, tax select, delete),
  // minmax(floor, fr) for columns that should grow to fill extra width on large screens
  // (Product, Description, Price, Total, Tax Amt, Cost) while still guaranteeing a
  // usable minimum so the horizontal-scroll wrapper kicks in correctly on small screens.
  const tableCols = taxEnabled
    ? "60px minmax(180px,1.2fr) minmax(240px,2fr) 80px minmax(110px,0.8fr) minmax(170px,1.1fr) 110px minmax(120px,0.9fr) minmax(120px,0.9fr) minmax(110px,0.8fr) 50px"
    : "60px minmax(180px,1.2fr) minmax(240px,2fr) 80px minmax(110px,1fr) minmax(170px,1.1fr) minmax(120px,1fr) minmax(110px,1fr) 50px"

  return (
    <div className="invoice-page" style={{ padding: "12px 16px", background: "var(--bg)", minHeight: "100%", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .inv-shell { width: 100%; margin: 0; }
        .inv-title { font-size: 18px; font-weight: 700; color: var(--text); }
        .inv-card { background: var(--card); border-radius: 12px; border: 1px solid var(--border); padding: 16px 20px; box-shadow: var(--shadow-sm); margin-bottom: 12px; overflow: visible; }
        .inv-label { font-size: 10px; font-weight: 600; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 4px; display: block; }
        .inv-input, .inv-select { width: 100%; height: 38px; border: 1.5px solid var(--border); border-radius: 8px; padding: 0 12px; font-size: 13px; font-family: inherit; background: var(--bg); color: var(--text); outline: none; box-sizing: border-box; }
        /* color-scheme for input[type=date] is now set globally per data-theme
           (see global stylesheet) so the calendar icon matches whichever of the
           3 themes (light / dark / oneaccounts) is active. Do not hardcode it here. */
        .inv-input:focus, .inv-select:focus { border-color: var(--primary); box-shadow: 0 0 0 3px rgba(37,99,235,0.1); }
        .inv-row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
        .inv-btn { display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 8px; font-size: 13px; font-weight: 600; cursor: pointer; border: 1.5px solid var(--border); background: transparent; color: var(--text-muted); font-family: inherit; transition: all 0.15s; white-space: nowrap; text-decoration: none; }
        .inv-btn:hover { background: var(--card-hover); }
        .inv-btn-success { background: #25D366; color: white; border-color: #25D366; }
        .inv-btn-success:hover { background: #22C55E; }
        .inv-btn-primary { background: var(--primary); color: var(--primary-text); border-color: var(--primary); font-weight: 700; }
        .inv-btn-primary:hover { background: var(--primary-hover, var(--primary)); filter: brightness(1.08); }
        .inv-btn-primary:disabled, .inv-btn:disabled { opacity: 0.55; cursor: not-allowed; }

        .group-label { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; color: var(--text-muted); margin: 16px 0 10px; display: flex; align-items: center; gap: 8px; }
        .group-label::after { content: ''; flex: 1; height: 1px; background: var(--border); }
        .group-label:first-child { margin-top: 0; }
        .inv-wht-grid { display: grid; grid-template-columns: 1.5fr 0.8fr 1.2fr; gap: 12px; }
        .inv-wht-result { margin-top: 12px; padding-top: 12px; border-top: 1px dashed var(--border); display: flex; justify-content: space-between; align-items: baseline; gap: 8px; font-size: 13px; }
        .inv-wht-result strong { font-size: 15px; font-variant-numeric: tabular-nums; white-space: nowrap; }
        @media (max-width: 640px) { .inv-wht-grid { grid-template-columns: 1fr 1fr; } .inv-wht-grid > div:first-child { grid-column: 1 / -1; } }

        .cust-wrap { position: relative; }
        .cust-input-row { position: relative; display: flex; align-items: center; }
        .cust-dropdown { position: absolute; top: calc(100% + 4px); left: 0; right: 0; background: var(--card); border: 1.5px solid var(--border); border-radius: 10px; max-height: 220px; overflow-y: auto; z-index: 9999; box-shadow: 0 8px 24px rgba(0,0,0,0.15); }
        .cust-option { padding: 8px 12px; cursor: pointer; border-bottom: 1px solid var(--border); display: flex; justify-content: space-between; align-items: center; }
        .cust-option:last-child { border-bottom: none; }
        .cust-option:hover { background: var(--card-hover); }
        .cust-option-name { font-size: 13px; font-weight: 600; color: var(--text); }
        .cust-option-meta { font-size: 11px; color: var(--text-muted); margin-top: 2px; }
        .cust-option-bal { font-size: 12px; font-weight: 600; color: var(--primary); white-space: nowrap; }
        .cust-selected-badge { display: inline-flex; align-items: center; gap: 6px; background: var(--card); border: 1.5px solid var(--border); border-radius: 8px; padding: 6px 12px; font-size: 13px; font-weight: 600; color: var(--text); width: 100%; cursor: pointer; position: relative; overflow: hidden; }
        .cust-selected-badge .cust-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }

        .table-scroll-wrap { overflow-x: auto; width: 100%; padding-bottom: 4px; scrollbar-color: var(--border) var(--bg); scrollbar-width: thin; }
        .table-scroll-wrap::-webkit-scrollbar { height: 10px; }
        .table-scroll-wrap::-webkit-scrollbar-track { background: var(--bg); border-radius: 8px; }
        .table-scroll-wrap::-webkit-scrollbar-thumb { background: var(--border); border-radius: 8px; }

        .inv-item-header, .inv-item-row { display: grid; grid-template-columns: ${tableCols}; gap: 6px; align-items: center; padding: 6px 4px; }
        .inv-item-header { font-size: 9px; font-weight: 700; text-transform: uppercase; color: var(--text-muted); border-bottom: 2px solid var(--border); letter-spacing: 0.04em; padding-bottom: 8px; margin-bottom: 4px; }
        .inv-item-header span { display: flex; align-items: center; padding: 0 8px; }
        .inv-item-header .header-right { justify-content: flex-end; text-align: right; }
        .inv-item-header .header-center { justify-content: center; text-align: center; }

        .inv-item-row { border-bottom: 1px solid var(--border); padding: 6px 4px; }
        .inv-item-row > * { padding: 0 8px; min-height: 34px; display: flex; align-items: center; }
        .inv-item-row .inv-cell { border: 1.5px solid var(--border); border-radius: 8px; padding: 0 8px; font-size: 12px; font-family: inherit; background: var(--bg); color: var(--text); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; box-sizing: border-box; height: 34px; width: 100%; }
        .inv-item-row input, .inv-item-row select { height: 34px; border: 1.5px solid var(--border); border-radius: 8px; padding: 0 8px; font-size: 12px; font-family: inherit; background: var(--bg); color: var(--text); outline: none; box-sizing: border-box; width: 100%; }
        .inv-item-row input:focus, .inv-item-row select:focus { border-color: var(--primary); }
        .inv-item-row .inv-cell-total { justify-content: flex-end; font-weight: 600; }
        .inv-item-row .inv-cell-tax { justify-content: flex-end; color: var(--text-muted); font-size: 11px; }
        .inv-item-row .inv-cell-cost { justify-content: flex-end; color: var(--text-muted); font-size: 11px; }
        .inv-item-row .delete-btn { background: none; border: none; cursor: pointer; color: var(--danger); display: flex; align-items: center; justify-content: center; padding: 4px; min-height: 34px; }
        .inv-item-row .disc-wrapper { display: flex; align-items: center; gap: 4px; width: 100%; }
        .inv-item-row .disc-note { font-size: 10px; color: var(--text-muted); white-space: nowrap; }
        .inv-item-row .tax-wrapper { display: flex; align-items: center; gap: 6px; width: 100%; }
        .inv-item-row .tax-wrapper select { flex: 1; min-width: 60px; }
        .tax-badge { font-size: 10px; font-weight: 600; padding: 2px 10px; border-radius: 12px; background: var(--info-bg); color: var(--info); border: 1px solid var(--info-border); white-space: nowrap; flex-shrink: 0; }
        .tax-badge.no-tax { background: rgba(255, 255, 255, 0.04); color: var(--text-muted); border-color: var(--border); }
        .stock-warning { color: var(--danger); font-size: 10px; font-weight: 600; white-space: nowrap; background: var(--danger-bg); padding: 2px 8px; border-radius: 12px; border: 1px solid var(--danger-border); flex-shrink: 0; }

        .items-section-head { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 8px; }
        .items-count { font-size: 11.5px; color: var(--text-muted); font-weight: 600; }
        .empty-items { display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 40px 20px; text-align: center; color: var(--text-muted); }
        .empty-items .icon-wrap { width: 44px; height: 44px; border-radius: 50%; background: var(--primary-bg); display: flex; align-items: center; justify-content: center; margin-bottom: 12px; color: var(--primary); }
        .empty-items .t1 { font-size: 13px; font-weight: 700; color: var(--text); margin-bottom: 4px; }
        .empty-items .t2 { font-size: 12px; max-width: 280px; line-height: 1.5; color: var(--text-muted); }

        .prod-thumb-cell { width: 26px; height: 26px; border-radius: 6px; background: var(--border); display: flex; align-items: center; justify-content: center; color: var(--text-muted); flex-shrink: 0; overflow: hidden; }
        .prod-thumb-cell img { width: 100%; height: 100%; object-fit: cover; }

        .mobile-sticky-summary { display: none; position: sticky; bottom: 0; left: 0; right: 0; background: var(--card); border-top: 1px solid var(--border); padding: 12px 16px; align-items: center; justify-content: space-between; z-index: 50; margin-top: 16px; }
        .mobile-sticky-summary .total-left { flex: 1; min-width: 0; }
        .mobile-sticky-summary .total-amount { font-size: 18px; font-weight: 800; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .mobile-sticky-summary .total-label { font-size: 10px; font-weight: 700; text-transform: uppercase; color: var(--text-muted); }
        .mobile-sticky-summary .post-btn { flex-shrink: 0; margin-left: 12px; background: var(--primary); color: var(--primary-text); border-color: var(--primary); padding: 12px 24px; font-weight: 700; }

        .price-history { background: var(--card); border-radius: 8px; padding: 10px 14px; margin-top: 12px; font-size: 12px; border: 1px solid var(--border); }
        .price-history-item { display: flex; justify-content: space-between; align-items: center; padding: 4px 0; border-bottom: 1px solid var(--border); }
        .project-info-row { font-size: 10px; color: var(--text-muted); margin-top: 2px; padding-left: 8px; display: flex; gap: 12px; flex-wrap: wrap; align-items: center; }
        .project-chip { display: inline-flex; align-items: center; gap: 4px; background: rgba(255,255,255,0.04); border: 1px solid var(--border); border-radius: 4px; padding: 1px 6px; font-size: 10px; }
        input[type="number"]::-webkit-inner-spin-button, input[type="number"]::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
        input[type="number"] { -moz-appearance: textfield; }
        .desktop-summary { display: flex; flex-direction: column; gap: 12px; }

        .header-grid { display: grid; grid-template-columns: 1fr 280px; gap: 16px; align-items: start; overflow: visible; }
        .inv-customer-section { overflow: visible; }
        .inv-content-wrapper { overflow: visible; }

        @media (min-width: 1025px) { .desktop-summary { display: flex; flex-direction: column; gap: 12px; } .header-grid { display: grid; grid-template-columns: 1fr 280px; gap: 16px; align-items: start; } .mobile-sticky-summary { display: none !important; } }
        @media (max-width: 1024px) { .header-grid { display: block; } .desktop-summary { display: none !important; } .mobile-sticky-summary { display: flex !important; } .inv-card { padding: 12px; } .inv-input, .inv-select { height: 44px; font-size: 16px; } .inv-btn { padding: 10px 16px; font-size: 14px; } .cust-dropdown { max-height: 180px; } }
        @media (max-width: 640px) { .inv-row { grid-template-columns: 1fr; } }
      `}</style>

      <div className="inv-shell oa-doc">
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
          <BackButton fallbackHref="/dashboard/invoices" className="inv-btn" />
          <div style={{ flex: 1 }}>
            <div className="inv-title">{editId ? "✏️ Edit Sales Invoice" : "🧾 New Sales Invoice"}</div>
            <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{editId ? "Modify invoice details and items" : "Create invoice with full accounting automation"}</div>
          </div>
          <button className="inv-btn" onClick={() => router.push("/dashboard/invoices")}>View List</button>
        </div>

        <SoInvoiceBanner order={so.order} error={so.error} />
        {error && <div className="oa-alert oa-alert-error">{error}</div>}
        {flash && (
          <div id="inv-flash-bar" className="oa-alert oa-alert-success" style={{ flexWrap: "wrap" }}>
            <CheckCircle size={16} /> {flash}
            {savedInvoiceId && !editId && <button className="inv-btn" style={{ marginLeft: 8, borderColor: isDark ? "var(--success-border)" : "var(--success)", color: isDark ? "var(--success)" : "var(--success)" }} onClick={() => router.push(`/dashboard/invoices/${savedInvoiceId}`)}><ExternalLink size={14} /> View Invoice</button>}
            {savedInvoiceId && !editId && <button className="inv-btn" style={{ marginLeft: 8 }} onClick={() => window.location.assign("/dashboard/invoices/new")}>+ New Invoice</button>}
          </div>
        )}

        <div className="inv-content-wrapper">
          <div className="header-grid inv-customer-section">
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="inv-card">
                <EntityPicker
                  entityType="customer"
                  value={selectedCustomer}
                  onChange={(record) => {
                    if (record) {
                      setCustomerId(Number(record.id))
                      setSelectedCustomer(record)
                      applyCustomerTags(record)
                      officer.fromCustomer(record)
                      setCustomerSearch(record.name)
                      setShowCustomerList(false)
                    } else {
                      clearCustomer()
                      officer.fromCustomer(null)
                    }
                  }}
                  label="Customer"
                  required
                />

                <DocCurrencyBox dc={dc} total={grandTotal} />
                <div className="group-label">Dates &amp; reference</div>
                <div className="inv-row">
                  <div><label className="inv-label">Invoice Date *</label><DateField className="inv-input" value={invoiceDate} onChange={e => setInvoiceDate(e.target.value)} /></div>
                  <div><label className="inv-label">Due Date</label><DateField className="inv-input" value={dueDate} onChange={e => setDueDate(e.target.value)} /></div>
                </div>
                <div className="inv-row" style={{ marginTop: 10 }}>
                  <div><label className="inv-label">Reference</label><input className="inv-input" value={reference} onChange={e => setReference(e.target.value)} placeholder="Customer PO #" /></div>
                  {officerOn && !editId && <SalesOfficerField officers={officer.officers} value={officer.officerId} onChange={officer.choose} labelClass="inv-label" inputClass="inv-input" />}
                  <div><label className="inv-label">Notes</label><input className="inv-input" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Additional notes" /></div>
                </div>
                {invOpts.manualNo && (
                  <div className="inv-row" style={{ marginTop: 10 }}>
                    <div><label className="inv-label">{editId ? "Invoice No" : "Invoice No (optional)"}</label><input className="inv-input" value={manualNo} onChange={e => setManualNo(e.target.value)} placeholder={editId ? "Invoice number" : "Leave blank for automatic number"} maxLength={40} /></div>
                  </div>
                )}
              </div>

              <div className="inv-card">
                {showProducts ? (
                  <div>
                    <div style={{ display: "flex", gap: 10, alignItems: "flex-end" }}>
                      <div style={{ flex: 1 }}>
                        <EntityPicker
                          entityType="product"
                          value={null}
                          onChange={(record) => { if (record) addProductItem(record); }}
                          placeholder="Search product…"
                          label="Add Item"
                          clearCacheOnOpen
                          onRecordsRefreshed={handleProductsRefreshed}
                        />
                      </div>
                      <button className="inv-btn" style={{ height: 38, flexShrink: 0 }} onClick={addManualItem}><Plus size={14} /> Manual</button>
                    </div>
                  </div>
                ) : (
                  <div><label className="inv-label">Add Item</label><button className="inv-btn" onClick={addManualItem}><Plus size={14} /> Manual</button></div>
                )}

                {showHistory && lastSelectedProduct && (
                  <div className="price-history">
                    <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                      {lastSelectedProduct.image_path && <img src={lastSelectedProduct.image_path} alt="" style={{ width: 28, height: 28, objectFit: "cover", borderRadius: 4 }} />}
                      <span style={{ fontWeight: 600, fontSize: 12, color: "var(--text)" }}>📋 Price history for {lastSelectedProduct.name}</span>
                      <button style={{ marginLeft: "auto", background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)" }} onClick={() => setShowHistory(false)}><X size={14} /></button>
                    </div>
                    {priceHistory.length > 0 ? priceHistory.map((h: any, i: number) => (
                      <div key={i} className="price-history-item"><span>{h.invoice_no} - {showDate(h.date)}</span><span style={{ fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{fmtRate(h.unit_price)}</span></div>
                    )) : <div style={{ color: "var(--text-muted)", fontSize: 12 }}>No previous sales to this customer</div>}
                  </div>
                )}
              </div>

              {whtShown && (
                <div className="inv-card">
                  <label className="inv-label" style={{ marginBottom: 12 }}>Withholding Tax (customer deducts when paying)</label>
                  <div className="inv-wht-grid">
                    <div>
                      <label className="inv-label">Tax Code</label>
                      <select
                        className="inv-select"
                        value={whtCodeId}
                        onChange={e => {
                          const id = e.target.value
                          setWhtCodeId(id)
                          setWhtManual(false)
                          const tc = whtCodes.find((c: any) => String(c.id) === id)
                          setWhtRate(tc ? Number(tc.rate || 0) : 0)
                          if (!id) setWhtAmount(0)
                        }}
                      >
                        <option value="">No WHT</option>
                        {whtCodes.map((tc: any) => <option key={tc.id} value={String(tc.id)}>{tc.code} ({tc.rate}%{tc.wht_base === "net" ? " on net" : ""})</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="inv-label">Rate %</label>
                      <NumberInput className="inv-input" step="0.01" min="0" value={whtRate} disabled={!whtCodeId}
                        onChange={e => { setWhtRate(Number(e.target.value) || 0); setWhtManual(false) }}
                        style={{ textAlign: "right" }} />
                    </div>
                    <div>
                      <label className="inv-label">Expected WHT{whtCodeId ? (selWhtBase === "net" ? " (on net, before GST)" : " (on gross)") : ""}</label>
                      <NumberInput className="inv-input" step="0.01" min="0" value={whtAmount} disabled={!whtCodeId}
                        onChange={e => { setWhtAmount(Number(e.target.value) || 0); setWhtManual(true) }}
                        style={{ textAlign: "right", fontWeight: 600 }} />
                    </div>
                  </div>
                  {whtEst > 0 && (
                    <div className="inv-wht-result">
                      <span style={{ color: "var(--text-muted)" }}>Expected net receivable after WHT</span>
                      <strong><Cur /> {fmtMoney(round2(grandTotal - whtEst))}</strong>
                    </div>
                  )}
                  <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 8 }}>
                    {whtCodes.length === 0
                      ? "No withholding tax code is set up yet. Add one in Settings → Tax."
                      : "This is only an estimate. The invoice total and accounts are not changed; the actual tax withheld is entered when you record the receipt."}
                  </div>
                </div>
              )}
            </div>

            <div className="desktop-summary">
              <div className="inv-card">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", margin: "0 0 10px" }}><h3 style={{ fontSize: 15, fontWeight: 700, color: "var(--text)", margin: 0 }}>Summary</h3><span style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)", letterSpacing: 0.4 }}>{dc.label}</span></div>
                {totalDiscount > 0 && (
                  <>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--text-muted)", marginBottom: 4 }}><span>Amount</span><span style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(grossAmount)}</span></div>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--text-muted)", marginBottom: 4 }}><span>Discount</span><span style={{ fontVariantNumeric: "tabular-nums" }}>- {fmtMoney(totalDiscount)}</span></div>
                    <div style={{ margin: "6px 0 10px" }}>
                      <label style={{ fontSize: 11, color: "var(--text-muted)", display: "block", marginBottom: 3 }}>Discount account</label>
                      <select className="inv-select" style={{ height: 32, fontSize: 12, width: "100%" }} value={discAcc} onChange={e => setDiscAcc(e.target.value)}>
                        <option value="">{(() => { const d = discAccounts.find((a: any) => a.code === "5108"); return d ? `Default - ${d.code} ${d.name}` : "Default - Discount Allowed (created automatically)" })()}</option>
                        {discAccounts.map((a: any) => <option key={a.id} value={String(a.id)}>{a.code} - {a.name}</option>)}
                      </select>
                    </div>
                  </>
                )}
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 16, fontWeight: 700 }}><span>Total</span><span style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(grandTotal)}</span></div>
                {taxEnabled && totalTaxAmount > 0 && <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}><span>Tax</span><span style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(totalTaxAmount)}</span></div>}
                {whtEst > 0 && <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}><span>WHT (est.)</span><span style={{ fontVariantNumeric: "tabular-nums" }}>- {fmtMoney(whtEst)}</span></div>}
                {hasStockErrors && (
                  <div style={{ marginTop: 8, padding: "6px 10px", background: "var(--danger-bg)", border: "1px solid var(--danger-border)", borderRadius: 6, color: "var(--danger)", fontSize: 11 }}>⚠️ Some items have insufficient stock</div>
                )}
              </div>
              <div className="inv-card">
                <button className="inv-btn inv-btn-primary" style={{ justifyContent: "center", padding: 10, width: "100%" }} onClick={handleSubmit} disabled={saving || hasStockErrors || (!!savedInvoiceId && !editId)}>
                  {saving ? "Posting..." : (savedInvoiceId && !editId) ? "✔ Saved" : editId ? "💾 UPDATE Invoice" : "💾 POST Invoice"}
                </button>
                <button className="inv-btn" style={{ justifyContent: "center", padding: 9, marginTop: 8, width: "100%" }} onClick={handleBeforeSavePdf}><Download size={14} /> PDF Preview</button>
                {selectedCustomer && hasFeature("whatsapp_invoice") && <button className="inv-btn inv-btn-success" style={{ justifyContent: "center", padding: 9, marginTop: 8, width: "100%" }} onClick={handleWhatsAppWithPDF}><Send size={14} /> WhatsApp (PDF)</button>}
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

          <div className="inv-items-section" style={{ marginBottom: 12 }}>
            <div className="items-section-head">
              <span style={{ fontSize: 14, fontWeight: 600, color: "var(--text)" }}>Items</span>
              {items.length > 0 && <span className="items-count">{items.length} item{items.length > 1 ? "s" : ""}</span>}
            </div>
            {items.length === 0 && (
              <div className="inv-card">
                <div className="empty-items">
                  <div className="icon-wrap">
                    <ImageIcon size={20} />
                  </div>
                  <div className="t1">No items added yet</div>
                  <div className="t2">Search for a product above, or add a manual line to start building this invoice.</div>
                </div>
              </div>
            )}
            {items.length > 0 && (
              <div className="inv-card" style={{ padding: "16px 12px" }}>
                <div className="table-scroll-wrap">
                  <div style={{ minWidth: taxEnabled ? '1360px' : '1120px' }}>
                    <div className="inv-item-header">
                      <span className="header-center"></span>
                      <span>Product</span>
                      <span>Description</span>
                      <span className="header-center">Qty</span>
                      <span className="header-right">Price</span>
                      <span className="header-center">Discount</span>
                      {taxEnabled && <span className="header-center">Tax %</span>}
                      <span className="header-right">Total</span>
                      {taxEnabled && <span className="header-right">Tax Amt</span>}
                      <span className="header-right">Cost</span>
                      <span className="header-center"></span>
                    </div>

                    {items.map((item, idx) => {
                      const stockError = stockErrors[idx]
                      const taxBadge = taxEnabled && item.tax_code_id ? `${item.tax_rate}%` : null

                      return (
                        <Fragment key={idx}>
                        <div className="inv-item-row" style={stockError ? { background: "var(--danger-bg)", borderRadius: "6px" } : {}}>
                          <div style={{ display: "flex", justifyContent: "center" }}>
                            <div className="prod-thumb-cell">
                              {item.product_image ? <img src={item.product_image} alt="" /> : <ImageIcon size={13} />}
                            </div>
                          </div>

                          {item.product_id ? (
                            <div className="inv-cell" style={{ paddingLeft: 8 }}>{item.product_name || "—"}</div>
                          ) : (
                            <div>
                              {isNGO ? (
                                <EntityPicker
                                  entityType="project"
                                  value={projects.find(p => p.id === item.project_id) || null}
                                  onChange={(record) => { updateItem(idx, "project_id", record ? Number(record.id) : null); }}
                                  placeholder="— Select Project —"
                                  compact
                                  allowCreate={false}
                                />
                              ) : (
                                <div className="inv-cell" style={{ paddingLeft: 8 }}>—</div>
                              )}
                            </div>
                          )}

                          <input className="inv-input" style={{ height: 32, fontSize: 12 }} value={item.description} onChange={e => updateItem(idx, "description", e.target.value)} placeholder="Description" />
                          <LineCalcInput className="inv-input" style={{ height: 32, fontSize: 12, textAlign: "center", borderColor: stockError ? "var(--danger)" : undefined }} value={lineDisplay(item, "qty")} locked={getLock(item) === "qty"} onChange={v => updateItem(idx, "qty", v)} onLock={() => toggleLineLock(idx, "qty")} />
                          <LineCalcInput className="inv-input" style={{ height: 32, fontSize: 12, textAlign: "right" }} value={lineDisplay(item, "unit_price")} locked={getLock(item) === "rate"} onChange={v => updateItem(idx, "unit_price", v)} onLock={() => toggleLineLock(idx, "rate")} />

                          {discOn ? (
                            <div className="disc-wrapper" title={calcItems[idx] && calcItems[idx].discount_amount > 0 ? `Discount ${fmtMoney(calcItems[idx].discount_amount)} - line after discount ${fmtMoney(calcItems[idx].net_amount)}` : "Discount on this line"}>
                              <select className="inv-select" style={{ height: 32, fontSize: 11, width: 50, flex: "none", padding: "0 2px" }} value={item.discount_type || "amount"} onChange={e => setLineDiscount(idx, { discount_type: e.target.value })}>
                                <option value="amount">{currencySign()}</option>
                                <option value="percent">%</option>
                              </select>
                              <input className="inv-input" inputMode="decimal" style={{ height: 32, fontSize: 12, textAlign: "right", minWidth: 50, flex: 1 }} value={item.discount_value === 0 || item.discount_value == null ? "" : String(item.discount_value)} placeholder="0" onChange={e => setLineDiscount(idx, { discount_type: item.discount_type || "amount", discount_value: e.target.value.replace(/[^0-9.]/g, "") })} />
                              {item.discount_type === "percent" && calcItems[idx] && calcItems[idx].discount_amount > 0 && <span className="disc-note">-{fmtMoney(calcItems[idx].discount_amount)}</span>}
                            </div>
                          ) : (
                            <div className="inv-cell inv-cell-tax" title="Discount is not available on foreign-currency invoices yet">—</div>
                          )}

                          {taxEnabled && (
                            <div className="tax-wrapper">
                              <select className="inv-select" style={{ height: 32, fontSize: 11, flex: 1, minWidth: 60 }} value={item.tax_code_id || ""} onChange={e => updateTax(idx, e.target.value || null)}>
                                <option value="">No Tax</option>
                                {taxCodes.filter((tc: any) => tc.tax_category_code !== "wht" || String(tc.id) === String(item.tax_code_id)).map((tc: any) => <option key={tc.id} value={String(tc.id)}>{tc.code} ({tc.rate}%)</option>)}
                              </select>
                              {taxBadge ? <span className="tax-badge">{taxBadge}</span> : <span className="tax-badge no-tax">No Tax</span>}
                            </div>
                          )}

                          <LineCalcInput className="inv-input" style={{ height: 32, fontSize: 12, textAlign: "right", fontWeight: 600 }} value={lineDisplay(item, "total")} locked={getLock(item) === "total"} onChange={v => updateItem(idx, "total", v)} onLock={() => toggleLineLock(idx, "total")} />

                          {taxEnabled && (
                            <div className="inv-cell inv-cell-tax">
                              {calcItems[idx] && calcItems[idx].tax_amount > 0 ? fmtMoney(calcItems[idx].tax_amount) : "—"}
                            </div>
                          )}

                          <div className="inv-cell inv-cell-cost">
                            {item.product_id ? fmtMoney(item.cost_price * item.qty) : "—"}
                          </div>

                          <button className="delete-btn" onClick={() => removeItem(idx)}><Trash2 size={14} /></button>
                        </div>

                        {stockError && (
                          <div style={{ fontSize: 11, color: "var(--danger)", padding: "2px 0 4px 8px", background: "var(--danger-bg)", borderRadius: "0 0 6px 6px" }}>
                            ⚠️ {stockError}
                          </div>
                        )}

                        {isNGO && !item.product_id && item.project_id && (
                          <div className="project-info-row">
                            <span className="project-chip">📁 {getProjectName(item.project_id)}{item.donor_id && <span style={{ color: "var(--primary)", marginLeft: 4 }}>· 🤝 {getDonorName(item.donor_id)}</span>}</span>
                          </div>
                        )}
                        {tagMode && (
                          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: "2px 8px 8px 8px" }}>
                            <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{tagLabels.location}</span>
                            <div style={{ flex: "1 1 150px", maxWidth: 240, minWidth: 140 }}>
                              <EntityPicker
                                entityType="location"
                                value={locations.find((l: any) => l.id == item.location_id) || null}
                                onChange={(record) => updateItemTag(idx, "location_id", record ? Number(record.id) : null)}
                                placeholder="—"
                                compact
                                allowCreate={false}
                              />
                            </div>
                            <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{tagLabels.activity}</span>
                            <div style={{ flex: "1 1 150px", maxWidth: 240, minWidth: 140 }}>
                              <EntityPicker
                                entityType="activity"
                                value={activities.find((a: any) => a.id == item.activity_id) || null}
                                onChange={(record) => updateItemTag(idx, "activity_id", record ? Number(record.id) : null)}
                                placeholder="—"
                                compact
                                allowCreate={false}
                              />
                            </div>
                          </div>
                        )}
                      </Fragment>
                        )
                      })}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="mobile-sticky-summary">
            <div className="total-left">
              <div className="total-label">Total</div>
              <div className="total-amount" style={{ whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}><CurrencyTag code={dc.label} />{fmtMoney(grandTotal)}</div>
              {taxEnabled && totalTaxAmount > 0 && <div style={{ fontSize: 11, color: "var(--text-muted)" }}>incl. tax {fmtMoney(totalTaxAmount)}</div>}
              {totalDiscount > 0 && <div style={{ fontSize: 11, color: "var(--text-muted)" }}>after discount {fmtMoney(totalDiscount)}</div>}
              {whtEst > 0 && <div style={{ fontSize: 11, color: "var(--text-muted)" }}>WHT est. {fmtMoney(whtEst)}</div>}
              {hasStockErrors && <div style={{ fontSize: 10, color: "var(--danger)" }}>⚠️ Stock issues</div>}
            </div>
            <button className="inv-btn post-btn" onClick={handleSubmit} disabled={saving || hasStockErrors || (!!savedInvoiceId && !editId)}>
              {saving ? "Posting..." : (savedInvoiceId && !editId) ? "✔ Saved" : "POST"}
            </button>
          </div>
        </div>

        {editId && (
          <div className="inv-card" style={{ marginTop: 16 }}>
            <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--text)", marginBottom: 12 }}>📝 Change History</h3>
            <RecordHistory tableName="invoices" recordId={editId} />
          </div>
        )}
      </div>
    </div>
  )
}

export default function Page() {
  return (
    <Suspense fallback={<div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)" }}>Loading invoice form...</div>}>
      <SoInvoiceGate>
        <NewInvoicePageContent />
      </SoInvoiceGate>
    </Suspense>
  )
}
// stage3b-sales-officer
// STAGE-B2
