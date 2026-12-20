// The company's BASE currency, for code that is not a React component (PDF builders, Excel exports,
// WhatsApp message text). It is set once by CompanyProvider in the browser, so it is only ever read
// on a user's click, never while the server renders. Pages and components should use useBaseCurrency().
// Pakistan rupee until a company chooses another, which is how every company behaved before.

import { BASE_CURRENCIES } from "@/lib/countries"

let active = "PKR"

export function setActiveCurrency(code?: string | null) {
  if (code && /^[A-Z]{3}$/.test(code)) active = code
}

export function getActiveCurrency(): string {
  return active
}

export function currencyName(code: string): string {
  return BASE_CURRENCIES.find(c => c.code === code)?.name || code
}
