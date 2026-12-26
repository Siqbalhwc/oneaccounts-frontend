"use client"
import NumberInput from "@/components/NumberInput"
import DateField from "@/components/DateField"
import { Suspense, useState, useEffect } from "react"
import Cur from "@/components/Cur"
import { useCompanyTime } from "@/hooks/useCompanyTime"
import BackButton from "@/components/BackButton"
import { useRouter, useSearchParams } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { Plus, Trash2, CheckCircle } from "lucide-react"
import EntityPicker from "@/components/entity-picker/EntityPicker"
import { applyLineEdit, setLineLock, lineDisplay, getLock, type CalcLock } from "@/lib/line-calc"
import LineCalcInput from "@/components/LineCalcInput"
import { useCompany } from "@/contexts/CompanyContext"
import { round2, fmtMoney } from "@/lib/money"
import { whtCodeUsable } from "@/lib/wht"
import CurrencyTag from "@/components/CurrencyTag"
import { usePlan } from "@/contexts/PlanContext"
import { applyTagNames, getLabelSet, type BusinessType } from "@/lib/labels"

function NewCashPurchasePageContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const editId = searchParams.get("id")
  const isEditMode = !!editId
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const { companyId: ctxCompanyId, countryCode } = useCompany()
  const isPkCompany = countryCode === "PK"
  const [companyId, setCompanyId] = useState("")
  const [loadingEdit, setLoadingEdit] = useState(isEditMode)
  const [editPurchaseNo, setEditPurchaseNo] = useState("")
  const { today } = useCompanyTime()
  const [purchaseDate, setPurchaseDate] = useState(today)
  const [reference, setReference] = useState("")
  const [notes, setNotes] = useState("")

  const [selectedSupplier, setSelectedSupplier] = useState<any>(null)
  const [supplierId, setSupplierId] = useState<number | null>(null)

  const [bankAccounts, setBankAccounts] = useState<any[]>([])
  const [bankAccountId, setBankAccountId] = useState<number | null>(null)

  const [items, setItems] = useState<any[]>([])
  // Optional tags (Trading / Service companies with the "analytic_tags" feature)
  const { hasFeature } = usePlan()
  const taxEnabled = hasFeature("tax_management")
  const [businessType, setBusinessType] = useState("")
  const [tagNames, setTagNames] = useState<{ location: string; activity: string }>({ location: "", activity: "" })
  const [locations, setLocations] = useState<any[]>([])
  const [activities, setActivities] = useState<any[]>([])
  const tagMode = hasFeature("analytic_tags") && businessType !== "" && businessType !== "ngo" && businessType !== "construction"
  const tagLabels = applyTagNames(getLabelSet(businessType as BusinessType), tagNames.location, tagNames.activity)

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [flash, setFlash] = useState<string | null>(null)

  const [allAccounts, setAllAccounts] = useState<any[]>([])
  const [discountAmount, setDiscountAmount] = useState<number | "">(0)
  const [discountAccountId, setDiscountAccountId] = useState<number | null>(null)
  const [selectedDiscountAccount, setSelectedDiscountAccount] = useState<any>(null)
  const [paidOverride, setPaidOverride] = useState<number | null>(null) // null = full net total (default)

  // Withholding tax (only when the tax module is on). Worked out on the amount paid now.
  const [whtTaxCodes, setWhtTaxCodes] = useState<any[]>([])
  const [whtTaxCodeId, setWhtTaxCodeId] = useState<string>("")
  const [whtRate, setWhtRate] = useState<number>(0)
  const [whtManual, setWhtManual] = useState<number | null>(null) // null = rate x amount paid

  // Read-only display for edit mode (discount / payment / WHT are fixed once created; edit only changes the lines)
  const [editDiscount, setEditDiscount] = useState<number>(0)
  const [editPaidTotal, setEditPaidTotal] = useState<number>(0)     // everything settled so far
  const [editPaidAtCreate, setEditPaidAtCreate] = useState<number>(0)
  const [editWht, setEditWht] = useState<number>(0)

  useEffect(() => {
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      const cid = ctxCompanyId || (user?.app_metadata as any)?.company_id
      if (!cid) return
      setCompanyId(cid)
      supabase.from("companies").select("business_type, location_label, activity_label").eq("id", cid).single()
        .then(({ data }) => {
          if (!data) return
          setBusinessType((data as any).business_type || "")
          setTagNames({ location: (data as any).location_label || "", activity: (data as any).activity_label || "" })
        })
      supabase.from("locations").select("id, name").eq("company_id", cid).is("deleted_at", null).order("name")
        .then(r => r.data && setLocations(r.data))
      supabase.from("activities").select("id, name").eq("company_id", cid).is("deleted_at", null).order("name")
        .then(r => r.data && setActivities(r.data))
      const { data: banks } = await supabase
        .from("bank_accounts")
        .select("id, bank_name, account_number")
        .eq("company_id", cid)
        .eq("is_active", true)
      if (banks) setBankAccounts(banks)
      const { data: accts } = await supabase
        .from("accounts")
        .select("id, code, name")
        .eq("company_id", cid)
      if (accts) {
        setAllAccounts(accts)
        // suggest an income account whose name mentions discount (e.g. "Discount Received")
        const suggested = accts.find((a: any) => /discount/i.test(a.name))
        if (suggested) {
          setDiscountAccountId(suggested.id)
          setSelectedDiscountAccount(suggested)
        }
      }
    })
  }, [])

  useEffect(() => {
    if (!taxEnabled || !companyId) return
    supabase.from("tax_codes")
      .select("id, code, name, rate, is_locked, effective_from, effective_to")
      .eq("company_id", companyId)
      .eq("tax_category_code", "wht")
      .order("code")
      .then(r => { if (r.data) setWhtTaxCodes(r.data) })
  }, [taxEnabled, companyId])

  useEffect(() => {
    if (!companyId || !editId) return
    setLoadingEdit(true)
    supabase
      .from("cash_purchases")
      .select("*")
      .eq("id", editId)
      .eq("company_id", companyId)
      .single()
      .then(async ({ data: cp }) => {
        if (!cp) { setError("Cash purchase not found"); setLoadingEdit(false); return }
        // A returned purchase, or one that already has returns, is locked: read-only page instead
        const { count } = await supabase
          .from("cash_purchase_returns")
          .select("id", { count: "exact", head: true })
          .eq("cash_purchase_id", cp.id)
          .eq("company_id", companyId)
          .eq("status", "posted")
        if (cp.status === "returned" || (count || 0) > 0) { router.replace("/dashboard/cash-purchases/" + cp.id); return }

        setEditPurchaseNo(cp.purchase_no)
        setPurchaseDate(cp.date)
        setReference(cp.reference || "")
        setNotes(cp.notes || "")
        setBankAccountId(cp.bank_account_id)
        setEditDiscount(Number(cp.discount_amount || 0))
        setEditPaidTotal(Number(cp.amount_paid ?? 0))
        setEditPaidAtCreate(Number(cp.paid_at_create ?? 0))
        setEditWht(Number(cp.wht_at_create ?? 0))

        if (cp.party_id) {
          const { data: sup } = await supabase.from("suppliers").select("id, name").eq("id", cp.party_id).single()
          if (sup) { setSupplierId(sup.id); setSelectedSupplier(sup) }
        }

        const { data: purchaseItems } = await supabase
          .from("cash_purchase_items")
          .select("*")
          .eq("cash_purchase_id", cp.id)
          .order("id")

        if (purchaseItems && purchaseItems.length > 0) {
          setItems(purchaseItems.map((item: any) => ({
            product_id: item.product_id,
            description: item.description,
            qty: item.qty,
            unit_price: item.unit_price,
            total: item.total,
            unit: "",
            account_id: item.account_id || null,
            location_id: item.location_id || null,
            activity_id: item.activity_id || null,
          })))
        }
        setLoadingEdit(false)
      })
  }, [companyId, editId])

  // Optional tags: fill the supplier's default Location / Activity on lines that have none yet
  const applySupplierTags = (s: any) => {
    if (!tagMode || !s) return
    const loc = s.default_location_id ?? null
    const act = s.default_activity_id ?? null
    if (loc === null && act === null) return
    setItems(prev => prev.map((it: any) => ({ ...it, location_id: it.location_id ?? loc, activity_id: it.activity_id ?? act })))
  }

  const updateItemTag = (idx: number, field: "location_id" | "activity_id", value: number | null) => {
    setItems(prev => prev.map((it: any, i: number) => (i === idx ? { ...it, [field]: value } : it)))
  }

  const addProductItem = (prod: any) => {
    setItems([...items, {
      product_id: prod.id,
      description: prod.code + " - " + prod.name,
      qty: "",
      unit_price: prod.cost_price || 0,
      total: 0,
      unit: prod.unit || "PCS",
      account_id: null,
      location_id: tagMode ? (selectedSupplier?.default_location_id ?? null) : null,
      activity_id: tagMode ? (selectedSupplier?.default_activity_id ?? null) : null,
    }])
  }

  const addManualItem = () => {
    setItems([...items, {
      product_id: null,
      description: "",
      qty: 1,
      unit_price: 0,
      total: 0,
      unit: "",
      account_id: null,
      location_id: tagMode ? (selectedSupplier?.default_location_id ?? null) : null,
      activity_id: tagMode ? (selectedSupplier?.default_activity_id ?? null) : null,
    }])
  }

  const updateItem = (idx: number, field: string, value: any) => {
    const updated = [...items]
    updated[idx] = { ...updated[idx], [field]: value }
    if (field === "qty" || field === "unit_price" || field === "total") {
      updated[idx] = applyLineEdit(updated[idx], field, value)
    }
    setItems(updated)
  }

  const toggleLineLock = (idx: number, lock: CalcLock) => {
    const updated = [...items]
    updated[idx] = setLineLock(updated[idx], lock)
    setItems(updated)
  }

  const removeItem = (idx: number) => setItems(items.filter((_, i) => i !== idx))

  // Rounding policy: every line total is 2 decimals, so the form always agrees with the database
  const totalAmount = round2(items.reduce((s, i) => s + round2(i.total || 0), 0))
  const netTotal = Math.max(0, round2(totalAmount - round2(Number(discountAmount) || 0)))
  const amountPaid = isEditMode
    ? editPaidAtCreate
    : (paidOverride === null ? netTotal : round2(Math.min(Math.max(0, paidOverride), netTotal)))
  // payable created by this purchase (what stays owed to the supplier)
  const dueAmount = isEditMode
    ? Math.max(0, round2((totalAmount - editDiscount) - editPaidAtCreate))
    : Math.max(0, round2(netTotal - amountPaid))
  const whtAmount = isEditMode ? editWht : (whtTaxCodeId ? (whtManual === null ? round2(amountPaid * whtRate / 100) : round2(whtManual)) : 0)
  const cashOut = round2(amountPaid - whtAmount)

  const needsSupplier = dueAmount > 0 && !supplierId
  const needsDiscountAccount = !isEditMode && Number(discountAmount) > 0 && !discountAccountId
  const manualMissingAccount = items.some((i: any) => !i.product_id && !i.account_id)
  const belowPaid = isEditMode && round2(totalAmount - editDiscount) < editPaidTotal
  const whtTooHigh = !isEditMode && whtAmount > amountPaid
  const blocked = saving || loadingEdit || items.length === 0 || needsSupplier || needsDiscountAccount || manualMissingAccount || belowPaid || whtTooHigh

  const handleSubmit = async () => {
    if (items.length === 0) { setError("Add at least one item"); return }
    if (items.some((i: any) => i.qty === "" || !Number(i.qty) || i.unit_price === "")) { setError("Enter Qty and Rate for every item"); return }
    if (manualMissingAccount) { setError("Choose an expense account for every manual line."); return }
    if (!isEditMode && needsDiscountAccount) { setError("A discount account must be selected when a discount is entered."); return }
    if (needsSupplier) { setError("A supplier must be selected when part of the purchase is still payable."); return }
    if (belowPaid) { setError("The total cannot be less than what has already been paid. To send goods back, use Return to Supplier."); return }
    if (whtTooHigh) { setError("Withholding tax cannot be more than the amount paid."); return }
    setSaving(true); setError("")
    try {
      const payloadItems = items.map(i => ({
        product_id: i.product_id || null,
        description: i.description,
        qty: i.qty,
        unit_price: i.unit_price,
        account_id: i.product_id ? null : (i.account_id || null),
        location_id: tagMode ? (i.location_id || null) : null,
        activity_id: tagMode ? (i.activity_id || null) : null,
      }))
      let rpcResult
      if (isEditMode) {
        const { data: { user } } = await supabase.auth.getUser()
        rpcResult = await supabase.rpc("update_cash_purchase_transaction", {
          p_purchase_id: Number(editId),
          p_company_id: companyId,
          p_purchase_date: purchaseDate,
          p_items: payloadItems,
          p_party_id: supplierId,
          p_bank_account_id: bankAccountId,
          p_reference: reference || "",
          p_notes: notes || "",
          p_user_email: user?.email || "system",
        })
      } else {
        const { data: { user } } = await supabase.auth.getUser()
        rpcResult = await supabase.rpc("create_cash_purchase_transaction", {
          p_company_id: companyId,
          p_purchase_date: purchaseDate,
          p_items: payloadItems,
          p_party_id: supplierId,
          p_bank_account_id: bankAccountId,
          p_reference: reference || "",
          p_notes: notes || "",
          p_user_email: user?.email || "system",
          p_discount_amount: round2(Number(discountAmount) || 0),
          p_discount_account_id: Number(discountAmount) > 0 ? discountAccountId : null,
          p_amount_paid: amountPaid,
          p_wht_tax_code_id: taxEnabled && whtTaxCodeId ? whtTaxCodeId : null,
          p_wht_rate: taxEnabled && whtTaxCodeId ? whtRate : 0,
          p_wht_amount: taxEnabled && whtTaxCodeId ? whtAmount : 0,
        })
      }
      const { data, error: rpcError } = rpcResult
      if (rpcError) { setError(rpcError.message || "Failed to save cash purchase"); setSaving(false); return }
      if (!data || !data.success) { setError(data?.error || "Failed to save cash purchase"); setSaving(false); return }

      if (isEditMode) {
        setSaving(false)
        router.push("/dashboard/cash-purchases/" + editId)
        return
      }

      setFlash("Cash purchase " + data.purchase_no + " posted successfully.")
      setItems([])
      setSelectedSupplier(null)
      setSupplierId(null)
      setBankAccountId(null)
      setReference("")
      setNotes("")
      setDiscountAmount(0)
      setPaidOverride(null)
      setWhtTaxCodeId("")
      setWhtRate(0)
      setWhtManual(null)
      setSaving(false)
    } catch (err: any) {
      setError(err.message || "Network error")
      setSaving(false)
    }
  }

  return (
    <div className="cp-page">
      <style>{`
        .cp-page { padding: 20px 16px; overflow: visible; }
        @media (max-width: 480px) { .cp-page { padding: 12px; } }

        .cp-card { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 16px; margin-bottom: 12px; }
        .cp-label { font-size: 12px; font-weight: 600; color: var(--text-muted); margin-bottom: 4px; display: block; }
        .cp-input { width: 100%; height: 38px; padding: 0 10px; border-radius: 6px; border: 1px solid var(--border); background: var(--bg); color: var(--text); font-size: 13px; box-sizing: border-box; }
        .cp-btn { height: 38px; padding: 0 14px; border-radius: 6px; border: 1px solid var(--border); background: var(--card); color: var(--text); font-size: 13px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
        .cp-btn-primary { background: var(--primary); color: #fff; border: none; font-weight: 600; justify-content: center; width: 100%; }
        .cp-btn:disabled { opacity: 0.55; cursor: default; }

        .cp-header-grid { display: grid; grid-template-columns: 1fr 280px; gap: 16px; align-items: start; }
        @media (max-width: 1024px) { .cp-header-grid { display: block; } .cp-desktop-summary { display: none !important; } .cp-mobile-sticky { display: flex !important; } .cp-input, .cp-btn { font-size: 16px; } }
        @media (min-width: 1025px) { .cp-desktop-summary { display: flex; flex-direction: column; gap: 12px; } .cp-mobile-sticky { display: none !important; } }

        .cp-two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
        @media (max-width: 600px) { .cp-two-col { grid-template-columns: 1fr; } }
        .cp-wht-grid { display: grid; grid-template-columns: 1.5fr 0.8fr 1.2fr; gap: 12px; }
        @media (max-width: 600px) { .cp-wht-grid { grid-template-columns: 1fr; } }

        .cp-add-item-row { display: flex; gap: 10px; }
        @media (max-width: 480px) { .cp-add-item-row { flex-direction: column; } .cp-add-item-row .cp-btn { width: 100%; justify-content: center; } }

        .cp-item-header { display: grid; grid-template-columns: 2fr 80px 100px 100px 40px; gap: 8px; font-size: 11px; font-weight: 700; color: var(--text-muted); margin-bottom: 8px; padding-bottom: 8px; border-bottom: 1px solid var(--border); }
        @media (max-width: 640px) { .cp-item-header { display: none; } }

        .cp-item-row { display: grid; grid-template-columns: 2fr 80px 100px 100px 40px; gap: 8px; align-items: center; margin-bottom: 6px; }
        @media (max-width: 640px) {
          .cp-item-row { grid-template-columns: 1fr 1fr; row-gap: 6px; background: var(--bg); border: 1px solid var(--border); border-radius: 8px; padding: 10px; margin-bottom: 10px; }
          .cp-item-row .cp-desc { grid-column: 1 / -1; }
          .cp-item-row .cp-total { grid-column: 1 / -1; }
          .cp-item-row .cp-remove { justify-self: end; }
        }

        .cp-mobile-sticky { display: none; position: sticky; bottom: 0; left: 0; right: 0; background: var(--card); border-top: 1px solid var(--border); padding: 10px 16px; align-items: center; justify-content: space-between; gap: 12px; z-index: 50; margin-top: 16px; }
        @media (max-width: 768px) { .cp-mobile-sticky { bottom: calc(52px + max(8px, env(safe-area-inset-bottom, 0px))); } }
      `}</style>

      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
        <BackButton fallbackHref={isEditMode ? "/dashboard/cash-purchases/" + editId : "/dashboard/cash-purchases"} className="cp-btn" />
        <div>
          <h1 style={{ fontSize: 20, fontWeight: 800, color: "var(--text)", margin: 0 }}>
            {isEditMode ? "Edit Cash Purchase" + (editPurchaseNo ? " " + editPurchaseNo : "") : "New Cash Purchase"}
          </h1>
          <p style={{ color: "var(--text-muted)", fontSize: 13, margin: 0 }}>
            {isEditMode ? "Saving will reverse the original entry and post a corrected one." : "Pay immediately against a purchase of goods or expenses"}
          </p>
        </div>
      </div>

      {loadingEdit && <div style={{ color: "var(--text-muted)", fontSize: 13, marginBottom: 12 }}>Loading cash purchase...</div>}

      {error && <div style={{ background: "var(--card)", color: "#FCA5A5", padding: "10px 14px", borderRadius: 8, marginBottom: 12, fontSize: 13, border: "1px solid #FECACA" }}>{error}</div>}
      {flash && <div style={{ background: "var(--card)", border: "1px solid #065F46", color: "#6EE7B7", padding: "10px 14px", borderRadius: 8, marginBottom: 12, fontSize: 13, display: "flex", alignItems: "center", gap: 8 }}><CheckCircle size={16} /> {flash}</div>}

      <div className="cp-header-grid">
        <div>
          <div className="cp-card">
            <div style={{ marginBottom: 14 }}>
              <label className="cp-label">Supplier (optional - walk-in if blank)</label>
              <EntityPicker
                entityType="supplier"
                value={selectedSupplier}
                onChange={(record: any) => {
                  if (record) { setSupplierId(Number(record.id)); setSelectedSupplier(record); applySupplierTags(record) }
                  else { setSupplierId(null); setSelectedSupplier(null) }
                }}
                label=""
              />
            </div>

            <div className="cp-two-col" style={{ marginBottom: 14 }}>
              <div>
                <label className="cp-label">Purchase Date</label>
                <DateField className="cp-input" value={purchaseDate} onChange={e => setPurchaseDate(e.target.value)} />
              </div>
              <div>
                <label className="cp-label">Pay From</label>
                <select className="cp-input" value={bankAccountId ?? ""} onChange={e => setBankAccountId(e.target.value ? Number(e.target.value) : null)}>
                  <option value="">Cash in Hand (default)</option>
                  {bankAccounts.map((b: any) => (
                    <option key={b.id} value={b.id}>{b.bank_name}{b.account_number ? " - " + b.account_number : ""}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="cp-two-col">
              <div>
                <label className="cp-label">Reference</label>
                <input className="cp-input" value={reference} onChange={e => setReference(e.target.value)} placeholder="Optional reference" />
              </div>
              <div>
                <label className="cp-label">Notes</label>
                <input className="cp-input" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Optional notes" />
              </div>
            </div>
          </div>

          <div className="cp-card">
            <label className="cp-label">Add Item</label>
            <div className="cp-add-item-row">
              <div style={{ flex: 1 }}>
                <EntityPicker
                  entityType="product"
                  value={null}
                  onChange={(record: any) => { if (record) addProductItem(record) }}
                  placeholder="Search product..."
                  label=""
                  clearCacheOnOpen
                />
              </div>
              <button className="cp-btn" onClick={addManualItem}><Plus size={14} /> Manual (expense)</button>
            </div>
          </div>

          {items.length > 0 && (
            <div className="cp-card">
              <div className="cp-item-header">
                <span>Description</span>
                <span style={{ textAlign: "center" }}>Qty</span>
                <span style={{ textAlign: "right" }}>Rate</span>
                <span style={{ textAlign: "right" }}>Total</span>
                <span></span>
              </div>
              {items.map((item, idx) => (
                <div key={idx}>
                  <div className="cp-item-row">
                    <input className="cp-input cp-desc" style={{ height: 34 }} value={item.description} onChange={e => updateItem(idx, "description", e.target.value)} placeholder="Description" />
                    <LineCalcInput className="cp-input" style={{ height: 34, textAlign: "center" }} value={lineDisplay(item, "qty")} locked={getLock(item) === "qty"} onChange={v => updateItem(idx, "qty", v)} onLock={() => toggleLineLock(idx, "qty")} />
                    <LineCalcInput className="cp-input" style={{ height: 34, textAlign: "right" }} value={lineDisplay(item, "unit_price")} locked={getLock(item) === "rate"} onChange={v => updateItem(idx, "unit_price", v)} onLock={() => toggleLineLock(idx, "rate")} />
                    <LineCalcInput className="cp-input cp-total" style={{ height: 34, textAlign: "right", fontWeight: 600 }} value={lineDisplay(item, "total")} locked={getLock(item) === "total"} onChange={v => updateItem(idx, "total", v)} onLock={() => toggleLineLock(idx, "total")} />
                    <button className="cp-remove" style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)" }} onClick={() => removeItem(idx)}><Trash2 size={14} /></button>
                  </div>

                  {!item.product_id && (
                    <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: "0 4px 8px 4px" }}>
                      <span style={{ fontSize: 11, color: item.account_id ? "var(--text-muted)" : "#EF4444", fontWeight: 600 }}>Expense account</span>
                      <div style={{ flex: "1 1 220px", maxWidth: 360, minWidth: 180 }}>
                        <EntityPicker
                          entityType="account"
                          value={allAccounts.find((a: any) => a.id == item.account_id) || null}
                          onChange={(record: any) => updateItem(idx, "account_id", record ? Number(record.id) : null)}
                          placeholder="Select expense account..."
                          compact
                          allowCreate={false}
                        />
                      </div>
                    </div>
                  )}

                  {tagMode && (
                    <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: "0 4px 8px 4px" }}>
                      <span style={{ fontSize: 11, color: "var(--text-muted)" }}>{tagLabels.location}</span>
                      <div style={{ flex: "1 1 140px", maxWidth: 230, minWidth: 130 }}>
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
                      <div style={{ flex: "1 1 140px", maxWidth: 230, minWidth: 130 }}>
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
                </div>
              ))}
              {manualMissingAccount && (
                <div style={{ fontSize: 12, color: "#EF4444", marginTop: 4 }}>Choose an expense account for each manual line (stock items go to Inventory automatically).</div>
              )}
            </div>
          )}

          {!isEditMode && (
            <div className="cp-card">
              <label className="cp-label">Discount Received &amp; Payment Made</label>
              <div className="cp-two-col" style={{ marginBottom: Number(discountAmount) ? 10 : 0 }}>
                <div>
                  <label className="cp-label" style={{ fontWeight: 400 }}>Discount Received</label>
                  <NumberInput
                    className="cp-input"
                    inputMode="decimal" min={0} step="0.01"
                    value={discountAmount}
                    onChange={e => setDiscountAmount(e.target.value === "" ? "" : Number(e.target.value))}
                    placeholder="0"
                  />
                </div>
                {Number(discountAmount) > 0 && (
                  <div>
                    <label className="cp-label" style={{ fontWeight: 400 }}>Discount Account (income)</label>
                    <EntityPicker
                      entityType="account"
                      value={selectedDiscountAccount}
                      onChange={(record: any) => {
                        setDiscountAccountId(record ? Number(record.id) : null)
                        setSelectedDiscountAccount(record)
                      }}
                      placeholder="Select GL account..."
                      compact
                      allowCreate={false}
                    />
                  </div>
                )}
              </div>

              <div style={{ marginTop: 14 }}>
                <label className="cp-label" style={{ fontWeight: 400 }}>Amount Paid Now (defaults to full net amount)</label>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <NumberInput
                    className="cp-input"
                    inputMode="decimal" min={0} step="0.01" max={netTotal}
                    value={paidOverride === null ? netTotal : paidOverride}
                    onChange={e => setPaidOverride(e.target.value === "" ? 0 : Number(e.target.value))}
                  />
                  {paidOverride !== null && (
                    <button type="button" className="cp-btn" onClick={() => setPaidOverride(null)}>Full</button>
                  )}
                </div>
              </div>

              {dueAmount > 0 && (
                <div style={{ marginTop: 10, padding: "8px 10px", background: "rgba(245,158,11,0.1)", border: "1px solid rgba(245,158,11,0.25)", borderRadius: 6, color: "#F59E0B", fontSize: 12 }}>
                  Balance of <Cur /> {fmtMoney(dueAmount)} will remain payable to the supplier.
                  {needsSupplier && " A supplier must be selected to save a part-paid purchase."}
                </div>
              )}
            </div>
          )}

          {!isEditMode && taxEnabled && isPkCompany && (
            <div className="cp-card">
              <label className="cp-label">Withholding Tax (WHT) on the amount paid now</label>
              <div className="cp-wht-grid">
                <div>
                  <label className="cp-label" style={{ fontWeight: 400 }}>Tax Code</label>
                  <select
                    className="cp-input"
                    value={whtTaxCodeId}
                    onChange={e => {
                      const id = e.target.value
                      setWhtTaxCodeId(id)
                      setWhtManual(null)
                      const tc = whtTaxCodes.find(t => t.id === id)
                      setWhtRate(tc ? Number(tc.rate) : 0)
                    }}
                  >
                    <option value="">No WHT</option>
                    {whtTaxCodes.filter((t: any) => whtCodeUsable(t, purchaseDate) || t.id === whtTaxCodeId).map(tc => (
                      <option key={tc.id} value={tc.id}>{tc.code} ({tc.rate}%)</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="cp-label" style={{ fontWeight: 400 }}>Rate %</label>
                  <NumberInput
                    className="cp-input" inputMode="decimal" step="0.01" min={0} max={100}
                    value={whtRate}
                    disabled={!whtTaxCodeId}
                    onChange={e => { setWhtRate(Number(e.target.value)); setWhtManual(null) }}
                    style={{ textAlign: "right" }}
                  />
                </div>
                <div>
                  <label className="cp-label" style={{ fontWeight: 400 }}>Amount Deducted</label>
                  <NumberInput
                    className="cp-input" inputMode="decimal" step="0.01" min={0}
                    value={whtAmount}
                    disabled={!whtTaxCodeId}
                    onChange={e => setWhtManual(e.target.value === "" ? 0 : Number(e.target.value))}
                    style={{ textAlign: "right", fontWeight: 600 }}
                  />
                </div>
              </div>
              {whtAmount > 0 && (
                <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px dashed var(--border)", display: "flex", justifyContent: "space-between", alignItems: "baseline", fontSize: 13 }}>
                  <span style={{ color: "var(--text-muted)" }}>Cash / bank actually paid out</span>
                  <strong style={{ fontSize: 15, fontVariantNumeric: "tabular-nums" }}><Cur /> {fmtMoney(cashOut)}</strong>
                </div>
              )}
              {whtTooHigh && <div style={{ fontSize: 12, color: "#EF4444", marginTop: 6 }}>Withholding tax cannot be more than the amount paid.</div>}
              <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 8 }}>
                WHT on later balance payments starts at the same rate; you can change the rate or make a payment exempt when you pay.
              </div>
            </div>
          )}

          {isEditMode && (
            <div className="cp-card">
              <label className="cp-label">Discount &amp; Payment (fixed at creation - not editable here) <span style={{ fontWeight: 500 }}>· amounts in <Cur /></span></label>
              <div style={{ fontSize: 13, color: "var(--text-muted)", lineHeight: 1.8 }}>
                {editDiscount > 0 && <div>Discount received: {fmtMoney(editDiscount)}</div>}
                <div>Paid when purchased: {fmtMoney(editPaidAtCreate)}{editWht > 0 ? ` (withholding tax ${fmtMoney(editWht)})` : ""}</div>
                {editPaidTotal > editPaidAtCreate && <div>Paid later: {fmtMoney(round2(editPaidTotal - editPaidAtCreate))}</div>}
                <div>Still payable after this edit: {fmtMoney(Math.max(0, round2((totalAmount - editDiscount) - editPaidTotal)))}</div>
              </div>
              {belowPaid && <div style={{ fontSize: 12, color: "#EF4444", marginTop: 6 }}>The total cannot be less than what has already been paid ({fmtMoney(editPaidTotal)}). To send goods back, use Return to Supplier.</div>}
            </div>
          )}

          <div className="cp-mobile-sticky">
            <div>
              <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{!isEditMode && dueAmount > 0 ? "Payable" : (isEditMode ? "Total" : "Net")}</div>
              <div style={{ fontSize: 16, fontWeight: 800, color: "var(--text)", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>
                <CurrencyTag />{fmtMoney(!isEditMode && dueAmount > 0 ? dueAmount : (isEditMode ? totalAmount : netTotal))}
              </div>
            </div>
            <button className="cp-btn cp-btn-primary" style={{ width: "auto", padding: "0 20px" }} onClick={handleSubmit} disabled={blocked}>
              {saving ? "..." : (isEditMode ? "Update" : "Post")}
            </button>
          </div>
        </div>

        <div className="cp-desktop-summary">
          <div className="cp-card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", margin: "0 0 10px" }}>
              <h3 style={{ fontSize: 15, fontWeight: 700, color: "var(--text)", margin: 0 }}>Summary</h3>
              <span style={{ fontSize: 11, fontWeight: 600, color: "var(--text-muted)", letterSpacing: 0.4 }}><Cur /></span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}>
              <span>Total</span>
              <span style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(totalAmount)}</span>
            </div>
            {(isEditMode ? editDiscount : Number(discountAmount)) > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--text-muted)", marginTop: 4 }}>
                <span>Discount received</span>
                <span style={{ fontVariantNumeric: "tabular-nums" }}>− {fmtMoney(isEditMode ? editDiscount : discountAmount)}</span>
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, fontWeight: 600, marginTop: 4, paddingTop: 8, borderTop: "1px solid var(--border)" }}>
              <span>Net Total</span>
              <span style={{ fontSize: 16, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{fmtMoney(isEditMode ? Math.max(0, round2(totalAmount - editDiscount)) : netTotal)}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--text-muted)", marginTop: 4 }}>
              <span>Paid</span>
              <span style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(amountPaid)}</span>
            </div>
            {whtAmount > 0 && (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--text-muted)", marginTop: 4 }}>
                  <span>of which WHT</span>
                  <span style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(whtAmount)}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--text-muted)", marginTop: 4 }}>
                  <span>Cash / bank out</span>
                  <span style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(cashOut)}</span>
                </div>
              </>
            )}
            {dueAmount > 0 && (
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "#F59E0B", fontWeight: 600, marginTop: 4 }}>
                <span>Payable</span>
                <span style={{ fontVariantNumeric: "tabular-nums" }}>{fmtMoney(dueAmount)}</span>
              </div>
            )}
          </div>
          <div className="cp-card">
            <button className="cp-btn cp-btn-primary" onClick={handleSubmit} disabled={blocked}>
              {saving ? (isEditMode ? "Updating..." : "Posting...") : (isEditMode ? "Update Cash Purchase" : "Post Cash Purchase")}
            </button>
          </div>
        </div>
      </div>

    </div>
  )
}

export default function NewCashPurchasePage() {
  return (
    <Suspense fallback={<div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)" }}>Loading cash purchase form...</div>}>
      <NewCashPurchasePageContent />
    </Suspense>
  )
}
