"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { createBrowserClient } from "@supabase/ssr"
import { useRouter } from "next/navigation"
import { X, Upload, Info } from "lucide-react"
import { useCompanyTime } from "@/hooks/useCompanyTime"
import { useCompany } from "@/contexts/CompanyContext"
import { usePlan } from "@/contexts/PlanContext"
import CurrencyTag from "@/components/CurrencyTag"
import BackButton from "@/components/BackButton"
import { fmtMoney, round2 } from "@/lib/money"
import { SO_CSS } from "@/lib/salesOrder"

const CSS = `
  .hr-grid { display: grid; grid-template-columns: minmax(0,1fr) 320px; gap: 16px; align-items: start; }
  .hr-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
  .hr-line { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 10px; padding: 12px 0; border-top: 1px solid var(--border); align-items: end; }
  .hr-line .wide { grid-column: 1 / -1; display: flex; justify-content: space-between; gap: 10px; font-weight: 700; font-size: 13px; color: var(--text); }
  .hr-pick { position: relative; }
  .hr-list { position: absolute; z-index: 20; left: 0; right: 0; max-height: 240px; overflow: auto; background: var(--card); border: 1px solid var(--border); border-radius: 10px; box-shadow: var(--shadow-sm); }
  .hr-list button { display: block; width: 100%; text-align: left; padding: 9px 12px; background: none; border: 0; color: var(--text); font: inherit; font-size: 13px; cursor: pointer; }
  .hr-list button:hover, .hr-list button:focus-visible { background: var(--card-hover); }
  .hr-x { background: none; border: 0; color: var(--text-muted); cursor: pointer; }
  @media (max-width: 1180px) { .hr-grid { grid-template-columns: 1fr; } }
`
type Line = { key: number; product: any; qty: string; rate: string; cost: string; disp: "good" | "scrap" }

function Picker({ table, companyId, placeholder, onPick, extra }: { table: "customers" | "products"; companyId: string; placeholder: string; onPick: (r: any) => void; extra: string }) {
  const [q, setQ] = useState("")
  const [open, setOpen] = useState(false)
  const [rows, setRows] = useState<any[]>([])
  const supabase = useMemo(() => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!), [])
  useEffect(() => {
    if (!open || !companyId) return
    let query = supabase.from(table).select(`id,code,name,${extra}`).eq("company_id", companyId).is("deleted_at", null)
    const s = q.replace(/[%,()]/g, " ").trim()
    if (s) query = query.or(`name.ilike.%${s}%,code.ilike.%${s}%`)
    query.order("name").limit(30).then(({ data }) => setRows(data || []))
  }, [q, open, companyId, table, extra, supabase])
  return (
    <div className="hr-pick" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false) }}>
      <input className="so-input" placeholder={placeholder} value={q} onFocus={() => setOpen(true)} onChange={e => { setQ(e.target.value); setOpen(true) }} />
      {open && (
        <div className="hr-list">
          {rows.length === 0 && <div className="so-muted" style={{ padding: 10, fontSize: 13 }}>Nothing found.</div>}
          {rows.map(r => <button type="button" key={r.id} onClick={() => { onPick(r); setQ(""); setOpen(false) }}>{r.code} - {r.name}</button>)}
        </div>
      )}
    </div>
  )
}

