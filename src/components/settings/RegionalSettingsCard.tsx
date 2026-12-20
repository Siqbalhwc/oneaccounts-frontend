"use client"

import { useEffect, useMemo, useState } from "react"
import { createBrowserClient } from "@supabase/ssr"
import { Globe2 } from "lucide-react"
import { useRole } from "@/contexts/RoleContext"
import { COUNTRIES, allTimeZones, countryByCode, timeZoneOffsetLabel } from "@/lib/countries"
import { invalidateCompanyProfile } from "@/hooks/useCompanyProfile"

// Settings > Company > Regional settings. Country, time zone and base currency of THIS company.
// Only an administrator can change them (the database enforces it too). Any launch country can be chosen;
// choosing one sets its time zone. The base currency stays PKR for now (other currencies come with the
// currency-display release) and locks after the first transaction.
export default function RegionalSettingsCard({ companyId }: { companyId: string }) {
  const { role, loading: roleLoading } = useRole()
  const isAdmin = role === "admin"
  const supabase = useMemo(
    () => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!),
    []
  )
  const zones = useMemo(() => allTimeZones(), [])
  const [countryCode, setCountryCode] = useState("PK")
  const [timeZone, setTimeZone] = useState("Asia/Karachi")
  const [currency, setCurrency] = useState("PKR")
  const [saved, setSaved] = useState({ countryCode: "PK", timeZone: "Asia/Karachi" })
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    if (!companyId) return
    supabase.from("companies").select("country_code, timezone, base_currency_code").eq("id", companyId).maybeSingle()
      .then(({ data }) => {
        if (!data) return
        const cc = (data as any).country_code || "PK"
        const tz = (data as any).timezone || "Asia/Karachi"
        setCountryCode(cc); setTimeZone(tz); setCurrency((data as any).base_currency_code || "PKR")
        setSaved({ countryCode: cc, timeZone: tz })
      })
  }, [companyId, supabase])

  const dirty = countryCode !== saved.countryCode || timeZone !== saved.timeZone
  const country = countryByCode(countryCode)

  const save = async () => {
    setSaving(true); setMsg(null)
    const { error } = await supabase.from("companies").update({ country_code: countryCode, timezone: timeZone }).eq("id", companyId)
    setSaving(false)
    if (error) { setMsg({ ok: false, text: error.message }); return }
    invalidateCompanyProfile(companyId)
    setSaved({ countryCode, timeZone })
    setMsg({ ok: true, text: "Regional settings saved." })
  }

  const field: React.CSSProperties = { marginBottom: 16 }
  return (
    <div className="cs-card">
      <div className="cs-h">
        <Globe2 size={16} color="var(--primary)" /> Regional settings
      </div>

      <div style={field}>
        <label className="inv-label" htmlFor="rs-country">Country</label>
        <select id="rs-country" className="inv-input" value={countryCode} disabled={!isAdmin}
          onChange={e => { setCountryCode(e.target.value); const c = countryByCode(e.target.value); if (c) setTimeZone(c.timeZone) }}>
          {COUNTRIES.map(c => (
            <option key={c.code} value={c.code}>{c.name}</option>
          ))}
        </select>
      </div>

      <div style={field}>
        <label className="inv-label" htmlFor="rs-tz">Time zone</label>
        <select id="rs-tz" className="inv-input" value={timeZone} disabled={!isAdmin} onChange={e => setTimeZone(e.target.value)}>
          {!zones.includes(timeZone) && <option value={timeZone}>{timeZone}</option>}
          {zones.map(z => <option key={z} value={z}>{z} ({timeZoneOffsetLabel(z)})</option>)}
        </select>
        <p style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
          Used for today's date on new documents and for the times shown on screen, wherever the user is sitting. It is being applied screen by screen.
        </p>
      </div>

      <div style={field}>
        <label className="inv-label">Base currency</label>
        <div className="inv-input" style={{ display: "flex", alignItems: "center", background: "var(--bg-soft)", color: "var(--text)", cursor: "not-allowed" }}>
          {currency}{country && country.currency === currency ? ` - ${country.currencyName}` : ""}
        </div>
        <p style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
          The base currency is fixed once the company has transactions.
          {country && country.currency !== currency
            ? ` ${country.name} uses ${country.currency}. Your books stay in ${currency} for now; ${country.currency} becomes available as a base currency in a coming release.`
            : " Other currencies become available in a coming release."}
        </p>
      </div>

      {isAdmin ? (
        <button type="button" onClick={save} disabled={!dirty || saving}
          style={{ padding: "8px 16px", borderRadius: 8, border: "1.5px solid var(--primary)", background: "var(--primary)", color: "var(--primary-text)", fontWeight: 600, cursor: !dirty || saving ? "not-allowed" : "pointer", opacity: !dirty || saving ? 0.6 : 1, fontSize: 13 }}>
          {saving ? "Saving..." : "Save regional settings"}
        </button>
      ) : (
        <p style={{ fontSize: 12, color: "var(--text-muted)" }}>{roleLoading ? "Checking your access..." : `Only an administrator can change these settings. Your role here is: ${role || "unknown"}.`}</p>
      )}
      {msg && <span role="status" style={{ marginLeft: 10, fontSize: 12, color: msg.ok ? "var(--success)" : "var(--danger)" }}>{msg.text}</span>}
    </div>
  )
}
