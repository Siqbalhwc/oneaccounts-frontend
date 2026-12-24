// Countries OneAccounts is opened for. A country decides the default time zone, base currency
// and fiscal-year start. All launch countries can be chosen. Note: until the currency-display release (G3)
// screens and PDFs still print "PKR" whatever the base currency is.

export interface CountryInfo {
  code: string            // ISO 3166-1 alpha-2
  name: string
  timeZone: string        // IANA
  currency: string        // ISO 4217
  currencyName: string
  fiscalStartMonth: number
  enabled: boolean
}

export const COUNTRIES: CountryInfo[] = [
  { code: "PK", name: "Pakistan",     timeZone: "Asia/Karachi", currency: "PKR", currencyName: "Pakistani Rupee",    fiscalStartMonth: 7, enabled: true },
  { code: "AE", name: "United Arab Emirates", timeZone: "Asia/Dubai",   currency: "AED", currencyName: "UAE Dirham",    fiscalStartMonth: 1, enabled: false },
  { code: "SA", name: "Saudi Arabia", timeZone: "Asia/Riyadh",  currency: "SAR", currencyName: "Saudi Riyal",        fiscalStartMonth: 1, enabled: false },
  { code: "BD", name: "Bangladesh",   timeZone: "Asia/Dhaka",   currency: "BDT", currencyName: "Bangladeshi Taka",   fiscalStartMonth: 7, enabled: false },
]

// Set to true only when screens, documents and multi-currency all follow the base currency
// AND sql/g1b_launch_currencies.sql has been run. Until then every company stays on PKR.
export const OTHER_BASE_CURRENCIES_OPEN = false

// Base currencies known to the app (used for names; choosing is controlled by the switch above).
export const BASE_CURRENCIES: { code: string; name: string }[] = [
  { code: "PKR", name: "Pakistani Rupee" },
  { code: "AED", name: "UAE Dirham" },
  { code: "SAR", name: "Saudi Riyal" },
  { code: "BDT", name: "Bangladeshi Taka" },
]

export const DEFAULT_PROFILE = { countryCode: "PK", timeZone: "Asia/Karachi", currency: "PKR" }

export function countryByCode(code?: string | null): CountryInfo | undefined {
  return COUNTRIES.find(c => c.code === (code || "").toUpperCase())
}

// All IANA time zones the browser knows, with a safe fallback list.
export function allTimeZones(): string[] {
  try {
    const f = (Intl as any).supportedValuesOf
    if (typeof f === "function") {
      const list: string[] = f.call(Intl, "timeZone")
      if (list.length > 0) return list.includes("UTC") ? list : [...list, "UTC"]
    }
  } catch { /* fall through */ }
  return ["Asia/Karachi", "Asia/Dubai", "Asia/Riyadh", "Asia/Dhaka", "Europe/London", "America/New_York", "UTC"]
}

// "UTC+05:00" for a zone, right now
export function timeZoneOffsetLabel(tz: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" }).formatToParts(new Date())
    const v = parts.find(p => p.type === "timeZoneName")?.value || ""
    return v.replace("GMT", "UTC") || "UTC"
  } catch {
    return ""
  }
}
