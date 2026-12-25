// Secure share links for the public invoice / bill / receipt / payment pages.
//
// OPT-IN PER COMPANY: a company only gets this when Super Admin switches on the
// feature "secure_share_links" for it. Until then nothing here changes behaviour
// and the old numbered links (/invoice/123) keep working exactly as before.
//
// How it works when a company has it on:
//   - staff send a link like  /invoice/SI-202612-0018.s<22 random characters>  instead of  /invoice/123
//     (the number is only a label for the reader; the random code is what opens the document)
//   - only a scrambled copy (SHA-256) of the code is stored, never the code itself
//   - a code opens ONE document of ONE type, for SHARE_LINK_DAYS days, unless revoked
//   - old numbered links answer "not found" for that company
//
// SERVER-ONLY: uses the service-role key. Never import this from a client component.

import { createClient } from '@supabase/supabase-js'
import { createHash, randomBytes } from 'crypto'

const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

export type ShareDocType = 'invoice' | 'bill' | 'receipt' | 'payment' | 'cash_sale'
export const SHARE_DOC_TYPES: ShareDocType[] = ['invoice', 'bill', 'receipt', 'payment', 'cash_sale']

export const SHARE_LINK_FEATURE = 'secure_share_links'
export const SHARE_LINK_DAYS = 180
export const SHARE_BASE_URL = 'https://app.oneaccountsbysiqbal.com'
export const SHARE_GONE_MESSAGE =
  'This link is no longer valid. Please ask the sender for a new link.'

// 22 characters = links made now; 43 = links already sent, which keep working
const TOKEN_PATTERN = /^s(?:[A-Za-z0-9_-]{22}|[A-Za-z0-9_-]{43})$/
const NUMBER_PATTERN = /^\d{1,15}$/

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function newToken(): string {
  // 's' + 16 random bytes (128 bits, not guessable) in URL-safe text; can never be all digits
  return 's' + randomBytes(16).toString('base64url')
}

// ---------------------------------------------------------------------------
// Is the feature switched on for this company?
// Same rule the rest of the app uses: a company_features row with enabled = true.
// No row = off. A failed lookup is reported as 'error' (never guessed).
// ---------------------------------------------------------------------------
export type FeatureState = 'on' | 'off' | 'error'

export async function shareFeatureState(companyId: string): Promise<FeatureState> {
  const { data: feature, error: featureErr } = await db
    .from('features')
    .select('id')
    .eq('code', SHARE_LINK_FEATURE)
    .maybeSingle()
  if (featureErr) return 'error'
  if (!feature) return 'off'

  const { data: row, error: rowErr } = await db
    .from('company_features')
    .select('enabled')
    .eq('company_id', companyId)
    .eq('feature_id', feature.id)
    .maybeSingle()
  if (rowErr) return 'error'
  return row?.enabled === true ? 'on' : 'off'
}

// Old numbered links are blocked when the feature is on, and also when we could not
// tell (a failed lookup must never leave a protected company open).
export async function legacyLinkBlocked(companyId: string): Promise<boolean> {
  return (await shareFeatureState(companyId)) !== 'off'
}

// ---------------------------------------------------------------------------
// Public side: what did the visitor give us in the address?
// ---------------------------------------------------------------------------
export type ShareLookup =
  | { mode: 'legacy'; id: string }                    // a plain number (old style link)
  | { mode: 'token'; id: string; companyId: string }  // a valid share code
  | { mode: 'gone' }                                  // a real code that expired or was revoked
  | { mode: 'invalid' }                               // anything else

export async function resolveShareParam(docType: ShareDocType, param: string): Promise<ShareLookup> {
  const raw = (param || '').trim()
  // "SI-202612-0018.s..." : drop the label, keep the code
  const tail = raw.slice(raw.lastIndexOf('.') + 1)
  const value = TOKEN_PATTERN.test(tail) ? tail : raw
  if (NUMBER_PATTERN.test(value)) return { mode: 'legacy', id: value }
  if (!TOKEN_PATTERN.test(value)) return { mode: 'invalid' }

  const { data: row } = await db
    .from('document_share_links')
    .select('id, company_id, doc_type, doc_id, expires_at, revoked_at, view_count')
    .eq('token_hash', hashToken(value))
    .maybeSingle()

  if (!row || row.doc_type !== docType) return { mode: 'invalid' }
  if (row.revoked_at || new Date(row.expires_at).getTime() <= Date.now()) return { mode: 'gone' }

  // Note the view (best effort: a failure here must never stop the document opening)
  try {
    await db
      .from('document_share_links')
      .update({ last_viewed_at: new Date().toISOString(), view_count: (row.view_count || 0) + 1 })
      .eq('id', row.id)
  } catch {
    /* ignore */
  }

  return { mode: 'token', id: String(row.doc_id), companyId: row.company_id as string }
}

// ---------------------------------------------------------------------------
// Staff side
// ---------------------------------------------------------------------------

// Does this document belong to this company? (A company can only make links for its own documents.)
export async function documentBelongsToCompany(
  companyId: string,
  docType: ShareDocType,
  docId: number
): Promise<boolean> {
  const table = docType === 'cash_sale' ? 'cash_sales' : docType === 'receipt' ? 'receipts' : docType === 'payment' ? 'payments' : 'invoices'
  let query = db.from(table).select('id').eq('id', docId).eq('company_id', companyId)
  if (docType === 'invoice') query = query.eq('type', 'sale')
  if (docType === 'bill') query = query.eq('type', 'purchase')
  const { data } = await query.maybeSingle()
  return !!data
}

// The document number shown at the front of the link. Best effort: without it the link still works.
async function linkLabel(companyId: string, docType: ShareDocType, docId: number): Promise<string> {
  const [table, column] =
    docType === 'cash_sale' ? ['cash_sales', 'sale_no'] :
    docType === 'receipt' ? ['receipts', 'receipt_no'] :
    docType === 'payment' ? ['payments', 'payment_no'] : ['invoices', 'invoice_no']
  const { data } = await db.from(table).select(column).eq('id', docId).eq('company_id', companyId).maybeSingle()
  const number = String((data as any)?.[column] || '')
  return number.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
}

export async function createShareLink(
  companyId: string,
  docType: ShareDocType,
  docId: number,
  userId: string
): Promise<{ url: string; expiresAt: string }> {
  const token = newToken()
  const expiresAt = new Date(Date.now() + SHARE_LINK_DAYS * 24 * 60 * 60 * 1000).toISOString()

  const { error } = await db.from('document_share_links').insert({
    company_id: companyId,
    doc_type: docType,
    doc_id: docId,
    token_hash: hashToken(token),
    created_by: userId,
    expires_at: expiresAt,
  })
  if (error) throw new Error(error.message)

  const label = await linkLabel(companyId, docType, docId)
  return { url: `${SHARE_BASE_URL}/${docType.replace('_', '-')}/${label ? label + '.' : ''}${token}`, expiresAt }
}

// Switch off every link already sent for one document. Returns how many were switched off.
export async function revokeShareLinks(
  companyId: string,
  docType: ShareDocType,
  docId: number
): Promise<number> {
  const { data, error } = await db
    .from('document_share_links')
    .update({ revoked_at: new Date().toISOString() })
    .eq('company_id', companyId)
    .eq('doc_type', docType)
    .eq('doc_id', docId)
    .is('revoked_at', null)
    .select('id')
  if (error) throw new Error(error.message)
  return data?.length ?? 0
}
