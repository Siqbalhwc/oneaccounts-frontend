import { NextRequest, NextResponse } from 'next/server'
import { requireCompanyUser } from '@/lib/apiAuth'
import { logDataChange } from '@/lib/audit'
import {
  SHARE_BASE_URL,
  SHARE_DOC_TYPES,
  ShareDocType,
  createShareLink,
  documentBelongsToCompany,
  revokeShareLinks,
  shareFeatureState,
} from '@/lib/shareLinks'

// Staff side of secure share links (see lib/shareLinks.ts).
//   POST   { docType, docId }  -> the link to put in the WhatsApp message
//   DELETE { docType, docId }  -> switch off every link already sent for that document
// The company ALWAYS comes from the logged-in user, never from the browser.

function readInput(raw: any): { docType: ShareDocType; docId: number } | null {
  const docType = raw?.docType as ShareDocType
  const docId = Number(raw?.docId)
  if (!SHARE_DOC_TYPES.includes(docType)) return null
  if (!Number.isInteger(docId) || docId <= 0) return null
  return { docType, docId }
}

export async function POST(request: NextRequest) {
  const { user, response } = await requireCompanyUser()
  if (response || !user) {
    return response ?? NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const input = readInput(await request.json().catch(() => null))
  if (!input) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })

  if (!(await documentBelongsToCompany(user.companyId, input.docType, input.docId))) {
    return NextResponse.json({ error: 'Document not found' }, { status: 404 })
  }

  // Cash sales have no numbered page, so they always get a secret link
  const state = input.docType === 'cash_sale' ? 'on' : await shareFeatureState(user.companyId)
  if (state === 'error') {
    return NextResponse.json({ error: 'Could not check your plan. Please try again.' }, { status: 500 })
  }

  // Feature off for this company: hand back the normal link, exactly as before.
  if (state === 'off') {
    return NextResponse.json({
      secure: false,
      url: `${SHARE_BASE_URL}/${input.docType}/${input.docId}`,
    })
  }

  try {
    const link = await createShareLink(user.companyId, input.docType, input.docId, user.userId)
    await logDataChange('document_share_links', String(input.docId), 'INSERT', null, {
      doc_type: input.docType,
      expires_at: link.expiresAt,
    })
    return NextResponse.json({ secure: true, url: link.url, expires_at: link.expiresAt })
  } catch (err: any) {
    console.error('share link create failed:', err?.message)
    return NextResponse.json({ error: 'Could not create the link. Please try again.' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  const { user, response } = await requireCompanyUser(['admin', 'accountant'])
  if (response || !user) {
    return response ?? NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const input = readInput(await request.json().catch(() => null))
  if (!input) return NextResponse.json({ error: 'Invalid request' }, { status: 400 })

  if (!(await documentBelongsToCompany(user.companyId, input.docType, input.docId))) {
    return NextResponse.json({ error: 'Document not found' }, { status: 404 })
  }

  try {
    const revoked = await revokeShareLinks(user.companyId, input.docType, input.docId)
    await logDataChange('document_share_links', String(input.docId), 'DELETE', {
      doc_type: input.docType,
      revoked,
    }, null)
    return NextResponse.json({ revoked })
  } catch (err: any) {
    console.error('share link revoke failed:', err?.message)
    return NextResponse.json({ error: 'Could not switch off the links. Please try again.' }, { status: 500 })
  }
}
