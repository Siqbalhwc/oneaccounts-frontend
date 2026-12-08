"use client"

import { usePathname } from "next/navigation"
import Link from "next/link"
import { ChevronRight, ChevronLeft } from "lucide-react"
import { useBreadcrumbContext } from "@/contexts/BreadcrumbContext"

// ── Configuration – now exported so the context can reuse them ──
export const BREADCRUMB_CONFIG: Record<string, { label: string; module?: string }> = {
  dashboard:       { label: "Dashboard" },
  invoices:        { label: "Sales Invoices",    module: "Sales" },
  bills:           { label: "Purchase Bills",    module: "Purchases" },
  receipts:        { label: "Receipts",          module: "Sales" },
  payments:        { label: "Payments",          module: "Purchases" },
  accounts:        { label: "Chart of Accounts", module: "Accounting" },
  journal:         { label: "Journal Entries",   module: "Accounting" },
  reports:         { label: "Reports" },
  "trial-balance": { label: "Trial Balance" },
  "profit-loss":   { label: "Profit & Loss" },
  "balance-sheet": { label: "Balance Sheet" },
  "customer-ledger": { label: "Customer Ledger" },
  "vendor-ledger":   { label: "Vendor Ledger" },
  "general-ledger":  { label: "General Ledger" },
  customers:       { label: "Customers" },
  suppliers:       { label: "Suppliers" },
  products:        { label: "Products" },
  payroll:         { label: "Payroll" },
  employees:       { label: "Employees",       module: "Payroll" },
  attendance:      { label: "Attendance",      module: "Payroll" },
  "leave-types":   { label: "Leave Types",     module: "Payroll" },
  "leave-applications": { label: "Leave Applications", module: "Payroll" },
  loans:           { label: "Loans",           module: "Payroll" },
  advances:        { label: "Advances",        module: "Payroll" },
  "salary-components": { label: "Salary Components", module: "Payroll" },
  "salary-structures": { label: "Salary Structures", module: "Payroll" },
  runs:            { label: "Payroll Runs",    module: "Payroll" },
  assets:          { label: "Assets",          module: "Fixed Assets" },
  materials:       { label: "Materials",       module: "Material Management" },
  settings:        { label: "Settings" },
  company:         { label: "Company" },
  users:           { label: "Users" },
  roles:           { label: "Roles" },
  "approval-workflow": { label: "Approval Workflow", module: "Payroll" },
  "sales-orders":  { label: "Sales Orders",  module: "Sales" },
  "sales-returns": { label: "Sales Returns", module: "Sales" },
  create:          { label: "New Return" },
  new:             { label: "New" },
  edit:            { label: "Edit" },
}

export const MODULE_NAMES: Record<string, string> = {
  sales:      "Sales",
  purchases:  "Purchases",
  accounting: "Accounting",
  payroll:    "Payroll",
  "fixed-assets": "Fixed Assets",
  "material-management": "Material Management",
  reports:    "Reports",
  settings:   "Settings",
}

function isNumeric(str: string) { return /^\d+$/.test(str) }

// Numbers and UUIDs in an address are record ids, not page names.
export function isIdLike(str: string) {
  return isNumeric(str) || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str)
}

export default function Breadcrumb() {
  const pathname = usePathname()
  const { items, backHref } = useBreadcrumbContext()

  if (!pathname) return null

  // Hide on dashboard root
  if (items.length === 0 || (items.length === 1 && items[0].label === "Dashboard")) return null

  const prev = (() => {
    for (let i = items.length - 2; i >= 0; i--) {
      if (items[i].href && items[i].href !== "#") return items[i]
    }
    return null
  })()
  const current = items[items.length - 1]

  return (
    <>
      <style>{`
        .oa-bc-m{display:none}
        @media (max-width:768px){
          .oa-bc{margin-top:12px!important;padding-left:14px!important;padding-right:14px!important}
          .oa-bc-d{display:none!important}
          .oa-bc-m{display:flex!important}
        }
      `}</style>
      <nav
        aria-label="Breadcrumb"
        className="oa-bc"
        style={{
          marginTop: 24, marginBottom: 12, overflowX: "auto",
          whiteSpace: "nowrap", scrollbarWidth: "thin", paddingLeft: 24,
        }}
      >
        {/* Phones: Back + page name */}
        <div className="oa-bc-m" style={{ alignItems: "center", gap: 8, fontSize: 13, fontFamily: "'Inter', sans-serif" }}>
          {prev && backHref ? (
            <Link href={backHref} style={{ display: "inline-flex", alignItems: "center", gap: 2, color: "var(--primary)", fontWeight: 600, textDecoration: "none", minHeight: 36 }}>
              <ChevronLeft size={16} /> Back
            </Link>
          ) : null}
          <span style={{ color: "var(--text)", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis" }} aria-current="page">{current.label}</span>
        </div>

        {/* Laptops and tablets: full trail */}
        <ol className="oa-bc-d" style={{
          listStyle: "none", display: "flex", alignItems: "center", gap: 4,
          margin: 0, padding: 0, fontSize: 12, fontFamily: "'Inter', sans-serif",
        }}>
          {items.map((item, idx) => {
            const isLast = idx === items.length - 1
            const clickable = !!item.href && item.href !== "#"
            return (
              <li key={idx} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                {isLast ? (
                  <span style={{ color: "var(--text)", fontWeight: 600 }} aria-current="page">{item.label}</span>
                ) : clickable ? (
                  <Link href={item.href} style={{ color: "var(--text-muted)", textDecoration: "none", fontWeight: 500 }}>{item.label}</Link>
                ) : (
                  <span style={{ color: "var(--text-muted)", fontWeight: 500 }}>{item.label}</span>
                )}
                {!isLast && <ChevronRight size={12} style={{ color: "var(--text-muted)", margin: "0 2px" }} />}
              </li>
            )
          })}
        </ol>
      </nav>
    </>
  )
}

// Folders that only hold other pages and have no page of their own. Opening one shows "404",
// so they appear in the trail as plain text (not a link) and Back skips over them.
const NO_PAGE_PATHS = new Set([
  "/dashboard/banking",
  "/dashboard/companies",
  "/dashboard/inventory",
  "/dashboard/payroll/settings",
])

// Used when there is no trail yet (page opened directly, refresh, bookmark):
// builds the normal parents from the address, e.g. Reports > Customer Ledger.
export function buildFallbackItems(pathname: string) {
  const segments = pathname.split("/").filter(Boolean)
  if (segments.length === 1 && segments[0] === "dashboard") return []

  const items: { label: string; href: string }[] = []
  let accumulatedPath = ""
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]
    accumulatedPath += "/" + seg
    const config = BREADCRUMB_CONFIG[seg]
    if (config?.module) {
      const modLabel = MODULE_NAMES[config.module] || config.module
      if (items.length === 0 || items[items.length - 1].label !== modLabel) {
        items.push({ label: modLabel, href: "#" })
      }
    }
    let label = config ? config.label : isIdLike(seg) ? "Detail" : seg.replace(/-/g, " ").replace(/\b\w/g, c => c.toUpperCase())
    if (items.length > 0 && items[items.length - 1].label === label) continue
    items.push({ label, href: NO_PAGE_PATHS.has(accumulatedPath) ? "#" : accumulatedPath })
  }
  return items
}
