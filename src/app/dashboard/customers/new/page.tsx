"use client"

import { useDocLabels } from "@/hooks/useDocLabels"
import { phoneInfo, nationalDigits } from "@/lib/phone"
import { useCompany } from "@/contexts/CompanyContext"
import { useState, useEffect } from "react"
import Cur from "@/components/Cur"
import BackButton from "@/components/BackButton"
import { useRouter, useSearchParams } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { Plus, CheckCircle } from "lucide-react"
import { usePlan } from "@/contexts/PlanContext"
import { useCurrencies, localToday } from "@/lib/useCurrencies"
import PartyCurrencyFields from "@/components/PartyCurrencyFields"
import { nextCodeFrom, focusFirstField } from "@/lib/saveAndStay"
import RecordHistory from "@/components/RecordHistory"

const COUNTRY_CODES = [
  { code: "+92", label: "🇵🇰 +92" },
  { code: "+880", label: "🇧🇩 +880" },
  { code: "+1",  label: "🇺🇸 +1" },
  { code: "+44", label: "🇬🇧 +44" },
  { code: "+971",label: "🇦🇪 +971" },
  { code: "+966",label: "🇸🇦 +966" },
  { code: "+91", label: "🇮🇳 +91" },
  { code: "+86", label: "🇨🇳 +86" },
  { code: "+81", label: "🇯🇵 +81" },
  { code: "+49", label: "🇩🇪 +49" },
  { code: "+33", label: "🇫🇷 +33" },
  { code: "+61", label: "🇦🇺 +61" },
  { code: "+27", label: "🇿🇦 +27" },
]

const PHONE_LENGTHS: Record<string, number> = {
  "+92": 10, "+880": 10, "+1": 10, "+44": 10, "+971": 9,
  "+966": 9, "+91": 10, "+86": 11, "+81": 10,
  "+49": 10, "+33": 9, "+61": 9, "+27": 9,
}

const PAYMENT_TERMS = ["Due on Receipt", "Net 7", "Net 15", "Net 30", "Net 60"]

