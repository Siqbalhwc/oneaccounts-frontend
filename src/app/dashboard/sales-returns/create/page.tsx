"use client"

import { Suspense, useEffect, useMemo, useRef, useState } from "react"
import { useCompanyTime } from "@/hooks/useCompanyTime"
import { createBrowserClient } from "@supabase/ssr"
import { useRouter, useSearchParams } from "next/navigation"
import { Search, Upload, X, FileText, PackageCheck, Recycle, Check, Info } from "lucide-react"
import { useRole } from "@/contexts/RoleContext"
import { usePlan } from "@/contexts/PlanContext"
import { useCompany } from "@/contexts/CompanyContext"
import CurrencyTag from "@/components/CurrencyTag"
import { fmtMoney, round2 } from "@/lib/money"
import { fmtQty } from "@/lib/format-number"
import { SO_CSS } from "@/lib/salesOrder"
import BackButton from "@/components/BackButton"

const SR_CSS = `
  .sr-item { border: 1px solid var(--border); border-radius: 12px; background: var(--card); margin-bottom: 12px; overflow: hidden; }
  .sr-item.active { border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary); }
  .sr-item.done { opacity: .6; }
  .sr-item-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; padding: 12px 14px; background: var(--card-alt); border-bottom: 1px solid var(--border); }
  .sr-name { font-size: 14px; font-weight: 700; color: var(--text); overflow-wrap: anywhere; }
  .sr-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
  .sr-chip { font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--border); color: var(--text-muted); background: var(--card); white-space: nowrap; }
  .sr-chip.left { color: var(--text); border-color: var(--primary); }
  .sr-value { text-align: right; flex-shrink: 0; }
  .sr-value b { display: block; font-size: 15px; font-variant-numeric: tabular-nums; color: var(--text); }
  .sr-value span { font-size: 10px; letter-spacing: .06em; text-transform: uppercase; color: var(--text-muted); font-weight: 700; }
  .sr-item-body { padding: 14px; display: grid; grid-template-columns: 150px minmax(0, 1fr) 170px; gap: 14px; align-items: start; }
  .sr-qtyrow { display: flex; gap: 6px; }
  .sr-all { font-size: 11px; font-weight: 700; margin-top: 6px; }
  .sr-opts { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .sr-opt { text-align: left; display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; border-radius: 10px; border: 1.5px solid var(--border); background: var(--card); color: var(--text-muted); cursor: pointer; font-family: inherit; min-height: 62px; width: 100%; transition: border-color .12s, background .12s; }
  .sr-opt:hover:not(:disabled) { border-color: var(--border-strong); }
  .sr-opt:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
  .sr-opt:disabled { opacity: .5; cursor: not-allowed; }
  .sr-radio { width: 20px; height: 20px; border-radius: 50%; border: 2px solid var(--border-strong); flex-shrink: 0; display: flex; align-items: center; justify-content: center; color: var(--card); margin-top: 1px; }
  .sr-opt-title { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 700; }
  .sr-opt-hint { font-size: 11px; line-height: 1.35; margin-top: 2px; color: var(--text-muted); }
  .sr-opt.sel { color: var(--text); }
  .sr-opt.sel.good { border-color: var(--success); background: var(--success-bg); box-shadow: 0 0 0 1px var(--success); }
  .sr-opt.sel.good .sr-radio { background: var(--success); border-color: var(--success); }
  .sr-opt.sel.scrap { border-color: var(--warning); background: var(--warning-bg); box-shadow: 0 0 0 1px var(--warning); }
  .sr-opt.sel.scrap .sr-radio { background: var(--warning); border-color: var(--warning); }
  .sr-impact { grid-column: 1 / -1; display: flex; gap: 8px; align-items: flex-start; padding: 9px 12px; border-radius: 8px; border: 1px solid var(--border); background: var(--card-alt); color: var(--text); font-size: 12px; line-height: 1.45; }
  .sr-impact.good { background: var(--success-bg); border-color: var(--success); }
  .sr-impact.scrap { background: var(--warning-bg); border-color: var(--warning); }
  .sr-impact.bad { background: var(--danger-bg); border-color: var(--danger); }
  .sr-impact svg { flex-shrink: 0; margin-top: 1px; }
  .sr-val { height: 38px; display: flex; align-items: center; justify-content: flex-end; font-weight: 700; font-variant-numeric: tabular-nums; font-size: 13px; color: var(--text); }
  .sr-sec { font-size: 10px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--text-muted); margin: 14px 0 4px; padding-top: 10px; border-top: 1px solid var(--border); }
  .sr-bar { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 10px; }
  @media (max-width: 960px) { .sr-item-body { grid-template-columns: 1fr 1fr; } .sr-item-body .sr-condcol { grid-column: 1 / -1; order: 3; } }
  @media (max-width: 560px) { .sr-item-body { grid-template-columns: minmax(0, 1fr); } .sr-opts { grid-template-columns: 1fr; } .sr-opt { min-height: 56px; } .sr-item-head { flex-direction: column; } .sr-value { text-align: left; } }
`

