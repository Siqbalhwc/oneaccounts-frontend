"use client"

import NumberInput from "@/components/NumberInput"
import DateField from "@/components/DateField"
import { currencySign } from "@/lib/baseCurrency"
import { Suspense, useEffect, useMemo, useRef, useState } from "react"
import { useFreshList } from "@/hooks/useFreshList"
import { useCompanyTime } from "@/hooks/useCompanyTime"
import { createBrowserClient } from "@supabase/ssr"
import { useRouter, useSearchParams } from "next/navigation"
import { Plus, Trash2, Upload, X, FileText, ChevronRight } from "lucide-react"
import { useRole } from "@/contexts/RoleContext"
import { usePlan } from "@/contexts/PlanContext"
import { useDocOfficer } from "@/lib/useDocOfficer"
import SalesOfficerField from "@/components/SalesOfficerField"
import { useCompany } from "@/contexts/CompanyContext"
import CurrencyTag from "@/components/CurrencyTag"
import { fmtMoney, round2 } from "@/lib/money"
import { searchMatches } from "@/lib/searchMatch"
import { normBase, whtCodeUsable } from "@/lib/wht"
import { SO_CSS } from "@/lib/salesOrder"
import BackButton from "@/components/BackButton"
import { fmtQty } from "@/lib/format-number"

type Line = {
  key: string
  product_id: number | null
  description: string
  qty: string
  unit_price: string
  tax_code_id: string
  discount_type: string      // "amount" or "percent"
  discount_value: string
}
const newKey = () => Math.random().toString(36).slice(2)
const newLine = (): Line => ({ key: newKey(), product_id: null, description: "", qty: "1", unit_price: "", tax_code_id: "", discount_type: "amount", discount_value: "" })

