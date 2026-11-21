"use client"

import { useState, useEffect } from "react"
import { focusFirstField } from "@/lib/saveAndStay"
import BackButton from "@/components/BackButton"
import { useRouter } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { Plus, CheckCircle } from "lucide-react"

// Predefined categories with code ranges
const PREDEFINED_CATEGORIES = [
  { label: "Cash & Bank", codeStart: 1000, codeEnd: 1099, type: "Asset" },
  { label: "Accounts Receivable", codeStart: 1100, codeEnd: 1199, type: "Asset" },
  { label: "Inventory", codeStart: 1200, codeEnd: 1299, type: "Asset" },
  { label: "Other Current Assets", codeStart: 1300, codeEnd: 1399, type: "Asset" },
  { label: "Fixed Assets", codeStart: 1400, codeEnd: 1499, type: "Asset" },
  { label: "Vehicles", codeStart: 1500, codeEnd: 1599, type: "Asset" },
  { label: "Accounts Payable", codeStart: 2000, codeEnd: 2099, type: "Liability" },
  { label: "Other Current Liabilities", codeStart: 2100, codeEnd: 2199, type: "Liability" },
  { label: "Equity", codeStart: 3000, codeEnd: 3099, type: "Equity" },
  { label: "Revenue", codeStart: 4000, codeEnd: 4099, type: "Revenue" },
  { label: "Direct Expenses", codeStart: 5000, codeEnd: 5099, type: "Expense" },
  { label: "Operating Expenses", codeStart: 5100, codeEnd: 5199, type: "Expense" },
]

const CUSTOM_OPTION = "➕ Custom…"

function getDefaultRangeForType(type: string): { start: number; end: number } | null {
  switch (type) {
    case "Asset": return { start: 1000, end: 1999 }
    case "Liability": return { start: 2000, end: 2999 }
    case "Equity": return { start: 3000, end: 3999 }
    case "Revenue": return { start: 4000, end: 4999 }
    case "Expense": return { start: 5000, end: 5999 }
    default: return null
  }
}

