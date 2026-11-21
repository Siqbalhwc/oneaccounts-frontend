// GROUP PORTAL - the ONE place that decides which companies a request may read.
// The list always comes from portal_allowed_companies(owner). A company id sent by the browser
// is only ever used to pick ONE entry out of that list - never trusted by itself.
import { portalAdmin } from '@/lib/portalServer'

export interface Target { company_id: string; company_name: string }

export async function resolveTargets(
  ownerId: string,
  company: string
): Promise<{ error: string | null; status: number; available: Target[]; targets: Target[] }> {
  const { data, error } = await portalAdmin.rpc('portal_allowed_companies', { p_owner_user_id: ownerId })
  if (error) return { error: 'Could not load companies', status: 500, available: [], targets: [] }
  const available = ((data || []) as Target[]).map(c => ({ company_id: c.company_id, company_name: c.company_name }))
  if (company === 'all') return { error: null, status: 200, available, targets: available }
  const wanted = new Set(company.split(',').map(s => s.trim()).filter(Boolean))
  const targets = available.filter(c => wanted.has(c.company_id))
  if (targets.length === 0) return { error: 'Not allowed', status: 403, available, targets: [] }
  return { error: null, status: 200, available, targets }
}

// Write one access-log line per company (de-duplicated per action for 10 minutes). Never breaks the report.
export async function logView(ownerId: string, companyIds: string[], action: string, detail: string) {
  try {
    const since = new Date(Date.now() - 10 * 60 * 1000).toISOString()
    for (const id of companyIds) {
      const { data: recent } = await portalAdmin
        .from('portal_access_log').select('id')
        .eq('company_id', id).eq('action', action).gte('created_at', since).limit(1)
      if (!recent || recent.length === 0) {
        await portalAdmin.rpc('portal_log_access', {
          p_owner_user_id: ownerId, p_company_id: id, p_action: action, p_detail: detail,
        })
      }
    }
  } catch { /* logging must never break a report */ }
}
