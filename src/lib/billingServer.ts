// Server only.
import { createClient } from '@supabase/supabase-js'
import { createClient as createServerClient } from '@/lib/supabase/server'

export const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } })

export async function signedInUser() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  return user
}

export async function superAdmin() {
  const user = await signedInUser()
  if (!user) return null
  const { data } = await admin.from('super_admins').select('user_id').eq('user_id', user.id).maybeSingle()
  return data ? user : null
}

/** A fresh one-hour link for a stored receipt (the link saved at upload expires). */
export async function receiptLink(stored: string | null) {
  if (!stored) return null
  const m = stored.match(/\/object\/sign\/receipts\/([^?]+)/)
  const path = m ? decodeURIComponent(m[1]) : stored.startsWith('http') ? null : stored
  if (!path) return stored
  const { data } = await admin.storage.from('receipts').createSignedUrl(path, 3600)
  return data?.signedUrl || stored
}
