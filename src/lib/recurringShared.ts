// Recurring billing - pieces shared by the screens (browser) and the server routes.
// No secrets and no database access in this file.

import { round2 } from '@/lib/money'

// Feature code (Super Admin switch). Off = nothing about recurring billing is visible or active.
export const RECURRING_FEATURE = 'recurring_billing'

export const FREQUENCIES = [
  'daily',
  'weekly',
  'fortnightly',
  'monthly',
  'bimonthly',
  'quarterly',
  'fourmonthly',
  'half_yearly',
  'yearly',
] as const
export type Frequency = (typeof FREQUENCIES)[number]

export const FREQUENCY_LABELS: Record<Frequency, string> = {
  daily: 'Every day',
  weekly: 'Every week',
  fortnightly: 'Every 2 weeks',
  monthly: 'Every month',
  bimonthly: 'Every 2 months',
  quarterly: 'Every 3 months (quarterly)',
  fourmonthly: 'Every 4 months',
  half_yearly: 'Every 6 months (half-yearly)',
  yearly: 'Every year',
}

// These frequencies run on a day of the month (day 1 = the 1st, 0 = last day).
export const MONTH_BASED: Frequency[] = ['monthly', 'bimonthly', 'quarterly', 'fourmonthly', 'half_yearly', 'yearly']

export function isMonthBased(f: string): boolean {
  return (MONTH_BASED as string[]).includes(f)
}

// One line of a plan. Same fields the normal invoice screen sends, nothing more.
export type PlanLine = {
  description: string
  qty: number
  unit_price: number
  project_id: number | null
  donor_id: number | null
  tax_code_id: string | null
  tax_rate: number
}

// Same maths as the invoice screen and the database: every line is rounded to 2 decimals,
// tax is worked out per line from the rounded line amount.
export function lineNet(l: Pick<PlanLine, 'qty' | 'unit_price'>): number {
  return round2(Number(l.qty || 0) * Number(l.unit_price || 0))
}

export function lineTax(l: PlanLine, taxOn: boolean): number {
  if (!taxOn || !l.tax_code_id) return 0
  return round2((lineNet(l) * Number(l.tax_rate || 0)) / 100)
}

export function planTotals(lines: PlanLine[], taxOn: boolean): { net: number; tax: number; gross: number } {
  let net = 0
  let tax = 0
  for (const l of lines) {
    net += lineNet(l)
    tax += lineTax(l, taxOn)
  }
  net = round2(net)
  tax = round2(tax)
  return { net, tax, gross: round2(net + tax) }
}

export function isIsoDate(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(s + 'T00:00:00Z')
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

// Today in Pakistan (UTC+5, no daylight saving) as YYYY-MM-DD. Same day the database job uses.
export function pktToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 5 * 3600 * 1000).toISOString().slice(0, 10)
}

export function addDays(iso: string, days: number): string {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

// Days between two ISO dates (b - a).
export function daysBetween(a: string, b: string): number {
  return Math.round((new Date(b + 'T00:00:00Z').getTime() - new Date(a + 'T00:00:00Z').getTime()) / 86400000)
}

// Credit days from a customer's payment terms (same rule as the invoice screen).
export function creditDaysFromTerms(term?: string | null): number {
  if (!term) return 30
  const s = term.toLowerCase()
  if (s.includes('receipt')) return 0
  if (s.includes('net 7')) return 7
  if (s.includes('net 15')) return 15
  if (s.includes('net 30')) return 30
  if (s.includes('net 60')) return 60
  return 30
}
