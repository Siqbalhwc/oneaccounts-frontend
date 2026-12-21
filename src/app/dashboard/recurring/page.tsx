"use client"

// Recurring billing: invoices waiting to be posted, the plans that prepare them, and history.
// Nothing is booked until an admin / accountant presses Post.

import { Suspense, useCallback, useEffect, useState } from "react"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
import Cur from "@/components/Cur"
import { useRouter, useSearchParams } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { Plus } from "lucide-react"
import { useRole } from "@/contexts/RoleContext"
import { usePlan } from "@/contexts/PlanContext"
import { useCompany } from "@/contexts/CompanyContext"
import { getWhatsAppLink } from "@/lib/whatsapp"
import { SHARE_FEATURE, sendWhatsAppWithLink } from "@/lib/shareLinkClient"
import CurrencyTag from "@/components/CurrencyTag"
import LinesEditor, { linesFromPlan, linesToPayload, type LineState, type ProjectOpt, type TaxCodeOpt } from "@/components/recurring/LinesEditor"
import { fmtMoney } from "@/lib/money"
import { FREQUENCY_LABELS, RECURRING_FEATURE, isMonthBased, type Frequency, type PlanLine } from "@/lib/recurringShared"

type Draft = {
  id: number; plan_id: number; plan_title: string; customer_id: number; customer_name: string
  customer_phone: string; customer_country_code: string
  period_date: string; due_date: string; status: string; items: PlanLine[]
  net: number; tax: number; gross: number
  invoice_id: number | null; invoice_no: string | null; invoice_total: number | null
}
type Plan = {
  id: number; title: string; customer_name: string; frequency: Frequency; day_of_month: number | null
  start_date: string; end_date: string | null; due_days: number; status: string
  next_run_date: string | null; gross: number; pending_count: number
}
type Tab = "pending" | "plans" | "history"

