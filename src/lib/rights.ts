// RIGHTS (R1) - the model behind role-based access.
// Four ticks per module: View, Create, Edit, Delete, plus two special rights.
// R1 only LOADS and COMPUTES rights. Nothing in the app is restricted yet:
// RIGHTS_ENFORCED stays false until stage R3 switches it on (per company, by Super Admin).

export const ACTIONS = ['view', 'create', 'edit', 'delete'] as const
export type Action = typeof ACTIONS[number]
export type ModuleRights = Record<Action, boolean>

export interface ModuleDef { name: string; group: string }

// The 20 names already used on the Users page are kept EXACTLY (old saved settings keep working);
// the ones marked NEW cover areas that had no checkbox before.
export const MODULES: ModuleDef[] = [
  { name: 'Dashboard', group: 'General' },
  { name: 'Customers', group: 'Sales' },
  { name: 'Sales Invoices', group: 'Sales' },
  { name: 'Cash Sales', group: 'Sales' },                 // NEW
  { name: 'Receipts', group: 'Sales' },
  { name: 'Sales Returns', group: 'Sales' },              // NEW
  { name: 'Advance Refunds', group: 'Sales' },            // NEW
  { name: 'Suppliers', group: 'Purchases' },
  { name: 'Purchase Orders', group: 'Purchases' },        // NEW
  { name: 'Purchase Bills', group: 'Purchases' },
  { name: 'Payments', group: 'Purchases' },
  { name: 'Purchase Returns', group: 'Purchases' },       // NEW
  { name: 'Bank Accounts', group: 'Banking' },
  { name: 'Bank Transfers', group: 'Banking' },
  { name: 'Products', group: 'Inventory' },
  { name: 'Inventory Adjustments', group: 'Inventory' },
  { name: 'Materials', group: 'Inventory' },              // NEW
  { name: 'Chart of Accounts', group: 'Accounting' },
  { name: 'Journal Entries', group: 'Accounting' },
  { name: 'Fixed Assets', group: 'Accounting' },          // NEW
  { name: 'Investors', group: 'Accounting' },
  { name: 'Invoice Automation', group: 'Accounting' },
  { name: 'Reports', group: 'Reports' },
  { name: 'Budget vs Actuals', group: 'Reports' },
  { name: 'Projects & Budgets', group: 'Projects' },      // NEW
  { name: 'Bookings', group: 'Projects' },                // NEW
  { name: 'Payroll', group: 'Payroll' },                  // NEW
  { name: 'Settings', group: 'Administration' },
  { name: 'Admin Panel', group: 'Administration' },
]
export const MODULE_NAMES = MODULES.map(m => m.name)

// Special rights (single on/off, not four ticks)
export const SPECIAL_APPROVE_PO = 'Can Approve Purchase Orders'   // already exists today
export const SPECIAL_SEE_COSTS = 'See Cost & Profit'               // NEW

export interface RightsSet {
  modules: Record<string, ModuleRights>
  approvePO: boolean
  seeCosts: boolean
}

// Stage switch. R3 will replace this constant with a per-company feature check.
export const RIGHTS_ENFORCED = false

const none = (): ModuleRights => ({ view: false, create: false, edit: false, delete: false })
const full = (): ModuleRights => ({ view: true, create: true, edit: true, delete: true })
const viewOnly = (): ModuleRights => ({ view: true, create: false, edit: false, delete: false })

// Accepts every format ever stored: true/false (old checkbox), or {view,create,edit,delete}.
// Create/Edit/Delete always require View.
export function normalizeModule(v: any): ModuleRights | undefined {
  if (v === true) return full()
  if (v === false) return none()
  if (v && typeof v === 'object') {
    const r = { view: !!v.view, create: !!v.create, edit: !!v.edit, delete: !!v.delete }
    if (!r.view) return none()
    return r
  }
  return undefined   // not mentioned
}

// The three built-in roles reproduce what the app does today.
const VIEWER_MODULES = ['Dashboard', 'Customers', 'Sales Invoices', 'Receipts', 'Suppliers', 'Purchase Bills', 'Payments', 'Reports']

function preset(role: string): RightsSet | null {
  const modules: Record<string, ModuleRights> = {}
  if (role === 'admin') {
    MODULE_NAMES.forEach(n => (modules[n] = full()))
    return { modules, approvePO: true, seeCosts: true }
  }
  if (role === 'accountant') {
    MODULE_NAMES.forEach(n => (modules[n] = n === 'Admin Panel' || n === 'Settings' ? none() : full()))
    return { modules, approvePO: true, seeCosts: true }
  }
  if (role === 'viewer') {
    MODULE_NAMES.forEach(n => (modules[n] = VIEWER_MODULES.includes(n) ? viewOnly() : none()))
    return { modules, approvePO: false, seeCosts: true }
  }
  return null
}

// How the effective rights are decided (same order as the Users page uses today):
//  1. A per-user override, if the user has one. Modules the override does not mention fall back to the role.
//  2. Otherwise the role: built-in (admin / accountant / viewer) or a custom role from company_roles.
//     A custom role that does not mention a module means NO access to it.
export function buildRights(role: string | null, userPerms: any, rolePerms: any): RightsSet {
  const base = role ? preset(role) : null
  const hasOverride = userPerms && typeof userPerms === 'object' && Object.keys(userPerms).length > 0

  // role layer
  let roleSet: RightsSet
  if (base) roleSet = base
  else {
    const modules: Record<string, ModuleRights> = {}
    MODULE_NAMES.forEach(n => {
      modules[n] = normalizeModule(rolePerms && typeof rolePerms === 'object' ? rolePerms[n] : undefined) ?? none()
    })
    const rp = rolePerms && typeof rolePerms === 'object' ? rolePerms : {}
    roleSet = {
      modules,
      approvePO: rp[SPECIAL_APPROVE_PO] === true,
      seeCosts: rp[SPECIAL_SEE_COSTS] === true,
    }
  }
  if (!hasOverride) return roleSet

  // override layer on top of the role
  const modules: Record<string, ModuleRights> = { ...roleSet.modules }
  MODULE_NAMES.forEach(n => {
    const o = normalizeModule(userPerms[n])
    if (o) modules[n] = o
  })
  return {
    modules,
    approvePO: typeof userPerms[SPECIAL_APPROVE_PO] === 'boolean' ? userPerms[SPECIAL_APPROVE_PO] : roleSet.approvePO,
    seeCosts: typeof userPerms[SPECIAL_SEE_COSTS] === 'boolean' ? userPerms[SPECIAL_SEE_COSTS] : roleSet.seeCosts,
  }
}

export function can(rights: RightsSet, module: string, action: Action = 'view'): boolean {
  const m = rights.modules[module]
  if (!m) return false
  if (action === 'view') return m.view
  return m.view && m[action]
}
