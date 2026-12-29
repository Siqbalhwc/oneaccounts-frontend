// One list of paid packs, used by the Upgrade page, Payment page and Super Admin.
// Add a pack here once and it appears everywhere.

export type BillingPeriod = 'monthly' | 'half_yearly' | 'yearly'
export const PERIODS: BillingPeriod[] = ['monthly', 'half_yearly', 'yearly']

export const PERIOD_META: Record<BillingPeriod, { label: string; unit: string; months: number }> = {
  monthly:     { label: 'Monthly',   unit: 'month',    months: 1 },
  half_yearly: { label: '6 months',  unit: '6 months', months: 6 },
  yearly:      { label: '12 months', unit: 'year',     months: 12 },
}

// Fallback base prices (used when the plan row has no price)
export const PLAN_PRICING: Record<string, Record<BillingPeriod, number>> = {
  service: { monthly: 3000, half_yearly: 16000, yearly: 30000 },
  trading: { monthly: 3000, half_yearly: 16000, yearly: 30000 },
  ngo:     { monthly: 5000, half_yearly: 28000, yearly: 50000 },
}

// Each pack costs Rs 500 per user per month (list price). Longer periods get the same discount as the plan.
// An extra user costs the same as the plan's price per user for the chosen period.
export const ADDON_PRICE_MONTHLY = 500

/** Add-on price per user for the chosen period (same discount as the base plan) */
export function addonPrice(period: BillingPeriod): number {
  if (period === 'monthly') return ADDON_PRICE_MONTHLY
  if (period === 'half_yearly') return Math.round(ADDON_PRICE_MONTHLY * 6 * (16000 / 18000))
  return Math.round(ADDON_PRICE_MONTHLY * 12 * (30000 / 36000))
}

// One pack = one price. `code` is the main feature: it is what gets charged and recorded.
// `features` are all the switches that belong to the pack (Super Admin turns them on together).
export interface PackItem { text: string; only?: string[] }   // only = business types that see this line
export interface Pack {
  code: string
  name: string
  short: string
  color: string
  main: boolean               // true = shown first, false = shown under "More tools"
  features: string[]
  items: PackItem[]
  freeFor?: string[]          // business types that get it at no charge
  pkrBooksOnly?: boolean      // only for companies whose books are in PKR
}

export const PACKS: Pack[] = [
  { code: 'payroll', name: 'Payroll', short: 'From attendance to payslip', color: '#7C3AED', main: true,
    features: ['payroll'],
    items: [{ text: 'Employees and salary structures' }, { text: 'Attendance and leave' }, { text: 'Loans and salary advances' },
      { text: 'Salary runs with approval' }, { text: 'Payslips and payroll reports' }] },
  { code: 'whatsapp_invoice', name: 'WhatsApp', short: 'Send documents and reminders', color: '#16A34A', main: true,
    features: ['whatsapp_invoice', 'payment_reminders'],
    items: [{ text: 'Invoices, bills and cash sales' }, { text: 'Receipts and payments' }, { text: 'Message a customer from the list' },
      { text: 'Reminder button on overdue invoices' }, { text: 'Opens WhatsApp ready; you press Send' }] },
  { code: 'asset_management', name: 'Fixed Assets', short: 'Track what you own', color: '#D97706', main: true,
    features: ['asset_management'],
    items: [{ text: 'Asset register' }, { text: 'Depreciation' }, { text: 'Transfers and asset sale' }] },
  { code: 'purchase_orders', name: 'Purchase Orders', short: 'Order first, then bill', color: '#0891B2', main: true,
    features: ['purchase_orders'],
    items: [{ text: 'Create purchase orders' }, { text: 'Order approval' }, { text: 'Make the bill from the order' }] },
  { code: 'tax_management', name: 'Tax Management', short: 'Tax set up once, used everywhere', color: '#DC2626', main: true,
    features: ['tax_management', 'show_ntn_strn'], freeFor: ['construction'],
    items: [{ text: 'Tax codes and tax setup' }, { text: 'Tax on invoices and bills' }, { text: 'Withholding tax' },
      { text: 'Tax registration numbers (such as NTN / STRN) on invoice PDF' }] },
  { code: 'sales_officers', name: 'Sales Team and Locations', short: 'Who sold what, and where', color: '#DB2777', main: true,
    features: ['sales_officers', 'sales_orders', 'analytic_tags'],
    items: [{ text: 'Sales persons and officer-wise reports' }, { text: 'Sales order, invoice and return', only: ['trading'] },
      { text: 'Location and activity setup', only: ['trading', 'service'] }, { text: 'Profit and Loss by location and activity', only: ['trading', 'service'] }] },
  { code: 'inventory', name: 'Inventory', short: 'Know what is in stock', color: '#2563EB', main: true,
    features: ['inventory'], freeFor: ['trading', 'construction'],
    items: [{ text: 'Products and stock register' }, { text: 'Stock adjustments' }, { text: 'Product ledger' }] },

  { code: 'material_management', name: 'Material Management', short: 'Store and production', color: '#92400E', main: false,
    features: ['material_management'],
    items: [{ text: 'Gate passes' }, { text: 'Material store' }, { text: 'Work in progress' }] },
  { code: 'recurring_billing', name: 'Recurring Billing and Portal', short: 'Bill on time, let customers check', color: '#4F46E5', main: false,
    features: ['recurring_billing', 'portal'],
    items: [{ text: 'Invoices prepared on a schedule' }, { text: 'Customers sign in to see statements' }] },
  { code: 'multi_currency', name: 'Multi-Currency', short: 'Deal in foreign currency', color: '#0D9488', main: false,
    features: ['multi_currency'], pkrBooksOnly: true,
    items: [{ text: 'Foreign currency customers and suppliers' }, { text: 'Foreign currency invoices and bank accounts' }] },
  { code: 'role_access', name: 'Roles and Group Reports', short: 'Control access, combine companies', color: '#475569', main: false,
    features: ['role_access', 'group_portal'],
    items: [{ text: 'Your own roles: view, create, edit, delete' }, { text: 'Combined reports for your companies' }] },
]