const fmtDate = (iso?: string | null) =>
  iso ? new Date(String(iso).slice(0, 10) + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "—"

function freqText(p: Plan) {
  const base = FREQUENCY_LABELS[p.frequency] || p.frequency
  if (!isMonthBased(p.frequency)) return base
  return p.day_of_month === 0 ? `${base}, last day` : `${base}, day ${p.day_of_month ?? 1}`
}

function RecurringContent() {
  const { currency: baseCur } = useBaseCurrency()
  const router = useRouter()
  const searchParams = useSearchParams()
  const { role } = useRole()
  const { hasFeature, loading: planLoading } = usePlan()
  const { companyId: cid } = useCompany()
  const canManage = role === "admin" || role === "accountant"

  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const [tab, setTab] = useState<Tab>("pending")
  const [pending, setPending] = useState<Draft[]>([])
  const [history, setHistory] = useState<Draft[]>([])
  const [plans, setPlans] = useState<Plan[]>([])
  const [isNGO, setIsNGO] = useState(false)
  const [taxOn, setTaxOn] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string>("")
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string; wa?: { draft: Draft; invoiceId: number; invoiceNo: string; total: number } } | null>(null)
  const [blocked, setBlocked] = useState("")

  const [projects, setProjects] = useState<ProjectOpt[]>([])
  const [taxCodes, setTaxCodes] = useState<TaxCodeOpt[]>([])
  const [editing, setEditing] = useState<Draft | null>(null)
  const [editLines, setEditLines] = useState<LineState[]>([])
  const [editDue, setEditDue] = useState("")
  const [editErr, setEditErr] = useState("")
  const [editSaving, setEditSaving] = useState(false)

  // Never throws: a dropped connection comes back as a normal failed result with a clear message,
  // so buttons never stay stuck on "Posting..." and the page never stays on "Loading...".
  const api = async (url: string, init?: RequestInit) => {
    try {
      const res = await fetch(url, init)
      const data = await res.json().catch(() => ({}))
      return { ok: res.ok, status: res.status, data }
    } catch {
      return { ok: false, status: 0, data: { error: "Network error. Please check your connection and try again." } as any }
    }
  }

  // In-app confirmation (replaces the browser's own pop-up window).
  const [dlg, setDlg] = useState<{ title: string; lines: string[]; confirmLabel: string; onConfirm: () => void } | null>(null)
  const ask = (title: string, lines: string[], confirmLabel: string, onConfirm: () => void) =>
    setDlg({ title, lines, confirmLabel, onConfirm })

  const loadAll = useCallback(async () => {
    const [d, p, h] = await Promise.all([
      api("/api/recurring/drafts?view=pending"),
      api("/api/recurring/plans"),
      api("/api/recurring/drafts?view=history"),
    ])
    if (d.status === 403) { setBlocked(d.data?.error || "Recurring billing is not available."); setLoading(false); return }
    if (d.ok) { setPending(d.data.drafts || []); setIsNGO(!!d.data.isNGO); setTaxOn(!!d.data.taxOn) }
    if (p.ok) setPlans(p.data.plans || [])
    if (h.ok) setHistory(h.data.drafts || [])
    if (!d.ok && !p.ok) setBanner({ kind: "err", text: d.data?.error || "Could not load. Please try again." })
    setLoading(false)
  }, [])

  useEffect(() => {
    if (planLoading || !hasFeature(RECURRING_FEATURE) || !canManage) return
    loadAll()
    const saved = searchParams.get("saved")
    if (saved) {
      const ready = Number(searchParams.get("ready") || 0)
      setBanner({
        kind: "ok",
        text: saved === "edit"
          ? "Plan updated. Changes apply to future invoices."
          : ready > 0
            ? `Plan saved. ${ready} invoice${ready === 1 ? " is" : "s are"} ready to post.`
            : "Plan saved. The first invoice will be prepared on its date.",
      })
      if (ready > 0) setTab("pending")
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planLoading, canManage])

  // projects + tax codes for the edit window (same sources as the invoice screen).
  // Company comes from the dashboard's company context, not the login token.
  useEffect(() => {
    if (!editing || !cid) return
    supabase.from("projects").select("id,name,donor_id").eq("company_id", cid).is("deleted_at", null).not("donor_id", "is", null).order("name")
      .then(r => r.data && setProjects(r.data as ProjectOpt[]))
    if (taxOn) {
      supabase.from("tax_codes").select("id, code, name, rate").eq("company_id", cid).order("code")
        .then(r => r.data && setTaxCodes(r.data as TaxCodeOpt[]))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, cid])

  const refreshAfter = async () => { await loadAll() }

  const post = (d: Draft) =>
    ask(
      "Post this invoice?",
      [`${d.customer_name}`, `Invoice date: ${fmtDate(d.period_date)}`, `Amount: ${baseCur} ${fmtMoney(d.gross)}`, "This creates the invoice and its journal entry in your books."],
      "Post invoice",
      () => doPost(d)
    )

  const doPost = async (d: Draft) => {
    setBusy(`post-${d.id}`)
    setBanner(null)
    const r = await api(`/api/recurring/drafts/${d.id}/post`, { method: "POST" })
    setBusy("")
    if (r.ok && r.data?.invoice_id) {
      setBanner({
        kind: "ok",
        text: `Invoice ${r.data.invoice_no || ""} posted for ${d.customer_name}.${r.data.warning ? " " + r.data.warning : ""}`,
        wa: { draft: d, invoiceId: Number(r.data.invoice_id), invoiceNo: String(r.data.invoice_no || ""), total: Number(r.data.total ?? d.gross) },
      })
    } else {
      setBanner({ kind: "err", text: r.data?.error || "Could not post the invoice." })
    }
    await refreshAfter()
  }

  const skip = (d: Draft) =>
    ask(
      "Skip this invoice?",
      [`${d.customer_name} - ${fmtDate(d.period_date)}`, "Nothing is created. The plan carries on with the next date."],
      "Skip invoice",
      () => doSkip(d)
    )

  const doSkip = async (d: Draft) => {
    setBusy(`skip-${d.id}`)
    setBanner(null)
    const r = await api(`/api/recurring/drafts/${d.id}/skip`, { method: "POST" })
    setBusy("")
    setBanner(r.ok ? { kind: "ok", text: "Invoice skipped." } : { kind: "err", text: r.data?.error || "Could not skip the invoice." })
    await refreshAfter()
  }

  const openEdit = (d: Draft) => {
    setEditing(d)
    setEditLines(linesFromPlan(d.items))
    setEditDue(String(d.due_date).slice(0, 10))
    setEditErr("")
  }

  const saveEdit = async () => {
    if (!editing) return
    if (editLines.some(l => !l.description.trim() || !Number(l.qty) || l.unit_price === "")) {
      setEditErr("Enter a description, quantity and rate for every line.")
      return
    }
    setEditSaving(true)
    setEditErr("")
    const r = await api(`/api/recurring/drafts/${editing.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: linesToPayload(editLines), due_date: editDue }),
    })
    setEditSaving(false)
    if (!r.ok) { setEditErr(r.data?.error || "Could not save."); return }
    setEditing(null)
    setBanner({ kind: "ok", text: "Invoice updated. It is still waiting to be posted." })
    await refreshAfter()
  }

  const planAction = (p: Plan, action: "pause" | "resume" | "end") =>
    ask(
      action === "pause" ? `Pause "${p.title}"?` : action === "resume" ? `Resume "${p.title}"?` : `End "${p.title}"?`,
      [
        action === "pause" ? "No new invoices are prepared while it is paused."
        : action === "resume" ? "It continues from its next scheduled date. Invoices for the paused period are not created."
        : "No more invoices will be prepared. Invoices already posted stay as they are. This cannot be undone.",
      ],
      action === "pause" ? "Pause plan" : action === "resume" ? "Resume plan" : "End plan",
      () => doPlanAction(p, action)
    )

  const doPlanAction = async (p: Plan, action: "pause" | "resume" | "end") => {
    setBusy(`plan-${p.id}`)
    setBanner(null)
    const r = await api(`/api/recurring/plans/${p.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) })
    setBusy("")
    setBanner(r.ok ? { kind: "ok", text: action === "pause" ? "Plan paused." : action === "resume" ? "Plan resumed." : "Plan ended." } : { kind: "err", text: r.data?.error || "Could not change the plan." })
    await refreshAfter()
  }

  const sendWhatsApp = (d: Draft, invoiceId: number, invoiceNo: string, total: number) => {
    if (!d.customer_phone) { setBanner({ kind: "err", text: "No phone number for this customer." }); return }
    sendWhatsAppWithLink({
      secureOn: hasFeature(SHARE_FEATURE),
      docType: "invoice",
      docId: invoiceId,
      build: (invoiceLink) => {
        const message = [
          `Dear ${d.customer_name},`,
          ``,
          `Your invoice ${invoiceNo} of ${baseCur} ${fmtMoney(total)} has been generated.`,
          ``,
          `📄 View Online: ${invoiceLink}`,
          `📅 Date: ${String(d.period_date).slice(0, 10)}`,
          `📆 Due: ${String(d.due_date).slice(0, 10)}`,
          ``,
          `Thank you for your business.`,
          `— OneAccounts by Siqbal`,
        ].join("\n")
        return getWhatsAppLink(d.customer_phone, message)
      },
      onError: (m) => setBanner({ kind: "err", text: m }),
    })
  }

  if (planLoading) return <div style={{ padding: 24, color: "var(--text-muted)" }}>Loading…</div>
  if (!hasFeature(RECURRING_FEATURE)) return <div style={{ padding: 24, color: "var(--text-muted)" }}>Recurring billing is not switched on for your company.</div>
  if (!canManage) return <div style={{ padding: 24, color: "var(--text-muted)" }}>Only an admin or accountant can use recurring billing.</div>
  if (blocked) return <div style={{ padding: 24, color: "var(--text-muted)" }}>{blocked}</div>

  const pendingTotal = pending.reduce((s, d) => s + d.gross, 0)
  const activePlans = plans.filter(p => p.status === "active").length

  const statusColor = (s: string) => (s === "active" ? "#10B981" : s === "paused" ? "#F59E0B" : "#6B7280")

  const draftActions = (d: Draft) => (
    d.status === "posting" ? (
      <span style={{ fontSize: 12, color: "var(--text-muted)" }}>Posting…</span>
    ) : (
      <div className="rb-actions">
        <button className="oa-btn oa-btn-primary" disabled={!!busy} onClick={() => post(d)}>{busy === `post-${d.id}` ? "Posting…" : "Post"}</button>
        <button className="oa-btn" disabled={!!busy} onClick={() => openEdit(d)}>Edit</button>
        <button className="oa-btn oa-btn-outline" disabled={!!busy} onClick={() => skip(d)}>Skip</button>
      </div>
    )
  )

  const planActions = (p: Plan) => (
    <div className="rb-actions">
      {p.status !== "ended" && <button className="oa-btn" disabled={!!busy} onClick={() => router.push(`/dashboard/recurring/new?id=${p.id}`)}>Edit</button>}
      {p.status === "active" && <button className="oa-btn" disabled={!!busy} onClick={() => planAction(p, "pause")}>Pause</button>}
      {p.status === "paused" && <button className="oa-btn oa-btn-primary" disabled={!!busy} onClick={() => planAction(p, "resume")}>Resume</button>}
      {p.status !== "ended" && <button className="oa-btn oa-btn-outline" disabled={!!busy} onClick={() => planAction(p, "end")}>End</button>}
    </div>
  )

  return (
    <div className="page-wrap rb-page" style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .rb-page .rb-card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; overflow: hidden; box-shadow: var(--shadow-sm); }
        .rb-page .rb-summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; margin-bottom: 16px; }
        .rb-page .rb-sum { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 14px; }
        .rb-page .rb-sum-l { font-size: 10px; font-weight: 700; text-transform: uppercase; color: var(--text-muted); margin-bottom: 4px; }
        .rb-page .rb-sum-v { font-size: 20px; font-weight: 800; font-variant-numeric: tabular-nums; }
        .rb-page .rb-tabs { display: flex; gap: 6px; margin-bottom: 14px; flex-wrap: wrap; }
        .rb-page .rb-tab { border: 1px solid var(--border); background: var(--card); color: var(--text-muted); border-radius: 999px; padding: 7px 14px; font-size: 13px; font-weight: 700; cursor: pointer; }
        .rb-page .rb-tab.on { background: var(--primary); color: #fff; border-color: var(--primary); }
        .rb-page table { width: 100%; border-collapse: collapse; min-width: 700px; }
        .rb-page th { text-align: left; font-size: 10px; font-weight: 700; text-transform: uppercase; color: var(--text-muted); padding: 10px 14px; border-bottom: 1px solid var(--border); white-space: nowrap; }
        .rb-page td { padding: 11px 14px; font-size: 13px; border-bottom: 1px solid var(--border); vertical-align: middle; }
        .rb-page tr:last-child td { border-bottom: none; }
        .rb-page .r { text-align: right; font-variant-numeric: tabular-nums; }
        .rb-page .rb-scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; }
        .rb-page .rb-actions { display: flex; gap: 6px; justify-content: flex-end; flex-wrap: wrap; }
        .rb-page .rb-actions .oa-btn { padding: 6px 12px; font-size: 12px; }
        .rb-page .rb-cards { display: none; flex-direction: column; gap: 10px; }
        .rb-page .rb-c { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; box-shadow: var(--shadow-sm); }
        .rb-page .rb-c-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
        .rb-page .rb-c-name { font-size: 14px; font-weight: 700; }
        .rb-page .rb-c-sub { font-size: 12px; color: var(--text-muted); margin-top: 2px; }
        .rb-page .rb-c-amt { font-size: 15px; font-weight: 800; white-space: nowrap; font-variant-numeric: tabular-nums; }
        .rb-page .rb-c-foot { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--border); }
        .rb-page .rb-c-foot .rb-actions { justify-content: stretch; }
        .rb-page .rb-c-foot .rb-actions .oa-btn { flex: 1 1 0; min-height: 40px; }
        .rb-page .rb-empty { text-align: center; color: var(--text-muted); padding: 32px 16px; }
        .rb-page .rb-banner { border-radius: 10px; padding: 10px 12px; font-size: 13px; margin-bottom: 14px; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; }
        .rb-page .rb-banner.ok { background: #ECFDF5; color: #065F46; border: 1px solid #A7F3D0; }
        .rb-page .rb-banner.err { background: #FEF2F2; color: #B91C1C; border: 1px solid #FECACA; }
        .rb-page .rb-banner .oa-btn { padding: 5px 10px; font-size: 12px; }
        .rb-modal { position: fixed; inset: 0; background: rgba(0,0,0,.45); z-index: 80; display: flex; align-items: flex-start; justify-content: center; overflow-y: auto; padding: 24px 12px; }
        .rb-modal-box { background: var(--bg); border: 1px solid var(--border); border-radius: 14px; width: 100%; max-width: 1100px; padding: 16px; color: var(--text); font-family: 'Inter', sans-serif; }
        .rb-dlg { position: fixed; inset: 0; background: rgba(0,0,0,.5); z-index: 1000; display: flex; align-items: center; justify-content: center; padding: 16px; }
        .rb-dlg-box { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 22px; max-width: 400px; width: 100%; box-shadow: 0 12px 32px rgba(0,0,0,.3); font-family: 'Inter', sans-serif; }
        .rb-modal-lbl { display: block; font-size: 10px; font-weight: 700; text-transform: uppercase; color: var(--text-muted); margin-bottom: 4px; }
        .rb-modal-in { height: 38px; border: 1.5px solid var(--border); border-radius: 8px; padding: 0 10px; font-size: 13px; background: var(--card); color: var(--text); box-sizing: border-box; }
        @media (max-width: 640px) {
          .rb-page .rb-desktop { display: none; }
          .rb-page .rb-cards { display: flex; }
        }
        @media (max-width: 480px) {
          .page-wrap.rb-page { padding: 12px !important; }
          .rb-modal { padding: 0; }
          .rb-modal-box { border-radius: 0; min-height: 100vh; }
        }
      `}</style>

      <div className="oa-list-header">
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>🔁 Recurring Billing</h1>
          <p style={{ fontSize: 13, color: "var(--text-muted)", margin: 0 }}>Invoices are prepared on schedule. You check them and post them.</p>
        </div>
        <div className="oa-list-actions">
          <button className="oa-btn oa-btn-primary" onClick={() => router.push("/dashboard/recurring/new")}><Plus size={16} /> New Plan</button>
        </div>
      </div>

      {banner && (
        <div className={`rb-banner ${banner.kind}`}>
          <span>{banner.text}</span>
          {banner.wa && (
            <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button className="oa-btn" onClick={() => router.push(`/dashboard/invoices/${banner.wa!.invoiceId}`)}>Open invoice</button>
              <button className="oa-btn oa-btn-whatsapp" onClick={() => sendWhatsApp(banner.wa!.draft, banner.wa!.invoiceId, banner.wa!.invoiceNo, banner.wa!.total)}>Send WhatsApp</button>
            </span>
          )}
        </div>
      )}

      <div className="rb-summary">
        <div className="rb-sum"><div className="rb-sum-l">Waiting to post</div><div className="rb-sum-v" style={{ color: pending.length ? "#F59E0B" : undefined }}>{pending.length}</div></div>
        <div className="rb-sum"><div className="rb-sum-l">Waiting amount</div><div className="rb-sum-v"><CurrencyTag size={12} />{fmtMoney(pendingTotal)}</div></div>
        <div className="rb-sum"><div className="rb-sum-l">Running plans</div><div className="rb-sum-v">{activePlans}</div></div>
      </div>

      <div className="rb-tabs">
        <button className={`rb-tab${tab === "pending" ? " on" : ""}`} onClick={() => setTab("pending")}>To post ({pending.length})</button>
        <button className={`rb-tab${tab === "plans" ? " on" : ""}`} onClick={() => setTab("plans")}>Plans ({plans.length})</button>
        <button className={`rb-tab${tab === "history" ? " on" : ""}`} onClick={() => setTab("history")}>History</button>
      </div>

      {loading ? (
        <div className="rb-card"><div className="rb-empty">Loading…</div></div>
      ) : tab === "pending" ? (
        pending.length === 0 ? (
          <div className="rb-card"><div className="rb-empty">Nothing is waiting. New invoices appear here on their scheduled date.</div></div>
        ) : (
          <>
            <div className="rb-card rb-desktop"><div className="rb-scroll"><table>
              <thead><tr><th>Invoice date</th><th>Customer</th><th>Plan</th><th>Due</th><th className="r">Total (<Cur />)</th><th style={{ textAlign: "right" }}>Actions</th></tr></thead>
              <tbody>{pending.map(d => (
                <tr key={d.id}>
                  <td style={{ whiteSpace: "nowrap", fontWeight: 600 }}>{fmtDate(d.period_date)}</td>
                  <td>{d.customer_name}</td>
                  <td style={{ color: "var(--text-muted)" }}>{d.plan_title}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{fmtDate(d.due_date)}</td>
                  <td className="r" style={{ fontWeight: 700 }}>{fmtMoney(d.gross)}</td>
                  <td>{draftActions(d)}</td>
                </tr>
              ))}</tbody>
            </table></div></div>
            <div className="rb-cards">{pending.map(d => (
              <div className="rb-c" key={d.id}>
                <div className="rb-c-top">
                  <div><div className="rb-c-name">{d.customer_name}</div><div className="rb-c-sub">{d.plan_title}</div></div>
                  <div className="rb-c-amt">{fmtMoney(d.gross)}</div>
                </div>
                <div className="rb-c-sub" style={{ marginTop: 6 }}>Invoice date {fmtDate(d.period_date)} · Due {fmtDate(d.due_date)}</div>
                <div className="rb-c-foot">{draftActions(d)}</div>
              </div>
            ))}</div>
          </>
        )
      ) : tab === "plans" ? (
        plans.length === 0 ? (
          <div className="rb-card"><div className="rb-empty">No plans yet. Press “New Plan” to start one.</div></div>
        ) : (
          <>
            <div className="rb-card rb-desktop"><div className="rb-scroll"><table>
              <thead><tr><th>Plan</th><th>Customer</th><th>How often</th><th>Next invoice</th><th className="r">Amount (<Cur />)</th><th>Status</th><th style={{ textAlign: "right" }}>Actions</th></tr></thead>
              <tbody>{plans.map(p => (
                <tr key={p.id}>
                  <td style={{ fontWeight: 600 }}>{p.title}{p.pending_count > 0 && <span style={{ marginLeft: 6, fontSize: 11, color: "#F59E0B" }}>({p.pending_count} to post)</span>}</td>
                  <td>{p.customer_name}</td>
                  <td style={{ color: "var(--text-muted)" }}>{freqText(p)}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{p.status === "active" ? fmtDate(p.next_run_date) : "—"}</td>
                  <td className="r" style={{ fontWeight: 700 }}>{fmtMoney(p.gross)}</td>
                  <td style={{ fontWeight: 700, color: statusColor(p.status), textTransform: "capitalize" }}>{p.status}</td>
                  <td>{planActions(p)}</td>
                </tr>
              ))}</tbody>
            </table></div></div>
            <div className="rb-cards">{plans.map(p => (
              <div className="rb-c" key={p.id}>
                <div className="rb-c-top">
                  <div><div className="rb-c-name">{p.title}</div><div className="rb-c-sub">{p.customer_name}</div></div>
                  <div className="rb-c-amt">{fmtMoney(p.gross)}</div>
                </div>
                <div className="rb-c-sub" style={{ marginTop: 6 }}>{freqText(p)}</div>
                <div className="rb-c-sub" style={{ marginTop: 2 }}>
                  <b style={{ color: statusColor(p.status), textTransform: "capitalize" }}>{p.status}</b>
                  {p.status === "active" && <> · Next invoice {fmtDate(p.next_run_date)}</>}
                  {p.pending_count > 0 && <> · {p.pending_count} to post</>}
                </div>
                <div className="rb-c-foot">{planActions(p)}</div>
              </div>
            ))}</div>
          </>
        )
      ) : (
        history.length === 0 ? (
          <div className="rb-card"><div className="rb-empty">Nothing posted or skipped yet.</div></div>
        ) : (
          <>
            <div className="rb-card rb-desktop"><div className="rb-scroll"><table>
              <thead><tr><th>Invoice date</th><th>Customer</th><th>Plan</th><th>Invoice</th><th className="r">Total (<Cur />)</th><th style={{ textAlign: "right" }}>Actions</th></tr></thead>
              <tbody>{history.map(d => (
                <tr key={d.id}>
                  <td style={{ whiteSpace: "nowrap", fontWeight: 600 }}>{fmtDate(d.period_date)}</td>
                  <td>{d.customer_name}</td>
                  <td style={{ color: "var(--text-muted)" }}>{d.plan_title}</td>
                  <td>{d.status === "posted" && d.invoice_id
                    ? <a style={{ color: "var(--primary)", fontWeight: 600, cursor: "pointer" }} onClick={() => router.push(`/dashboard/invoices/${d.invoice_id}`)}>{d.invoice_no || `#${d.invoice_id}`}</a>
                    : <span style={{ color: "var(--text-muted)" }}>Skipped</span>}</td>
                  <td className="r" style={{ fontWeight: 700 }}>{fmtMoney(d.status === "posted" && d.invoice_total != null ? d.invoice_total : d.gross)}</td>
                  <td><div className="rb-actions">{d.status === "posted" && d.invoice_id && <button className="oa-btn oa-btn-whatsapp" onClick={() => sendWhatsApp(d, d.invoice_id!, d.invoice_no || "", d.invoice_total ?? d.gross)}>WhatsApp</button>}</div></td>
                </tr>
              ))}</tbody>
            </table></div></div>
            <div className="rb-cards">{history.map(d => (
              <div className="rb-c" key={d.id}>
                <div className="rb-c-top">
                  <div><div className="rb-c-name">{d.customer_name}</div><div className="rb-c-sub">{d.plan_title}</div></div>
                  <div className="rb-c-amt">{fmtMoney(d.status === "posted" && d.invoice_total != null ? d.invoice_total : d.gross)}</div>
                </div>
                <div className="rb-c-sub" style={{ marginTop: 6 }}>
                  {fmtDate(d.period_date)} · {d.status === "posted" ? (d.invoice_no || `#${d.invoice_id}`) : "Skipped"}
                </div>
                {d.status === "posted" && d.invoice_id && (
                  <div className="rb-c-foot"><div className="rb-actions">
                    <button className="oa-btn" onClick={() => router.push(`/dashboard/invoices/${d.invoice_id}`)}>Open</button>
                    <button className="oa-btn oa-btn-whatsapp" onClick={() => sendWhatsApp(d, d.invoice_id!, d.invoice_no || "", d.invoice_total ?? d.gross)}>WhatsApp</button>
                  </div></div>
                )}
              </div>
            ))}</div>
          </>
        )
      )}

      {dlg && (
        <div className="rb-dlg" onClick={() => setDlg(null)}>
          <div className="rb-dlg-box" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: "0 0 10px 0", fontSize: 16, fontWeight: 700, color: "var(--text)" }}>{dlg.title}</h3>
            <div style={{ fontSize: 13, color: "var(--text-muted)", lineHeight: 1.55, margin: "0 0 18px 0", display: "flex", flexDirection: "column", gap: 6 }}>
              {dlg.lines.map((t, i) => <span key={i} style={i === 0 && dlg.lines.length > 1 ? { color: "var(--text)", fontWeight: 600 } : undefined}>{t}</span>)}
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
              <button className="oa-btn oa-btn-outline" onClick={() => setDlg(null)}>Cancel</button>
              <button className="oa-btn oa-btn-primary" autoFocus onClick={() => { const go = dlg.onConfirm; setDlg(null); go() }}>{dlg.confirmLabel}</button>
            </div>
          </div>
        </div>
      )}

      {editing && (
        <div className="rb-modal" onClick={(e) => { if (e.target === e.currentTarget && !editSaving) setEditing(null) }}>
          <div className="rb-modal-box">
            <h2 style={{ fontSize: 18, fontWeight: 800, margin: "0 0 2px" }}>Edit invoice before posting</h2>
            <p style={{ fontSize: 13, color: "var(--text-muted)", margin: "0 0 12px" }}>
              {editing.customer_name} · invoice date {fmtDate(editing.period_date)}. Only this invoice changes; the plan is not changed.
            </p>
            {editErr && <div className="rb-banner err">{editErr}</div>}
            <div style={{ marginBottom: 12 }}>
              <label className="rb-modal-lbl">Due date</label>
              <input className="rb-modal-in" type="date" value={editDue} onChange={e => setEditDue(e.target.value)} />
            </div>
            <LinesEditor lines={editLines} onChange={setEditLines} isNGO={isNGO} taxOn={taxOn} taxCodes={taxCodes} projects={projects} />
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap", marginTop: 14 }}>
              <button className="oa-btn" disabled={editSaving} onClick={() => setEditing(null)}>Cancel</button>
              <button className="oa-btn oa-btn-primary" disabled={editSaving} onClick={saveEdit}>{editSaving ? "Saving…" : "Save changes"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default function RecurringBillingPage() {
  return (
    <Suspense fallback={<div style={{ padding: 24, color: "var(--text-muted)" }}>Loading…</div>}>
      <RecurringContent />
    </Suspense>
  )
}
