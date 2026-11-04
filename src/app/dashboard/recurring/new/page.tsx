"use client"

// Create (or edit) a recurring billing plan.
// Edit mode (?id=) can change the name, end date, due days, notes and lines - for FUTURE invoices only.
// Customer, how often, invoice day and start date are fixed once a plan exists.

import { Suspense, useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import BackButton from "@/components/BackButton"
import EntityPicker from "@/components/entity-picker/EntityPicker"
import { useRole } from "@/contexts/RoleContext"
import { useBreadcrumbContext } from "@/contexts/BreadcrumbContext"
import { usePlan } from "@/contexts/PlanContext"
import { useCompany } from "@/contexts/CompanyContext"
import LinesEditor, { blankLine, linesFromPlan, linesToPayload, type LineState, type ProjectOpt, type TaxCodeOpt } from "@/components/recurring/LinesEditor"
import { FREQUENCIES, FREQUENCY_LABELS, RECURRING_FEATURE, creditDaysFromTerms, isMonthBased, pktToday, type Frequency } from "@/lib/recurringShared"

const fmtDate = (iso: string) =>
  new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })

function NewPlanContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const editId = searchParams.get("id")
  const { role } = useRole()
  const { hasFeature, loading: planLoading } = usePlan()
  const { setCurrentLabel } = useBreadcrumbContext()
  const { companyId: cid } = useCompany()
  const taxOn = hasFeature("tax_management")
  const canEdit = role === "admin" || role === "accountant"

  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const [isNGO, setIsNGO] = useState(false)
  const [projects, setProjects] = useState<ProjectOpt[]>([])
  const [taxCodes, setTaxCodes] = useState<TaxCodeOpt[]>([])

  const [customer, setCustomer] = useState<any | null>(null)
  const [customerName, setCustomerName] = useState("")
  const [title, setTitle] = useState("")
  const [frequency, setFrequency] = useState<Frequency>("monthly")
  const [day, setDay] = useState("1")
  const [startDate, setStartDate] = useState(pktToday())
  const [endDate, setEndDate] = useState("")
  const [dueDays, setDueDays] = useState("15")
  const [notes, setNotes] = useState("")
  const [lines, setLines] = useState<LineState[]>([blankLine()])

  const [preview, setPreview] = useState<string[]>([])
  const [previewMsg, setPreviewMsg] = useState("")
  const [planStatus, setPlanStatus] = useState("")
  const [nextRun, setNextRun] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")

  // projects, tax codes, business type (same sources as the invoice screen).
  // The company comes from the dashboard's company context (read from user_roles on the server),
  // not from the login token, which can be missing app_metadata.company_id.
  useEffect(() => {
    if (!cid) { if (!editId) setLoading(false); return }
    supabase.from("companies").select("business_type").eq("id", cid).single()
      .then(({ data }) => setIsNGO((data?.business_type || "") === "ngo"))
    supabase.from("projects").select("id,name,donor_id").eq("company_id", cid).is("deleted_at", null).not("donor_id", "is", null).order("name")
      .then(r => r.data && setProjects(r.data as ProjectOpt[]))
    if (taxOn) {
      supabase.from("tax_codes").select("id, code, name, rate").eq("company_id", cid).order("code")
        .then(r => r.data && setTaxCodes(r.data as TaxCodeOpt[]))
    }
    if (!editId) setLoading(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taxOn, cid])

  useEffect(() => { if (editId) setCurrentLabel("Edit Plan") }, [editId, setCurrentLabel])

  // edit mode: load the plan
  useEffect(() => {
    if (!editId) return
    fetch(`/api/recurring/plans/${editId}`)
      .then(async r => ({ ok: r.ok, data: await r.json().catch(() => ({})) }))
      .then(({ ok, data }) => {
        if (!ok || !data?.plan) { setError(data?.error || "Could not load the plan."); setLoading(false); return }
        const p = data.plan
        setCustomerName(p.customer_name || "")
        setTitle(p.title || "")
        setFrequency(p.frequency)
        setDay(String(p.day_of_month ?? 1))
        setStartDate(String(p.start_date).slice(0, 10))
        setEndDate(p.end_date ? String(p.end_date).slice(0, 10) : "")
        setDueDays(String(p.due_days ?? 0))
        setNotes(p.notes || "")
        setLines(linesFromPlan(data.plan.items))
        setPlanStatus(p.status)
        setNextRun(p.next_run_date ? String(p.next_run_date).slice(0, 10) : null)
        setLoading(false)
      })
      .catch(() => { setError("Could not load the plan."); setLoading(false) })
  }, [editId])

  // live preview of the next invoice dates (new plans only)
  useEffect(() => {
    if (editId || !startDate) return
    const t = setTimeout(() => {
      const qs = new URLSearchParams({ start: startDate, frequency, count: "3" })
      if (isMonthBased(frequency)) qs.set("day", day)
      if (endDate) qs.set("end", endDate)
      fetch(`/api/recurring/preview?${qs.toString()}`)
        .then(async r => ({ ok: r.ok, data: await r.json().catch(() => ({})) }))
        .then(({ ok, data }) => {
          if (ok && Array.isArray(data.dates)) {
            setPreview(data.dates)
            setPreviewMsg(data.dates.length === 0 ? "No invoice date falls between the start and end date." : "")
          } else {
            setPreview([])
            setPreviewMsg(data?.error || "")
          }
        })
        .catch(() => { setPreview([]); setPreviewMsg("") })
    }, 300)
    return () => clearTimeout(t)
  }, [editId, startDate, frequency, day, endDate])

  const save = async () => {
    setError("")
    if (!editId && !customer) { setError("Select a customer."); return }
    if (!title.trim()) { setError("Enter a name for the plan."); return }
    if (!startDate) { setError("Enter the start date."); return }
    if (lines.some(l => !l.description.trim() || !Number(l.qty) || l.unit_price === "")) {
      setError("Enter a description, quantity and rate for every line.")
      return
    }
    setSaving(true)
    try {
      const base = {
        title: title.trim(),
        end_date: endDate || null,
        due_days: Number(dueDays || 0),
        notes: notes.trim(),
        items: linesToPayload(lines),
      }
      const res = editId
        ? await fetch(`/api/recurring/plans/${editId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(base) })
        : await fetch("/api/recurring/plans", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...base,
              customer_id: customer.id,
              frequency,
              day_of_month: isMonthBased(frequency) ? Number(day) : null,
              start_date: startDate,
            }),
          })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data?.error || "Could not save the plan."); setSaving(false); return }
      router.push(`/dashboard/recurring?saved=${editId ? "edit" : "new"}&ready=${Number(data?.generated || 0)}`)
    } catch {
      setError("Network error. Please check your connection and try again.")
      setSaving(false)
    }
  }

  if (planLoading) return <div style={{ padding: 24, color: "var(--text-muted)" }}>Loading…</div>
  if (!hasFeature(RECURRING_FEATURE)) {
    return <div style={{ padding: 24, color: "var(--text-muted)" }}>Recurring billing is not switched on for your company.</div>
  }
  if (!canEdit) return <div style={{ padding: 24, color: "var(--text-muted)" }}>Only an admin or accountant can manage recurring plans.</div>

  const ended = planStatus === "ended"

  return (
    <div className="page-wrap rb-page" style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .rb-page .rb-card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 16px; margin-bottom: 14px; box-shadow: var(--shadow-sm); }
        .rb-page .rb-h { font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: .5px; color: var(--text-muted); margin-bottom: 10px; }
        .rb-page .rb-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-top: 12px; }
        .rb-page .rb-lbl { display: block; font-size: 10px; font-weight: 700; text-transform: uppercase; color: var(--text-muted); margin-bottom: 4px; }
        .rb-page .rb-in { width: 100%; height: 38px; border: 1.5px solid var(--border); border-radius: 8px; padding: 0 10px; font-size: 13px; background: var(--card); color: var(--text); outline: none; box-sizing: border-box; }
        .rb-page .rb-in:focus { border-color: var(--primary); }
        .rb-page .rb-in:disabled { opacity: .65; cursor: not-allowed; }
        .rb-page .rb-hint { font-size: 12px; color: var(--text-muted); margin-top: 6px; }
        .rb-page .rb-err { background: #FEF2F2; color: #B91C1C; border: 1px solid #FECACA; border-radius: 10px; padding: 10px 12px; font-size: 13px; margin-bottom: 14px; }
        .rb-page .rb-dates { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
        .rb-page .rb-chip { background: var(--bg-soft); border: 1px solid var(--border); border-radius: 999px; padding: 4px 10px; font-size: 12px; font-weight: 600; }
        .rb-page .rb-footer { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; }
        @media (max-width: 480px) {
          .page-wrap.rb-page { padding: 12px !important; }
          .rb-page .rb-row { grid-template-columns: 1fr; }
          .rb-page .rb-footer > .oa-btn { flex: 1 1 100%; min-height: 42px; }
        }
      `}</style>

      <div className="oa-list-header">
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>🔁 {editId ? "Edit Recurring Plan" : "New Recurring Plan"}</h1>
          <p style={{ fontSize: 13, color: "var(--text-muted)", margin: 0 }}>
            {editId ? "Changes apply to future invoices only." : "The system prepares the invoice on schedule. You check it and post it."}
          </p>
        </div>
        <div className="oa-list-actions"><BackButton fallbackHref="/dashboard/recurring" label="Back" /></div>
      </div>

      {loading ? (
        <div style={{ color: "var(--text-muted)" }}>Loading…</div>
      ) : (
        <>
          {error && <div className="rb-err">{error}</div>}
          {ended && <div className="rb-err">This plan has ended and cannot be changed. Create a new plan instead.</div>}

          <div className="rb-card">
            <div className="rb-h">Customer and schedule</div>
            {editId ? (
              <div>
                <label className="rb-lbl">Customer</label>
                <div style={{ fontWeight: 700 }}>{customerName}</div>
              </div>
            ) : (
              <EntityPicker
                entityType="customer"
                value={customer}
                onChange={(record) => {
                  setCustomer(record)
                  if (record) setDueDays(String(creditDaysFromTerms((record as any).payment_terms)))
                }}
                label="Customer"
                required
                allowCreate={false}
              />
            )}

            <div className="rb-row">
              <div style={{ gridColumn: "1 / -1" }}>
                <label className="rb-lbl">Plan name *</label>
                <input className="rb-in" value={title} maxLength={120} onChange={e => setTitle(e.target.value)} placeholder="e.g. Monthly membership 2026" disabled={ended} />
              </div>
              <div>
                <label className="rb-lbl">How often *</label>
                <select className="rb-in" value={frequency} onChange={e => setFrequency(e.target.value as Frequency)} disabled={!!editId}>
                  {FREQUENCIES.map(f => <option key={f} value={f}>{FREQUENCY_LABELS[f]}</option>)}
                </select>
              </div>
              {isMonthBased(frequency) ? (
                <div>
                  <label className="rb-lbl">Invoice day of the month</label>
                  <select className="rb-in" value={day} onChange={e => setDay(e.target.value)} disabled={!!editId}>
                    {Array.from({ length: 28 }, (_, i) => i + 1).map(d => (
                      <option key={d} value={String(d)}>{d === 1 ? "1st (recommended)" : String(d)}</option>
                    ))}
                    <option value="0">Last day of the month</option>
                  </select>
                </div>
              ) : <div />}
              <div>
                <label className="rb-lbl">Start date *</label>
                <input className="rb-in" type="date" value={startDate} onChange={e => setStartDate(e.target.value)} disabled={!!editId} />
              </div>
              <div>
                <label className="rb-lbl">End date (optional)</label>
                <input className="rb-in" type="date" value={endDate} onChange={e => setEndDate(e.target.value)} disabled={ended} />
              </div>
              <div>
                <label className="rb-lbl">Due after (days)</label>
                <input className="rb-in" inputMode="numeric" value={dueDays} onChange={e => setDueDays(e.target.value.replace(/\D/g, "").slice(0, 3))} disabled={ended} />
              </div>
              <div>
                <label className="rb-lbl">Notes (printed on the invoice)</label>
                <input className="rb-in" value={notes} maxLength={500} onChange={e => setNotes(e.target.value)} disabled={ended} />
              </div>
            </div>

            {editId ? (
              <div className="rb-hint">
                {planStatus === "active" && nextRun ? <>Next invoice: <b>{fmtDate(nextRun)}</b>. </> : null}
                Customer, how often, invoice day and start date cannot be changed. To change them, end this plan and create a new one.
              </div>
            ) : (
              <div className="rb-hint">
                {preview.length > 0 ? (
                  <>
                    Next invoices:
                    <div className="rb-dates">{preview.map(d => <span className="rb-chip" key={d}>{fmtDate(d)}</span>)}</div>
                  </>
                ) : (previewMsg || "")}
                {preview.length > 0 && <div style={{ marginTop: 6 }}>Each invoice is prepared on its date. It is only created in your books when you post it.</div>}
              </div>
            )}
          </div>

          <div className="rb-card">
            <div className="rb-h">Invoice lines (repeated on every invoice)</div>
            <LinesEditor lines={lines} onChange={setLines} isNGO={isNGO} taxOn={taxOn} taxCodes={taxCodes} projects={projects} />
          </div>

          <div className="rb-footer">
            <button className="oa-btn" onClick={() => router.push("/dashboard/recurring")} disabled={saving}>Cancel</button>
            <button className="oa-btn oa-btn-primary" onClick={save} disabled={saving || ended}>{saving ? "Saving…" : editId ? "Save changes" : "Save plan"}</button>
          </div>
        </>
      )}
    </div>
  )
}

export default function NewRecurringPlanPage() {
  return (
    <Suspense fallback={<div style={{ padding: 24, color: "var(--text-muted)" }}>Loading…</div>}>
      <NewPlanContent />
    </Suspense>
  )
}
