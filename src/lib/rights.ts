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
  { name: 'Cash Purchases', group: 'Purchases' },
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
export const BUILTIN_ROLES = ['admin', 'accountant', 'viewer']
export const isBuiltinRole = (r: string | null | undefined) => !!r && BUILTIN_ROLES.includes(r)

// How the effective rights are decided:
//  1. A per-user override, if the user has one. Modules the override does not mention fall back to the role.
//  2. Otherwise the role.
//     - admin: always everything (cannot be customised, so nobody can lock themselves out).
//     - accountant / viewer: the built-in preset, with the company's own customisation (from company_roles) on top.
//     - custom roles: exactly what the company defined; a module not mentioned means NO access.
export function buildRights(role: string | null, userPerms: any, rolePerms: any): RightsSet {
  const base = role ? preset(role) : null
  const hasOverride = userPerms && typeof userPerms === 'object' && Object.keys(userPerms).length > 0
  const rp = rolePerms && typeof rolePerms === 'object' ? rolePerms : {}
  const hasRoleDef = Object.keys(rp).length > 0

  let roleSet: RightsSet
  if (base) {
    const modules: Record<string, ModuleRights> = { ...base.modules }
    let approvePO = base.approvePO
    let seeCosts = base.seeCosts
    if (role !== 'admin' && hasRoleDef) {          // customised accountant / viewer
      MODULE_NAMES.forEach(n => {
        const o = normalizeModule(rp[n])
        if (o) modules[n] = o
      })
      if (typeof rp[SPECIAL_APPROVE_PO] === 'boolean') approvePO = rp[SPECIAL_APPROVE_PO]
      if (typeof rp[SPECIAL_SEE_COSTS] === 'boolean') seeCosts = rp[SPECIAL_SEE_COSTS]
    }
    roleSet = { modules, approvePO, seeCosts }
  } else {
    const modules: Record<string, ModuleRights> = {}
    MODULE_NAMES.forEach(n => {
      modules[n] = normalizeModule(rp[n]) ?? none()
    })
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

// What the built-in role looks like before any customisation (used by "Reset to default" and "Start from").
export function defaultRightsFor(role: string): RightsSet {
  return preset(role) ?? { modules: Object.fromEntries(MODULE_NAMES.map(n => [n, none()])), approvePO: false, seeCosts: false }
}
export function blankRights(): RightsSet {
  return { modules: Object.fromEntries(MODULE_NAMES.map(n => [n, none()])), approvePO: false, seeCosts: false }
}
export function cloneRights(r: RightsSet): RightsSet {
  return { modules: Object.fromEntries(Object.entries(r.modules).map(([k, v]) => [k, { ...v }])), approvePO: r.approvePO, seeCosts: r.seeCosts }
}

// The format saved in company_roles.permissions: every module as {view,create,edit,delete} + the two special rights.
export function rightsToStored(r: RightsSet): Record<string, any> {
  const out: Record<string, any> = {}
  MODULE_NAMES.forEach(n => {
    const m = r.modules[n] ?? none()
    out[n] = m.view ? { view: true, create: !!m.create, edit: !!m.edit, delete: !!m.delete } : { view: false, create: false, edit: false, delete: false }
  })
  out[SPECIAL_APPROVE_PO] = !!r.approvePO
  out[SPECIAL_SEE_COSTS] = !!r.seeCosts
  return out
}

// Server side: turn whatever the browser sent into a clean stored object. Unknown keys are dropped.
export function sanitizeStored(input: any): Record<string, any> {
  const src = input && typeof input === 'object' ? input : {}
  const out: Record<string, any> = {}
  MODULE_NAMES.forEach(n => {
    const m = normalizeModule(src[n]) ?? none()
    out[n] = { view: m.view, create: m.create, edit: m.edit, delete: m.delete }
  })
  out[SPECIAL_APPROVE_PO] = src[SPECIAL_APPROVE_PO] === true
  out[SPECIAL_SEE_COSTS] = src[SPECIAL_SEE_COSTS] === true
  return out
}

export function can(rights: RightsSet, module: string, action: Action = 'view'): boolean {
  const m = rights.modules[module]
  if (!m) return false
  if (action === 'view') return m.view
  return m.view && m[action]
}
