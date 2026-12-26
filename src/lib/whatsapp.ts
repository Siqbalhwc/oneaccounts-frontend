import { activePhoneInfo } from "@/lib/phone"
// WhatsApp links and message text. One place, so every message looks the same.
// No emoji: WhatsApp's link service can turn them into broken characters.

let businessName = ""

// Set once by CompanyProvider: messages are signed with the company's own name
export function setMessageBusinessName(name?: string | null) {
  businessName = (name || "").trim()
}

export function composeMessage(
  to: string,
  body: string,
  details: (string | null | undefined | false)[] = [],
  closing = "Thank you for your business.",
): string {
  const rows = details.filter(Boolean) as string[]
  const lines = [`Dear ${to},`, "", body, "", ...rows, ...(rows.length ? [""] : []), closing]
  if (businessName) lines.push(businessName)
  return lines.join("\n")
}

/**
 * The number in international form (digits only).
 * A number typed with + or 00 is already international. Otherwise the party's
 * country code is added; Pakistan (92) when none is saved.
 */
export function normalizePhone(raw: string, countryCode?: string | null): string {
  const typed = (raw || "").trim()
  let digits = typed.replace(/\D/g, "")
  if (typed.startsWith("+") || digits.startsWith("00")) return digits.replace(/^0+/, "")
  const code = (countryCode || "").replace(/\D/g, "") || activePhoneInfo().dial.replace(/\D/g, "")
  digits = digits.replace(/^0+/, "")
  if (!digits) return ""
  if (digits.startsWith(code) && digits.length > 10) digits = digits.slice(code.length).replace(/^0+/, "")
  return code + digits
}

export function getWhatsAppLink(rawPhone: string, message: string, countryCode?: string | null): string {
  const phone = normalizePhone(rawPhone, countryCode)
  if (!phone) return ""
  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`
}
