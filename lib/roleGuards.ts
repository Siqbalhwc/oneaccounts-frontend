// R2 SAFEGUARDS for changing or removing a user's role. Pure rules (no database) so they can be tested.
// The Users API gathers the facts, this function decides.
import { BUILTIN_ROLES } from '@/lib/rights'

export interface RoleChangeFacts {
  callerId: string
  targetId: string
  targetCurrentRole: string | null    // role the target has now (null = no row yet)
  newRole: string | null              // null means the user is being REMOVED from the company
  otherActiveAdmins: number           // active admins of the company, not counting the target
  customRoleNames: string[]           // custom roles defined by this company
}

export function checkRoleChange(f: RoleChangeFacts): string | null {
  const leavingAdmin = f.newRole === null || f.newRole !== 'admin'

  // 1. only real roles
  if (f.newRole !== null) {
    const known = BUILTIN_ROLES.includes(f.newRole) || f.customRoleNames.includes(f.newRole)
    if (!known) return `Unknown role "${f.newRole}". Choose admin, accountant, viewer or one of your custom roles.`
  }
  // 2. nobody changes or removes their own role
  if (f.callerId === f.targetId && leavingAdmin) {
    return f.newRole === null
      ? 'You cannot remove yourself from the company. Ask another admin to do it.'
      : 'You cannot change your own role. Ask another admin to do it.'
  }
  // 3. a company always keeps at least one admin
  if (f.targetCurrentRole === 'admin' && leavingAdmin && f.otherActiveAdmins === 0) {
    return 'A company must keep at least one admin. Make another user an admin first.'
  }
  return null
}
