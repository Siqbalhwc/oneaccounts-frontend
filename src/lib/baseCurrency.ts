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

// The label for a document's amounts. A document marked "PKR" is a base-currency document (that is how
// every document is stored today; the multi-currency step will change this), so it prints the company's currency.
export function docCurrency(code?: string | null): string {
  return code && code !== "PKR" ? code : active
}

// Short sign beside amounts: "Rs" for Pakistan as before, the currency code elsewhere.
export function currencySign(code: string = active): string {
  return code === "PKR" ? "Rs" : code
}
