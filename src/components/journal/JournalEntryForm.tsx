"use client"
// One journal entry form for BOTH "New" and "Edit" (same screen, same rules - the kernel rule).
//  new  -> create_journal_entry   (stays on the form after posting, for fast repeat entry)
//  edit -> update_journal_entry   (only entries posted manually from this screen; goes back to the entry after saving)
// Colours come from theme variables only; status is shown with a dot + text so it stays readable in all 3 themes.
import { useEffect, useMemo, useRef, useState } from "react"
import { useBaseCurrency } from "@/hooks/useBaseCurrency"
import Cur from "@/components/Cur"
import { useCompanyTime } from "@/hooks/useCompanyTime"
import { useRouter } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { Plus, Trash2, CheckCircle2, AlertTriangle, Lock } from "lucide-react"
import BackButton from "@/components/BackButton"
import AccountPicker from "@/components/AccountPicker"
import JournalAttachments from "@/components/journal/JournalAttachments"
import { useCompany } from "@/contexts/CompanyContext"
import { useTagsOff, NO_TAGS } from "@/hooks/useTagsOff"
import { focusFirstField } from "@/lib/saveAndStay"
import { fmtMoney, round2 } from "@/lib/money"

type Line = {
  k: number
  account_id: number | null
  debit: number
  credit: number
  narration: string
  location_id: number | null
  activity_id: number | null
  project_id: number | null
  project_name: string
  donor_id: number | null
  donor_name: string
  amount_fc: string
}

let keySeed = 1
const blankLine = (): Line => ({
  k: keySeed++, account_id: null, debit: 0, credit: 0, narration: "",
  location_id: null, activity_id: null, project_id: null, project_name: "", donor_id: null, donor_name: "", amount_fc: "",
})