function SalesOrderFormContent() {
  const { today } = useCompanyTime()
  const router = useRouter()
  const params = useSearchParams()
  const editId = params.get("id")
  const supabase = useMemo(() => createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  ), [])
  const { role } = useRole()
  const { hasFeature, loading: planLoading } = usePlan()
  const { companyId } = useCompany()
  const officerOn = hasFeature("sales_officers")
  const officer = useDocOfficer(supabase, companyId, officerOn)
  useEffect(() => {
    if (!officerOn || !editId || !companyId) return
    supabase.from("sales_orders").select("sales_officer_id").eq("id", Number(editId)).eq("company_id", companyId).maybeSingle()
      .then((r: any) => officer.setDefault(r?.data?.sales_officer_id ?? null))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [officerOn, editId, companyId])
  const canEdit = role === "admin" || role === "accountant"
  const featureOn = hasFeature("sales_orders")
  const taxEnabled = hasFeature("tax_management")

  const [businessType, setBusinessType] = useState<string | null>(null)
  const [customers, setCustomers] = useState<any[]>([])
  const [products, setProducts] = useState<any[]>([])
  const [taxCodes, setTaxCodes] = useState<any[]>([])
  const [loadingOrder, setLoadingOrder] = useState(!!editId)
  const [status, setStatus] = useState("Draft")
  const [soNo, setSoNo] = useState("")

  const [customerId, setCustomerId] = useState<number | null>(null)
  const [customerSearch, setCustomerSearch] = useState("")
  const [showCustomers, setShowCustomers] = useState(false)
  const [orderDate, setOrderDate] = useState(today())
  const [deliveryDate, setDeliveryDate] = useState("")
  const [reference, setReference] = useState("")
  const [notes, setNotes] = useState("")
  const [lines, setLines] = useState<Line[]>([newLine()])
  // Discount Allowed: account the discounts will be posted to when the order is invoiced ("" = default Discount Allowed)
  const [discAcc, setDiscAcc] = useState<string>("")
  const [discAccounts, setDiscAccounts] = useState<any[]>([])
  useEffect(() => {
    if (!companyId) return
    supabase.from("accounts").select("id, code, name").eq("company_id", companyId).eq("type", "Expense").order("code")
      .then(({ data }) => setDiscAccounts(data || []))
  }, [companyId, supabase])
  const [openPicker, setOpenPicker] = useState<string | null>(null)

  const [whtCodeId, setWhtCodeId] = useState("")
  const [whtRate, setWhtRate] = useState(0)
  const [whtAmount, setWhtAmount] = useState(0)
  const [whtManual, setWhtManual] = useState(false)

  const [attachments, setAttachments] = useState<any[]>([])
  const [uploading, setUploading] = useState(false)
  const [tempKey] = useState(() => `so-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  const [requestId] = useState(() => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : null))

  const [avail, setAvail] = useState<Record<number, { on_hand: number; reserved_others: number; available: number }>>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const postingRef = useRef(false)
  const custBoxRef = useRef<HTMLDivElement>(null)

  // ---- load lookups ----
  useEffect(() => {
    if (!companyId) return
    supabase.from("companies").select("business_type").eq("id", companyId).single()
      .then(({ data }) => setBusinessType((data as any)?.business_type || ""))
    supabase.from("customers").select("id, code, old_customer_id, name, phone, currency_code, archived_at, default_sales_officer_id")
      .eq("company_id", companyId).is("deleted_at", null).order("name")
      .then(r => r.data && setCustomers(r.data))
    supabase.from("products").select("id, code, name, alt_name, sale_price, qty_on_hand, default_tax_code_id")
      .eq("company_id", companyId).is("deleted_at", null).order("name")
      .then(r => r.data && setProducts(r.data))
  }, [companyId, supabase])

  useEffect(() => {
    if (!companyId || !taxEnabled) return
    supabase.from("tax_codes")
      .select("id, code, name, rate, tax_category_code, wht_base, is_locked, effective_from, effective_to")
      .eq("company_id", companyId).order("code")
      .then(r => r.data && setTaxCodes(r.data))
  }, [companyId, taxEnabled, supabase])

  // FRESH-LISTS: new customers / products and current stock, without touching the order being typed
  useFreshList(showCustomers || openPicker !== null, () => {
    if (!companyId) return
    supabase.from("customers").select("id, code, old_customer_id, name, phone, currency_code, archived_at, default_sales_officer_id")
      .eq("company_id", companyId).is("deleted_at", null).order("name")
      .then(r => r.data && setCustomers(r.data))
    supabase.from("products").select("id, code, name, alt_name, sale_price, qty_on_hand, default_tax_code_id")
      .eq("company_id", companyId).is("deleted_at", null).order("name")
      .then(r => r.data && setProducts(r.data))
  })

  // ---- load an order for editing ----
  useEffect(() => {
    if (!editId || !companyId) return
    supabase.rpc("get_sales_order", { p_company_id: companyId, p_so_id: Number(editId) }).then(({ data, error: e }) => {
      if (e || !data) { setError(e?.message || "Order not found"); setLoadingOrder(false); return }
      const o = (data as any).order
      setStatus(o.status); setSoNo(o.so_no)
      setCustomerId(o.customer_id)
      setCustomerSearch(((data as any).customer?.name) || "")
      setOrderDate(o.order_date); setDeliveryDate(o.delivery_date || "")
      setReference(o.reference || ""); setNotes(o.notes || "")
      setDiscAcc(o.discount_account_id ? String(o.discount_account_id) : "")
      if (o.wht_tax_code_id) {
        setWhtCodeId(String(o.wht_tax_code_id)); setWhtRate(Number(o.wht_rate || 0))
        setWhtAmount(Number(o.wht_amount || 0)); setWhtManual(true)
      }
      const its = ((data as any).items || []).map((i: any) => ({
        key: newKey(), product_id: i.product_id, description: i.description || i.product_name || "",
        qty: String(i.qty), unit_price: String(i.unit_price), tax_code_id: i.tax_code_id ? String(i.tax_code_id) : "",
        discount_type: i.discount_type === "percent" ? "percent" : "amount",
        discount_value: Number(i.discount_value || 0) > 0 ? String(i.discount_value) : "",
      }))
      setLines(its.length ? its : [newLine()])
      setLoadingOrder(false)
    })
    supabase.rpc("get_sales_order_attachments", { p_company_id: companyId, p_so_id: Number(editId) })
      .then(({ data }) => { if (Array.isArray(data)) setAttachments(data) })
  }, [editId, companyId, supabase])

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (custBoxRef.current && !custBoxRef.current.contains(e.target as Node)) setShowCustomers(false)
      if (!(e.target as HTMLElement).closest?.("[data-picker]")) setOpenPicker(null)
    }
    document.addEventListener("mousedown", onDoc)
    return () => document.removeEventListener("mousedown", onDoc)
  }, [])


  // ---- stock availability (on hand minus what other confirmed orders are holding) ----
  const productKey = lines.map(l => l.product_id || "").filter(Boolean).sort().join(",")
  useEffect(() => {
    if (!companyId || !productKey) { setAvail({}); return }
    const ids = Array.from(new Set(lines.map(l => l.product_id).filter(Boolean))) as number[]
    let alive = true
    const t = setTimeout(() => {
      supabase.rpc("get_sales_order_availability", {
        p_company_id: companyId, p_product_ids: ids, p_exclude_so: editId ? Number(editId) : null,
      }).then(({ data }) => {
        if (!alive || !Array.isArray(data)) return
        const m: Record<number, { on_hand: number; reserved_others: number; available: number }> = {}
        data.forEach((r: any) => { m[r.product_id] = { on_hand: Number(r.on_hand), reserved_others: Number(r.reserved_others), available: Number(r.available) } })
        setAvail(m)
      })
    }, 250)
    return () => { alive = false; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productKey, companyId, editId, supabase])

  // ---- calculations (same rounding as the database and the invoice) ----
  const taxRateOf = (id: string) => Number((taxCodes.find((t: any) => String(t.id) === id) || {}).rate || 0)
  const calc = lines.map(l => {
    const amt = round2(Number(l.qty || 0) * Number(l.unit_price || 0))
    // discount first; tax is worked out on the amount AFTER the discount
    const dv = Math.max(Number(l.discount_value) || 0, 0)
    const disc = l.discount_type === "percent" ? round2(amt * Math.min(dv, 100) / 100) : round2(Math.min(dv, amt))
    const net = round2(amt - disc)
    const tax = taxEnabled && l.tax_code_id ? round2(net * taxRateOf(l.tax_code_id) / 100) : 0
    return { amt, disc, net, tax, total: round2(net + tax) }
  })
  const grossTotal = round2(calc.reduce((s, c) => s + c.amt, 0))
  const discTotal = round2(calc.reduce((s, c) => s + c.disc, 0))
  const subtotal = round2(grossTotal - discTotal)             // after discount, before tax
  const taxTotal = round2(calc.reduce((s, c) => s + c.tax, 0))
  const grandTotal = round2(subtotal + taxTotal)

  const lineTaxCodes = taxCodes.filter((t: any) => t.tax_category_code !== "wht")
  const whtCodes = taxCodes.filter((t: any) => t.tax_category_code === "wht" && (whtCodeUsable(t, orderDate) || String(t.id) === whtCodeId))
  const selWhtBase = normBase((taxCodes.find((t: any) => String(t.id) === whtCodeId) || {}).wht_base)
  useEffect(() => {
    if (!taxEnabled || !whtCodeId || whtManual) return
    setWhtAmount(round2((selWhtBase === "net" ? subtotal : grandTotal) * (whtRate / 100)))
  }, [subtotal, grandTotal, selWhtBase, whtRate, whtCodeId, whtManual, taxEnabled])
  const whtEst = taxEnabled && whtCodeId ? Math.min(round2(whtAmount || 0), grandTotal) : 0

  // stock check: a CONFIRMED order holds its stock, so it cannot be confirmed when stock is short
  const needByProduct: Record<number, number> = {}
  lines.forEach(l => { if (l.product_id) needByProduct[l.product_id] = (needByProduct[l.product_id] || 0) + Number(l.qty || 0) })
  const shortOf = (pid: number): number => {
    const a = avail[pid]
    if (!a) return 0
    const sh = (needByProduct[pid] || 0) - a.available
    return sh > 0.0005 ? round2(sh) : 0
  }
  const anyShort = Object.keys(needByProduct).some(k => shortOf(Number(k)) > 0)
  const stockWarn = (l: Line): string => {
    if (!l.product_id) return ""
    const sh = shortOf(l.product_id)
    if (!sh) return ""
    const a = avail[l.product_id]
    return `Available: ${fmtQty(a.available)}${a.reserved_others > 0 ? ` (${fmtQty(a.reserved_others)} held for other confirmed orders)` : ""}. Ordered ${fmtQty(needByProduct[l.product_id])}, short by ${fmtQty(sh)}.`
  }

  const setLine = (key: string, patch: Partial<Line>) => setLines(ls => ls.map(l => (l.key === key ? { ...l, ...patch } : l)))
  const pickProduct = (key: string, p: any) => {
    setLine(key, {
      product_id: p.id, description: p.name,
      unit_price: String(Number(p.sale_price || 0)),
      tax_code_id: taxEnabled && p.default_tax_code_id ? String(p.default_tax_code_id) : "",
    })
    setOpenPicker(null)
  }

  const pickedCustomer = customers.find(c => c.id === customerId)
  const custMatches = customers.filter(c => !c.archived_at).filter(c => !customerSearch.trim() || searchMatches(customerSearch, c.code, c.old_customer_id, c.name, c.phone)).slice(0, 40)

  // ---- attachments ----
  const addFiles = async (files: FileList | null) => {
    if (!files || !companyId) return
    setUploading(true)
    for (const file of Array.from(files)) {
      const path = `${companyId}/sales_orders/${Date.now()}-${file.name}`
      const { error: upErr } = await supabase.storage.from("attachments").upload(path, file)
      if (upErr) { setError("Upload failed: " + upErr.message); continue }
      const { data: pub } = supabase.storage.from("attachments").getPublicUrl(path)
      const { data: rec, error: insErr } = await supabase.rpc("insert_sales_order_attachment", {
        p_company_id: companyId, p_so_id: editId ? Number(editId) : null, p_temp_key: editId ? null : tempKey,
        p_file_name: file.name, p_file_url: pub.publicUrl, p_file_size: file.size, p_user_email: "system",
      })
      if (insErr) setError(insErr.message)
      else if (rec) setAttachments(prev => [...prev, rec])
    }
    setUploading(false)
  }
  const removeAttachment = async (a: any) => {
    await supabase.rpc("delete_sales_order_attachment", { p_company_id: companyId, p_attachment_id: a.id })
    setAttachments(prev => prev.filter(x => x.id !== a.id))
  }

  // ---- save ----
  const save = async (mode: "draft" | "confirm" | "keep") => {
    if (postingRef.current) return
    setError("")
    if (!customerId) { setError("Please choose a customer."); return }
    if (!orderDate) { setError("Please choose the order date."); return }
    if (deliveryDate && deliveryDate < orderDate) { setError("Delivery date cannot be before the order date."); return }
    if (lines.some(l => !l.product_id && !l.description.trim())) { setError("Choose a product or type a description on every line."); return }
    if (lines.some(l => !(Number(l.qty) > 0))) { setError("Enter a quantity greater than zero on every line."); return }
    if (lines.some(l => l.unit_price === "" || Number(l.unit_price) < 0)) { setError("Enter the rate on every line."); return }
    if (lines.some((l, n) => Number(l.discount_value) > 0 && (l.discount_type === "percent" ? Number(l.discount_value) > 100 : Number(l.discount_value) > calc[n].amt + 0.005))) {
      setError("A discount cannot be more than the line amount."); return
    }
    if (whtCodeId && round2(whtAmount || 0) > grandTotal) { setError("Withholding tax cannot be more than the order total."); return }

    postingRef.current = true; setSaving(true)
    try {
      const { data: u } = await supabase.auth.getUser()
      const email = u.user?.email || "system"
      const items = lines.map((l, n) => ({
        product_id: l.product_id, description: l.description,
        qty: Number(l.qty), unit_price: Number(l.unit_price),
        tax_code_id: taxEnabled && l.tax_code_id ? l.tax_code_id : null,
        ...(calc[n].disc > 0 ? { discount_type: l.discount_type, discount_value: Number(l.discount_value) || 0, discount_account_id: discAcc ? Number(discAcc) : null } : {}),
      }))
      const wht = {
        p_wht_tax_code_id: taxEnabled && whtCodeId ? whtCodeId : null,
        p_wht_rate: taxEnabled && whtCodeId ? whtRate : null,
        p_wht_amount: taxEnabled && whtCodeId ? round2(whtAmount || 0) : 0,
      }
      if (editId) {
        const { data, error: e } = await supabase.rpc("update_sales_order", {
          p_company_id: companyId, p_so_id: Number(editId), p_customer_id: customerId,
          p_order_date: orderDate, p_delivery_date: deliveryDate || null, p_items: items,
          p_reference: reference, p_notes: notes, p_user_email: email,
          p_confirm: mode === "confirm" ? true : mode === "draft" ? false : null, ...wht,
        })
        if (e) { setError(e.message); return }
        { const offErr = await officer.save("sales_order", (data as any).id); if (offErr) window.alert("The order was saved, but the sales officer could not be set: " + offErr) }
        router.push(`/dashboard/sales-orders/${(data as any).id}`)
      } else {
        const { data, error: e } = await supabase.rpc("create_sales_order", {
          p_company_id: companyId, p_customer_id: customerId,
          p_order_date: orderDate, p_delivery_date: deliveryDate || null, p_items: items,
          p_reference: reference, p_notes: notes, p_user_email: email,
          p_confirm: mode === "confirm", ...wht, p_request_id: requestId,
        })
        if (e) { setError(e.message); return }
        const newId = (data as any).id
        if (attachments.length > 0) {
          await supabase.rpc("link_sales_order_attachments", { p_company_id: companyId, p_temp_key: tempKey, p_so_id: newId })
        }
        { const offErr = await officer.save("sales_order", newId, true); if (offErr) window.alert("The order was saved, but the sales officer could not be set: " + offErr) }
        router.push(`/dashboard/sales-orders/${newId}`)
      }
    } catch (err: any) {
      setError(err?.message || "Network error")
    } finally {
      postingRef.current = false; setSaving(false)
    }
  }

  // folded optional sections; they open by themselves when they already hold something
  const [whtOpen, setWhtOpen] = useState(false)
  const [attOpen, setAttOpen] = useState(false)
  useEffect(() => { if (whtCodeId) setWhtOpen(true) }, [whtCodeId])
  useEffect(() => { if (attachments.length > 0) setAttOpen(true) }, [attachments.length])

  // ---- guards ----
  if (planLoading || businessType === null || loadingOrder) {
    return <div className="so-page"><style>{SO_CSS}</style><div className="so-muted" style={{ padding: 24, textAlign: "center" }}>Loading...</div></div>
  }
  if (!featureOn) {
    return <div className="so-page"><style>{SO_CSS}</style><div className="so-card" style={{ textAlign: "center" }}><h3>Sales Orders are not enabled</h3></div></div>
  }
  if (businessType !== "trading") {
    return <div className="so-page"><style>{SO_CSS}</style><div className="so-card" style={{ textAlign: "center" }}><h3>Sales Orders are available for Trading companies</h3></div></div>
  }
  if (!canEdit) {
    return <div className="so-page"><style>{SO_CSS}</style><div className="so-card" style={{ textAlign: "center" }}><h3>You do not have permission to create sales orders</h3></div></div>
  }
  if (editId && status === "Cancelled") {
    return <div className="so-page"><style>{SO_CSS}</style><div className="so-card" style={{ textAlign: "center" }}>
      <h3>{soNo} is cancelled</h3><p className="so-muted" style={{ fontSize: 13 }}>Set it back to Draft from the order page before editing.</p>
      <button className="so-btn" onClick={() => router.push(`/dashboard/sales-orders/${editId}`)}>Back to order</button></div></div>
  }

  const ActionButtons = (
    <>
      {editId ? (
        <>
          <button className="so-btn so-btn-primary so-btn-block" disabled={saving || (status === "Confirmed" && anyShort)} onClick={() => save("keep")}>{saving ? "Saving..." : "Save changes"}</button>
          {status === "Draft" && <button className="so-btn so-btn-block" disabled={saving || anyShort} onClick={() => save("confirm")}>Save and confirm</button>}
        </>
      ) : (
        <>
          <button className="so-btn so-btn-primary so-btn-block" disabled={saving || anyShort} onClick={() => save("confirm")}>{saving ? "Saving..." : "Confirm order"}</button>
          <button className="so-btn so-btn-block" disabled={saving} onClick={() => save("draft")}>Save as draft</button>
        </>
      )}
      <button className="so-btn so-btn-block" disabled={saving} onClick={() => router.push(editId ? `/dashboard/sales-orders/${editId}` : "/dashboard/sales-orders")}>Cancel</button>
    </>
  )

  return (
    <div className="so-page">
      <style>{SO_CSS}{SO_FORM_CSS}</style>
      <div className="so-shell">
        <div className="so-head">
          <div style={{ display: "flex", alignItems: "flex-start", gap: 12, minWidth: 0 }}>
            <BackButton fallbackHref={editId ? `/dashboard/sales-orders/${editId}` : "/dashboard/sales-orders"} className="so-btn" style={{ padding: 0, width: 38, height: 38, minHeight: 38, flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <h1 className="so-title">{editId ? `Edit ${soNo}` : "New Sales Order"}</h1>
              <p className="so-sub">{editId ? "Change the order details and items" : "Choose the customer and the items to sell"}</p>
            </div>
          </div>
        </div>

        {error && <div className="so-alert so-alert-err">{error}</div>}
        {anyShort && <div className="so-alert so-alert-warn">Some items are short of stock. You can save this order as a draft, but it cannot be confirmed until the stock is available. A confirmed order holds its stock for the customer.</div>}

        <div className="so-cols">
          {/* LEFT: the order details */}
          <div>
            <div className="so-card">
              <h3>Order details</h3>
              <div className="so-grid2">
                <div style={{ gridColumn: "1 / -1" }} ref={custBoxRef}>
                  <label className="so-label">Customer</label>
                  <div style={{ position: "relative" }}>
                    <input className="so-input" placeholder="Search customer by name, code, old ID or phone" value={customerSearch}
                      onFocus={() => setShowCustomers(true)}
                      onChange={e => { setCustomerSearch(e.target.value); setCustomerId(null); setShowCustomers(true) }} />
                    {showCustomers && (
                      <div className="so-dd">
                        {custMatches.length === 0 && <div className="so-dd-item so-muted">No customer found</div>}
                        {custMatches.map(c => {
                          const foreign = (c.currency_code || "PKR") !== "PKR"
                          return (
                            <div key={c.id} className="so-dd-item" style={foreign ? { opacity: 0.55, cursor: "not-allowed" } : undefined}
                              onClick={() => { if (foreign) return; setCustomerId(c.id); setCustomerSearch(c.name); setShowCustomers(false); if (!editId) officer.fromCustomer(c) }}>
                              <span><strong>{c.name}</strong> <span className="so-muted">{c.code}{c.old_customer_id ? ` · Old ID: ${c.old_customer_id}` : ""}</span></span>
                              <span className="so-muted">{foreign ? `${c.currency_code} - not supported` : c.phone || ""}</span>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                  {pickedCustomer && <div className="so-muted" style={{ fontSize: 11, marginTop: 4 }}>{pickedCustomer.code}{pickedCustomer.old_customer_id ? ` · Old ID: ${pickedCustomer.old_customer_id}` : ""}</div>}
                </div>
                <div>
                  <label className="so-label">Order date</label>
                  <DateField className="so-input" value={orderDate} onChange={e => setOrderDate(e.target.value)} />
                </div>
                <div>
                  <label className="so-label">Expected delivery</label>
                  <DateField className="so-input" value={deliveryDate} min={orderDate} onChange={e => setDeliveryDate(e.target.value)} />
                </div>
                {officerOn && (
                  <div>
                    <SalesOfficerField officers={officer.officers} value={officer.officerId} onChange={officer.choose} labelClass="so-label" inputClass="so-input" />
                  </div>
                )}
                <div style={officerOn ? undefined : { gridColumn: "1 / -1" }}>
                  <label className="so-label">Customer PO / reference</label>
                  <input className="so-input" value={reference} onChange={e => setReference(e.target.value)} placeholder="Optional" />
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT: summary and actions */}
          <div className="so-side">
            <div className="so-card">
              <h3>Summary <span className="so-muted" style={{ fontWeight: 600 }}><CurrencyTag /></span></h3>
              <div className="so-row"><span className="so-muted">Subtotal</span><span className="so-num">{fmtMoney(grossTotal)}</span></div>
              {discTotal > 0 && <div className="so-row"><span className="so-muted">Discount</span><span className="so-num">- {fmtMoney(discTotal)}</span></div>}
              {taxEnabled && <div className="so-row"><span className="so-muted">Tax</span><span className="so-num">{fmtMoney(taxTotal)}</span></div>}
              <div className="so-row total"><span>Total</span><span className="so-num">{fmtMoney(grandTotal)}</span></div>
              {discTotal > 0 && (
                <div style={{ marginTop: 10 }}>
                  <label className="so-label">Discount account</label>
                  <select className="so-select" value={discAcc} onChange={e => setDiscAcc(e.target.value)}>
                    <option value="">{(() => { const d = discAccounts.find((a: any) => a.code === "5108"); return d ? `Default - ${d.code} ${d.name}` : "Default - Discount Allowed (created automatically)" })()}</option>
                    {discAccounts.map((a: any) => <option key={a.id} value={String(a.id)}>{a.code} - {a.name}</option>)}
                  </select>
                </div>
              )}
              {whtEst > 0 && (
                <>
                  <div className="so-row"><span className="so-muted">WHT (estimate)</span><span className="so-num">- {fmtMoney(whtEst)}</span></div>
                  <div className="so-row"><span className="so-muted">Expected receivable</span><span className="so-num">{fmtMoney(round2(grandTotal - whtEst))}</span></div>
                </>
              )}
            </div>

            <div className="so-actions-desktop" style={{ display: "flex", flexDirection: "column", gap: 8 }}>{ActionButtons}</div>
          </div>
        </div>

        {/* ITEMS: full width */}
        <div className="so-card">
          <h3>Items</h3>
          {lines.map((l, idx) => {
            const warn = stockWarn(l)
            const matches = products.filter(p => !l.description.trim() || searchMatches(l.description, p.code, p.name, p.alt_name)).slice(0, 40)
            return (
              <div key={l.key} className="so-line">
                <div className={`so-line-grid${taxEnabled ? "" : " notax"}`}>
                  <div className="so-span2" style={{ position: "relative" }} data-picker>
                    <label className="so-label">Item</label>
                    <input className="so-input" placeholder="Search product or type a description" value={l.description}
                      onFocus={() => setOpenPicker(l.key)}
                      onChange={e => { setLine(l.key, { description: e.target.value, product_id: null }); setOpenPicker(l.key) }} />
                    {openPicker === l.key && matches.length > 0 && (
                      <div className="so-dd">
                        {matches.map(p => (
                          <div key={p.id} className="so-dd-item" onMouseDown={e => { e.preventDefault(); pickProduct(l.key, p) }}>
                            <span><strong>{p.name}</strong> <span className="so-muted">{p.code}</span></span>
                            <span className="so-muted">Stock {Number(p.qty_on_hand || 0)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="so-label">Qty</label>
                    <input className="so-input so-num" inputMode="decimal" value={l.qty} onChange={e => setLine(l.key, { qty: e.target.value })} />
                  </div>
                  <div>
                    <label className="so-label">Rate</label>
                    <input className="so-input so-num" inputMode="decimal" value={l.unit_price} onChange={e => setLine(l.key, { unit_price: e.target.value })} />
                  </div>
                  <div>
                    <label className="so-label">Discount</label>
                    <div style={{ display: "flex", gap: 4 }}>
                      <select className="so-select" style={{ width: 54, flex: "none", padding: "0 4px" }} value={l.discount_type} onChange={e => setLine(l.key, { discount_type: e.target.value })}>
                        <option value="amount">{currencySign()}</option>
                        <option value="percent">%</option>
                      </select>
                      <input className="so-input so-num" inputMode="decimal" placeholder="0" style={{ minWidth: 0 }} value={l.discount_value}
                        title={calc[idx].disc > 0 ? `Discount ${fmtMoney(calc[idx].disc)}` : "Discount on this line"}
                        onChange={e => setLine(l.key, { discount_value: e.target.value.replace(/[^0-9.]/g, "") })} />
                    </div>
                  </div>
                  {taxEnabled && (
                    <div>
                      <label className="so-label">Tax</label>
                      <select className="so-select" value={l.tax_code_id} onChange={e => setLine(l.key, { tax_code_id: e.target.value })}>
                        <option value="">No tax</option>
                        {lineTaxCodes.map((t: any) => <option key={t.id} value={String(t.id)}>{t.code} ({t.rate}%)</option>)}
                      </select>
                    </div>
                  )}
                  <div>
                    <label className="so-label">Amount</label>
                    <div className="so-input so-num" style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", fontWeight: 700 }}>{fmtMoney(calc[idx].total)}</div>
                  </div>
                  <div>
                    <button className="so-btn" style={{ padding: 0, width: 34 }} aria-label="Remove line" disabled={lines.length === 1}
                      onClick={() => setLines(ls => ls.filter(x => x.key !== l.key))}><Trash2 size={15} /></button>
                  </div>
                </div>
                {warn && <div className="so-alert so-alert-err" style={{ margin: "8px 0 0", padding: "6px 10px", fontSize: 12 }}>{warn}</div>}
              </div>
            )
          })}
          <button className="so-btn" onClick={() => setLines(ls => [...ls, newLine()])}><Plus size={15} /> Add item</button>
        </div>

        <div className="so-lower">
          <div>
            <div className="so-card">
              <h3>Notes</h3>
              <textarea className="so-textarea" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Delivery instructions, terms or internal notes" />
            </div>
          </div>
          <div>
            {taxEnabled && (
              <FoldCard title="Withholding tax" hint={whtEst > 0 ? "Estimated WHT " + fmtMoney(whtEst) : "None"} open={whtOpen} onToggle={() => setWhtOpen(o => !o)}>
                <label className="so-label">Tax code</label>
                <select className="so-select" value={whtCodeId} onChange={e => {
                  const id = e.target.value; setWhtCodeId(id); setWhtManual(false)
                  const tc = whtCodes.find((c: any) => String(c.id) === id)
                  setWhtRate(tc ? Number(tc.rate || 0) : 0)
                  if (!id) setWhtAmount(0)
                }}>
                  <option value="">No WHT</option>
                  {whtCodes.map((t: any) => <option key={t.id} value={String(t.id)}>{t.code} ({t.rate}%{t.wht_base === "net" ? " on net" : ""})</option>)}
                </select>
                <div className="so-grid2" style={{ marginTop: 10 }}>
                  <div>
                    <label className="so-label">Rate %</label>
                    <NumberInput className="so-input so-num" step="0.01" min="0" value={whtRate} disabled={!whtCodeId}
                      onChange={e => { setWhtRate(Number(e.target.value) || 0); setWhtManual(false) }} />
                  </div>
                  <div>
                    <label className="so-label">Expected WHT</label>
                    <NumberInput className="so-input so-num" step="0.01" min="0" value={whtAmount} disabled={!whtCodeId}
                      onChange={e => { setWhtAmount(Number(e.target.value) || 0); setWhtManual(true) }} />
                  </div>
                </div>
                <p className="so-muted" style={{ fontSize: 11, margin: "8px 0 0" }}>
                  Only an estimate. It is copied to the invoice, and the actual tax withheld is entered on the receipt.
                </p>
              </FoldCard>
            )}
            <FoldCard title="Attachments" hint={attachments.length > 0 ? attachments.length + " attached" : "None"} open={attOpen} onToggle={() => setAttOpen(o => !o)}>
              <input id="so-files" type="file" multiple style={{ display: "none" }} onChange={e => { addFiles(e.target.files); e.currentTarget.value = "" }} />
              <label htmlFor="so-files" style={{ display: "block", border: "1.5px dashed var(--border-strong)", borderRadius: 10, padding: 14, textAlign: "center", cursor: "pointer", color: "var(--text-muted)", fontSize: 12 }}>
                <Upload size={18} style={{ display: "block", margin: "0 auto 4px" }} />
                {uploading ? "Uploading..." : "Click to attach customer PO, quotation or other documents"}
              </label>
              {attachments.map(a => (
                <div key={a.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "8px 0", borderBottom: "1px solid var(--border)", fontSize: 13 }}>
                  <a href={a.file_url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--primary)", display: "flex", gap: 6, alignItems: "center", minWidth: 0, overflow: "hidden" }}>
                    <FileText size={14} /> <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.file_name}</span>
                  </a>
                  <button className="so-btn" style={{ padding: 4, minHeight: 28 }} aria-label="Remove attachment" onClick={() => removeAttachment(a)}><X size={14} /></button>
                </div>
              ))}
            </FoldCard>
          </div>
        </div>

        <div className="so-mobilebar">
          <button className="so-btn" disabled={saving} onClick={() => router.push(editId ? `/dashboard/sales-orders/${editId}` : "/dashboard/sales-orders")}>Cancel</button>
          {!editId && <button className="so-btn" disabled={saving} onClick={() => save("draft")}>Draft</button>}
          <button className="so-btn so-btn-primary" disabled={saving || (editId ? (status === "Confirmed" && anyShort) : anyShort)} onClick={() => save(editId ? "keep" : "confirm")}>{saving ? "Saving..." : editId ? "Save" : "Confirm"}</button>
        </div>
      </div>
    </div>
  )
}

// Collapsible card (closed by default) used for the optional Withholding tax and Attachments sections
function FoldCard({ title, hint, open, onToggle, children }: { title: string; hint?: string; open: boolean; onToggle: () => void; children: React.ReactNode }) {
  return (
    <div className="so-card so-fold">
      <button type="button" className="so-fold-head" aria-expanded={open} onClick={onToggle}>
        <ChevronRight size={16} style={{ transform: open ? "rotate(90deg)" : "none", transition: "transform .2s", flexShrink: 0 }} />
        <span>{title}</span>
        {hint && <span className="so-muted so-fold-hint">{hint}</span>}
      </button>
      {open && <div style={{ marginTop: 12 }}>{children}</div>}
    </div>
  )
}

const SO_FORM_CSS = `
  .so-cols { margin-bottom: 16px; }
  /* every line = item on its own full-width row, then the numbers on a flexible row (never wider than the card) */
  .so-page .so-line-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr) minmax(0, 2fr) minmax(0, 1.5fr) minmax(0, 1.4fr) 36px; }
  .so-page .so-line-grid.notax { grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr) minmax(0, 2fr) minmax(0, 1.4fr) 36px; }
  .so-page .so-line-grid > .so-span2 { grid-column: 1 / -1; }
  /* very wide screens: everything on one row */
  @media (min-width: 1600px) {
    .so-page .so-line-grid { grid-template-columns: minmax(240px, 1fr) 100px 130px 190px 150px 140px 36px; }
    .so-page .so-line-grid.notax { grid-template-columns: minmax(240px, 1fr) 100px 130px 190px 140px 36px; }
    .so-page .so-line-grid > .so-span2 { grid-column: auto; }
  }
  .so-fold { padding: 10px 14px; }
  .so-fold-head { display: flex; align-items: center; gap: 8px; width: 100%; background: none; border: none; padding: 4px 0; cursor: pointer; color: var(--text); font-family: inherit; font-size: 14px; font-weight: 700; text-align: left; }
  .so-fold-hint { font-size: 12px; font-weight: 500; margin-left: auto; }
  .so-lower { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }
  @media (max-width: 960px) { .so-page .so-line-grid, .so-page .so-line-grid.notax { grid-template-columns: repeat(2, minmax(0, 1fr)); } .so-lower { grid-template-columns: minmax(0, 1fr); } }
  @media (max-width: 480px) { .so-page .so-line-grid, .so-page .so-line-grid.notax { grid-template-columns: minmax(0, 1fr); } }
`

export default function NewSalesOrderPage() {
  return (
    <Suspense fallback={<div className="so-page"><div className="so-muted" style={{ padding: 24, textAlign: "center" }}>Loading...</div></div>}>
      <SalesOrderFormContent />
    </Suspense>
  )
}
// stage3b-sales-officer
// so-layout-v2
// so-layout-v3
