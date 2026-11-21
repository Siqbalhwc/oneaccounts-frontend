"use client"

import { useState, useEffect } from "react"
import { focusFirstField } from "@/lib/saveAndStay"
import BackButton from "@/components/BackButton"
import { useRouter } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { Plus, Trash2, CheckCircle } from "lucide-react"

export default function NewJournalPage() {
  const router = useRouter()
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const [accounts, setAccounts] = useState<any[]>([])
  const [locations, setLocations] = useState<any[]>([])
  const [activities, setActivities] = useState<any[]>([])
  // Multi-Currency: ledger account id -> currency, for foreign (USD...) bank accounts. Such a line needs its foreign amount.
  const [fcBanks, setFcBanks] = useState<Record<number, string>>({})
  const [companyId, setCompanyId] = useState<string>("")

  const [entryDate, setEntryDate] = useState(new Date().toISOString().split("T")[0])
  const [description, setDescription] = useState("")

  const [lines, setLines] = useState<any[]>([
    {
      account_id: null,
      debit: 0,
      credit: 0,
      narration: "",
      location_id: null,
      activity_id: null,
      project_id: null,
      project_name: "",
      donor_id: null,
      donor_name: "",
    },
    {
      account_id: null,
      debit: 0,
      credit: 0,
      narration: "",
      location_id: null,
      activity_id: null,
      project_id: null,
      project_name: "",
      donor_id: null,
      donor_name: "",
    },
  ])

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [flash, setFlash] = useState<string | null>(null)

  // ── Load master data ──
  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      const cid =
        (user?.app_metadata as any)?.company_id ||
        "00000000-0000-0000-0000-000000000001"
      setCompanyId(cid)

      supabase
        .from("accounts")
        .select("id,code,name,type,default_location_id,default_activity_id")
        .eq("company_id", cid)
        .order("code")
        .then((r) => r.data && setAccounts(r.data))

      supabase
        .from("bank_accounts")
        .select("account_id, currency_code")
        .eq("company_id", cid)
        .neq("currency_code", "PKR")
        .then((r) => {
          const m: Record<number, string> = {}
          ;(r.data || []).forEach((b: any) => { if (b.account_id && b.currency_code) m[b.account_id] = b.currency_code })
          setFcBanks(m)
        })

      supabase
        .from("locations")
        .select("id,name")
        .eq("company_id", cid)
        .order("name")
        .then((r) => r.data && setLocations(r.data))
      supabase
        .from("activities")
        .select("id,name")
        .eq("company_id", cid)
        .order("name")
        .then((r) => r.data && setActivities(r.data))
    })
  }, [])

  const addLine = () =>
    setLines([
      ...lines,
      {
        account_id: null,
        debit: 0,
        credit: 0,
        narration: "",
        location_id: null,
        activity_id: null,
        project_id: null,
        project_name: "",
        donor_id: null,
        donor_name: "",
      },
    ])

  const removeLine = (i: number) =>
    lines.length > 2 && setLines(lines.filter((_, idx) => idx !== i))

  const fetchActivityDetails = async (activityId: number) => {
    try {
      const { data: actData } = await supabase
        .from("activities")
        .select("project_id, projects(name)")
        .eq("id", activityId)
        .single()
      const proj = {
        id: actData?.project_id ?? null,
        name: (actData?.projects as any)?.name || "",
      }

      const { data: donorData } = await supabase
        .from("budgets")
        .select("donor_id, donors(name)")
        .eq("company_id", companyId)
        .eq("activity_id", activityId)
        // (no fiscal_year filter - the budget covers the whole project period)
        .is("month", null)
        .order("budgeted_amount", { ascending: false })
        .limit(1)
      const don = {
        id: donorData?.[0]?.donor_id ?? null,
        name: (donorData?.[0]?.donors as any)?.name || "",
      }

      return {
        project_id: proj.id,
        project_name: proj.name,
        donor_id: don.id,
        donor_name: don.name,
      }
    } catch {
      return { project_id: null, project_name: "", donor_id: null, donor_name: "" }
    }
  }

  const updateLine = async (i: number, field: string, value: any) => {
    const updated = [...lines]
    updated[i] = {
      ...updated[i],
      [field]: field === "debit" || field === "credit" ? Number(value) : value,
    }

    if (field === "account_id" && value) {
      const acc = accounts.find((a) => a.id == value)
      if (acc) {
        updated[i].location_id = acc.default_location_id || null
        updated[i].activity_id = acc.default_activity_id || null
      }
    }

    if (field === "activity_id" && value) {
      const { project_id, project_name, donor_id, donor_name } =
        await fetchActivityDetails(Number(value))
      updated[i].project_id = project_id
      updated[i].project_name = project_name
      updated[i].donor_id = donor_id
      updated[i].donor_name = donor_name
    }

    if (field === "debit" && updated[i].debit > 0) updated[i].credit = 0
    if (field === "credit" && updated[i].credit > 0) updated[i].debit = 0

    setLines(updated)
  }

  const totalDebit = lines.reduce((s, l) => s + (l.debit || 0), 0)
  const totalCredit = lines.reduce((s, l) => s + (l.credit || 0), 0)
  const isBalanced = Math.abs(totalDebit - totalCredit) < 0.01 && totalDebit > 0

  const handleSubmit = async () => {
    if (!isBalanced) {
      setError("Debits must equal Credits")
      return
    }
    if (!companyId) {
      setError("Company not found. Please reload.")
      return
    }

    const missingFc = lines.find((l) => l.account_id && (l.debit > 0 || l.credit > 0) && fcBanks[l.account_id] && !(Number(l.amount_fc) > 0))
    if (missingFc) {
      setError(`Enter the ${fcBanks[missingFc.account_id]} amount for the ${fcBanks[missingFc.account_id]} bank account line.`)
      return
    }

    setLoading(true)
    setError("")

    // Call the backend RPC
    const { data, error: rpcError } = await supabase.rpc('create_journal_entry', {
      p_company_id: companyId,
      p_date: entryDate,
      p_description: description || null,
      p_lines: lines
        .filter(l => l.account_id && (l.debit > 0 || l.credit > 0))
        .map(l => ({
          account_id: l.account_id,
          debit: l.debit,
          credit: l.credit,
          narration: l.narration || null,
          location_id: l.location_id || null,
          activity_id: l.activity_id || null,
          project_id: l.project_id || null,
          donor_id: l.donor_id || null,
          ...(fcBanks[l.account_id] && Number(l.amount_fc) > 0 ? { currency_code: fcBanks[l.account_id], amount_fc: Number(l.amount_fc) } : {}),
        })),
    })

    if (rpcError || (data && data[0]?.error_msg)) {
      setError(rpcError?.message || data[0].error_msg || "Failed to create journal entry")
      setLoading(false)
      return
    }

    const result = data?.[0]
    setFlash(`✅ Journal Entry ${result.entry_no} posted!`)
    // Keep the date and the accounts for faster repeat entry; clear amounts and text
    setDescription("")
    setLines((prev: any[]) => prev.map((l: any) => ({ ...l, debit: 0, credit: 0, narration: "", amount_fc: "" })))
    setLoading(false)
    focusFirstField()
    setTimeout(() => setFlash(null), 4000)
  }

  if (!companyId) return <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading company data…</div>

  return (
    <div className="page-wrap" style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .form-card {
          background: var(--card); border: 1px solid var(--border); border-radius: 12px;
          padding: 24px; margin-bottom: 16px;
        }
        .label { font-size: 11px; font-weight: 600; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px; display: block; }
        .input, .select {
          width: 100%; height: 40px; border: 1.5px solid var(--border); border-radius: 8px;
          padding: 0 12px; font-size: 13px; box-sizing: border-box;
          font-family: inherit; background: var(--bg); color: var(--text);
        }
        .input:focus, .select:focus { border-color: var(--primary); outline: none; box-shadow: 0 0 0 3px rgba(37,99,235,0.1); }
        .input:disabled { opacity: 0.7; cursor: not-allowed; }
        .btn {
          padding: 10px 20px; border-radius: 8px; border: 1.5px solid var(--border); font-weight: 600;
          font-size: 14px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
        }
        .btn-outline { background: transparent; color: var(--text-muted); border-color: var(--border); }
        .btn-outline:hover { background: var(--card-hover); }
        .btn-primary {
          background: var(--primary); color: var(--primary-text); border-color: var(--primary);
          box-shadow: 0 4px 12px rgba(37,99,235,0.3);
        }
        .btn-primary:hover { background: var(--primary-hover); }

        .lines-header {
          display: grid;
          grid-template-columns: 1fr 90px 90px 1fr 110px 110px 40px;
          gap: 8px; font-size: 10px; font-weight: 700; color: var(--text-muted);
          padding-bottom: 8px; align-items: end;
        }
        .line-row {
          display: grid;
          grid-template-columns: 1fr 90px 90px 1fr 110px 110px 40px;
          gap: 8px; align-items: start; margin-bottom: 8px;
        }

        @media (max-width: 900px) {
          .lines-header, .line-row {
            grid-template-columns: 1fr 70px 70px 1fr 90px 90px 35px;
          }
        }
        /* -- Field labels: hidden on desktop (the column header row shows them), shown on mobile -- */
        .lf { min-width: 0; }
        .lf-label { display: none; }
        .lf-del { display: flex; }
        .lf-del-text { display: none; }
        .je-post-bar { display: none; }
        .je-post-spacer { display: none; }

        /* -- Mobile: each journal line becomes a stacked card, totals stay readable,
           and the balance status + POST button stay pinned above the bottom menu -- */
        @media (max-width: 640px) {
          .page-wrap { padding: 12px !important; }
          .form-card { padding: 16px; }
          .je-head-grid { grid-template-columns: 1fr !important; }
          .input, .select, .line-row .input, .line-row .select { font-size: 16px !important; }
          .lines-header { display: none; }
          .line-row {
            grid-template-columns: 1fr 1fr; gap: 10px; align-items: start;
            padding: 12px; margin-bottom: 0;
            border: 1px solid var(--border); border-radius: 10px; background: var(--bg-soft);
          }
          .lf-account, .lf-narration, .lf-del { grid-column: 1 / -1; }
          .lf-label { display: block; font-size: 10px; font-weight: 700; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px; }
          .lf-del { justify-content: flex-end; }
          .lf-del-text { display: inline; font-size: 12px; margin-left: 4px; }
          .je-totals { grid-template-columns: 1fr auto auto !important; }
          .je-totals > span:nth-child(n+4) { display: none; }
          .je-post-desktop { display: none; }
          .je-post-bar {
            display: flex; align-items: center; justify-content: space-between; gap: 12px;
            position: fixed; left: 0; right: 0; bottom: calc(56px + env(safe-area-inset-bottom, 0px));
            background: var(--card); border-top: 1px solid var(--border);
            padding: 10px 16px; z-index: 49;
          }
          .je-post-bar .btn { padding: 10px 18px; white-space: nowrap; }
          .je-post-status { font-size: 13px; font-weight: 700; }
          .je-post-spacer { display: block; height: 72px; }
        }
      `}</style>

      <div style={{ maxWidth: 1100, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
          <BackButton fallbackHref="/dashboard/journal" className="btn btn-outline" />
          <div>
            <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>📓 New Journal Entry</h1>
            <p style={{ color: "var(--text-muted)", fontSize: 13, margin: 0 }}>Debits must equal Credits</p>
          </div>
        </div>

        {error && <div style={{ background: "var(--card)", color: "#FCA5A5", padding: "10px 14px", borderRadius: 8, marginBottom: 12, fontSize: 13, border: "1px solid #FECACA" }}>{error}</div>}
        {flash && <div style={{ background: "var(--card)", border: "1px solid #065F46", color: "#6EE7B7", padding: "10px 14px", borderRadius: 8, marginBottom: 12, fontSize: 13, display: "flex", alignItems: "center", gap: 8 }}><CheckCircle size={16} /> {flash}</div>}

        {/* Header card */}
        <div className="form-card">
          <div className="je-head-grid" style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 14 }}>
            <div>
              <label className="label">Entry No</label>
              <input className="input" value="Auto‑generated" disabled />
            </div>
            <div>
              <label className="label">Date *</label>
              <input type="date" className="input" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} />
            </div>
            <div>
              <label className="label">Description</label>
              <input data-first-field className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Office rent" />
            </div>
          </div>
        </div>

        {/* Lines card */}
        <div className="form-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <span style={{ fontWeight: 600, fontSize: 14 }}>Journal Lines</span>
            <button className="btn btn-outline" onClick={addLine} style={{ padding: "6px 12px", fontSize: 12 }}><Plus size={14} /> Add Line</button>
          </div>

          <div className="lines-header">
            <span>Account</span>
            <span style={{ textAlign: "right" }}>Debit</span>
            <span style={{ textAlign: "right" }}>Credit</span>
            <span>Narration</span>
            <span>Location</span>
            <span>Activity</span>
            <span></span>
          </div>

          {lines.map((l, i) => (
            <div key={i} style={{ marginBottom: 8 }}>
              <div className="line-row">
                <div className="lf lf-account">
                  <span className="lf-label">Account</span>
                  <select
                    className="select"
                    value={l.account_id || ""}
                    onChange={(e) => updateLine(i, "account_id", e.target.value)}
                  >
                    <option value="">Select account...</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>{a.code} - {a.name}</option>
                    ))}
                  </select>
                </div>
                <div className="lf lf-debit">
                  <span className="lf-label">Debit</span>
                  <input
                    className="input"
                    type="number"
                    value={l.debit || ""}
                    onChange={(e) => updateLine(i, "debit", e.target.value)}
                    style={{ textAlign: "right" }}
                  />
                </div>
                <div className="lf lf-credit">
                  <span className="lf-label">Credit</span>
                  <input
                    className="input"
                    type="number"
                    value={l.credit || ""}
                    onChange={(e) => updateLine(i, "credit", e.target.value)}
                    style={{ textAlign: "right" }}
                  />
                </div>
                <div className="lf lf-narration">
                  <span className="lf-label">Narration</span>
                  <input
                    className="input"
                    type="text"
                    value={l.narration || ""}
                    onChange={(e) => updateLine(i, "narration", e.target.value)}
                    placeholder="Line narration"
                  />
                </div>
                <div className="lf lf-location">
                  <span className="lf-label">Location</span>
                  <select
                    className="select"
                    value={l.location_id || ""}
                    onChange={(e) => updateLine(i, "location_id", e.target.value ? Number(e.target.value) : null)}
                    style={{ fontSize: 11 }}
                  >
                    <option value="">--</option>
                    {locations.map((loc) => <option key={loc.id} value={loc.id}>{loc.name}</option>)}
                  </select>
                </div>
                <div className="lf lf-activity">
                  <span className="lf-label">Activity</span>
                  <select
                    className="select"
                    value={l.activity_id || ""}
                    onChange={(e) => updateLine(i, "activity_id", e.target.value ? Number(e.target.value) : null)}
                    style={{ fontSize: 11 }}
                  >
                    <option value="">--</option>
                    {activities.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </div>
                <div className="lf lf-del">
                  <button onClick={() => removeLine(i)} style={{ background: "none", border: "none", cursor: "pointer", color: "#EF4444", height: 38, display: "inline-flex", alignItems: "center" }}><Trash2 size={14} /><span className="lf-del-text">Remove line</span></button>
                </div>
              </div>
              {l.activity_id && (
                <div style={{ fontSize: 11, color: "var(--text-muted)", display: "flex", gap: 16, paddingLeft: 8, marginTop: 2 }}>
                  <span>Project: <strong>{l.project_name || "—"}</strong></span>
                  <span>Donor: <strong>{l.donor_name || "—"}</strong></span>
                </div>
              )}
              {fcBanks[l.account_id] && (
                <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "6px 8px", marginTop: 4, borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-soft)", flexWrap: "wrap" }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: "var(--text)" }}>{fcBanks[l.account_id]} bank account</span>
                  <label style={{ fontSize: 12, color: "var(--text-muted)" }}>Amount ({fcBanks[l.account_id]}) *</label>
                  <input className="input" type="number" min="0" step="0.01" style={{ width: 130, textAlign: "right" }} value={l.amount_fc || ""} onChange={(e) => updateLine(i, "amount_fc", e.target.value)} placeholder="0.00" />
                  <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                    {Number(l.amount_fc) > 0 && (l.debit > 0 || l.credit > 0)
                      ? `Rate: 1 ${fcBanks[l.account_id]} = PKR ${(Math.max(l.debit || 0, l.credit || 0) / Number(l.amount_fc)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 })}`
                      : "The PKR value is the debit or credit entered above."}
                  </span>
                </div>
              )}
            </div>
          ))}

          <div className="je-totals" style={{ display: "grid", gridTemplateColumns: "1fr 90px 90px 1fr 110px 110px 40px", gap: 8, marginTop: 12, paddingTop: 12, borderTop: "2px solid var(--border)", fontWeight: 700, fontSize: 14 }}>
            <span>Total</span>
            <span style={{ textAlign: "right" }}>PKR {totalDebit.toLocaleString()}</span>
            <span style={{ textAlign: "right" }}>PKR {totalCredit.toLocaleString()}</span>
            <span></span>
            <span></span>
            <span></span>
            <span></span>
          </div>

          {!isBalanced && totalDebit > 0 && (
            <div style={{ color: "#EF4444", fontSize: 13, marginTop: 8 }}>
              ⚠️ Difference: PKR {Math.abs(totalDebit - totalCredit).toLocaleString()}
            </div>
          )}
          {isBalanced && (
            <div style={{ color: "#10B981", fontSize: 13, marginTop: 8 }}>✅ Balanced!</div>
          )}
        </div>

        <div className="je-post-bar">
          <div
            className="je-post-status"
            style={{ color: isBalanced ? "#10B981" : (totalDebit > 0 || totalCredit > 0) ? "#EF4444" : "var(--text-muted)" }}
          >
            {isBalanced
              ? "Balanced"
              : (totalDebit > 0 || totalCredit > 0)
                ? `Difference: PKR ${Math.abs(totalDebit - totalCredit).toLocaleString()}`
                : "Debits must equal credits"}
          </div>
          <button className="btn btn-primary" onClick={handleSubmit} disabled={loading || !isBalanced}>
            {loading ? "Posting..." : "POST ENTRY"}
          </button>
        </div>
        <div className="je-post-spacer" />
        <button
          className="btn btn-primary je-post-desktop"
          style={{ width: "100%", justifyContent: "center", padding: 14 }}
          onClick={handleSubmit}
          disabled={loading || !isBalanced}
        >
          {loading ? "Posting..." : "💾 POST JOURNAL ENTRY"}
        </button>
      </div>
    </div>
  )
}