export default function HistoricalReturnPage() {
  const router = useRouter()
  const supabase = useMemo(() => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!), [])
  const { today } = useCompanyTime()
  const { companyId } = useCompany()
  const { hasFeature, businessType, loading: planLoading } = usePlan()
  const soOn = hasFeature("sales_orders")
  const allowed = soOn || businessType === "trading"

  const [customer, setCustomer] = useState<any>(null)
  const [date, setDate] = useState(today())
  const [reason, setReason] = useState("")
  const [account, setAccount] = useState("")
  const [accounts, setAccounts] = useState<any[]>([])
  const [lines, setLines] = useState<Line[]>([])
  const [gp, setGp] = useState({ ref: "", vehicle: "", driver: "", receivedBy: "" })
  const [files, setFiles] = useState<any[]>([])
  const [openingDue, setOpeningDue] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const posting = useRef(false)
  const nextKey = useRef(1)
  const [requestId] = useState(() => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : null))
  const [tempKey] = useState(() => `hr-${Date.now()}`)

  useEffect(() => {
    if (!companyId) return
    supabase.from("accounts").select("id,code,name").eq("company_id", companyId).eq("type", "Revenue").order("code")
      .then(({ data }) => setAccounts(data || []))
  }, [companyId, supabase])

  useEffect(() => {
    setOpeningDue(0)
    if (!companyId || !customer) return
    const args = { p_company_id: companyId, p_customer_id: customer.id }
    Promise.all([supabase.rpc("get_customer_opening_total", args), supabase.rpc("get_customer_opening_paid", args)])
      .then(([t, p]) => setOpeningDue(Math.max(0, round2(Number(t.data || 0) - Number(p.data || 0)))))
  }, [companyId, customer, supabase])

  const total = round2(lines.reduce((s, l) => s + round2(Number(l.qty || 0) * Number(l.rate || 0)), 0))
  const toOpening = Math.min(total, openingDue)
  const linesOk = lines.length > 0 && lines.every(l => Number(l.qty) > 0 && Number(l.rate) > 0 && Number(l.cost) > 0)
  const gpOk = !soOn || [gp.ref, gp.vehicle, gp.driver].every(v => v.trim() !== "")
  const canPost = !!customer && !!date && reason.trim().length >= 3 && linesOk && gpOk && !!requestId && !busy
  const patch = (key: number, p: Partial<Line>) => setLines(ls => ls.map(l => (l.key === key ? { ...l, ...p } : l)))

  const upload = async (list: FileList | null) => {
    if (!list || !companyId) return
    for (const file of Array.from(list)) {
      const path = `${companyId}/sales_returns/${Date.now()}-${file.name}`
      const { error: e } = await supabase.storage.from("attachments").upload(path, file)
      if (e) { setError("Upload failed: " + e.message); continue }
      const { data: pub } = supabase.storage.from("attachments").getPublicUrl(path)
      const { data, error: e2 } = await supabase.rpc("insert_sales_return_attachment", {
        p_company_id: companyId, p_return_id: null, p_temp_key: tempKey, p_file_name: file.name,
        p_file_url: pub.publicUrl, p_file_size: file.size, p_user_email: "system",
      })
      if (e2) setError(e2.message)
      else if (data) setFiles(f => [...f, data])
    }
  }

  const post = async () => {
    if (!canPost || posting.current) return
    posting.current = true; setBusy(true); setError("")
    try {
      const { data: u } = await supabase.auth.getUser()
      const { data, error: e } = await supabase.rpc("create_historical_sales_return", {
        p_company_id: companyId, p_customer_id: customer.id, p_return_date: date,
        p_items: lines.map(l => ({ product_id: l.product.id, qty: Number(l.qty), rate: Number(l.rate), cost: Number(l.cost), disposition: l.disp })),
        p_reason: reason.trim(), p_user_email: u.user?.email || "system", p_request_id: requestId,
        p_sales_account_id: account ? Number(account) : null,
        p_gp_ref: gp.ref.trim() || null, p_gp_vehicle: gp.vehicle.trim() || null,
        p_gp_driver: gp.driver.trim() || null, p_gp_received_by: gp.receivedBy.trim() || null,
      })
      if (e) { setError(e.message); return }
      const rid = (data as any).return_id
      if (files.length > 0) await supabase.rpc("link_sales_return_attachments", { p_company_id: companyId, p_temp_key: tempKey, p_return_id: rid })
      router.push(`/dashboard/sales-returns/${rid}`)
    } finally {
      posting.current = false; setBusy(false)
    }
  }

  if (planLoading) return <div className="so-page"><style>{SO_CSS}</style><div className="so-muted" style={{ padding: 24 }}>Loading...</div></div>
  if (!allowed) return <div className="so-page"><style>{SO_CSS}</style><div className="so-card">Historical sales returns are not enabled for this company.</div></div>

  const field = (label: string, el: React.ReactNode) => <label style={{ display: "block", minWidth: 0 }}><span className="so-label">{label}</span>{el}</label>

  return (
    <div className="so-page"><style>{SO_CSS}{CSS}</style>
      <div className="so-shell">
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 14 }}>
          <BackButton />
          <h1 style={{ margin: 0, fontSize: 18, color: "var(--text)" }}>Historical sales return</h1>
          <span className="so-muted" style={{ fontSize: 13 }}>Not linked to any invoice</span>
          <CurrencyTag />
        </div>
        {error && <div role="alert" className="so-card" style={{ borderColor: "var(--danger)", color: "var(--danger)" }}>{error}</div>}
        <div className="hr-grid">
          <div style={{ minWidth: 0 }}>
            <div className="so-card">
              <h3>Customer and return</h3>
              <div className="hr-fields">
                <div>
                  <span className="so-label">Customer</span>
                  {customer
                    ? <div className="so-input" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                        <span>{customer.code} - {customer.name}</span>
                        <button type="button" className="hr-x" aria-label="Change customer" onClick={() => setCustomer(null)}><X size={14} /></button>
                      </div>
                    : <Picker table="customers" extra="balance,currency_code" companyId={companyId || ""} placeholder="Search name or code" onPick={setCustomer} />}
                </div>
                {field("Return date", <input type="date" className="so-input" value={date} onChange={e => setDate(e.target.value)} />)}
                {field("Sales account", <select className="so-select" value={account} onChange={e => setAccount(e.target.value)}>
                  <option value="">Default sales (4000)</option>
                  {accounts.map(a => <option key={a.id} value={a.id}>{a.code} - {a.name}</option>)}
                </select>)}
                {field("Reason", <input className="so-input" value={reason} onChange={e => setReason(e.target.value)} placeholder="Why are the goods returned?" />)}
              </div>
            </div>

            <div className="so-card">
              <h3>Returned goods</h3>
              <Picker table="products" extra="cost_price,sale_price" companyId={companyId || ""} placeholder="Add a product: search name or code"
                onPick={p => setLines(ls => [...ls, { key: nextKey.current++, product: p, qty: "1", rate: String(p.sale_price || ""), cost: String(p.cost_price || ""), disp: "good" }])} />
              {lines.map(l => (
                <div className="hr-line" key={l.key}>
                  <div className="wide"><span>{l.product.code} - {l.product.name}</span>
                    <button type="button" className="hr-x" aria-label={`Remove ${l.product.name}`} onClick={() => setLines(ls => ls.filter(x => x.key !== l.key))}><X size={15} /></button></div>
                  {field("Quantity", <input type="number" min="0" className="so-input so-num" value={l.qty} onChange={e => patch(l.key, { qty: e.target.value })} />)}
                  {field("Return rate", <input type="number" min="0" className="so-input so-num" value={l.rate} onChange={e => patch(l.key, { rate: e.target.value })} />)}
                  {field("Unit cost", <input type="number" min="0" className="so-input so-num" value={l.cost} onChange={e => patch(l.key, { cost: e.target.value })} />)}
                  {field("Condition", <select className="so-select" value={l.disp} onChange={e => patch(l.key, { disp: e.target.value as Line["disp"] })}>
                    <option value="good">Good - back to stock</option>
                    <option value="scrap">Scrap - write off</option>
                  </select>)}
                  <div className="so-num" style={{ fontWeight: 700, paddingBottom: 9 }}>{fmtMoney(round2(Number(l.qty || 0) * Number(l.rate || 0)))}</div>
                </div>
              ))}
            </div>

            {soOn && (
              <div className="so-card">
                <h3>Goods received at factory</h3>
                <div className="hr-fields">
                  {([["ref", "Inward gate pass (required)"], ["vehicle", "Vehicle (required)"], ["driver", "Driver (required)"], ["receivedBy", "Received by"]] as const).map(([k, label]) =>
                    <div key={k}>{field(label, <input className="so-input" value={gp[k]} onChange={e => setGp({ ...gp, [k]: e.target.value })} />)}</div>)}
                </div>
              </div>
            )}

            <div className="so-card">
              <h3>Supporting documents</h3>
              <label className="so-btn" style={{ cursor: "pointer" }}><Upload size={14} /> Attach files
                <input type="file" multiple hidden onChange={e => upload(e.target.files)} /></label>
              {files.map(f => <div key={f.id} style={{ fontSize: 13, marginTop: 6, color: "var(--text)" }}>{f.file_name}</div>)}
            </div>
          </div>

          <div className="so-card">
            <h3>Customer account</h3>
            <div className="so-row"><span>Opening balance still due</span><span>{fmtMoney(openingDue)}</span></div>
            <div className="so-row"><span>Adjusted against opening</span><span>{fmtMoney(toOpening)}</span></div>
            <div className="so-row"><span>Kept as customer advance</span><span>{fmtMoney(round2(total - toOpening))}</span></div>
            <div className="so-row total"><span>Return value</span><span>{fmtMoney(total)}</span></div>
            <p className="so-muted" style={{ fontSize: 12, display: "flex", gap: 6 }}><Info size={14} style={{ flexShrink: 0 }} />
              Sales and cost of goods sold are reduced on the return date. Scrap goes to the scrap account and does not add stock.</p>
            <button type="button" className="so-btn so-btn-primary so-btn-block" disabled={!canPost} onClick={post}>{busy ? "Posting..." : "Post return"}</button>
          </div>
        </div>
      </div>
    </div>
  )
}