export const FEATURE_CODES = PACKS.map(p => p.code)

/** The switches of a pack that apply to this kind of business */
export function packSwitches(p: Pack, businessType: string): string[] {
  return p.features.filter(c => {
    if (c === 'sales_orders') return businessType === 'trading'
    if (c === 'analytic_tags') return businessType === 'trading' || businessType === 'service'
    return true
  })
}

export function featureName(code: string): string {
  const f = PACKS.find(x => x.code === code)
  if (f) return f.name
  const s = code.replace(/_/g, ' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

// ---- Currency. Prices are kept in PKR. Companies outside Pakistan see USD = PKR / USD_RATE. ----
export type Currency = 'PKR' | 'USD'
export const USD_RATE = 277
export function currencyFor(countryCode?: string | null): Currency {
  return !countryCode || countryCode.toUpperCase() === 'PK' ? 'PKR' : 'USD'
}
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
export function toCurrency(pkr: number, cur: Currency): number {
  return cur === 'USD' ? round2(pkr / USD_RATE) : pkr
}
export function fmtMoney(n: number, cur: Currency): string {
  return cur === 'USD'
    ? '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : 'Rs ' + fmtNum(n)
}

export const SUPPORT = {
  whatsappNumber: '923716853677',
  whatsappDisplay: '+92 371 6853677',
  email: 'shahid@oneaccountsbysiqbal.com',
}

export function fmtNum(n: number): string {
  return Math.round(n).toLocaleString('en-US')
}

export interface Competitor { name: string; usd: number; note: string; plusTax?: boolean }

// Competitor prices, billed yearly, USD per month. Checked October 2026. Refresh from time to time.
// Odoo is the price Shahid actually pays per user (about 20 USD, plus tax). Zoho Books is the US list price (per organisation).
export const COMPETITORS = {
  asOf: 'Oct 2026',
  usdToPkr: 277,
  items: [
    { name: 'Zoho Books',  usd: 15,    note: 'Standard plan, 3 users included' },
    { name: 'Odoo',        usd: 20,    note: 'Price actually paid per user per month, plus tax', plusTax: true },
    { name: 'QuickBooks',  usd: 38,    note: 'Simple Start, 1 user' },
  ] as Competitor[],
}

// NGO companies need budgets and projects, which the entry plans above do not include.
// So for NGO the comparison uses the plans that do have them.
export const COMPETITORS_NGO = {
  asOf: 'Oct 2026',
  usdToPkr: 277,
  items: [
    { name: 'Zoho Books',         usd: 60,    note: 'Premium plan is the first with budgeting (projects start at Professional). Per organisation, up to 10 users.' },
    { name: 'Odoo',               usd: 20,    note: 'Price actually paid per user per month, plus tax. Setup for donors and budget control is extra.', plusTax: true },
    { name: 'QuickBooks',         usd: 38,    note: 'Simple Start, 1 user' },
  ] as Competitor[],
}

export function competitorPkr(usd: number): number {
  return Math.round((usd * COMPETITORS.usdToPkr) / 50) * 50
}