"use client"

import { useCallback, useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowLeft, Save, Search } from "lucide-react"
import { usePlan } from "@/contexts/PlanContext"

const PROVINCES = [
  "Punjab", "Sindh", "Khyber Pakhtunkhwa", "Balochistan",
  "Capital Territory", "Azad Jammu and Kashmir", "Gilgit Baltistan",
]

type Tab = "company" | "customers" | "products"

function ProvinceSelect({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <select className="fbr-input" value={value} disabled={disabled} onChange={e => onChange(e.target.value)}>
      <option value="">— Select —</option>
      {PROVINCES.map(p => <option key={p} value={p}>{p}</option>)}
    </select>
  )
}

async function send(body: any): Promise<string> {
  try {
    const res = await fetch("/api/settings/fbr", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    const data = await res.json().catch(() => ({}))
    return res.ok ? "" : data.error || "Could not save"
  } catch {
    return "Could not save. Please check your internet connection."
  }
}

function CompanyTab() {
  const [data, setData] = useState<any>(null)
  const [error, setError] = useState("")
  const [province, setProvince] = useState("")
  const [environment, setEnvironment] = useState("sandbox")
  const [sandbox, setSandbox] = useState("")
  const [production, setProduction] = useState("")
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState("")

  const load = useCallback(async () => {
    const res = await fetch("/api/settings/fbr?tab=company")
    const d = await res.json().catch(() => ({}))
    if (!res.ok) { setError(d.error || "Could not load"); return }
    setData(d)
    setProvince(d.settings?.seller_province || "")
    setEnvironment(d.settings?.environment || "sandbox")
  }, [])
  useEffect(() => { load() }, [load])

  if (error) return <div className="fbr-card fbr-error">{error}</div>
  if (!data) return <div className="fbr-muted">Loading...</div>

  const readOnly = !data.canEditCompany
  const b = data.business || {}

  const save = async () => {
    setSaving(true); setMessage("")
    const err = await send({ kind: "company", seller_province: province, environment, sandbox_token: sandbox, production_token: production })
    setSaving(false)
    setMessage(err || "Saved")
    if (!err) { setSandbox(""); setProduction(""); load() }
  }

  return (
    <>
      <div className="fbr-card">
        <h3>Seller details sent to FBR</h3>
        <div className="fbr-grid">
          <div><span className="fbr-label">Business name</span>{b.business_name || "Missing"}</div>
          <div><span className="fbr-label">NTN</span>{b.ntn || "Missing"}</div>
          <div><span className="fbr-label">STRN</span>{b.strn || "Missing"}</div>
          <div><span className="fbr-label">Address</span>{b.address || "Missing"}</div>
        </div>
        <p className="fbr-muted">These come from Settings, Company Settings. Change them there.</p>
      </div>
      <div className="fbr-card">
        <h3>FBR connection</h3>
        <div className="fbr-grid">
          <label><span className="fbr-label">Seller province</span>
            <ProvinceSelect value={province} onChange={setProvince} disabled={readOnly} />
          </label>
          <label><span className="fbr-label">Mode</span>
            <select className="fbr-input" value={environment} disabled={readOnly} onChange={e => setEnvironment(e.target.value)}>
              <option value="sandbox">Test (sandbox)</option>
              <option value="production">Live (production)</option>
            </select>
          </label>
          <label><span className="fbr-label">Test token {data.hasSandboxToken ? "(saved)" : "(not saved)"}</span>
            <input className="fbr-input" type="password" autoComplete="new-password" value={sandbox} disabled={readOnly}
              placeholder={data.hasSandboxToken ? "Leave empty to keep it" : "Paste token from IRIS"} onChange={e => setSandbox(e.target.value)} />
          </label>
          <label><span className="fbr-label">Live token {data.hasProductionToken ? "(saved)" : "(not saved)"}</span>
            <input className="fbr-input" type="password" autoComplete="new-password" value={production} disabled={readOnly}
              placeholder={data.hasProductionToken ? "Leave empty to keep it" : "Paste token from IRIS"} onChange={e => setProduction(e.target.value)} />
          </label>
        </div>
        <p className="fbr-muted">Nothing is sent to FBR yet. Sending invoices comes in a later step.</p>
        {readOnly
          ? <p className="fbr-muted">Only an admin can change these settings.</p>
          : <button className="fbr-btn primary" onClick={save} disabled={saving}><Save size={14} /> {saving ? "Saving..." : "Save"}</button>}
        {message && <span className={message === "Saved" ? "fbr-ok" : "fbr-error"} role="status"> {message}</span>}
      </div>
    </>
  )
}

function RecordCard({ kind, row }: { kind: "customer" | "product"; row: any }) {
  const d = row.details || {}
  const [form, setForm] = useState<Record<string, string>>((): Record<string, string> => kind === "customer"
    ? { province: d.province || "", registration_type: d.registration_type || "" }
    : {
        hs_code: d.hs_code || "", fbr_uom: d.fbr_uom || "", sale_type: d.sale_type || "",
        sro_schedule_no: d.sro_schedule_no || "", sro_item_serial_no: d.sro_item_serial_no || "",
        retail_price: d.retail_price === null || d.retail_price === undefined ? "" : Number(d.retail_price).toFixed(2),
      })
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState("")
  const set = (k: string, v: string) => { setForm(f => ({ ...f, [k]: v })); setMessage("") }

  const save = async () => {
    setSaving(true); setMessage("")
    const err = await send({ kind, id: row.id, ...form })
    setSaving(false)
    setMessage(err || "Saved")
  }

  const ntnDigits = String(row.ntn || "").replace(/\D/g, "").length
  const ntnWarning = kind === "customer" && form.registration_type === "Registered" && ![7, 9, 13].includes(ntnDigits)

  const field = (k: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label><span className="fbr-label">{label}</span>
      <input className="fbr-input" value={form[k]} onChange={e => set(k, e.target.value)} {...props} />
    </label>
  )

  return (
    <div className="fbr-card">
      <div className="fbr-title">{row.name} <span className="fbr-muted">{row.code}</span></div>
      <div className="fbr-muted">
        {kind === "customer" ? `NTN: ${row.ntn || "not entered"} · Address: ${row.address || "not entered"}` : `Your unit: ${row.unit || "not entered"}`}
      </div>
      <div className="fbr-grid">
        {kind === "customer" ? (
          <>
            <label><span className="fbr-label">Province</span>
              <ProvinceSelect value={form.province} onChange={v => set("province", v)} />
            </label>
            <label><span className="fbr-label">Sales tax registration</span>
              <select className="fbr-input" value={form.registration_type} onChange={e => set("registration_type", e.target.value)}>
                <option value="">— Select —</option>
                <option value="Registered">Registered</option>
                <option value="Unregistered">Unregistered</option>
              </select>
            </label>
          </>
        ) : (
          <>
            {field("hs_code", "HS code", { placeholder: "0101.2100", maxLength: 9 })}
            {field("fbr_uom", "FBR unit", { placeholder: "Numbers, pieces, units" })}
            {field("sale_type", "Sale type", { placeholder: "Goods at standard rate (default)" })}
            {field("sro_schedule_no", "SRO schedule (if any)")}
            {field("sro_item_serial_no", "SRO item no (if any)")}
            {field("retail_price", "Retail price (3rd schedule)", { inputMode: "decimal", placeholder: "0.00" })}
          </>
        )}
      </div>
      {ntnWarning && <div className="fbr-error">A registered buyer needs a valid NTN or CNIC. Correct it on the customer form.</div>}
      <button className="fbr-btn primary" onClick={save} disabled={saving}><Save size={14} /> {saving ? "Saving..." : "Save"}</button>
      {message && <span className={message === "Saved" ? "fbr-ok" : "fbr-error"} role="status"> {message}</span>}
    </div>
  )
}

function ListTab({ tab }: { tab: "customers" | "products" }) {
  const [rows, setRows] = useState<any[] | null>(null)
  const [total, setTotal] = useState(0)
  const [pageSize, setPageSize] = useState(25)
  const [page, setPage] = useState(0)
  const [typed, setTyped] = useState("")
  const [q, setQ] = useState("")
  const [error, setError] = useState("")

  useEffect(() => {
    let alive = true
    setRows(null); setError("")
    fetch(`/api/settings/fbr?tab=${tab}&page=${page}&q=${encodeURIComponent(q)}`)
      .then(async res => {
        const d = await res.json().catch(() => ({}))
        if (!alive) return
        if (!res.ok) { setError(d.error || "Could not load"); setRows([]); return }
        setRows(d.rows); setTotal(d.total); setPageSize(d.pageSize)
      })
      .catch(() => { if (alive) { setError("Could not load"); setRows([]) } })
    return () => { alive = false }
  }, [tab, page, q])

  const pages = Math.max(1, Math.ceil(total / pageSize))

  return (
    <>
      <form className="fbr-search" onSubmit={e => { e.preventDefault(); setPage(0); setQ(typed.trim()) }}>
        <input className="fbr-input" value={typed} onChange={e => setTyped(e.target.value)} placeholder={`Search ${tab} by name or code`} />
        <button className="fbr-btn" type="submit"><Search size={14} /> Search</button>
      </form>
      {error && <div className="fbr-card fbr-error">{error}</div>}
      {rows === null ? <div className="fbr-muted">Loading...</div> : (
        <>
          {!error && rows.length === 0 && <div className="fbr-card fbr-muted">Nothing found.</div>}
          {rows.map(r => <RecordCard key={r.id} kind={tab === "customers" ? "customer" : "product"} row={r} />)}
          {pages > 1 && (
            <div className="fbr-pager">
              <button className="fbr-btn" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
              <span className="fbr-muted">Page {page + 1} of {pages}</span>
              <button className="fbr-btn" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</button>
            </div>
          )}
        </>
      )}
    </>
  )
}

export default function FbrSettingsPage() {
  const router = useRouter()
  const { hasFeature, loading } = usePlan()
  const [tab, setTab] = useState<Tab>("company")

  if (loading) return <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading...</div>

  return (
    <div className="fbr-page">
      <style>{`
        .fbr-page { padding: 24px; background: var(--bg); min-height: 100vh; color: var(--text); font-family: 'Inter', sans-serif; }
        .fbr-wrap { max-width: 980px; }
        .fbr-card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 16px; margin-bottom: 12px; }
        .fbr-card h3 { margin: 0 0 12px; font-size: 16px; }
        .fbr-title { font-weight: 700; font-size: 14px; }
        .fbr-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; margin: 12px 0; font-size: 13px; overflow-wrap: anywhere; }
        .fbr-label { display: block; font-size: 11px; font-weight: 700; color: var(--text-muted); margin-bottom: 4px; }
        .fbr-input { width: 100%; min-width: 0; height: 38px; box-sizing: border-box; padding: 0 12px; border: 1.5px solid var(--border); border-radius: 8px; background: var(--bg); color: var(--text); font-size: 13px; font-family: inherit; }
        .fbr-input:focus { border-color: var(--primary); }
        .fbr-btn { display: inline-flex; align-items: center; gap: 6px; padding: 8px 16px; border-radius: 8px; border: 1.5px solid var(--border); background: transparent; color: var(--text); font-size: 13px; font-weight: 600; cursor: pointer; font-family: inherit; white-space: nowrap; }
        .fbr-btn.primary { background: var(--primary); border-color: var(--primary); color: var(--primary-text); }
        .fbr-btn:disabled { opacity: 0.55; cursor: default; }
        .fbr-tabs { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 16px; }
        .fbr-search { display: flex; gap: 8px; margin-bottom: 12px; }
        .fbr-pager { display: flex; gap: 12px; align-items: center; justify-content: center; }
        .fbr-muted { font-size: 12px; font-weight: 400; color: var(--text-muted); overflow-wrap: anywhere; }
        .fbr-error { font-size: 13px; color: var(--danger); margin-bottom: 8px; }
        .fbr-ok { font-size: 13px; color: var(--success); }
        @media (max-width: 640px) { .fbr-page { padding: 14px; } .fbr-input { font-size: 16px; } }
      `}</style>
      <div className="fbr-wrap">
        <button className="fbr-btn" onClick={() => router.push("/dashboard/settings")}><ArrowLeft size={16} /> Back to Settings</button>
        <h1 style={{ fontSize: 22, fontWeight: 800, margin: "16px 0 4px" }}>FBR e-Invoicing</h1>
        <p className="fbr-muted" style={{ marginBottom: 16 }}>Details FBR asks for on every sales tax invoice</p>
        {!hasFeature("fbr_einvoicing") ? (
          <div className="fbr-card">FBR e-Invoicing is not switched on for this company.</div>
        ) : (
          <>
            <div className="fbr-tabs">
              {(["company", "customers", "products"] as Tab[]).map(t => (
                <button key={t} className={"fbr-btn" + (tab === t ? " primary" : "")} onClick={() => setTab(t)}>
                  {t === "company" ? "Company" : t === "customers" ? "Customers" : "Products and services"}
                </button>
              ))}
            </div>
            {tab === "company" ? <CompanyTab /> : <ListTab key={tab} tab={tab} />}
          </>
        )}
      </div>
    </div>
  )
}
