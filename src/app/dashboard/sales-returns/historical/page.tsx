"use client"

import DateField from "@/components/DateField"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { createBrowserClient } from "@supabase/ssr"
import { useRouter } from "next/navigation"
import { X, Upload, Info, Search, Check, PackageCheck, Recycle } from "lucide-react"
import { useCompanyTime } from "@/hooks/useCompanyTime"
import { useCompany } from "@/contexts/CompanyContext"
import { usePlan } from "@/contexts/PlanContext"
import CurrencyTag from "@/components/CurrencyTag"
import BackButton from "@/components/BackButton"
import { fmtMoney, round2 } from "@/lib/money"
import { SO_CSS } from "@/lib/salesOrder"
import ScrapAccountField from "@/components/salesReturns/ScrapAccountField"
import { SR_CSS } from "@/components/salesReturns/srCss"

const CSS = `
  .hr-search { position: relative; }
  .hr-search > svg { position: absolute; left: 14px; top: 15px; color: var(--text-muted); }
  .hr-search > input { width: 100%; height: 46px; padding-left: 40px; font-size: 14px; }
  .hr-row { display: flex; justify-content: space-between; gap: 12px; width: 100%; }
  .hr-party { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; padding: 14px; border: 1px solid var(--primary); border-radius: 12px; background: var(--card-alt); margin-bottom: 14px; }
  .hr-drop { display: block; border: 1.5px dashed var(--border-strong); border-radius: 10px; padding: 14px; text-align: center; cursor: pointer; color: var(--text-muted); font-size: 12px; }
  .hr-pick { position: relative; }
  .hr-list { position: absolute; z-index: 20; left: 0; right: 0; max-height: 240px; overflow: auto; background: var(--card); border: 1px solid var(--border); border-radius: 10px; box-shadow: var(--shadow-sm); }
  .hr-list button { display: block; width: 100%; text-align: left; padding: 9px 12px; background: none; border: 0; color: var(--text); font: inherit; font-size: 13px; cursor: pointer; }
  .hr-list button:hover, .hr-list button:focus-visible { background: var(--card-hover); }
  .hr-x { background: none; border: 0; color: var(--text-muted); cursor: pointer; }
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
      <div className="hr-search"><Search size={16} />
        <input className="so-input" aria-label={placeholder} placeholder={placeholder} value={q} onFocus={() => setOpen(true)} onChange={e => { setQ(e.target.value); setOpen(true) }} />
      </div>
      {open && (
        <div className="hr-list">
          {rows.length === 0 && <div className="so-muted" style={{ padding: 10, fontSize: 13 }}>Nothing found.</div>}
          {rows.map(r => <button type="button" key={r.id} onClick={() => { onPick(r); setQ(""); setOpen(false) }}><span className="hr-row"><span><b>{r.name}</b> <span className="so-muted">{r.code}</span></span>
            <span className="so-num">{table === "customers" ? fmtMoney(r.balance || 0) : fmtMoney(r.sale_price || 0)}</span></span></button>)}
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
  const [scrapName, setScrapName] = useState("Recycle Scrap")
  const [scrapSaving, setScrapSaving] = useState(false)
  const onScrapName = useCallback((n: string) => setScrapName(n), [])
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
  const canPost = !!customer && !!date && reason.trim().length >= 3 && linesOk && gpOk && !!requestId && !busy && !scrapSaving
  const units = (d: "good" | "scrap") => lines.filter(l => l.disp === d).reduce((s, l) => s + Number(l.qty || 0), 0)
  const costOf = (d: "good" | "scrap") => round2(lines.filter(l => l.disp === d).reduce((s, l) => s + round2(Number(l.qty || 0) * Number(l.cost || 0)), 0))
  const goodValue = costOf("good"), scrapValue = costOf("scrap")
  const salesName = accounts.find(a => String(a.id) === account)?.name || "Sales"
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
    <div className="so-page"><style>{SO_CSS}{SR_CSS}{CSS}</style>
      <div className="so-shell">
        <div className="so-head">
          <div style={{ display: "flex", alignItems: "flex-start", gap: 12, minWidth: 0 }}>
            <BackButton fallbackHref="/dashboard/sales-returns" className="so-btn" style={{ padding: 0, width: 38, height: 38, minHeight: 38, flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <h1 className="so-title">New Sales Return</h1>
              <p className="so-sub">Historical sale, not linked to any invoice</p>
            </div>
          </div>
        </div>
        {error && <div role="alert" className="so-alert so-alert-err">{error}</div>}

        <div className="so-cols">
          <div style={{ minWidth: 0 }}>
            <div className="so-card">
              <h3>Return details</h3>
              {customer ? (
                <div className="hr-party">
                  <div style={{ minWidth: 0 }}>
                    <div className="sr-name">{customer.name}</div>
                    <div className="sr-chips">
                      <span className="sr-chip">{customer.code}</span>
                      <span className="sr-chip">Balance {fmtMoney(customer.balance || 0)}</span>
                      <span className="sr-chip left">Opening due {fmtMoney(openingDue)}</span>
                    </div>
                  </div>
                  <button type="button" className="so-btn" onClick={() => setCustomer(null)}>Change customer</button>
                </div>
              ) : (
                <div style={{ marginBottom: 14 }}>
                  <span className="so-label">Customer</span>
                  <Picker table="customers" extra="balance,currency_code" companyId={companyId || ""} placeholder="Search customer by name or code" onPick={setCustomer} />
                </div>
              )}
              <div className="so-grid2">
                {field("Return date", <DateField className="so-input" value={date} onChange={e => setDate(e.target.value)} />)}
                {field("Reason", <input className="so-input" value={reason} onChange={e => setReason(e.target.value)} placeholder="For example: damaged in transit" />)}
                {field("Sales account", <select className="so-select" value={account} onChange={e => setAccount(e.target.value)}>
                  <option value="">Default sales (4000)</option>
                  {accounts.map(a => <option key={a.id} value={a.id}>{a.code} - {a.name}</option>)}
                </select>)}
              </div>
            </div>

            {soOn && (
              <div className="so-card">
                <h3>Goods received at factory</h3>
                <p className="so-muted" style={{ fontSize: 12, margin: "0 0 12px" }}>Enter the inward gate pass details from the store register. A return cannot be posted without them.</p>
                <div className="so-grid2">
                  {([["ref", "Inward gate pass reference *"], ["vehicle", "Vehicle number *"], ["driver", "Driver name *"], ["receivedBy", "Received by (optional)"]] as const).map(([k, label]) =>
                    <div key={k}>{field(label, <input className="so-input" value={gp[k]} onChange={e => setGp({ ...gp, [k]: e.target.value })} />)}</div>)}
                </div>
              </div>
            )}

            <div className="so-card">
              <h3>Items to return</h3>
              <div style={{ marginBottom: 12 }}>
                <Picker table="products" extra="cost_price,sale_price" companyId={companyId || ""} placeholder="Add a product by name or code"
                  onPick={p => setLines(ls => [...ls, { key: nextKey.current++, product: p, qty: "1", rate: String(p.sale_price || ""), cost: String(p.cost_price || ""), disp: "good" }])} />
              </div>
              {lines.some(l => l.disp === "scrap") && <ScrapAccountField companyId={companyId || ""} onName={onScrapName} onSaving={setScrapSaving} />}
              {lines.length === 0 && <div className="so-muted" style={{ fontSize: 13, textAlign: "center", padding: 18 }}>Search above to add the returned products.</div>}
              {lines.map(l => {
                const scrap = l.disp === "scrap"
                const Icon = scrap ? Recycle : PackageCheck
                return (
                  <div className="sr-item active" key={l.key}>
                    <div className="sr-item-head">
                      <div style={{ minWidth: 0 }}>
                        <div className="sr-name">{l.product.name}</div>
                        <div className="sr-chips"><span className="sr-chip">{l.product.code}</span></div>
                      </div>
                      <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
                        <div className="sr-value"><span>Return value</span><b>{fmtMoney(round2(Number(l.qty || 0) * Number(l.rate || 0)))}</b></div>
                        <button type="button" className="so-btn" style={{ padding: 4, minHeight: 28 }} aria-label={`Remove ${l.product.name}`} onClick={() => setLines(ls => ls.filter(x => x.key !== l.key))}><X size={14} /></button>
                      </div>
                    </div>
                    <div className="sr-item-body">
                      <div style={{ display: "grid", gap: 10 }}>
                        {field("Return qty", <input inputMode="decimal" className="so-input so-num" value={l.qty} onChange={e => patch(l.key, { qty: e.target.value })} />)}
                        {field("Return rate", <input inputMode="decimal" className="so-input so-num" value={l.rate} onChange={e => patch(l.key, { rate: e.target.value })} />)}
                      </div>
                      <div className="sr-condcol">
                        <span className="so-label">What happens to the goods</span>
                        <div className="sr-opts" role="radiogroup" aria-label="What happens to the goods">
                          {(["good", "scrap"] as const).map(d => (
                            <button key={d} type="button" role="radio" aria-checked={l.disp === d} className={`sr-opt ${d}${l.disp === d ? " sel" : ""}`} onClick={() => patch(l.key, { disp: d })}>
                              <span className="sr-radio">{l.disp === d && <Check size={12} strokeWidth={3} />}</span>
                              <span><span className="sr-opt-title">{d === "good" ? <><PackageCheck size={15} /> Good - back to stock</> : <><Recycle size={15} /> Scrap - write off</>}</span>
                                <span className="sr-opt-hint" style={{ display: "block" }}>{d === "good" ? "Resaleable. Stock goes up." : "Damaged. Stock does not go up."}</span></span>
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>{field("Unit cost", <input inputMode="decimal" className="so-input so-num" value={l.cost} placeholder="Enter cost" onChange={e => patch(l.key, { cost: e.target.value })} />)}</div>
                      <div className={`sr-impact ${l.disp}`} role="status"><Icon size={15} /><span>
                        {scrap ? `Not added to stock. ${Number(l.qty || 0)} unit(s) are written off to ${scrapName}.` : `Added back to stock: +${Number(l.qty || 0)} unit(s).`}
                      </span></div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="so-side">
            <div className="so-card">
              <h3>Summary <span className="so-muted" style={{ fontWeight: 600 }}><CurrencyTag /></span></h3>
              <div className="so-row total"><span>Return value</span><span className="so-num">{fmtMoney(total)}</span></div>
              <div className="sr-sec">Customer account</div>
              <div className="so-row"><span className="so-muted">Adjusted against opening</span><span className="so-num">{fmtMoney(toOpening)}</span></div>
              <div className="so-row"><span className="so-muted">To customer advance</span><span className="so-num">{fmtMoney(round2(total - toOpening))}</span></div>
              <div className="sr-sec">Stock impact</div>
              {lines.length === 0 && <div className="so-muted" style={{ fontSize: 12 }}>No stock movement yet.</div>}
              {units("good") > 0 && <div className="so-row"><span style={{ color: "var(--text)" }}>Back to stock</span><span className="so-num">+{units("good")} unit(s)</span></div>}
              {units("scrap") > 0 && <div className="so-row"><span style={{ color: "var(--text)" }}>Scrapped (stock unchanged)</span><span className="so-num">{units("scrap")} unit(s)</span></div>}
              {total > 0 && <>
                <div className="sr-sec">Accounts</div>
                <div className="so-row"><span className="so-muted">{salesName}</span><span className="so-num">Dr {fmtMoney(total)}</span></div>
                <div className="so-row"><span className="so-muted">Accounts Receivable</span><span className="so-num">Cr {fmtMoney(total)}</span></div>
                {goodValue > 0 && <div className="so-row"><span className="so-muted">Inventory</span><span className="so-num">Dr {fmtMoney(goodValue)}</span></div>}
                {scrapValue > 0 && <div className="so-row"><span className="so-muted">{scrapName}</span><span className="so-num">Dr {fmtMoney(scrapValue)}</span></div>}
                <div className="so-row"><span className="so-muted">Cost of Goods Sold</span><span className="so-num">Cr {fmtMoney(round2(goodValue + scrapValue))}</span></div>
              </>}
              <p className="so-muted" style={{ fontSize: 11, margin: "10px 0 12px", display: "flex", gap: 6 }}><Info size={13} style={{ flexShrink: 0 }} />Sales and cost are reduced on the return date.</p>
              <button type="button" className="so-btn so-btn-primary so-btn-block" disabled={!canPost} onClick={post}>{busy ? "Posting..." : "Post return"}</button>
              <button type="button" className="so-btn so-btn-block" disabled={busy} onClick={() => router.push("/dashboard/sales-returns")}>Cancel</button>
            </div>
            <div className="so-card">
              <h3>Attachments</h3>
              <label className="hr-drop"><Upload size={18} style={{ display: "block", margin: "0 auto 4px" }} />Attach photos of the goods, a delivery note or other documents
                <input type="file" multiple hidden onChange={e => upload(e.target.files)} /></label>
              {files.map(f => <div key={f.id} style={{ fontSize: 13, padding: "8px 0", color: "var(--text)" }}>{f.file_name}</div>)}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