type Ctx = {
  invoice: { id: number; invoice_no: string; date: string; total: number; total_tax: number; paid: number; due: number; status: string; so_id: number | null; so_no: string | null }
  customer: { id: number; code: string; name: string }
  items: any[]
  returns: any[]
  blocked_reason: string | null
  wht_deducted: number
  scrap_account_ready: boolean
}
type LineState = { qty: string; disp: "good" | "scrap"; cost: string }
const fmtDate = (d: string | null) => (d ? new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "-")

function CreateReturnContent() {
  const { today } = useCompanyTime()
  const router = useRouter()
  const params = useSearchParams()
  const invoiceParam = params.get("invoice")
  const supabase = useMemo(() => createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  ), [])
  const { role } = useRole()
  const { hasFeature, businessType, loading: planLoading } = usePlan()
  const { companyId } = useCompany()
  const canEdit = role === "admin" || role === "accountant"
  const soOn = hasFeature("sales_orders")                 // Sales Orders company: gate pass details are required
  const featureOn = soOn || businessType === "trading"      // item-wise returns: Sales Orders companies and Trading companies

  // picker
  const [search, setSearch] = useState("")
  const [found, setFound] = useState<any[]>([])
  const [searching, setSearching] = useState(false)

  // the return
  const [ctx, setCtx] = useState<Ctx | null>(null)
  const [loading, setLoading] = useState(false)
  const [lines, setLines] = useState<Record<number, LineState>>({})
  const [retDate, setRetDate] = useState(today())
  const [reason, setReason] = useState("")
  const [gp, setGp] = useState({ ref: "", vehicle: "", driver: "", receivedBy: "" })
  const [attachments, setAttachments] = useState<any[]>([])
  const [uploading, setUploading] = useState(false)
  const [tempKey] = useState(() => `sr-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  const [requestId] = useState<string | null>(() => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : null))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const postingRef = useRef(false)

  useEffect(() => {
    if (!planLoading && !featureOn) router.replace("/dashboard/sales-returns")
  }, [planLoading, featureOn, router])

  // invoice picker search
  useEffect(() => {
    if (invoiceParam || !companyId || !featureOn) return
    setSearching(true)
    const t = setTimeout(async () => {
      const { data } = await supabase.rpc("search_returnable_invoices", { p_company_id: companyId, p_search: search })
      setFound(Array.isArray(data) ? data : [])
      setSearching(false)
    }, 250)
    return () => clearTimeout(t)
  }, [search, invoiceParam, companyId, featureOn, supabase])

  // load the chosen invoice
  useEffect(() => {
    if (!invoiceParam || !companyId || !featureOn) return
    setLoading(true); setError(""); setCtx(null)
    supabase.rpc("get_sales_return_context", { p_company_id: companyId, p_invoice_id: Number(invoiceParam) }).then(({ data, error: e }) => {
      setLoading(false)
      if (e || !data) { setError(e?.message || "Invoice not found."); return }
      const c = data as Ctx
      setCtx(c)
      const init: Record<number, LineState> = {}
      c.items.forEach((i: any) => { init[i.id] = { qty: "", disp: "good", cost: "" } })
      setLines(init)
      const d = today()
      setRetDate(d < c.invoice.date ? c.invoice.date : d)
    })
  }, [invoiceParam, companyId, featureOn, supabase])

  const setLine = (id: number, patch: Partial<LineState>) => setLines(ls => ({ ...ls, [id]: { ...ls[id], ...patch } }))

  // ---- the same arithmetic as the database ----
  const calc = useMemo(() => {
    if (!ctx) return null
    let amt = 0, tax = 0, goodUnits = 0, scrapUnits = 0, goodValue = 0, scrapValue = 0
    const per: Record<number, { amt: number; tax: number; cost: number; problem: string }> = {}
    ctx.items.forEach((i: any) => {
      const st = lines[i.id]; const q = Number(st?.qty || 0)
      if (!st || !(q > 0)) return
      const returnable = Number(i.qty_returnable), sold = Number(i.qty_sold)
      let problem = ""
      if (q > returnable + 0.0005) problem = `Only ${fmtQty(returnable)} can still be returned.`
      const final = returnable - q <= 0.0005
      const a = final ? round2(Number(i.line_amount) - Number(i.returned_amt || 0)) : round2(Number(i.line_amount) * q / sold)
      const t = final ? round2(Number(i.tax_amount) - Number(i.returned_tax || 0)) : round2(Number(i.tax_amount) * q / sold)
      const cost = i.is_stock ? (Number(i.cost_snapshot) > 0 ? Number(i.cost_snapshot) : Number(st.cost || 0)) : 0
      if (i.is_stock && !(cost > 0) && !problem) problem = "Enter the unit cost (this invoice has no saved cost)."
      if (soOn && i.is_stock && st.disp === "scrap" && !ctx.scrap_account_ready && !problem) problem = "Set the scrap account first (Sales Orders, Settings)."
      amt += a; tax += t
      if (i.is_stock) {
        const cv = round2(q * cost)
        if (st.disp === "scrap") { scrapUnits += q; scrapValue += cv } else { goodUnits += q; goodValue += cv }
      }
      per[i.id] = { amt: a, tax: t, cost, problem }
    })
    const R = round2(amt + tax)
    const due = Number(ctx.invoice.due)
    const credit = Math.min(R, due)
    const excess = round2(R - credit)
    return { per, R, tax: round2(tax), credit: round2(credit), excess, goodUnits, scrapUnits, goodValue: round2(goodValue), scrapValue: round2(scrapValue) }
  }, [ctx, lines])

  const returnAll = () => {
    if (!ctx) return
    setLines(ls => {
      const n = { ...ls }
      ctx.items.forEach((i: any) => { if (Number(i.qty_returnable) > 0) n[i.id] = { ...(n[i.id] || { disp: "good", cost: "" }), qty: String(i.qty_returnable) } })
      return n
    })
  }

  const anyQty = !!calc && Object.keys(calc.per).length > 0
  const anyProblem = !!calc && Object.values(calc.per).some(p => p.problem)
  const dateBad = !retDate || (!!ctx && retDate < ctx.invoice.date)
  const gpOk = !soOn || (gp.ref.trim() !== "" && gp.vehicle.trim() !== "" && gp.driver.trim() !== "")
  const canPost = !!ctx && !ctx.blocked_reason && anyQty && !anyProblem && !dateBad && gpOk && !saving

  // attachments
  const addFiles = async (files: FileList | null) => {
    if (!files || !companyId) return
    setUploading(true); setError("")
    for (const file of Array.from(files)) {
      const path = `${companyId}/sales_returns/${Date.now()}-${file.name}`
      const { error: upErr } = await supabase.storage.from("attachments").upload(path, file)
      if (upErr) { setError("Upload failed: " + upErr.message); continue }
      const { data: pub } = supabase.storage.from("attachments").getPublicUrl(path)
      const { data: rec, error: insErr } = await supabase.rpc("insert_sales_return_attachment", {
        p_company_id: companyId, p_return_id: null, p_temp_key: tempKey, p_file_name: file.name,
        p_file_url: pub.publicUrl, p_file_size: file.size, p_user_email: "system",
      })
      if (insErr) setError(insErr.message)
      else if (rec) setAttachments(prev => [...prev, rec])
    }
    setUploading(false)
  }
  const removeAttachment = async (a: any) => {
    await supabase.rpc("delete_sales_return_attachment", { p_company_id: companyId, p_attachment_id: a.id })
    setAttachments(prev => prev.filter(x => x.id !== a.id))
  }

  const post = async () => {
    if (!ctx || !canPost || postingRef.current) return
    postingRef.current = true; setSaving(true); setError("")
    try {
      const { data: u } = await supabase.auth.getUser()
      const items = ctx.items.filter((i: any) => Number(lines[i.id]?.qty || 0) > 0).map((i: any) => ({
        invoice_item_id: i.id,
        qty: Number(lines[i.id].qty),
        disposition: i.is_stock ? lines[i.id].disp : "good",
        unit_cost: i.is_stock && !(Number(i.cost_snapshot) > 0) ? Number(lines[i.id].cost) : null,
      }))
      const { data, error: e } = await (soOn
        ? supabase.rpc("create_sales_return_gp", {
            p_company_id: companyId, p_invoice_id: ctx.invoice.id, p_return_date: retDate, p_items: items,
            p_reason: reason, p_user_email: u.user?.email || "system", p_request_id: requestId,
            p_gp_ref: gp.ref.trim(), p_gp_vehicle: gp.vehicle.trim(), p_gp_driver: gp.driver.trim(), p_gp_received_by: gp.receivedBy.trim() || null,
          })
        : supabase.rpc("create_sales_return_std", {
            p_company_id: companyId, p_invoice_id: ctx.invoice.id, p_return_date: retDate, p_items: items,
            p_reason: reason, p_user_email: u.user?.email || "system", p_request_id: requestId,
          }))
      if (e) { setError(e.message); return }
      const rid = (data as any).return_id
      if (attachments.length > 0 && !(data as any).duplicate) {
        await supabase.rpc("link_sales_return_attachments", { p_company_id: companyId, p_temp_key: tempKey, p_return_id: rid })
      }
      router.push(`/dashboard/sales-returns/${rid}`)
    } catch (err: any) {
      setError(err?.message || "Network error")
    } finally {
      postingRef.current = false; setSaving(false)
    }
  }

  if (planLoading || !featureOn) {
    return <div className="so-page"><style>{SO_CSS}</style><div className="so-muted" style={{ padding: 24, textAlign: "center" }}>Loading...</div></div>
  }
  if (!canEdit) {
    return <div className="so-page"><style>{SO_CSS}</style><div className="so-card" style={{ textAlign: "center" }}><h3>You do not have permission to create sales returns</h3></div></div>
  }

  const Header = (
    <div className="so-head">
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, minWidth: 0 }}>
        <BackButton fallbackHref="/dashboard/sales-returns" className="so-btn" style={{ padding: 0, width: 38, height: 38, minHeight: 38, flexShrink: 0 }} />
        <div style={{ minWidth: 0 }}>
          <h1 className="so-title">New Sales Return</h1>
          <p className="so-sub">Return goods against an invoice</p>
        </div>
      </div>
      {ctx && (
        <div className="so-steps">
          {ctx.invoice.so_no && <><span className="so-step">{ctx.invoice.so_no}</span><span className="so-muted" aria-hidden="true">›</span></>}
          <span className="so-step">{ctx.invoice.invoice_no}</span><span className="so-muted" aria-hidden="true">›</span>
          <span className="so-step on">This return</span>
        </div>
      )}
    </div>
  )

  // ---- step 1: choose the invoice ----
  if (!invoiceParam) {
    return (
      <div className="so-page"><style>{SO_CSS}{SR_CSS}</style>
        <div className="so-shell">
          {Header}
          <div className="so-card">
            <h3>Choose the invoice to return</h3>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
              <span className="so-muted" style={{ fontSize: 13 }}>Sold before you started using OneAccounts?</span>
              <button type="button" className="so-btn" onClick={() => router.push("/dashboard/sales-returns/historical")}>Historical sale (no invoice)</button>
            </div>
            <div style={{ position: "relative", marginBottom: 12 }}>
              <Search size={15} style={{ position: "absolute", left: 11, top: 12, color: "var(--text-muted)" }} />
              <input className="so-input" style={{ paddingLeft: 34 }} placeholder="Search invoice number or customer" value={search} onChange={e => setSearch(e.target.value)} autoFocus />
            </div>
            {searching && <div className="so-muted" style={{ fontSize: 13, padding: 8 }}>Searching...</div>}
            {!searching && found.length === 0 && <div className="so-muted" style={{ fontSize: 13, padding: 8 }}>No invoice found.</div>}
            {found.map(v => (
              <div key={v.id} onClick={() => router.replace(`/dashboard/sales-returns/create?invoice=${v.id}`)}
                style={{ padding: "10px 4px", borderTop: "1px solid var(--border)", cursor: "pointer", display: "flex", justifyContent: "space-between", gap: 10 }}>
                <div style={{ minWidth: 0 }}>
                  <span className="so-link">{v.invoice_no}</span> <span className="so-muted" style={{ fontSize: 12 }}>{fmtDate(v.date)} · {v.status}</span>
                  <div style={{ fontSize: 13 }}>{v.customer_name || "-"}</div>
                </div>
                <div className="so-num" style={{ fontWeight: 700, fontSize: 13 }}>{fmtMoney(v.total)}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    )
  }

  if (loading || (!ctx && !error)) {
    return <div className="so-page"><style>{SO_CSS}</style><div className="so-muted" style={{ padding: 24, textAlign: "center" }}>Loading invoice...</div></div>
  }
  if (!ctx) {
    return <div className="so-page"><style>{SO_CSS}</style><div className="so-card" style={{ textAlign: "center" }}><h3>Cannot open this invoice</h3><p className="so-muted" style={{ fontSize: 13 }}>{error}</p>
      <button className="so-btn" onClick={() => router.replace("/dashboard/sales-returns/create")}>Choose another invoice</button></div></div>
  }

  const c = calc!
  const inv = ctx.invoice
  const PostButtons = (
    <>
      <button className="so-btn so-btn-primary so-btn-block" disabled={!canPost} onClick={post}>{saving ? "Posting..." : "Post return"}</button>
      <button className="so-btn so-btn-block" disabled={saving} onClick={() => router.push(`/dashboard/invoices/${inv.id}`)}>Cancel</button>
    </>
  )

  return (
    <div className="so-page"><style>{SO_CSS}{SR_CSS}</style>
      <div className="so-shell">
        {Header}
        {error && <div className="so-alert so-alert-err">{error}</div>}
        {ctx.blocked_reason && (
          <div className="so-alert so-alert-warn">
            {ctx.blocked_reason}{" "}
            {ctx.blocked_reason.includes("Invoice Automation") && (
              <button className="so-link" onClick={() => router.push(`/dashboard/invoices/${inv.id}?return=full`)}>Open the full return</button>
            )}
          </div>
        )}

        <div className="so-cols">
          <div>
            <div className="so-card">
              <h3>Return details</h3>
              <div className="so-grid2">
                <div><span className="so-label">Customer</span><div style={{ fontSize: 13, fontWeight: 600 }}>{ctx.customer.name}</div><div className="so-muted" style={{ fontSize: 12 }}>{ctx.customer.code}</div></div>
                <div><span className="so-label">Against invoice</span>
                  <button className="so-link" onClick={() => router.push(`/dashboard/invoices/${inv.id}`)}>{inv.invoice_no}</button>
                  <div className="so-muted" style={{ fontSize: 12 }}>{fmtDate(inv.date)} · {inv.status} · total {fmtMoney(inv.total)}</div></div>
                <div><label className="so-label">Return date</label>
                  <input className="so-input" type="date" min={inv.date} value={retDate} onChange={e => setRetDate(e.target.value)} />
                  {dateBad && <div style={{ fontSize: 11, marginTop: 4, color: "var(--text)" }}>The return date cannot be before the invoice date.</div>}</div>
                <div><label className="so-label">Reason</label>
                  <input className="so-input" value={reason} onChange={e => setReason(e.target.value)} placeholder="For example: damaged in transit" /></div>
              </div>
            </div>

            {soOn && <div className="so-card">
              <h3>Goods received at factory</h3>
              <p className="so-muted" style={{ fontSize: 12, margin: "0 0 12px" }}>Enter the inward gate pass details from the store register. A return cannot be posted without them.</p>
              <div className="so-grid2">
                <div><label className="so-label" htmlFor="gp-ref">Inward gate pass reference <span style={{ color: "var(--danger)" }}>*</span></label>
                  <input id="gp-ref" className="so-input" value={gp.ref} onChange={e => setGp({ ...gp, ref: e.target.value })} placeholder="As written in the register" /></div>
                <div><label className="so-label" htmlFor="gp-veh">Vehicle number <span style={{ color: "var(--danger)" }}>*</span></label>
                  <input id="gp-veh" className="so-input" value={gp.vehicle} onChange={e => setGp({ ...gp, vehicle: e.target.value })} placeholder="For example LEA-1234" /></div>
                <div><label className="so-label" htmlFor="gp-drv">Driver name <span style={{ color: "var(--danger)" }}>*</span></label>
                  <input id="gp-drv" className="so-input" value={gp.driver} onChange={e => setGp({ ...gp, driver: e.target.value })} /></div>
                <div><label className="so-label" htmlFor="gp-rcv">Received by (optional)</label>
                  <input id="gp-rcv" className="so-input" value={gp.receivedBy} onChange={e => setGp({ ...gp, receivedBy: e.target.value })} /></div>
              </div>
            </div>}

            <div className="so-card">
              <div className="sr-bar">
                <h3 style={{ margin: 0 }}>Items to return</h3>
                {!ctx.blocked_reason && ctx.items.some((x: any) => Number(x.qty_returnable) > 0) && (
                  <button type="button" className="so-link" style={{ fontSize: 12 }} onClick={returnAll}>Return everything left</button>
                )}
              </div>
              {ctx.items.map((i: any) => {
                const st = lines[i.id] || { qty: "", disp: "good", cost: "" }
                const p = c.per[i.id]
                const q = Number(st.qty || 0)
                const done = Number(i.qty_returnable) <= 0
                const locked = done || !!ctx.blocked_reason
                const unit = p ? p.cost : Number(i.cost_snapshot) > 0 ? Number(i.cost_snapshot) : Number(st.cost || 0)
                const worth = q > 0 && unit > 0 ? fmtMoney(round2(q * unit)) : null
                const isScrap = st.disp === "scrap"
                let impactCls = "", impactText = "", ImpactIcon: any = Info
                if (!i.is_stock) { impactText = "Service line: only the sale and the amount due are reversed. No stock is affected." }
                else if (!(q > 0)) { impactText = "Enter the return quantity to see the effect on stock and accounts." }
                else if (isScrap) {
                  impactCls = "scrap"; ImpactIcon = Recycle
                  impactText = `Not added to stock. ${fmtQty(q)} unit(s) are written off to Recycle Scrap${worth ? ` at ${fmtMoney(unit)} each (${worth})` : ""}. Stock on hand stays the same.`
                } else {
                  impactCls = "good"; ImpactIcon = PackageCheck
                  impactText = `Added back to stock: +${fmtQty(q)} unit(s)${worth ? ` at ${fmtMoney(unit)} each (${worth})` : ""}. Stock on hand goes up by ${fmtQty(q)}.`
                }
                if (p?.problem) { impactCls = "bad"; ImpactIcon = Info; impactText = p.problem }
                return (
                  <div key={i.id} className={`sr-item${q > 0 ? " active" : ""}${done ? " done" : ""}`}>
                    <div className="sr-item-head">
                      <div style={{ minWidth: 0 }}>
                        <div className="sr-name">{i.product_name || i.description}</div>
                        <div className="sr-chips">
                          <span className="sr-chip">Sold {fmtQty(i.qty_sold)}</span>
                          <span className="sr-chip">Returned {fmtQty(i.qty_returned)}</span>
                          <span className="sr-chip left">{done ? "Fully returned" : `Can return ${fmtQty(i.qty_returnable)}`}</span>
                        </div>
                      </div>
                      <div className="sr-value"><span>Return value</span><b>{p ? fmtMoney(round2(p.amt + p.tax)) : "-"}</b></div>
                    </div>
                    <div className="sr-item-body">
                      <div>
                        <label className="so-label" htmlFor={`sr-q-${i.id}`}>Return qty</label>
                        <input id={`sr-q-${i.id}`} className="so-input so-num" inputMode="decimal" value={st.qty} disabled={locked}
                          onChange={e => setLine(i.id, { qty: e.target.value })} placeholder="0" />
                        {!locked && <button type="button" className="so-link sr-all" onClick={() => setLine(i.id, { qty: String(i.qty_returnable) })}>Return all {fmtQty(i.qty_returnable)}</button>}
                      </div>
                      <div className="sr-condcol">
                        <span className="so-label" id={`sr-c-${i.id}`}>What happens to the goods</span>
                        {i.is_stock ? (
                          <div className="sr-opts" role="radiogroup" aria-labelledby={`sr-c-${i.id}`}>
                            <button type="button" role="radio" aria-checked={!isScrap} disabled={locked} className={`sr-opt good${!isScrap ? " sel" : ""}`} onClick={() => setLine(i.id, { disp: "good" })}>
                              <span className="sr-radio">{!isScrap && <Check size={12} strokeWidth={3} />}</span>
                              <span><span className="sr-opt-title"><PackageCheck size={15} /> Good - back to stock</span>
                                <span className="sr-opt-hint" style={{ display: "block" }}>Resaleable. Stock goes up.</span></span>
                            </button>
                            <button type="button" role="radio" aria-checked={isScrap} disabled={locked} className={`sr-opt scrap${isScrap ? " sel" : ""}`} onClick={() => setLine(i.id, { disp: "scrap" })}>
                              <span className="sr-radio">{isScrap && <Check size={12} strokeWidth={3} />}</span>
                              <span><span className="sr-opt-title"><Recycle size={15} /> Scrap - write off</span>
                                <span className="sr-opt-hint" style={{ display: "block" }}>Damaged. Stock does not go up.</span></span>
                            </button>
                          </div>
                        ) : <div className="so-muted" style={{ fontSize: 12, minHeight: 38, display: "flex", alignItems: "center" }}>Service line - no stock</div>}
                      </div>
                      <div>
                        <label className="so-label">Unit cost</label>
                        {!i.is_stock ? <div className="so-muted sr-val">-</div>
                          : Number(i.cost_snapshot) > 0 ? <div className="sr-val">{fmtMoney(i.cost_snapshot)}</div>
                          : <input className="so-input so-num" inputMode="decimal" placeholder="Enter cost" value={st.cost} disabled={locked}
                              style={q > 0 && !(Number(st.cost) > 0) ? { borderColor: "var(--warning)" } : undefined}
                              onChange={e => setLine(i.id, { cost: e.target.value })} />}
                      </div>
                      {!done && <div className={`sr-impact ${impactCls}`} role="status"><ImpactIcon size={15} /><span>{impactText}</span></div>}
                    </div>
                  </div>
                )
              })}
            </div>

            {ctx.returns.length > 0 && (
              <div className="so-card">
                <h3>Earlier returns on this invoice</h3>
                {ctx.returns.map((r: any) => (
                  <div key={r.id} className="so-row">
                    <button className="so-link" onClick={() => router.push(`/dashboard/sales-returns/${r.id}`)}>{r.invoice_no}</button>
                    <span className="so-muted" style={{ fontSize: 12 }}>{fmtDate(r.date)}</span>
                    <span className="so-num">{fmtMoney(r.total)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="so-side">
            <div className="so-card">
              <h3>Summary <span className="so-muted" style={{ fontWeight: 600 }}><CurrencyTag /></span></h3>
              <div className="so-row"><span className="so-muted">Return value</span><span className="so-num">{fmtMoney(c.R)}</span></div>
              {c.tax > 0 && <div className="so-row"><span className="so-muted">of which tax reversed</span><span className="so-num">{fmtMoney(c.tax)}</span></div>}
              <div className="sr-sec">Customer account</div>
              <div className="so-row"><span className="so-muted">Invoice due now</span><span className="so-num">{fmtMoney(inv.due)}</span></div>
              <div className="so-row"><span className="so-muted">Reduces the invoice due</span><span className="so-num">{fmtMoney(c.credit)}</span></div>
              <div className="so-row total"><span>To customer advance</span><span className="so-num">{fmtMoney(c.excess)}</span></div>
              <div className="sr-sec">Stock impact</div>
              {c.goodUnits === 0 && c.scrapUnits === 0 && <div className="so-muted" style={{ fontSize: 12 }}>No stock movement yet.</div>}
              {c.goodUnits > 0 && <div className="so-row"><span style={{ color: "var(--text)" }}>Back to stock</span><span className="so-num">+{fmtQty(c.goodUnits)} unit(s)</span></div>}
              {c.scrapUnits > 0 && <div className="so-row"><span style={{ color: "var(--text)" }}>Scrapped (stock unchanged)</span><span className="so-num">{fmtQty(c.scrapUnits)} unit(s)</span></div>}
              {(c.goodUnits > 0 || c.scrapUnits > 0) && <>
                <div className="sr-sec">Accounts</div>
                <div className="so-row"><span className="so-muted">Sales and tax reversed</span><span className="so-num">Dr {fmtMoney(c.R)}</span></div>
                <div className="so-row"><span className="so-muted">Accounts Receivable</span><span className="so-num">Cr {fmtMoney(c.R)}</span></div>
                {c.goodValue > 0 && <div className="so-row"><span className="so-muted">Inventory</span><span className="so-num">Dr {fmtMoney(c.goodValue)}</span></div>}
                {c.scrapValue > 0 && <div className="so-row"><span className="so-muted">Recycle Scrap</span><span className="so-num">Dr {fmtMoney(c.scrapValue)}</span></div>}
                <div className="so-row"><span className="so-muted">Cost of Goods Sold</span><span className="so-num">Cr {fmtMoney(round2(c.goodValue + c.scrapValue))}</span></div>
              </>}
              {ctx.wht_deducted > 0 && (
                <p className="so-muted" style={{ fontSize: 11, margin: "10px 0 0" }}>
                  Tax already withheld by the customer on receipts ({fmtMoney(ctx.wht_deducted)}) stays as it is. The invoice's WHT estimate is reduced in proportion to the value returned.
                </p>
              )}
            </div>

            <div className="so-card">
              <h3>Attachments</h3>
              <input id="sr-files" type="file" multiple style={{ display: "none" }} onChange={e => { addFiles(e.target.files); e.currentTarget.value = "" }} />
              <label htmlFor="sr-files" style={{ display: "block", border: "1.5px dashed var(--border-strong)", borderRadius: 10, padding: 14, textAlign: "center", cursor: "pointer", color: "var(--text-muted)", fontSize: 12 }}>
                <Upload size={18} style={{ display: "block", margin: "0 auto 4px" }} />
                {uploading ? "Uploading..." : "Attach photos of the goods, a delivery note or other documents"}
              </label>
              {attachments.map(a => (
                <div key={a.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "8px 0", borderBottom: "1px solid var(--border)", fontSize: 13 }}>
                  <a href={a.file_url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--primary)", display: "flex", gap: 6, alignItems: "center", minWidth: 0, overflow: "hidden" }}>
                    <FileText size={14} /> <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.file_name}</span>
                  </a>
                  <button className="so-btn" style={{ padding: 4, minHeight: 28 }} aria-label="Remove attachment" onClick={() => removeAttachment(a)}><X size={14} /></button>
                </div>
              ))}
            </div>

            <div className="so-actions-desktop" style={{ display: "flex", flexDirection: "column", gap: 8 }}>{PostButtons}</div>
          </div>
        </div>

        <div className="so-mobilebar">
          <button className="so-btn" disabled={saving} onClick={() => router.push(`/dashboard/invoices/${inv.id}`)}>Cancel</button>
          <button className="so-btn so-btn-primary" disabled={!canPost} onClick={post}>{saving ? "Posting..." : "Post return"}</button>
        </div>
      </div>
    </div>
  )
}

export default function CreateSalesReturnPage() {
  return (
    <Suspense fallback={<div className="so-page"><div className="so-muted" style={{ padding: 24, textAlign: "center" }}>Loading...</div></div>}>
      <CreateReturnContent />
    </Suspense>
  )
}