export default function NewCustomerPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const editId = searchParams.get("id")

  const homeCountry = useCompany().countryCode
  const dl = useDocLabels() // STAGE-B
  const isPkCompany = homeCountry === "PK"   // Pakistan-only tax items
  const homePhone = phoneInfo(homeCountry)
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const [companyId, setCompanyId] = useState("")
  const [customerName, setCustomerName] = useState("")
  const [customerCode, setCustomerCode] = useState("")
  const [oldCustomerId, setOldCustomerId] = useState("")
  const [countryCode, setCountryCode] = useState(homePhone.dial)
  const [phoneNumber, setPhoneNumber] = useState("")
  const [email, setEmail] = useState("")
  const [address, setAddress] = useState("")
  const [ntn, setNtn] = useState("")
  const [strn, setStrn] = useState("")
  const [openingBalance, setOpeningBalance] = useState("0")
  const [openingDate, setOpeningDate] = useState(localToday())
  const [paymentTerms, setPaymentTerms] = useState("Net 15")
  // Multi-Currency (only visible when the feature is switched on)
  const mc = useCurrencies(companyId)
  const [currencyCode, setCurrencyCode] = useState("PKR")
  const [openingRate, setOpeningRate] = useState("")
  const [storedOpeningPkr, setStoredOpeningPkr] = useState(0)
  const isForeign = currencyCode !== "PKR"
  // Optional tags (Trading / Service companies with the "analytic_tags" feature)
  const { hasFeature } = usePlan()
  const [tagBusinessType, setTagBusinessType] = useState("")
  const [tagNames, setTagNames] = useState<{ location: string; activity: string }>({ location: "", activity: "" })
  const [tagLocations, setTagLocations] = useState<any[]>([])
  const [tagActivities, setTagActivities] = useState<any[]>([])
  const [defaultLocationId, setDefaultLocationId] = useState<number | null>(null)
  const [defaultActivityId, setDefaultActivityId] = useState<number | null>(null)
  // Sales Officer (optional feature "sales_officers")
  const [officers, setOfficers] = useState<any[]>([])
  const [defaultOfficerId, setDefaultOfficerId] = useState<number | null>(null)
  const [addingOfficer, setAddingOfficer] = useState(false)
  const [newOfficerName, setNewOfficerName] = useState("")
  const addOfficer = async () => {
    const nm = newOfficerName.trim()
    if (!nm) return
    const dup = officers.find(o => String(o.name).trim().toLowerCase() === nm.toLowerCase())
    if (dup) { setDefaultOfficerId(dup.id); setAddingOfficer(false); setNewOfficerName(""); return }
    const { data, error: addErr } = await supabase.from("sales_officers").insert({ company_id: companyId, name: nm }).select("id, name, is_active").single()
    if (addErr || !data) { setError(addErr?.message || "Could not add the sales officer"); return }
    setOfficers(prev => [...prev, data].sort((a, b) => String(a.name).localeCompare(String(b.name))))
    setDefaultOfficerId((data as any).id)
    setAddingOfficer(false)
    setNewOfficerName("")
  }
  const tagMode = hasFeature("analytic_tags") && tagBusinessType !== "" && tagBusinessType !== "ngo" && tagBusinessType !== "construction"
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [flash, setFlash] = useState<string | null>(null)

  const [phoneError, setPhoneError] = useState("")   // ✅ inline phone error

  const [totalCustomers, setTotalCustomers] = useState(0)
  const [totalReceivables, setTotalReceivables] = useState(0)

  useEffect(() => {
    const init = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      const cid = (user?.app_metadata as any)?.company_id
      if (!cid) return
      setCompanyId(cid)

      supabase.from("companies").select("business_type, location_label, activity_label").eq("id", cid).single()
        .then(({ data }) => {
          if (!data) return
          setTagBusinessType((data as any).business_type || "")
          setTagNames({ location: (data as any).location_label || "", activity: (data as any).activity_label || "" })
        })
      supabase.from("locations").select("id, name").eq("company_id", cid).is("deleted_at", null).order("name")
        .then(r => r.data && setTagLocations(r.data))
      supabase.from("activities").select("id, name").eq("company_id", cid).is("deleted_at", null).order("name")
        .then(r => r.data && setTagActivities(r.data))
      supabase.from("sales_officers").select("id, name, is_active").eq("company_id", cid).is("deleted_at", null).order("name")
        .then(r => r.data && setOfficers(r.data))

      const { data: summary } = await supabase
        .from("customers")
        .select("balance")
        .eq("company_id", cid)
        .is("deleted_at", null)

      if (summary) {
        setTotalCustomers(summary.length)
        setTotalReceivables(summary.reduce((s, c) => s + (c.balance || 0), 0))
      }

      if (editId) {
        const { data: customer } = await supabase
          .from("customers")
          .select("*")
          .eq("id", editId)
          .eq("company_id", cid)
          .single()

        if (customer) {
          setCustomerCode(customer.code)
          setOldCustomerId(customer.old_customer_id || "")
          setCustomerName(customer.name)
          const fullPhone = customer.phone || ""
          const matchedCode = COUNTRY_CODES.slice().sort((a, b) => b.code.length - a.code.length).find(c => fullPhone.startsWith(c.code))
          if (matchedCode) {
            setCountryCode(matchedCode.code)
            setPhoneNumber(fullPhone.slice(matchedCode.code.length).trim())
          } else {
            setPhoneNumber(fullPhone)
          }
          setEmail(customer.email || "")
          setAddress(customer.address || "")
          setNtn(customer.ntn || "")
          setStrn(customer.strn || "")
          setOpeningBalance(String(customer.opening_balance || 0)); setOpeningDate(customer.opening_date || "")
          setPaymentTerms(customer.payment_terms || "Net 15")
          setCurrencyCode(customer.currency_code || "PKR")
          setOpeningRate(customer.opening_rate ? String(customer.opening_rate) : "")
          setStoredOpeningPkr(Number(customer.opening_balance) || 0)
          if (customer.currency_code && customer.currency_code !== "PKR" && customer.opening_fc !== null && customer.opening_fc !== undefined) setOpeningBalance(String(customer.opening_fc))
          setDefaultLocationId((customer as any).default_location_id ?? null)
          setDefaultActivityId((customer as any).default_activity_id ?? null)
          setDefaultOfficerId((customer as any).default_sales_officer_id ?? null)
        }
      } else {
        const { data: nextCode, error: codeErr } = await supabase.rpc("next_party_code", { p_company_id: cid, p_kind: "customer" })
        if (codeErr || !nextCode) setError("Could not create the customer code. Please reload the page.")
        else setCustomerCode(nextCode as string)
      }
    }

    init()
  }, [editId])

  // Clear phone error when user retypes
  const handlePhoneChange = (value: string) => {
    setPhoneNumber(value)
    setPhoneError("")
  }

  const handleSubmit = async () => {
    setPhoneError("")
    if (!companyId) { setError("Company not loaded"); return }
    if (!customerName.trim()) { setError("Customer name is required"); return }

    // Phone required check
    if (!phoneNumber.trim()) {
      const msg = "Phone number is required"
      setPhoneError(msg)
      setError(msg)
      return
    }

    // Phone length validation
    const digitsOnly = nationalDigits(phoneNumber, countryCode)
    const expectedLength = PHONE_LENGTHS[countryCode]
    if (expectedLength && digitsOnly.length !== expectedLength) {
      const msg = `Must be ${expectedLength} digits for ${countryCode}. Currently ${digitsOnly.length} digits.`
      setPhoneError(msg)
      setError(msg)
      return
    }

    setLoading(true)
    setError("")

    const fullPhone = countryCode + nationalDigits(phoneNumber, countryCode)
    const fcAmount = parseFloat(openingBalance || "0")
    const rateNum = parseFloat(openingRate || "0")
    if (isForeign && !editId && fcAmount !== 0 && !(rateNum > 0)) {
      setError("Enter the exchange rate for the opening balance")
      setLoading(false)
      return
    }
    if (!editId && fcAmount !== 0 && !openingDate) {
      setError("Select the opening balance date")
      setLoading(false)
      return
    }
    const balance = isForeign
      ? (editId ? storedOpeningPkr : Math.round(fcAmount * rateNum * 100) / 100)
      : parseFloat(openingBalance || "0")

    if (editId) {
      try {
        const response = await fetch("/api/customers", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: editId,
            code: customerCode,
            old_customer_id: oldCustomerId.trim() || null,
            name: customerName.trim(),
            phone: fullPhone || null,
            email: email.trim() || null,
            address: address.trim() || null,
            ...(hasFeature("show_ntn_strn") ? { ntn: ntn.trim() || null, strn: strn.trim() || null } : {}),
            country_code: countryCode,
            payment_terms: paymentTerms,
            opening_balance: balance,
            opening_date: balance !== 0 ? (openingDate || null) : null,
            ...(tagMode ? { default_location_id: defaultLocationId, default_activity_id: defaultActivityId } : {}),
            ...(hasFeature("sales_officers") ? { default_sales_officer_id: defaultOfficerId } : {}),
          }),
        })

        const data = await response.json()
        if (!response.ok || !data.success) {
          throw new Error(data.error || "Update failed")
        }

        setFlash(`✅ Customer ${customerCode} updated!`)
        setTimeout(() => router.push("/dashboard/customers"), 1500)
      } catch (err: any) {
        setError(err.message)
      } finally {
        setLoading(false)
      }
      return
    }

    const { data: { user } } = await supabase.auth.getUser()
    const userEmail = user?.email || "system"

    const { data, error: insertErr } = await supabase
      .from("customers")
      .insert({
        company_id: companyId,
        code: customerCode,
        ...(oldCustomerId.trim() ? { old_customer_id: oldCustomerId.trim() } : {}),
        name: customerName.trim(),
        phone: fullPhone || null,
        email: email.trim() || null,
        address: address.trim() || null,
        ...(hasFeature("show_ntn_strn") ? { ntn: ntn.trim() || null, strn: strn.trim() || null } : {}),
        balance: balance,
        opening_balance: balance,
        opening_date: balance !== 0 ? openingDate : null,
        payment_terms: paymentTerms,
        ...(isForeign ? { currency_code: currencyCode, opening_fc: fcAmount !== 0 ? fcAmount : null, opening_rate: fcAmount !== 0 ? rateNum : null } : {}),
        ...(tagMode ? { default_location_id: defaultLocationId, default_activity_id: defaultActivityId } : {}),
        ...(hasFeature("sales_officers") ? { default_sales_officer_id: defaultOfficerId } : {}),
        created_by: userEmail,
        updated_by: userEmail,
      })
      .select("id, code, name")
      .single()

    if (insertErr) {
      if (insertErr.message?.includes("customers_old_id_company_unique")) {
        setError("This Old Customer ID is already used by another customer.")
      } else if (insertErr.message?.includes("duplicate key")) {
        setError("This code already exists. Please refresh to regenerate.")
      } else {
        setError(insertErr.message)
      }
      setLoading(false)
      return
    }

    let openingProblem = ""
    if (balance !== 0 && data) {
      try {
        const res = await fetch("/api/customers/opening-entry", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ customerId: data.id, amount: balance, date: openingDate, ...(isForeign ? { currencyCode } : {}) }),
        })
        if (!res.ok) openingProblem = (await res.json().catch(() => null))?.error || "server error"
      } catch (err) {
        console.error("Opening entry failed:", err)
        openingProblem = "no connection"
      }
    }

    setFlash(`✅ Customer ${data.code} – ${data.name} created!`)
    if (openingProblem) setError(`Customer ${data.code} was saved, but its opening balance journal entry failed: ${openingProblem}`)
    setOldCustomerId("")
    setCustomerName("")
    setPhoneNumber("")
    setEmail("")
    setAddress(""); setNtn(""); setStrn("")
    setOpeningBalance("0")
    setOpeningDate(localToday())
    setPaymentTerms("Net 15")
    setLoading(false)
    setTotalCustomers(prev => prev + 1)
    setTotalReceivables(prev => prev + balance)
    setCustomerCode(nextCodeFrom(data.code, "CUST-"))
    setCurrencyCode("PKR")
    setOpeningRate("")
    setDefaultLocationId(null)
    setDefaultActivityId(null)
    setDefaultOfficerId(null)
    setAddingOfficer(false)
    setPhoneError("")
    focusFirstField()
    setTimeout(() => setFlash(null), 4000)
  }

  if (!companyId) return <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading company data…</div>

  return (
    <div className="page-wrap oa-form" style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>

      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20, flexWrap: "wrap" }}>
        <BackButton fallbackHref="/dashboard/customers" className="btn btn-back" />
        <div style={{ flex: 1 }}>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: "var(--text)", margin: 0 }}>
            {editId ? "✏️ Edit Customer" : "➕ New Customer"}
          </h1>
          <p style={{ color: "var(--text-muted)", fontSize: 13 }}>
            {editId ? "Modify customer details" : "Add a customer to your system"}
          </p>
        </div>
      </div>

      {error && <div className="oa-alert oa-alert-error">{error}</div>}
      {flash && <div className="oa-alert oa-alert-success"><CheckCircle size={16} /> {flash}</div>}

      <form onSubmit={(e) => { e.preventDefault(); handleSubmit(); }}>
        <div className="header-grid">
          <div className="card">
            <div style={{ marginBottom: 16 }}>
              <label className="label">Customer Code</label>
              <input className="input" value={customerCode} disabled />
            </div>

            <div style={{ marginBottom: 16 }}>
              <label className="label">Old Customer ID</label>
              <input className="input" value={oldCustomerId} maxLength={50} onChange={e => setOldCustomerId(e.target.value)} placeholder="ID in your old system (optional)" />
            </div>

            <div style={{ marginBottom: 16 }}>
              <label className="label">Customer Name *</label>
              <input data-first-field className="input" value={customerName} onChange={e => setCustomerName(e.target.value)} placeholder="e.g. ABC Corporation" />
            </div>

            <div style={{ marginBottom: 16 }}>
              <label className="label">Phone *</label>
              <div className="phone-row">
                <select className="select" value={countryCode} onChange={e => setCountryCode(e.target.value)}>
                  {COUNTRY_CODES.map(c => <option key={c.code} value={c.code}>{c.label}</option>)}
                </select>
                <input
                  className="input"
                  type="tel"
                  value={phoneNumber}
                  onChange={e => handlePhoneChange(e.target.value)}
                  placeholder={homePhone.example}
                  style={{ borderColor: phoneError ? "var(--danger)" : undefined }}
                />
              </div>
              {phoneError && <div className="phone-error">{phoneError}</div>}
            </div>

            <div style={{ marginBottom: 16 }}>
              <label className="label">Email</label>
              <input className="input" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="abc@example.com" />
            </div>

            <div style={{ marginBottom: 16 }}>
              <label className="label">Address</label>
              <input className="input" value={address} onChange={e => setAddress(e.target.value)} placeholder="Street, City" />
            </div>

            {hasFeature("show_ntn_strn") && (dl.reg1 || dl.reg2) && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12, marginBottom: 16 }}>
                {dl.reg1 && <div>
                  <label className="label">{dl.reg1}</label>
                  <input className="input" value={ntn} maxLength={30} onChange={e => setNtn(e.target.value)} placeholder={dl.reg1 + " (optional)"} />
                </div>}
                {dl.reg2 && <div>
                  <label className="label">{dl.reg2}</label>
                  <input className="input" value={strn} maxLength={30} onChange={e => setStrn(e.target.value)} placeholder={dl.reg2 + " (optional)"} />
                </div>}
              </div>
            )}

            <PartyCurrencyFields mc={mc} isEdit={Boolean(editId)} currencyCode={currencyCode} onCurrency={setCurrencyCode} rate={openingRate} onRate={setOpeningRate} amountFc={openingBalance} partyLabel="customer" />
            <div className="inline-group" style={{ marginBottom: 16 }}>
              <div>
                <label className="label">Opening Balance{isForeign ? ` (${currencyCode})` : ""}</label>
                <input className="input" type="number" value={openingBalance} onChange={e => setOpeningBalance(e.target.value)} placeholder="0" disabled={isForeign && Boolean(editId)} />
                <label className="label" style={{ marginTop: 10 }}>Opening Balance Date</label>
                <input className="input" type="date" value={openingDate} min="2000-01-01" onChange={e => setOpeningDate(e.target.value)} disabled={isForeign && Boolean(editId)} />
                <div style={{ fontSize: 11.5, marginTop: 4, opacity: 0.8 }}>The opening balance is posted as of this date. Invoices, bills, receipts and payments dated after it are added on top.</div>
              </div>
              <div>
                <label className="label">Payment Terms</label>
                <select className="select" value={paymentTerms} onChange={e => setPaymentTerms(e.target.value)}>
                  {PAYMENT_TERMS.map(term => <option key={term} value={term}>{term}</option>)}
                </select>
              </div>
            </div>
            {hasFeature("sales_officers") && (
              <div className="inline-group" style={{ marginTop: 12 }}>
                <div>
                  <label className="label">Sales Officer</label>
                  <select className="select" value={addingOfficer ? "__new__" : (defaultOfficerId ?? "")} onChange={e => {
                    const v = e.target.value
                    if (v === "__new__") setAddingOfficer(true)
                    else { setAddingOfficer(false); setDefaultOfficerId(v ? Number(v) : null) }
                  }}>
                    <option value="">{"\u2014"} None {"\u2014"}</option>
                    {officers.filter(o => o.is_active || o.id === defaultOfficerId).map(o => <option key={o.id} value={o.id}>{o.name}{o.is_active ? "" : " (inactive)"}</option>)}
                    <option value="__new__">+ Add new sales officer...</option>
                  </select>
                </div>
                {addingOfficer && (
                  <div>
                    <label className="label">New sales officer name</label>
                    <div style={{ display: "flex", gap: 8 }}>
                      <input className="input" value={newOfficerName} onChange={e => setNewOfficerName(e.target.value)} autoFocus
                        onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addOfficer() } }} />
                      <button type="button" className="oa-btn oa-btn-primary" onClick={addOfficer}>Add</button>
                      <button type="button" className="oa-btn oa-btn-outline" onClick={() => { setAddingOfficer(false); setNewOfficerName("") }}>Cancel</button>
                    </div>
                  </div>
                )}
              </div>
            )}
            {tagMode && (
              <div className="inline-group" style={{ marginTop: 12 }}>
                <div>
                  <label className="label">Default {tagNames.location || "Location"}</label>
                  <select className="select" value={defaultLocationId ?? ""} onChange={e => setDefaultLocationId(e.target.value ? Number(e.target.value) : null)}>
                    <option value="">— None —</option>
                    {tagLocations.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label">Default {tagNames.activity || "Activity"}</label>
                  <select className="select" value={defaultActivityId ?? ""} onChange={e => setDefaultActivityId(e.target.value ? Number(e.target.value) : null)}>
                    <option value="">— None —</option>
                    {tagActivities.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </div>
              </div>
            )}
            {editId && (
              <div className="card">
                <h3 style={{ fontSize: 15, fontWeight: 700, color: "var(--text)", margin: "0 0 10px" }}>Change History</h3>
                <RecordHistory tableName="customers" recordId={editId} />
              </div>
            )}
          </div>

          <div className="summary-side" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="card">
              <h3 style={{ fontSize: 15, fontWeight: 700, color: "var(--text)", margin: "0 0 10px" }}>Summary</h3>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, fontWeight: 600, marginBottom: 6 }}>
                <span>Total Customers</span>
                <span>{totalCustomers}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, fontWeight: 600 }}>
                <span>Total Receivables</span>
                <span style={{ color: totalReceivables >= 0 ? "var(--success)" : "var(--danger)" }}><Cur /> {totalReceivables.toLocaleString()}</span>
              </div>
            </div>
            <div className="card desktop-save" style={{ padding: "16px" }}>
              <button className="btn btn-submit" type="submit" disabled={loading}>
                {loading ? "Saving..." : editId ? "💾 Update Customer" : <><Plus size={16} /> Create Customer</>}
              </button>
            </div>
          </div>
        </div>

        {/* Mobile-only: Save stays reachable at the bottom of the screen while
            scrolling through the form, instead of sitting above the fields. */}
        <div className="mobile-save-bar">
          <button className="btn btn-submit" type="submit" disabled={loading}>
            {loading ? "Saving..." : editId ? "💾 Update Customer" : <><Plus size={16} /> Create Customer</>}
          </button>
        </div>
      </form>
    </div>
  )
}
// stage2-sales-officer
