// Browser side of secure share links (the server side is lib/shareLinks.ts).
// Safe to import from client components: there are no secrets in this file.
//
// Opt-in per company. While a company has NOT switched the feature on, everything here behaves
// exactly like the old code: the plain numbered link is used and the WhatsApp window opens at once,
// with no extra network call.

export type ShareDocType = 'invoice' | 'bill' | 'receipt' | 'payment' | 'cash_sale'

// Feature code used with usePlan().hasFeature(...)
export const SHARE_FEATURE = 'secure_share_links'

const BASE_URL = 'https://app.oneaccountsbysiqbal.com'

export function plainShareUrl(docType: ShareDocType, docId: number | string): string {
  return `${BASE_URL}/${docType}/${docId}`
}

// Asks the server for a protected link for one document (feature on).
export async function getShareUrl(
  docType: ShareDocType,
  docId: number | string,
  secureOn: boolean
): Promise<string> {
  if (!secureOn) return plainShareUrl(docType, docId)

  const res = await fetch('/api/share-links', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ docType, docId }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data?.url) {
    throw new Error(data?.error || 'Could not prepare the link. Please try again.')
  }
  return data.url as string
}

// Opens WhatsApp with a message that contains the document link.
//   build(docLink) must return the finished WhatsApp address (use getWhatsAppLink).
// Feature off: runs at once, exactly like the old code.
// Feature on : phones block a window that opens after a wait, so an empty window is opened
//              straight away and pointed at WhatsApp as soon as the protected link is ready.
export async function sendWhatsAppWithLink(opts: {
  secureOn: boolean
  docType: ShareDocType
  docId: number | string
  build: (docLink: string) => string
  onError?: (message: string) => void
}): Promise<void> {
  const fail = opts.onError || ((m: string) => alert(m))

  if (!opts.secureOn) {
    const url = opts.build(plainShareUrl(opts.docType, opts.docId))
    if (url) window.open(url, '_blank')
    return
  }

  const win = window.open('', '_blank')
  try {
    const link = await getShareUrl(opts.docType, opts.docId, true)
    const url = opts.build(link)
    if (!url) {
      if (win) win.close()
      return
    }
    if (win && !win.closed) win.location.href = url
    else window.open(url, '_blank')
  } catch (e: any) {
    if (win) win.close()
    fail(e?.message || 'Could not prepare the WhatsApp link. Please try again.')
  }
}

// Switches off every link already sent for one document (asks first, then tells the result).
export async function stopShareLinks(docType: ShareDocType, docId: number | string): Promise<void> {
  if (!window.confirm(
    `Stop every link already sent for this ${docType.replace('_', ' ')}?\n\nAnyone who received an earlier link will no longer be able to open it. You can still send a new link.`
  )) return

  try {
    const res = await fetch('/api/share-links', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ docType, docId }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      alert(data?.error || 'Could not switch off the links. Please try again.')
      return
    }
    const n = Number(data?.revoked || 0)
    alert(n > 0 ? `Done. ${n} link${n === 1 ? '' : 's'} switched off.` : 'There were no active links for this document.')
  } catch {
    alert('Could not switch off the links. Please check your connection and try again.')
  }
}