export default function JournalEntryForm({ mode, entryId }: { mode: "new" | "edit"; entryId?: number }) {
  const { currency: baseCur } = useBaseCurrency()
  const router = useRouter()
  const supabase = useMemo(
    () => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!),
    []
  )
  const isEdit = mode === "edit"

  const { companyId: ctxCompanyId } = useCompany()
  const [fallbackCompanyId, setFallbackCompanyId] = useState("")
  const companyId = ctxCompanyId || fallbackCompanyId

  const [accounts, setAccounts] = useState<any[]>([])
  const tagsOff = useTagsOff()
  const [savedLocations, setLocations] = useState<any[]>([])
  const locations: any[] = tagsOff ? NO_TAGS : savedLocations
  const [savedActivities, setActivities] = useState<any[]>([])
  const activities: any[] = tagsOff ? NO_TAGS : savedActivities
  // ledger account id -> currency, for foreign (USD...) bank accounts. Such a line needs its foreign amount.
  const [fcBanks, setFcBanks] = useState<Record<number, string>>({})

  const [entryNo, setEntryNo] = useState("")
  const { today } = useCompanyTime()
  const [entryDate, setEntryDate] = useState(today)
  const [description, setDescription] = useState("")
  const [lines, setLines] = useState<Line[]>([blankLine(), blankLine()])

  const [loadingEntry, setLoadingEntry] = useState(isEdit)
  const [blocked, setBlocked] = useState("")          // edit mode: why this entry cannot be edited
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [flash, setFlash] = useState<string | null>(null)
  const flashTimer = useRef<any>(null)
  // New entry: files are uploaded under this key and linked to the entry once it is posted
  const newTempKey = () => `jt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  const [tempKey, setTempKey] = useState(newTempKey)

  // Company id: the context first; otherwise the user's own role row (never the JWT).
  useEffect(() => {
    if (ctxCompanyId) return
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      if (!user) return
      const { data } = await supabase.from("user_roles").select("company_id").eq("user_id", user.id).eq("is_active", true).limit(1).maybeSingle()
      if (data?.company_id) setFallbackCompanyId(data.company_id)
    })
  }, [ctxCompanyId, supabase])

  // Master data
  useEffect(() => {
    if (!companyId) return
    supabase.from("accounts").select("id,code,name,type,default_location_id,default_activity_id").eq("company_id", companyId).order("code")
      .then((r) => r.data && setAccounts(r.data))
    supabase.from("bank_accounts").select("account_id, currency_code").eq("company_id", companyId).neq("currency_code", "PKR")
      .then((r) => {
        const m: Record<number, string> = {}
        ;(r.data || []).forEach((b: any) => { if (b.account_id && b.currency_code) m[b.account_id] = b.currency_code })
        setFcBanks(m)
      })
    supabase.from("locations").select("id,name").eq("company_id", companyId).order("name").then((r) => r.data && setLocations(r.data))
    supabase.from("activities").select("id,name").eq("company_id", companyId).order("name").then((r) => r.data && setActivities(r.data))
  }, [companyId, supabase])

  // Edit mode: load the entry and check it really is a manual entry
  useEffect(() => {
    if (!isEdit || !companyId || !entryId) return
    let cancelled = false
    ;(async () => {
      setLoadingEntry(true)
      const { data: je } = await supabase.from("journal_entries").select("id, entry_no, date, description, source_type")
        .eq("id", entryId).eq("company_id", companyId).is("deleted_at", null).maybeSingle()
      if (cancelled) return
      if (!je) { setBlocked("Journal entry not found."); setLoadingEntry(false); return }
      const { data: jl } = await supabase.from("journal_lines")
        .select("id, account_id, debit, credit, narration, location_id, activity_id, project_id, donor_id, source_type, currency_code, amount_currency")
        .eq("entry_id", entryId).eq("company_id", companyId).is("deleted_at", null).order("id")
      if (cancelled) return
      const rows = jl || []
      const notManual = rows.length === 0 || rows.some((r: any) => r.source_type !== "manual_journal") ||
        (je.source_type && je.source_type !== "manual_journal")
      if (notManual) {
        setBlocked("This entry was not posted manually from the Journal screen, so it cannot be edited here. Edit it from its source document (invoice, bill, receipt, payment ...).")
        setLoadingEntry(false)
        return
      }
      // project / donor names for the info line under a line
      const pIds = Array.from(new Set(rows.map((r: any) => r.project_id).filter(Boolean)))
      const dIds = Array.from(new Set(rows.map((r: any) => r.donor_id).filter(Boolean)))
      const pName: Record<number, string> = {}, dName: Record<number, string> = {}
      if (pIds.length) { const { data } = await supabase.from("projects").select("id,name").in("id", pIds as number[]); (data || []).forEach((p: any) => { pName[p.id] = p.name }) }
      if (dIds.length) { const { data } = await supabase.from("donors").select("id,name").in("id", dIds as number[]); (data || []).forEach((d: any) => { dName[d.id] = d.name }) }
      if (cancelled) return
      setEntryNo(je.entry_no || "")
      setEntryDate(je.date)
      setDescription(je.description || "")
      setLines(rows.map((r: any): Line => ({
        k: keySeed++, account_id: r.account_id, debit: Number(r.debit) || 0, credit: Number(r.credit) || 0,
        narration: r.narration || "", location_id: r.location_id, activity_id: r.activity_id,
        project_id: r.project_id, project_name: r.project_id ? pName[r.project_id] || "" : "",
        donor_id: r.donor_id, donor_name: r.donor_id ? dName[r.donor_id] || "" : "",
        amount_fc: r.currency_code && r.amount_currency ? String(Math.abs(Number(r.amount_currency))) : "",
      })))
      setLoadingEntry(false)
    })()
    return () => { cancelled = true }
  }, [isEdit, companyId, entryId, supabase])

  const totalDebit = round2(lines.reduce((s, l) => s + (l.debit || 0), 0))
  const totalCredit = round2(lines.reduce((s, l) => s + (l.credit || 0), 0))
  const diff = round2(totalDebit - totalCredit)
  const isBalanced = diff === 0 && totalDebit > 0
  const usedLines = lines.filter((l) => l.account_id && (l.debit > 0 || l.credit > 0))

  const showLoc = locations.length > 0
  const showAct = activities.length > 0
  // desktop grid: account | narration | [location] | [activity] | debit | credit | remove
  const cols = ["minmax(220px,2.2fr)", "minmax(160px,1.6fr)", showLoc ? "minmax(120px,1fr)" : "", showAct ? "minmax(120px,1fr)" : "", "130px", "130px", "40px"].filter(Boolean).join(" ")

  const patch = (k: number, p: Partial<Line>) => setLines((prev) => prev.map((l) => (l.k === k ? { ...l, ...p } : l)))

  const addLine = () =>
    setLines((prev) => {
      const d = round2(prev.reduce((s, l) => s + (l.debit || 0), 0) - prev.reduce((s, l) => s + (l.credit || 0), 0))
      // like Odoo: a new line is pre-filled with the amount that balances the entry
      const nl = blankLine()
      if (d > 0) nl.credit = d
      else if (d < 0) nl.debit = -d
      return [...prev, nl]
    })

  const removeLine = (k: number) => setLines((prev) => (prev.length > 2 ? prev.filter((l) => l.k !== k) : prev))

  const fetchActivityDetails = async (activityId: number) => {
    try {
      const { data: actData } = await supabase.from("activities").select("project_id, projects(name)").eq("id", activityId).single()
      const { data: donorData } = await supabase.from("budgets").select("donor_id, donors(name)")
        .eq("company_id", companyId).eq("activity_id", activityId).is("month", null)
        .order("budgeted_amount", { ascending: false }).limit(1)
      return {
        project_id: (actData as any)?.project_id ?? null,
        project_name: ((actData as any)?.projects as any)?.name || "",
        donor_id: (donorData as any)?.[0]?.donor_id ?? null,
        donor_name: (((donorData as any)?.[0]?.donors) as any)?.name || "",
      }
    } catch {
      return { project_id: null, project_name: "", donor_id: null, donor_name: "" }
    }
  }

  const onAccount = (k: number, value: string) => {
    const id = value ? Number(value) : null
    const acc = accounts.find((a) => a.id == id)
    const p: Partial<Line> = { account_id: id }
    if (acc && !tagsOff) { p.location_id = acc.default_location_id || null; p.activity_id = acc.default_activity_id || null }
    patch(k, p)
    if (!tagsOff && acc?.default_activity_id) {
      fetchActivityDetails(Number(acc.default_activity_id)).then((d) => patch(k, d))
    }
  }

  const onActivity = async (k: number, value: string) => {
    const id = value ? Number(value) : null
    patch(k, { activity_id: id })
    if (id) patch(k, await fetchActivityDetails(id))
    else patch(k, { project_id: null, project_name: "", donor_id: null, donor_name: "" })
  }

  const onAmount = (k: number, side: "debit" | "credit", raw: string) => {
    const v = raw === "" ? 0 : Math.max(0, Number(raw) || 0)
    // a line is a debit OR a credit: typing in one side clears the other
    const p: Partial<Line> = side === "debit" ? { debit: v } : { credit: v }
    if (v > 0) { if (side === "debit") p.credit = 0; else p.debit = 0 }
    patch(k, p)
  }

  const submit = async () => {
    setError("")
    if (!companyId) return setError("Company not found. Please reload.")
    if (!isBalanced) return setError("Debits must equal Credits.")
    if (usedLines.length < 2) return setError("A journal entry needs at least two lines with an amount.")
    const missingFc = usedLines.find((l) => fcBanks[l.account_id as number] && !(Number(l.amount_fc) > 0))
    if (missingFc) return setError(`Enter the ${fcBanks[missingFc.account_id as number]} amount for the ${fcBanks[missingFc.account_id as number]} bank account line.`)

    const payloadLines = usedLines.map((l) => ({
      account_id: l.account_id,
      debit: round2(l.debit), credit: round2(l.credit),
      narration: l.narration || null,
      location_id: l.location_id || null, activity_id: l.activity_id || null,
      project_id: l.project_id || null, donor_id: l.donor_id || null,
      ...(fcBanks[l.account_id as number] && Number(l.amount_fc) > 0
        ? { currency_code: fcBanks[l.account_id as number], amount_fc: Number(l.amount_fc) } : {}),
    }))

    setSaving(true)
    const { data, error: rpcError } = isEdit
      ? await supabase.rpc("update_journal_entry", { p_company_id: companyId, p_entry_id: entryId, p_date: entryDate, p_description: description || null, p_lines: payloadLines })
      : await supabase.rpc("create_journal_entry", { p_company_id: companyId, p_date: entryDate, p_description: description || null, p_lines: payloadLines })
    const result = Array.isArray(data) ? data[0] : data
    if (rpcError || result?.error_msg || !result) {
      setError(rpcError?.message || result?.error_msg || (isEdit ? "Failed to save the journal entry." : "Failed to create the journal entry."))
      setSaving(false)
      return
    }

    if (isEdit) {
      router.push(`/dashboard/journal/${entryId}`)
      return
    }
    // link the files that were attached while the entry was still new
    let linkNote = ""
    {
      const { error: linkErr } = await supabase.rpc("link_journal_attachments", { p_company_id: companyId, p_temp_key: tempKey, p_journal_entry_id: result.entry_id })
      if (linkErr) linkNote = ` The entry is saved, but its attachments could not be linked (${linkErr.message}). Open the entry, click Edit and add them again.`
    }
    setTempKey(newTempKey())
    setFlash(`Journal Entry ${result.entry_no} posted.${linkNote}`)
    // keep the date and the accounts for faster repeat entry; clear amounts and text
    setDescription("")
    setLines((prev) => prev.map((l) => ({ ...l, debit: 0, credit: 0, narration: "", amount_fc: "" })))
    setSaving(false)
    focusFirstField()
    clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setFlash(null), linkNote ? 12000 : 4000)
  }

  const title = isEdit ? "Edit Journal Entry" : "New Journal Entry"
  const statusText = isBalanced ? "Balanced" : totalDebit > 0 || totalCredit > 0 ? `Difference ${fmtMoney(Math.abs(diff))}` : "Enter debits and credits"
  const statusColor = isBalanced ? "var(--success)" : totalDebit > 0 || totalCredit > 0 ? "var(--danger)" : "var(--text-muted)"

  if (!companyId || loadingEntry) {
    return <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)", background: "var(--bg)", minHeight: "100vh" }}>Loading…</div>
  }

  if (blocked) {
    return (
      <div className="je-page">
        <div style={{ maxWidth: 640, margin: "40px auto", textAlign: "center" }}>
          <div className="je-card" style={{ padding: 32 }}>
            <Lock size={28} style={{ color: "var(--text-muted)" }} />
            <h1 style={{ fontSize: 18, fontWeight: 800, margin: "12px 0 8px" }}>This entry cannot be edited here</h1>
            <p style={{ color: "var(--text-muted)", fontSize: 14, margin: "0 0 20px", lineHeight: 1.5 }}>{blocked}</p>
            <BackButton fallbackHref="/dashboard/journal" className="oa-btn oa-btn-outline" label="Back" />
          </div>
        </div>
        <style>{css}</style>
      </div>
    )
  }

  return (
    <div className="je-page">
      <style>{css}</style>
      <style>{`
        .je-grid { grid-template-columns: ${cols}; }
      `}</style>

      <div className="je-wrap">
        <div className="je-title">
          <BackButton fallbackHref={isEdit ? `/dashboard/journal/${entryId}` : "/dashboard/journal"} className="oa-btn oa-btn-outline" />
          <div style={{ minWidth: 0 }}>
            <h1>{title}{isEdit && entryNo ? <span className="je-no">{entryNo}</span> : null}</h1>
            <p>{isEdit ? "Changes replace this entry's lines and update the account balances. The entry number stays the same." : "Total debits must equal total credits."}</p>
          </div>
        </div>

        {error && (
          <div className="je-msg je-msg-error" role="alert"><AlertTriangle size={16} /> <span>{error}</span></div>
        )}
        {flash && (
          <div className="je-msg je-msg-ok" role="status"><CheckCircle2 size={16} /> <span>{flash}</span></div>
        )}

        <div className="je-card">
          <div className="je-head-grid">
            <div>
              <label className="je-label">Entry No</label>
              <input className="je-input" value={isEdit ? entryNo : "Auto-generated"} disabled />
            </div>
            <div>
              <label className="je-label">Date *</label>
              <input type="date" className="je-input" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
            </div>
            <div className="je-desc">
              <label className="je-label">Description</label>
              <input data-first-field className="je-input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Office rent for March" />
            </div>
          </div>
        </div>

        <div className="je-card" style={{ padding: 0 }}>
          <div className="je-card-head">
            <span>Journal lines <span className="je-count">{lines.length}</span></span>
            <button type="button" className="oa-btn oa-btn-outline" onClick={addLine}><Plus size={14} /> Add line</button>
          </div>

          <div className="je-scroll">
            <div className="je-grid je-thead">
              <span>Account</span>
              <span>Narration</span>
              {showLoc && <span>Location</span>}
              {showAct && <span>Activity</span>}
              <span className="r">Debit (<Cur />)</span>
              <span className="r">Credit (<Cur />)</span>
              <span />
            </div>

            {lines.map((l) => (
              <div key={l.k} className="je-line">
                <div className="je-grid je-row">
                  <div className="lf lf-account">
                    <span className="lf-label">Account</span>
                    <AccountPicker className="je-input" accounts={accounts} value={l.account_id || ""} onChange={(v) => onAccount(l.k, v)} placeholder="Select account..." />
                  </div>
                  <div className="lf lf-narration">
                    <span className="lf-label">Narration</span>
                    <input className="je-input" type="text" value={l.narration} onChange={(e) => patch(l.k, { narration: e.target.value })} placeholder="Line narration" />
                  </div>
                  {showLoc && (
                    <div className="lf">
                      <span className="lf-label">Location</span>
                      <select className="je-input" value={l.location_id || ""} onChange={(e) => patch(l.k, { location_id: e.target.value ? Number(e.target.value) : null })}>
                        <option value="">—</option>
                        {locations.map((loc) => <option key={loc.id} value={loc.id}>{loc.name}</option>)}
                      </select>
                    </div>
                  )}
                  {showAct && (
                    <div className="lf">
                      <span className="lf-label">Activity</span>
                      <select className="je-input" value={l.activity_id || ""} onChange={(e) => onActivity(l.k, e.target.value)}>
                        <option value="">—</option>
                        {activities.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                      </select>
                    </div>
                  )}
                  <div className="lf">
                    <span className="lf-label">Debit (<Cur />)</span>
                    <input className="je-input r" type="number" inputMode="decimal" min="0" step="0.01" value={l.debit || ""} onChange={(e) => onAmount(l.k, "debit", e.target.value)} placeholder="0.00" />
                  </div>
                  <div className="lf">
                    <span className="lf-label">Credit (<Cur />)</span>
                    <input className="je-input r" type="number" inputMode="decimal" min="0" step="0.01" value={l.credit || ""} onChange={(e) => onAmount(l.k, "credit", e.target.value)} placeholder="0.00" />
                  </div>
                  <div className="lf lf-del">
                    <button type="button" className="je-del" onClick={() => removeLine(l.k)} disabled={lines.length <= 2} title="Remove line" aria-label="Remove line">
                      <Trash2 size={15} /><span className="je-del-text">Remove line</span>
                    </button>
                  </div>
                </div>

                {l.activity_id && (
                  <div className="je-sub"><span>Project: <strong>{l.project_name || "—"}</strong></span><span>Donor: <strong>{l.donor_name || "—"}</strong></span></div>
                )}
                {l.account_id && fcBanks[l.account_id] && (
                  <div className="je-fc">
                    <strong>{fcBanks[l.account_id]} bank account</strong>
                    <label>Amount ({fcBanks[l.account_id]}) *</label>
                    <input className="je-input r" style={{ width: 140 }} type="number" min="0" step="0.01" value={l.amount_fc} onChange={(e) => patch(l.k, { amount_fc: e.target.value })} placeholder="0.00" />
                    <span className="je-fc-note">
                      {Number(l.amount_fc) > 0 && (l.debit > 0 || l.credit > 0)
                        ? `Rate: 1 ${fcBanks[l.account_id]} = ${baseCur} ${(Math.max(l.debit || 0, l.credit || 0) / Number(l.amount_fc)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 })}`
                        : `The ${baseCur} value is the debit or credit entered on this line.`}
                    </span>
                  </div>
                )}
              </div>
            ))}

            <div className="je-grid je-totals">
              <span className="je-total-label">Total (<Cur />)</span>
              <span className="t-empty" />
              {showLoc && <span className="t-empty" />}
              {showAct && <span className="t-empty" />}
              <span className="r">{fmtMoney(totalDebit)}</span>
              <span className="r">{fmtMoney(totalCredit)}</span>
              <span className="t-empty" />
            </div>
          </div>
        </div>
        <JournalAttachments key={isEdit ? `e-${entryId}` : tempKey} companyId={companyId} entryId={isEdit ? (entryId ?? null) : null} tempKey={tempKey} />
        <div className="je-spacer" />
      <div className="je-bar">
        <div className="je-bar-inner">
          <div className="je-status" style={{ ["--dot" as any]: statusColor }}>
            <span className="je-dot" />
            <span>{statusText}</span>
            <span className="je-bar-totals">Debit {fmtMoney(totalDebit)} · Credit {fmtMoney(totalCredit)}</span>
          </div>
          <div className="je-bar-actions">
            {isEdit && (
              <button type="button" className="oa-btn oa-btn-outline" onClick={() => router.push(`/dashboard/journal/${entryId}`)} disabled={saving}>Cancel</button>
            )}
            <button type="button" className="oa-btn oa-btn-primary" onClick={submit} disabled={saving || !isBalanced}>
              {saving ? (isEdit ? "Saving…" : "Posting…") : isEdit ? "Save changes" : "Post entry"}
            </button>
          </div>
        </div>
      </div>
      </div>

    </div>
  )
}

const css = `
  .je-page { background: var(--bg); min-height: 100vh; color: var(--text); font-family: var(--font-family, 'Inter', sans-serif); padding: 24px; }
  .je-wrap { max-width: 1600px; margin: 0 auto; }
  .je-title { display: flex; align-items: center; gap: 12px; margin-bottom: 18px; }
  .je-title h1 { font-size: 22px; font-weight: 800; margin: 0; color: var(--text); display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
  .je-title p { margin: 2px 0 0; font-size: 13px; color: var(--text-muted); }
  .je-no { font-size: 13px; font-weight: 700; color: var(--text-muted); background: var(--bg-soft); border: 1px solid var(--border); border-radius: 6px; padding: 2px 8px; }

  .je-card { background: var(--card); border: 1px solid var(--border); border-radius: var(--radius, 12px); box-shadow: var(--shadow-sm); padding: 20px; margin-bottom: 16px; }
  .je-card-head { display: flex; justify-content: space-between; align-items: center; padding: 14px 20px; border-bottom: 1px solid var(--border); font-weight: 700; font-size: 14px; }
  .je-count { margin-left: 6px; font-size: 11px; font-weight: 700; color: var(--text-muted); background: var(--bg-soft); border: 1px solid var(--border); border-radius: 999px; padding: 1px 8px; }

  .je-msg { display: flex; align-items: center; gap: 10px; padding: 11px 14px; border-radius: 10px; margin-bottom: 14px; font-size: 13px; font-weight: 500; color: var(--text); background: var(--card); border: 1px solid var(--border); border-left-width: 4px; }
  .je-msg svg { flex: none; }
  .je-msg-error { border-left-color: var(--danger); }
  .je-msg-error svg { color: var(--danger); }
  .je-msg-ok { border-left-color: var(--success); }
  .je-msg-ok svg { color: var(--success); }

  .je-head-grid { display: grid; grid-template-columns: 220px 200px 1fr; gap: 16px; }
  .je-label { display: block; font-size: 11px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: .04em; margin-bottom: 6px; }
  .je-input { width: 100%; height: 40px; box-sizing: border-box; border: 1.5px solid var(--border); border-radius: 8px; padding: 0 12px; font-size: 13px; font-family: inherit; background: var(--bg); color: var(--text); }
  .je-input:focus { border-color: var(--primary); outline: none; box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary) 18%, transparent); }
  .je-input:disabled { opacity: .7; cursor: not-allowed; }
  .je-input.r { text-align: right; font-variant-numeric: tabular-nums; }

  .je-scroll { overflow-x: auto; padding: 0 20px 6px; }
  .je-grid { display: grid; gap: 10px; align-items: center; min-width: 880px; }
  .je-thead { padding: 12px 0 8px; font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; letter-spacing: .05em; border-bottom: 1px solid var(--border); }
  .je-thead .r, .je-totals .r { text-align: right; }
  .je-line { padding: 10px 0; border-bottom: 1px solid var(--border); }
  .je-row .lf { min-width: 0; }
  .lf-label { display: none; }
  .je-del { display: inline-flex; align-items: center; justify-content: center; height: 40px; width: 40px; border: 0; background: transparent; border-radius: 8px; color: var(--text-muted); cursor: pointer; }
  .je-del:hover:not(:disabled) { background: var(--card-hover); color: var(--danger); }
  .je-del:disabled { opacity: .35; cursor: not-allowed; }
  .je-del-text { display: none; }
  .je-sub { display: flex; gap: 18px; flex-wrap: wrap; font-size: 11px; color: var(--text-muted); margin-top: 6px; padding-left: 2px; }
  .je-fc { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 8px; padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg-soft); font-size: 12px; }
  .je-fc label, .je-fc-note { color: var(--text-muted); }
  .je-totals { padding: 14px 0 10px; font-weight: 800; font-size: 14px; font-variant-numeric: tabular-nums; }
  .je-total-label { color: var(--text); }
  .je-spacer { display: none; }

  /* desktop: the bar sticks to the bottom of the content area (never over the sidebar) */
  .je-bar { position: sticky; bottom: 0; z-index: 40; background: var(--card); border: 1px solid var(--border); border-radius: var(--radius, 12px); box-shadow: var(--shadow-lg); padding: 12px 20px; margin-top: 8px; }
  .je-bar-inner { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
  .je-status { display: flex; align-items: center; gap: 10px; font-size: 14px; font-weight: 700; color: var(--text); flex-wrap: wrap; }
  .je-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--dot); flex: none; }
  .je-bar-totals { font-size: 12px; font-weight: 500; color: var(--text-muted); font-variant-numeric: tabular-nums; }
  .je-bar-actions { display: flex; gap: 10px; }
  .je-bar .oa-btn { min-height: 42px; padding: 10px 22px; }

  @media (max-width: 900px) {
    .je-head-grid { grid-template-columns: 1fr 1fr; }
    .je-desc { grid-column: 1 / -1; }
  }

  /* Mobile: every line is a stacked card; the status + Post bar sit above the bottom menu */
  @media (max-width: 640px) {
    .je-page { padding: 12px; }
    .je-card { padding: 16px; }
    .je-card-head { padding: 12px 16px; }
    .je-head-grid { grid-template-columns: 1fr; }
    .je-input, .je-input.r { font-size: 16px; }
    .je-scroll { padding: 12px; overflow-x: visible; }
    .je-thead { display: none; }
    .je-line { border: 1px solid var(--border); border-radius: 10px; background: var(--bg-soft); padding: 12px; margin-bottom: 10px; }
    .je-grid { min-width: 0; }
    .je-row { grid-template-columns: 1fr 1fr !important; }
    .lf-account, .lf-narration, .lf-del { grid-column: 1 / -1; }
    .lf-label { display: block; font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px; }
    .je-del { width: auto; padding: 0 10px; justify-content: flex-end; }
    .je-del-text { display: inline; font-size: 12px; margin-left: 6px; }
    .je-totals { grid-template-columns: 1fr auto auto !important; }
    .je-totals .t-empty { display: none; }
    .je-bar { position: fixed; left: 0; right: 0; bottom: calc(56px + env(safe-area-inset-bottom, 0px)); border-radius: 0; border-width: 1px 0 0; margin: 0; padding: 10px 16px; }
    .je-bar-totals { display: none; }
    .je-spacer { display: block; height: 90px; }
  }
`
