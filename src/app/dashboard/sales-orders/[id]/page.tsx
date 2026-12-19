"use client"

import { useEffect, useMemo, useState } from "react"
import { createBrowserClient } from "@supabase/ssr"
import { useParams, useRouter } from "next/navigation"
import { Pencil, Printer, Upload, X, FileText } from "lucide-react"
import RecordHistory from "@/components/RecordHistory"
import BackButton from "@/components/BackButton"
import { useBreadcrumbContext } from "@/contexts/BreadcrumbContext"
import { useRole } from "@/contexts/RoleContext"
import DocOfficerInfo from "@/components/DocOfficerInfo"
import { usePlan } from "@/contexts/PlanContext"
import { useCompany } from "@/contexts/CompanyContext"
import CurrencyTag from "@/components/CurrencyTag"
import { fmtMoney, round2 } from "@/lib/money"
import { fmtQty } from "@/lib/format-number"
import { SO_CSS, SoStatusPill, soDisplayStatus } from "@/lib/salesOrder"
import { generateSalesOrderPDF } from "@/lib/pdf/salesDocsPDF"
import { useInvoiceOptions } from "@/lib/useInvoiceOptions"

export default function SalesOrderDetailPage() {
  const params = useParams()
  const id = Number(Array.isArray(params?.id) ? params.id[0] : params?.id)
  const router = useRouter()
  const supabase = useMemo(() => createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  ), [])
  const { role } = useRole()
  const { hasFeature, loading: planLoading } = usePlan()
  const { companyId, companyName, companyTagline, logoUrl } = useCompany()
  const invOpts = useInvoiceOptions()
  const canEdit = role === "admin" || role === "accountant"
  const featureOn = hasFeature("sales_orders")

  const [data, setData] = useState<any>(null)
  const [attachments, setAttachments] = useState<any[]>([])
  const [whtName, setWhtName] = useState("")
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [uploading, setUploading] = useState(false)
  const [pdfBusy, setPdfBusy] = useState(false)
  const { setCurrentLabel } = useBreadcrumbContext()
  useEffect(() => { if (data?.order?.so_no) setCurrentLabel(String(data.order.so_no)) }, [data?.order?.so_no, setCurrentLabel])

  const load = async () => {
    if (!companyId || !id) return
    const { data: d, error: e } = await supabase.rpc("get_sales_order", { p_company_id: companyId, p_so_id: id })
    if (e) { setError(e.message); setLoading(false); return }
    setData(d)
    const { data: a } = await supabase.rpc("get_sales_order_attachments", { p_company_id: companyId, p_so_id: id })
    if (Array.isArray(a)) setAttachments(a)
    const wid = (d as any)?.order?.wht_tax_code_id
    if (wid) {
      const { data: tc } = await supabase.from("tax_codes").select("code, name").eq("id", wid).maybeSingle()
      setWhtName(tc ? (tc as any).code : "")
    }
    setLoading(false)
  }

  useEffect(() => {
    if (!companyId || !featureOn) return
    load()
    // refresh when the user comes back to this page or tab (an invoice or a return may have been made meanwhile)
    const onShow = () => { if (document.visibilityState === "visible") load() }
    document.addEventListener("visibilitychange", onShow)
    window.addEventListener("pageshow", onShow)
    return () => { document.removeEventListener("visibilitychange", onShow); window.removeEventListener("pageshow", onShow) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, featureOn, id])

  const setStatus = async (status: string) => {
    setBusy(true); setError(""); setNotice("")
    const { error: e } = await supabase.rpc("set_sales_order_status", { p_company_id: companyId, p_so_id: id, p_status: status })
    setBusy(false)
    if (e) { setError(e.message); return }
    setNotice(status === "Confirmed" ? "Order confirmed." : status === "Cancelled" ? "Order cancelled." : "Order set to Draft.")
    load()
  }

  const remove = async () => {
    if (!window.confirm("Delete this draft order? This cannot be undone.")) return
    setBusy(true); setError("")
    const { error: e } = await supabase.rpc("delete_sales_order", { p_company_id: companyId, p_so_id: id })
    setBusy(false)
    if (e) { setError(e.message); return }
    router.push("/dashboard/sales-orders")
  }

  const addFiles = async (files: FileList | null) => {
    if (!files || !companyId) return
    setUploading(true); setError("")
    for (const file of Array.from(files)) {
      const path = `${companyId}/sales_orders/${Date.now()}-${file.name}`
      const { error: upErr } = await supabase.storage.from("attachments").upload(path, file)
      if (upErr) { setError("Upload failed: " + upErr.message); continue }
      const { data: pub } = supabase.storage.from("attachments").getPublicUrl(path)
      const { data: rec, error: insErr } = await supabase.rpc("insert_sales_order_attachment", {
        p_company_id: companyId, p_so_id: id, p_temp_key: null,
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

  const fmtPdfDate = (d: string | null) => (d ? new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "")

  const handlePrintPDF = async () => {
    if (!data) return
    setPdfBusy(true); setError("")
    try {
      const o = data.order
      const { data: c } = await supabase.from("customers")
        .select("name, code, phone, address, email, ntn, strn").eq("id", o.customer_id).eq("company_id", companyId).maybeSingle()
      const cu: any = c || data.customer || {}
      const doc = await generateSalesOrderPDF({
        companyName: companyName || "", companyAddress: "", companyPhone: "", companyEmail: "",
        companyTagline: companyTagline || "", logoUrl, hideLogo: invOpts.hideLogo,
        showNtnStrn: invOpts.showNtnStrn, companyNtn: invOpts.companyNtn, companyStrn: invOpts.companyStrn,
        soNo: o.so_no, date: fmtPdfDate(o.order_date), expectedDelivery: fmtPdfDate(o.delivery_date) || null,
        reference: o.reference || null,
        status: soDisplayStatus(o.status, data.progress),
        customer: { name: cu.name || "", code: cu.code, phone: cu.phone, address: cu.address, email: cu.email, ntn: cu.ntn, strn: cu.strn },
        items: (data.items || []).map((i: any) => ({
          description: i.description || i.product_name || "", qty: Number(i.qty), unit_price: Number(i.unit_price),
          tax_rate: Number(i.tax_rate || 0), tax_amount: Number(i.tax_amount || 0), total: Number(i.total),
        })),
        subtotal: Number(o.subtotal), totalTax: Number(o.total_tax), total: Number(o.total),
        whtEstimate: Number(o.wht_amount || 0), whtLabel: whtName || undefined,
        notes: o.notes || null,
      })
      doc.save(`SalesOrder_${String(o.so_no).replace(/\//g, "-")}.pdf`)
    } catch (e: any) {
      setError(e?.message || "Could not create the PDF")
    } finally {
      setPdfBusy(false)
    }
  }

  const fmtDate = (d: string | null) => (d ? new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "-")

  if (planLoading || loading) {
    return <div className="so-page"><style>{SO_CSS}</style><div className="so-muted" style={{ padding: 24, textAlign: "center" }}>Loading...</div></div>
  }
  if (!featureOn) {
    return <div className="so-page"><style>{SO_CSS}</style><div className="so-card" style={{ textAlign: "center" }}><h3>Sales Orders are not enabled</h3></div></div>
  }
  if (!data) {
    return <div className="so-page"><style>{SO_CSS}</style><div className="so-card" style={{ textAlign: "center" }}><h3>Order not found</h3>{error && <p className="so-muted" style={{ fontSize: 13 }}>{error}</p>}
      <button className="so-btn" onClick={() => router.push("/dashboard/sales-orders")}>Back to orders</button></div></div>
  }

  const o = data.order
  const items: any[] = data.items || []
  const cust = data.customer || {}
  const shown = soDisplayStatus(o.status, data.progress)
  const steps = ["Draft", "Confirmed", "Partly invoiced", "Invoiced"]
  const stepIdx = shown === "Cancelled" ? -1 : steps.indexOf(shown)
  const whtEst = Number(o.wht_amount || 0)
  const invoices: any[] = data.invoices || []
  // stock needed per product on this order versus what is available to it
  const needByProduct: Record<number, number> = {}
  items.forEach((i: any) => { if (i.product_id) needByProduct[i.product_id] = (needByProduct[i.product_id] || 0) + Number(i.pending_qty || 0) })
  const shortItems = items.filter((i: any, idx: number) => i.product_id && items.findIndex((x: any) => x.product_id === i.product_id) === idx
    && (needByProduct[i.product_id] || 0) > Number(i.available ?? 0) + 0.0005)
  const anyShort = shortItems.length > 0
  // short list for the warnings: at most three names, then "and N more"
  const shortList = (verb: string) => {
    const f = (i: any) => `${i.product_name || i.description} (available ${fmtQty(i.available)}, ${verb} ${fmtQty(needByProduct[i.product_id])})`
    const first = shortItems.slice(0, 3).map(f).join("; ")
    return shortItems.length > 3 ? `${first}; and ${shortItems.length - 3} more` : first
  }
  const hasInvoices = data.progress !== "Not invoiced"
  const canInvoice = canEdit && o.status === "Confirmed" && items.some((i: any) => Number(i.pending_qty) > 0)

  return (
    <div className="so-page">
      <style>{SO_CSS}</style>
      <div className="so-shell">
        <div className="so-head">
          <div style={{ display: "flex", alignItems: "flex-start", gap: 12, minWidth: 0 }}>
            <BackButton fallbackHref="/dashboard/sales-orders" className="so-btn" style={{ padding: 0, width: 38, height: 38, minHeight: 38, flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <h1 className="so-title">{o.so_no}</h1><SoStatusPill label={shown} />
              </div>
              <p className="so-sub">{cust.name || "-"} · {fmtDate(o.order_date)}</p>
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="so-btn" disabled={pdfBusy} onClick={handlePrintPDF}><Printer size={14} /> {pdfBusy ? "Preparing..." : "PDF"}</button>
            {canEdit && (<>
              {o.status === "Draft" && <button className="so-btn so-btn-primary" disabled={busy || anyShort} title={anyShort ? "Not enough stock to confirm" : undefined} onClick={() => setStatus("Confirmed")}>Confirm order</button>}
              {canInvoice && <button className="so-btn so-btn-primary" disabled={busy} onClick={() => router.push(`/dashboard/invoices/new?so=${o.id}`)}>Create invoice</button>}
              {o.status !== "Cancelled" && !hasInvoices && <button className="so-btn" disabled={busy} onClick={() => router.push(`/dashboard/sales-orders/new?id=${o.id}`)}><Pencil size={14} /> Edit</button>}
              {o.status === "Confirmed" && !hasInvoices && <button className="so-btn" disabled={busy} onClick={() => setStatus("Draft")}>Set to draft</button>}
              {o.status === "Cancelled" && <button className="so-btn" disabled={busy} onClick={() => setStatus("Draft")}>Reopen as draft</button>}
              {o.status !== "Cancelled" && !hasInvoices && <button className="so-btn so-btn-danger" disabled={busy} onClick={() => setStatus("Cancelled")}>Cancel order</button>}
              {o.status === "Draft" && <button className="so-btn so-btn-danger" disabled={busy} onClick={remove}>Delete</button>}
            </>)}
          </div>
        </div>

        {error && <div className="so-alert so-alert-err">{error}</div>}
        {notice && <div className="so-alert so-alert-ok">{notice}</div>}
        {o.status === "Draft" && anyShort && (
          <div className="so-alert so-alert-warn">Not enough stock to confirm this order: {shortList("needed")}.</div>
        )}
        {o.status === "Confirmed" && anyShort && (
          <div className="so-alert so-alert-warn">
            The stock no longer covers everything still to be delivered on this order (goods returned as scrap, or stock adjusted): {shortList("to deliver")}. Other sales of these items are blocked until the stock is back or the order is cancelled.
          </div>
        )}
        {o.status === "Confirmed" && !hasInvoices && (
          <div className="so-alert so-alert-ok">Stock for this order is held for the customer. To release it, cancel the order.</div>
        )}
        {o.status === "Confirmed" && hasInvoices && (
          <div className="so-alert so-alert-ok">
            {data.progress === "Fully invoiced"
              ? "This order is fully invoiced. To cancel or change it, reverse its invoice(s) first."
              : "Stock for the part not yet invoiced is still held. To cancel or change the order, reverse its invoice(s) first."}
          </div>
        )}

        <div className="so-card" style={{ padding: "12px 16px" }}>
          <div className="so-steps">
            {steps.map((s, i) => <span key={s} className={`so-step${i === stepIdx ? " on" : ""}`}>{s}</span>)}
            {shown === "Cancelled" && <span className="so-step on" style={{ background: "var(--danger-bg)", color: "var(--danger)", borderColor: "var(--danger)" }}>Cancelled</span>}
          </div>
        </div>

        <div className="so-cols">
          <div>
            <div className="so-card">
              <h3>Details</h3>
              <div className="so-grid3">
                <div><span className="so-label">Customer</span><div style={{ fontSize: 13, fontWeight: 600 }}>{cust.name || "-"}</div><div className="so-muted" style={{ fontSize: 12 }}>{cust.code}{cust.phone ? ` · ${cust.phone}` : ""}</div></div>
                <div><span className="so-label">Order date</span><div style={{ fontSize: 13 }}>{fmtDate(o.order_date)}</div></div>
                <div><span className="so-label">Expected delivery</span><div style={{ fontSize: 13 }}>{fmtDate(o.delivery_date)}</div></div>
                <DocOfficerInfo kind="sales_order" docId={o.id} variant="so" />
              </div>
              {(o.reference || o.notes) && (
                <div className="so-grid2" style={{ marginTop: 14 }}>
                  {o.reference && <div><span className="so-label">Customer PO / reference</span><div style={{ fontSize: 13 }}>{o.reference}</div></div>}
                  {o.notes && <div><span className="so-label">Notes</span><div style={{ fontSize: 13, whiteSpace: "pre-wrap" }}>{o.notes}</div></div>}
                </div>
              )}
            </div>

            <div className="so-card" style={{ padding: 0 }}>
              <div style={{ padding: "14px 18px 0" }}><h3>Items</h3></div>
              <div style={{ overflowX: "auto" }}>
                <table className="so-table">
                  <thead><tr>
                    <th>Item</th><th style={{ textAlign: "right" }}>Ordered</th><th style={{ textAlign: "right" }}>Invoiced</th>
                    <th style={{ textAlign: "right" }}>Pending</th><th style={{ textAlign: "right" }}>Rate</th>{items.some(x => Number(x.discount_amount || 0) > 0) && <th style={{ textAlign: "right" }}>Discount</th>}
                    <th style={{ textAlign: "right" }}>Amount</th><th style={{ textAlign: "right" }}>Available</th>
                  </tr></thead>
                  <tbody>
                    {items.map(i => {
                      const short = !!i.product_id && o.status === "Draft" && (needByProduct[i.product_id] || 0) > Number(i.available ?? 0) + 0.0005
                      return (
                        <tr key={i.id}>
                          <td>{i.description || i.product_name}</td>
                          <td className="r">{fmtQty(i.qty)}</td>
                          <td className="r">{fmtQty(i.invoiced_qty)}</td>
                          <td className="r" style={{ fontWeight: 700 }}>{fmtQty(i.pending_qty)}</td>
                          <td className="r">{fmtMoney(i.unit_price)}</td>
                          {items.some(x => Number(x.discount_amount || 0) > 0) && <td className="r" style={{ color: "var(--text-muted)" }}>{Number(i.discount_amount || 0) > 0 ? `${fmtMoney(i.discount_amount)}${i.discount_type === "percent" ? ` (${Number(i.discount_value)}%)` : ""}` : "-"}</td>}
                          <td className="r">{fmtMoney(i.total)}</td>
                          <td className="r" style={short ? { color: "var(--danger)", fontWeight: 700 } : undefined}>
                            {i.product_id ? fmtQty(i.available) : "-"}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="so-card">
              <h3>Linked documents</h3>
              {invoices.length === 0
                ? <p className="so-muted" style={{ fontSize: 13, margin: 0 }}>No invoices have been created from this order yet.</p>
                : invoices.map(inv => (
                    <div key={inv.id} className="so-row" style={{ alignItems: "center" }}>
                      <span>
                        <button className="so-link" onClick={() => router.push(`/dashboard/invoices/${inv.id}`)}>{inv.invoice_no}</button>
                        <span className="so-muted" style={{ fontSize: 11, marginLeft: 8 }}>{fmtDate(inv.date)} · {inv.status}{Number(inv.returned_amount) > 0 ? ` · returned ${fmtMoney(inv.returned_amount)}` : ""}</span>
                      </span>
                      <span className="so-num">{fmtMoney(inv.total)}</span>
                    </div>
                  ))}
            </div>

            <RecordHistory tableName="sales_orders" recordId={String(o.id)} />
          </div>

          <div className="so-side">
            <div className="so-card">
              <h3>Summary <span className="so-muted" style={{ fontWeight: 600 }}><CurrencyTag /></span></h3>
              <div className="so-row"><span className="so-muted">Subtotal</span><span className="so-num">{fmtMoney(o.subtotal)}</span></div>
              {Number(o.total_discount) > 0 && <div className="so-row"><span className="so-muted">Discount</span><span className="so-num">- {fmtMoney(o.total_discount)}</span></div>}
              {Number(o.total_tax) > 0 && <div className="so-row"><span className="so-muted">Tax</span><span className="so-num">{fmtMoney(o.total_tax)}</span></div>}
              <div className="so-row total"><span>Total</span><span className="so-num">{fmtMoney(o.total)}</span></div>
              {whtEst > 0 && (
                <>
                  <div className="so-row"><span className="so-muted">WHT estimate{whtName ? ` (${whtName})` : ""}</span><span className="so-num">- {fmtMoney(whtEst)}</span></div>
                  <div className="so-row"><span className="so-muted">Expected receivable</span><span className="so-num">{fmtMoney(round2(Number(o.total) - whtEst))}</span></div>
                </>
              )}
            </div>

            <div className="so-card">
              <h3>Attachments</h3>
              {canEdit && (
                <>
                  <input id="so-files-d" type="file" multiple style={{ display: "none" }} onChange={e => { addFiles(e.target.files); e.currentTarget.value = "" }} />
                  <label htmlFor="so-files-d" style={{ display: "block", border: "1.5px dashed var(--border-strong)", borderRadius: 10, padding: 14, textAlign: "center", cursor: "pointer", color: "var(--text-muted)", fontSize: 12 }}>
                    <Upload size={18} style={{ display: "block", margin: "0 auto 4px" }} />
                    {uploading ? "Uploading..." : "Click to attach documents"}
                  </label>
                </>
              )}
              {attachments.length === 0 && !canEdit && <p className="so-muted" style={{ fontSize: 13, margin: 0 }}>No attachments.</p>}
              {attachments.map(a => (
                <div key={a.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "8px 0", borderBottom: "1px solid var(--border)", fontSize: 13 }}>
                  <a href={a.file_url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--primary)", display: "flex", gap: 6, alignItems: "center", minWidth: 0, overflow: "hidden" }}>
                    <FileText size={14} /> <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.file_name}</span>
                  </a>
                  {canEdit && <button className="so-btn" style={{ padding: 4, minHeight: 28 }} aria-label="Remove attachment" onClick={() => removeAttachment(a)}><X size={14} /></button>}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
// stage3c-sales-officer
