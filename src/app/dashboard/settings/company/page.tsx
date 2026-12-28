"use client"

import { useDocLabels } from "@/hooks/useDocLabels"
import DocLabelsCard from "@/components/DocLabelsCard"
import { useCompany } from "@/contexts/CompanyContext"
import { useState, useEffect, useRef } from "react"
import { createBrowserClient } from "@supabase/ssr"
import { Upload, Save } from "lucide-react"
import { usePlan } from "@/contexts/PlanContext"
import RegionalSettingsCard from "@/components/settings/RegionalSettingsCard"

interface CompanySettings {
  business_name: string
  tagline: string
  address: string
  phone: string
  email: string
  logo_url: string
}

export default function CompanySettingsPage() {
  const dl = useDocLabels() // STAGE-B
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )
  const fileInputRef = useRef<HTMLInputElement>(null)
  const { hasFeature } = usePlan()
  const [tagBusinessType, setTagBusinessType] = useState("")
  const [tagLoc, setTagLoc] = useState("")
  const [tagAct, setTagAct] = useState("")
  const [tagMsg, setTagMsg] = useState("")
  const [tagSaving, setTagSaving] = useState(false)
  const showTagNames = hasFeature("analytic_tags") && tagBusinessType !== "" && tagBusinessType !== "ngo" && tagBusinessType !== "construction"

  const [settings, setSettings] = useState<CompanySettings>({
    business_name: "",
    tagline: "",
    address: "",
    phone: "",
    email: "",
    logo_url: "",
  })
  const [companyId, setCompanyId] = useState("")
  const [coNtn, setCoNtn] = useState("")
  const [coStrn, setCoStrn] = useState("")
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState("")
  const [logoFile, setLogoFile] = useState<File | null>(null)
  const [logoPreview, setLogoPreview] = useState<string | null>(null)

  // ✅ NEW: Fiscal year start month
  const [fiscalStartMonth, setFiscalStartMonth] = useState(1) // default January

  // 1. Get company ID from JWT
  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      const cid = (user?.app_metadata as any)?.company_id
      if (cid) setCompanyId(cid)
    })
  }, [])

  // 2. Load settings for THIS company only
  useEffect(() => {
    if (!companyId) return
    const fetchSettings = async () => {
      const { data } = await supabase
        .from("company_settings")
        .select("*")
        .eq("company_id", companyId)
        .maybeSingle()

      if (data) {
        setSettings({
          business_name: data.business_name || "",
          tagline: data.tagline || "",
          address: data.address || "",
          phone: data.phone || "",
          email: data.email || "",
          logo_url: data.logo_url || "",
        })
        if (data.logo_url) setLogoPreview(data.logo_url)
        setCoNtn((data as any).ntn || "")
        setCoStrn((data as any).strn || "")

        // ✅ Load fiscal year start month
        if (data.fiscal_year_start_month) {
          setFiscalStartMonth(data.fiscal_year_start_month)
        } else {
          setFiscalStartMonth(1)
        }
      } else {
        // No settings yet – grab the company name from the companies table
        const { data: company } = await supabase
          .from("companies")
          .select("name")
          .eq("id", companyId)
          .single()
        if (company) {
          setSettings(prev => ({ ...prev, business_name: company.name }))
        }
      }
      setLoading(false)
    }
    fetchSettings()
  }, [companyId])

  // Names of the optional Location / Activity tags (only for companies with the tags feature)
  useEffect(() => {
    if (!companyId) return
    supabase.from("companies").select("business_type, location_label, activity_label").eq("id", companyId).single()
      .then(({ data }) => {
        if (!data) return
        setTagBusinessType((data as any).business_type || "")
        setTagLoc((data as any).location_label || "")
        setTagAct((data as any).activity_label || "")
      })
  }, [companyId])

  const saveTagNames = async () => {
    setTagSaving(true)
    setTagMsg("")
    try {
      const res = await fetch("/api/company/tag-labels", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ location_label: tagLoc, activity_label: tagAct }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) { setTagMsg("Error: " + (json.error || "could not save")); setTagSaving(false); return }
      setTagMsg("Saved. Reloading...")
      setTimeout(() => window.location.reload(), 1000)
    } catch (e: any) {
      setTagMsg("Error: " + (e?.message || "could not save"))
    }
    setTagSaving(false)
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      setLogoFile(file)
      const reader = new FileReader()
      reader.onload = () => setLogoPreview(reader.result as string)
      reader.readAsDataURL(file)
    }
  }

  const handleSave = async () => {
    setSaving(true)
    setMessage("")

    let newLogoUrl = settings.logo_url

    // Upload new logo if provided
    if (logoFile) {
      const fileExt = logoFile.name.split(".").pop()
      const fileName = `logo-${Date.now()}.${fileExt}`
      const { error: uploadError } = await supabase.storage
        .from("logos")
        .upload(fileName, logoFile, { upsert: true, contentType: logoFile.type })

      if (uploadError) {
        setMessage("Failed to upload logo.")
        setSaving(false)
        return
      }

      const { data: publicUrlData } = supabase.storage.from("logos").getPublicUrl(fileName)
      newLogoUrl = publicUrlData?.publicUrl || ""
    }

    // ✅ Upsert using the unique company_id constraint, now with fiscal year start month
    const { error: upsertError } = await supabase
      .from("company_settings")
      .upsert(
        {
          company_id: companyId,
          business_name: settings.business_name,
          tagline: settings.tagline,
          address: settings.address,
          phone: settings.phone,
          email: settings.email,
          logo_url: newLogoUrl,
          ...(hasFeature("show_ntn_strn") ? { ntn: coNtn.trim() || null, strn: coStrn.trim() || null } : {}),
          fiscal_year_start_month: fiscalStartMonth,   // ✅ NEW
          updated_at: new Date().toISOString(),
        },
        { onConflict: "company_id" }
      )

    if (upsertError) {
      setMessage("Error saving settings: " + upsertError.message)
      setSaving(false)
      return
    }

    // Also update company name in the companies table
    await supabase
      .from("companies")
      .update({ name: settings.business_name })
      .eq("id", companyId)

    setMessage("✅ Settings saved! Refreshing page…")
    setSettings(prev => ({ ...prev, logo_url: newLogoUrl }))
    setLogoFile(null)

    // Reload so sidebar/dashboard reflect the new name/logo
    setTimeout(() => {
      window.location.reload()
    }, 1500)
    setSaving(false)
  }

  if (loading) return <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)", background: "var(--bg)", minHeight: "100vh" }}>Loading…</div>

  return (
    <div className="cs-root">
      <div className="cs-wrap">
        <div style={{ marginBottom: 20 }}>
          <h1 style={{ fontSize: 24, fontWeight: 800, color: "var(--text)", marginBottom: 4 }}>🏢 Company Settings</h1>
          <p style={{ color: "var(--text-muted)", fontSize: 14 }}>Manage your business details, logo, reporting and regional settings.</p>
        </div>

        {message && (
          <div style={{
            background: message.startsWith("✅") ? "var(--card)" : "var(--card)",
            border: `1px solid ${message.startsWith("✅") ? "var(--primary)" : "var(--danger)"}`,
            color: message.startsWith("✅") ? "var(--primary)" : "var(--danger)",
            padding: "10px 16px", borderRadius: 8, marginBottom: 16, fontSize: 13
          }}>
            {message}
          </div>
        )}


        <div className="cs-grid">
          <section className="cs-card">
            <div className="cs-h">Business details</div>
          <div style={{ marginBottom: 20 }}>
            <label className="inv-label">Business Name</label>
            <input
              className="inv-input"
              value={settings.business_name}
              onChange={e => setSettings({ ...settings, business_name: e.target.value })}
            />
          </div>
          <div style={{ marginBottom: 20 }}>
            <label className="inv-label">Tagline / Slogan</label>
            <input
              className="inv-input"
              value={settings.tagline}
              onChange={e => setSettings({ ...settings, tagline: e.target.value })}
            />
          </div>

          <div className="cs-two" style={{ marginBottom: 20 }}>
            <div>
              <label className="inv-label">Phone</label>
              <input
                className="inv-input"
                value={settings.phone}
                onChange={e => setSettings({ ...settings, phone: e.target.value })}
              />
            </div>
            <div>
              <label className="inv-label">Email</label>
              <input
                className="inv-input"
                value={settings.email}
                onChange={e => setSettings({ ...settings, email: e.target.value })}
              />
            </div>
          </div>
          <div style={{ marginBottom: 20 }}>
            <label className="inv-label">Address</label>
            <textarea
              className="inv-input"
              value={settings.address}
              onChange={e => setSettings({ ...settings, address: e.target.value })}
              rows={2}
              style={{ resize: "vertical" }}
            />
          </div>
          {hasFeature("show_ntn_strn") && (dl.reg1 || dl.reg2) && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 16, marginBottom: 20 }}>
              {dl.reg1 && <div>
                <label className="inv-label">{dl.reg1}</label>
                <input className="inv-input" value={coNtn} maxLength={30} placeholder={dl.reg1} onChange={e => setCoNtn(e.target.value)} />
              </div>}
              {dl.reg2 && <div>
                <label className="inv-label">{dl.reg2}</label>
                <input className="inv-input" value={coStrn} maxLength={30} placeholder={dl.reg2} onChange={e => setCoStrn(e.target.value)} />
              </div>}
            </div>
          )}

          </section>

          <section className="cs-card">
            <div className="cs-h">Company logo</div>
          <div style={{ marginBottom: 20 }}>
            <label className="inv-label">Company Logo</label>
            <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
              <div
                onClick={() => fileInputRef.current?.click()}
                style={{
                  width: 100, height: 100, borderRadius: 12,
                  border: "2px dashed var(--border)",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  cursor: "pointer", overflow: "hidden", background: "var(--bg)"
                }}
              >
                {logoPreview ? (
                  <img src={logoPreview} alt="Logo" style={{ width: "100%", height: "100%", objectFit: "contain" }} />
                ) : (
                  <div style={{ textAlign: "center", color: "var(--text-muted)" }}>
                    <Upload size={20} />
                    <div style={{ fontSize: 10, marginTop: 4 }}>Upload</div>
                  </div>
                )}
              </div>
              <div>
                <p style={{ fontSize: 12, color: "var(--text-muted)", margin: 0 }}>Click to upload a new logo</p>
                <p style={{ fontSize: 11, color: "var(--text-muted)", margin: 0 }}>PNG, JPG or SVG. Best size: 200×200px</p>
              </div>
              <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileChange} hidden />
            </div>
          </div>

          </section>

          <section className="cs-card">
            <div className="cs-h">Reporting</div>
          {/* ✅ Fiscal Year Start Month – NEW FIELD */}
          <div style={{ marginBottom: 20 }}>
            <label className="inv-label">Fiscal Year Start Month</label>
            <select
              className="inv-input"
              value={fiscalStartMonth}
              onChange={e => setFiscalStartMonth(parseInt(e.target.value))}
            >
              <option value={1}>January</option>
              <option value={2}>February</option>
              <option value={3}>March</option>
              <option value={4}>April</option>
              <option value={5}>May</option>
              <option value={6}>June</option>
              <option value={7}>July</option>
              <option value={8}>August</option>
              <option value={9}>September</option>
              <option value={10}>October</option>
              <option value={11}>November</option>
              <option value={12}>December</option>
            </select>
            <p style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
              This determines the default reporting period. For example, if your fiscal year starts in July, all reports will default to July–June.
            </p>
          </div>

          {showTagNames && (
            <div style={{ marginBottom: 20, padding: 14, border: "1px solid var(--border)", borderRadius: 10 }}>
              <label className="inv-label">Names of your report tags</label>
              <p style={{ fontSize: 11, color: "var(--text-muted)", margin: "0 0 10px" }}>
                Choose the words you want to see on invoices, bills and reports. Leave empty to keep "Location" and "Activity".
              </p>
              <div className="cs-two" style={{ marginBottom: 12 }}>
                <div>
                  <label className="inv-label">"Location" is called</label>
                  <input className="inv-input" value={tagLoc} maxLength={30} placeholder="Location" onChange={e => setTagLoc(e.target.value)} />
                </div>
                <div>
                  <label className="inv-label">"Activity" is called</label>
                  <input className="inv-input" value={tagAct} maxLength={30} placeholder="Activity" onChange={e => setTagAct(e.target.value)} />
                </div>
              </div>
              <button type="button" onClick={saveTagNames} disabled={tagSaving}
                style={{ padding: "8px 16px", borderRadius: 8, border: "1.5px solid var(--primary)", background: "var(--primary)", color: "var(--primary-text)", fontWeight: 600, cursor: "pointer", fontSize: 13 }}>
                {tagSaving ? "Saving..." : "Save names"}
              </button>
              {tagMsg && <span style={{ marginLeft: 10, fontSize: 12, color: "var(--text-muted)" }}>{tagMsg}</span>}
            </div>
          )}

          </section>

          {companyId && <DocLabelsCard companyId={companyId} />}
          {companyId && <RegionalSettingsCard companyId={companyId} />}
        </div>

        <div className="cs-actionbar">
          <button
            onClick={handleSave}
            disabled={saving}
            className="inv-btn cs-save"
            style={{
              justifyContent: "center",
              background: saving ? "var(--text-muted)" : "var(--primary)",
              color: "var(--primary-text)",
              borderColor: "var(--primary)",
            }}
          >
            <Save size={16} /> {saving ? "Saving…" : "Save Settings"}
          </button>
        </div>
      </div>

      <style>{`
        .cs-root { padding: 24px; background: var(--bg); min-height: 100vh; font-family: 'Inter', sans-serif; color: var(--text); }
        .cs-wrap { width: 100%; max-width: 1400px; margin: 0 auto; }
        .cs-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 440px), 1fr)); gap: 16px; align-items: start; }
        .cs-card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 24px; min-width: 0; }
        .cs-h { display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 14px; color: var(--text); margin-bottom: 16px; padding-bottom: 12px; border-bottom: 1px solid var(--border); }
        .cs-two { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
        .cs-actionbar { position: sticky; bottom: 0; z-index: 5; display: flex; justify-content: flex-end; padding: 14px 0; margin-top: 16px; background: linear-gradient(to top, var(--bg) 70%, transparent); }
        .cs-save { min-width: 240px; }
        @media (max-width: 640px) {
          .cs-root { padding: 12px; }
          .cs-card { padding: 16px; }
          .cs-two { grid-template-columns: 1fr; }
          .cs-save { width: 100%; }
        }
        .inv-label {
          font-size: 10px; font-weight: 600; color: var(--text-muted);
          text-transform: uppercase; letter-spacing: 0.06em;
          margin-bottom: 4px; display: block;
        }
        .inv-input {
          width: 100%; height: 42px; border: 1.5px solid var(--border);
          border-radius: 9px; padding: 0 14px; font-size: 14px;
          font-family: inherit; background: var(--bg); color: var(--text);
          outline: none; box-sizing: border-box;
        }
        .inv-input:focus { border-color: var(--primary); }
        textarea.inv-input {
          height: auto; padding: 10px 14px;
        }
        .inv-btn {
          display: inline-flex; align-items: center; gap: 8px;
          padding: 12px 24px; border-radius: 9px; font-size: 14px;
          font-weight: 600; border: none; cursor: pointer;
          font-family: inherit; transition: all 0.15s;
        }
      `}</style>
    </div>
  )
}
