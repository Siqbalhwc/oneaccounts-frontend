// Mobile number rules per country. One place for dial codes, lengths and examples.
export interface PhoneInfo { dial: string; length: number; mobile: RegExp; example: string }

const RULES: Record<string, PhoneInfo> = {
  PK: { dial: "+92",  length: 10, mobile: /^3\d{9}$/,      example: "300 1234567" },
  AE: { dial: "+971", length: 9,  mobile: /^5\d{8}$/,      example: "50 123 4567" },
  SA: { dial: "+966", length: 9,  mobile: /^5\d{8}$/,      example: "50 123 4567" },
  BD: { dial: "+880", length: 10, mobile: /^1[3-9]\d{8}$/, example: "1712 345678" },
}

export function phoneInfo(countryCode?: string | null): PhoneInfo {
  return RULES[(countryCode || "").toUpperCase()] || RULES.PK
}

// The number without country code and leading zeros: "0300-1234567" and "+92 300 1234567" both give 3001234567
export function nationalDigits(raw: string, dial: string): string {
  const typed = (raw || "").trim()
  let digits = typed.replace(/\D/g, "")
  const code = dial.replace(/\D/g, "")
  if (typed.startsWith("+") || digits.startsWith("00")) {
    digits = digits.replace(/^0+/, "")
    if (digits.startsWith(code)) digits = digits.slice(code.length)
  }
  return digits.replace(/^0+/, "")
}

export function isValidMobile(raw: string, countryCode?: string | null): boolean {
  const info = phoneInfo(countryCode)
  return info.mobile.test(nationalDigits(raw, info.dial))
}

// The open company's dial code, for code that is not a React component (set by CompanyProvider in the browser).
let activeCountry = "PK"
export function setActivePhoneCountry(code?: string | null) { activeCountry = code || "PK" }
export function activePhoneInfo(): PhoneInfo { return phoneInfo(activeCountry) }