export default function NewAccountPage() {
  const router = useRouter()
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const [companyId, setCompanyId] = useState("")
  const [accountType, setAccountType] = useState("")
  const [selectedCategory, setSelectedCategory] = useState("")
  const [customCategoryName, setCustomCategoryName] = useState("")
  const [customCodeStart, setCustomCodeStart] = useState("")
  const [customCodeEnd, setCustomCodeEnd] = useState("")
  const [accountName, setAccountName] = useState("")
  const [suggestedCode, setSuggestedCode] = useState<number | null>(null)
  const [customCode, setCustomCode] = useState("")
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [flash, setFlash] = useState<string | null>(null)
  const [refreshTick, setRefreshTick] = useState(0)

  // Summary state
  const [totalAccounts, setTotalAccounts] = useState(0)

  const availablePredefined = PREDEFINED_CATEGORIES.filter((c) => c.type === accountType)
  const isCustom = selectedCategory === CUSTOM_OPTION
  const finalCategory = isCustom ? customCategoryName.trim() : selectedCategory

  const effectiveCodeStart = (() => {
    if (!selectedCategory) return null
    if (isCustom) {
      if (customCodeStart) return parseInt(customCodeStart, 10)
      const def = getDefaultRangeForType(accountType)
      return def ? def.start : null
    }
    const cat = PREDEFINED_CATEGORIES.find((c) => c.label === selectedCategory)
    return cat ? cat.codeStart : null
  })()

  const effectiveCodeEnd = (() => {
    if (!selectedCategory) return null
    if (isCustom) {
      if (customCodeEnd) return parseInt(customCodeEnd, 10)
      const def = getDefaultRangeForType(accountType)
      return def ? def.end : null
    }
    const cat = PREDEFINED_CATEGORIES.find((c) => c.label === selectedCategory)
    return cat ? cat.codeEnd : null
  })()

  // Get company ID and summary
  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) {
        setCompanyId(cid)
        // Fetch total accounts for summary
        supabase
          .from("accounts")
          .select("id", { count: "exact", head: true })
          .eq("company_id", cid)
          .then(({ count }) => setTotalAccounts(count || 0))
      }
    })
  }, [])

  // Suggest next free code
  useEffect(() => {
    if (!companyId || !selectedCategory) {
      setSuggestedCode(null)
      setCustomCode("")
      return
    }
    const start = effectiveCodeStart
    const end = effectiveCodeEnd
    if (!start || !end) {
      setSuggestedCode(null)
      setCustomCode("")
      return
    }

    supabase
      .from("accounts")
      .select("code")
      .eq("company_id", companyId)
      .gte("code", start.toString())
      .lte("code", end.toString())
      .order("code", { ascending: true })
      .then(({ data }) => {
        const usedNumbers = (data || [])
          .map((a) => parseInt(a.code, 10))
          .filter((n) => !isNaN(n) && n >= start && n <= end)
          .sort((a, b) => a - b)

        let next = start
        for (const n of usedNumbers) {
          if (n === next) next++
          else if (n > next) break
        }
        if (next > end) next = end
        setSuggestedCode(next)
        setCustomCode(next.toString())
      })
  }, [companyId, selectedCategory, effectiveCodeStart, effectiveCodeEnd, accountType, refreshTick])

  const codeToSubmit = customCode || (suggestedCode?.toString() ?? "")

  const handleSubmit = async () => {
    if (!companyId) { setError("Company not loaded"); return }
    if (!accountType || !selectedCategory) { setError("Please select type and category"); return }
    if (isCustom && !customCategoryName.trim()) { setError("Please enter a custom category name"); return }
    if (!accountName.trim()) { setError("Account name is required"); return }
    const code = parseInt(codeToSubmit, 10)
    if (isNaN(code) || code < 0) { setError("Invalid account code"); return }

    setLoading(true)
    setError("")

    let attempts = 0
    let currentCode = code
    let insertResult: any = null
    while (attempts < 3) {
      const { data, error: insertErr } = await supabase
        .from("accounts")
        .insert({
          code: currentCode.toString(),
          name: accountName.trim(),
          type: accountType,
          category: finalCategory,
          balance: 0,
          company_id: companyId,
        })
        .select("id, code, category")
        .single()

      insertResult = { data, error: insertErr }
      if (!insertErr) break

      if (insertErr.message?.includes("duplicate key") && attempts < 2) {
        currentCode++
        attempts++
        continue
      }

      setError(insertErr?.message || "Insert failed")
      setLoading(false)
      return
    }

    if (!insertResult?.data) {
      setError("Could not create account after multiple attempts.")
      setLoading(false)
      return
    }

    setFlash(`✅ Account ${insertResult.data.code} – ${accountName} created!`)
    setAccountName("")
    setTotalAccounts(prev => prev + 1)
    setRefreshTick(t => t + 1)
    setLoading(false)
    focusFirstField()
    setTimeout(() => setFlash(null), 4000)
  }

  if (!companyId) return <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading company data…</div>

  return (
    <div style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .form-card {
          background: var(--card); border: 1px solid var(--border); border-radius: 12px;
          padding: 24px; margin-bottom: 16px;
        }
        .summary-card {
          background: var(--card); border: 1px solid var(--border); border-radius: 12px;
          padding: 20px;
        }
        .label { font-size: 11px; font-weight: 600; color: var(--text-muted); text-transform: uppercase; margin-bottom: 4px; display: block; }
        .input, .select {
          width: 100%; height: 40px; border: 1.5px solid var(--border); border-radius: 8px;
          padding: 0 12px; font-size: 13px; box-sizing: border-box;
          font-family: inherit; background: var(--bg); color: var(--text);
        }
        .input:focus, .select:focus { border-color: var(--primary); outline: none; box-shadow: 0 0 0 3px rgba(37,99,235,0.1); }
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
        .btn-primary:hover {
          background: var(--primary-hover); box-shadow: 0 6px 16px rgba(37,99,235,0.4);
        }
        .inline-group { display: flex; gap: 8px; }
        .inline-group > * { flex: 1; }

        .layout {
          display: flex;
          gap: 24px;
          align-items: flex-start;
        }
        .form-side { flex: 1; min-width: 0; }
        .summary-side { width: 260px; flex-shrink: 0; }

        @media (max-width: 860px) {
          .layout { flex-direction: column; }
          .summary-side { width: 100%; }
        }
      `}</style>

      <div style={{ maxWidth: 1100, margin: "0 auto" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
          <BackButton fallbackHref="/dashboard/accounts" className="btn btn-outline" />
          <div>
            <h1 style={{ fontSize: 20, fontWeight: 800, color: "var(--text)", margin: 0 }}>➕ New Account</h1>
            <p style={{ color: "var(--text-muted)", fontSize: 13 }}>Add a new GL account</p>
          </div>
        </div>

        {error && <div style={{ background: "var(--card)", color: "#FCA5A5", padding: "10px 14px", borderRadius: 8, marginBottom: 12, fontSize: 13, border: "1px solid #FECACA" }}>{error}</div>}
        {flash && <div style={{ background: "var(--card)", border: "1px solid #065F46", color: "#6EE7B7", padding: "10px 14px", borderRadius: 8, marginBottom: 12, fontSize: 13, display: "flex", alignItems: "center", gap: 8 }}><CheckCircle size={16} /> {flash}</div>}

        <div className="layout">
          {/* Left: Form */}
          <div className="form-side">
            <div className="form-card">
              <div style={{ marginBottom: 16 }}>
                <label className="label">Account Type *</label>
                <select className="select" value={accountType} onChange={(e) => { setAccountType(e.target.value); setSelectedCategory(""); setCustomCategoryName(""); setCustomCodeStart(""); setCustomCodeEnd(""); }}>
                  <option value="">— Select Type —</option>
                  {["Asset", "Liability", "Equity", "Revenue", "Expense"].map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>

              {accountType && (
                <div style={{ marginBottom: 16 }}>
                  <label className="label">Category *</label>
                  <select className="select" value={selectedCategory} onChange={(e) => { setSelectedCategory(e.target.value); setCustomCategoryName(""); setCustomCodeStart(""); setCustomCodeEnd(""); }}>
                    <option value="">— Select Category —</option>
                    {availablePredefined.map((c) => <option key={c.label} value={c.label}>{c.label} ({c.codeStart}-{c.codeEnd})</option>)}
                    <option value={CUSTOM_OPTION}>{CUSTOM_OPTION}</option>
                  </select>
                </div>
              )}

              {isCustom && (
                <>
                  <div style={{ marginBottom: 16 }}>
                    <label className="label">Custom Category Name *</label>
                    <input className="input" value={customCategoryName} onChange={(e) => setCustomCategoryName(e.target.value)} placeholder="e.g. Land & Building" />
                  </div>
                  <div className="inline-group" style={{ marginBottom: 16 }}>
                    <div>
                      <label className="label">Code Start (optional)</label>
                      <input className="input" type="number" value={customCodeStart} onChange={(e) => setCustomCodeStart(e.target.value)} placeholder="1000" />
                    </div>
                    <div>
                      <label className="label">Code End (optional)</label>
                      <input className="input" type="number" value={customCodeEnd} onChange={(e) => setCustomCodeEnd(e.target.value)} placeholder="1999" />
                    </div>
                  </div>
                </>
              )}

              {effectiveCodeStart !== null && effectiveCodeEnd !== null && suggestedCode !== null && (
                <div style={{ marginBottom: 16 }}>
                  <label className="label">Account Code</label>
                  <input className="input" type="number" value={customCode} onChange={(e) => setCustomCode(e.target.value)} placeholder={`Suggested: ${suggestedCode}`} />
                  <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>Suggested next free code in the selected range</div>
                </div>
              )}

              <div style={{ marginBottom: 16 }}>
                <label className="label">Account Name *</label>
                <input data-first-field className="input" value={accountName} onChange={(e) => setAccountName(e.target.value)} placeholder="e.g. Main Bank Account" />
              </div>
            </div>
          </div>

          {/* Right: Summary + Create button */}
          <div className="summary-side">
            <div className="summary-card">
              <h2 style={{ fontSize: 14, fontWeight: 700, color: "var(--text)", marginBottom: 16 }}>📋 Accounts Summary</h2>
              <div style={{ background: "var(--bg-soft)", borderRadius: 10, padding: 14 }}>
                <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", color: "var(--text-muted)", marginBottom: 4 }}>Total Accounts</div>
                <div style={{ fontSize: 24, fontWeight: 800, color: "var(--text)" }}>{totalAccounts}</div>
              </div>
            </div>

            <button
              className="btn btn-primary"
              style={{ width: "100%", justifyContent: "center", marginTop: 16 }}
              onClick={handleSubmit}
              disabled={loading}
            >
              {loading ? "Creating..." : <> <Plus size={16} /> Create Account </>}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
