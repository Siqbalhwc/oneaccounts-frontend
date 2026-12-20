// Builds the link a report figure opens: the General Ledger for one account,
// already filtered the same way the figure was calculated.
//   locationId / activityId / projectId: a numeric id, or "none" = lines that carry no tag.
//   periodOnly: show only the activity inside the dates (no opening balance), so the
//               ledger total equals the Profit & Loss figure.

export interface LedgerLinkOptions {
  accountId?: number | string
  // Several accounts at once (a section total). Always shows the period activity only. title = heading shown on the ledger.
  accountIds?: (number | string)[]
  title?: string
  startDate?: string
  endDate?: string
  projectId?: string
  locationId?: string
  activityId?: string
  periodOnly?: boolean
}

export function ledgerHref(o: LedgerLinkOptions): string {
  const p = new URLSearchParams()
  if (o.accountIds && o.accountIds.length > 0) {
    p.set("accountIds", o.accountIds.join(","))
    if (o.title) p.set("title", o.title)
  } else {
    p.set("accountId", String(o.accountId ?? ""))
  }
  if (o.startDate) p.set("startDate", o.startDate)
  if (o.endDate) p.set("endDate", o.endDate)
  if (o.projectId) p.set("projectId", o.projectId)
  if (o.locationId) p.set("locationId", o.locationId)
  if (o.activityId) p.set("activityId", o.activityId)
  if (o.periodOnly) p.set("periodOnly", "1")
  return `/dashboard/reports/ledger?${p.toString()}`
}

const SOURCE_LABELS: Record<string, string> = {
  sale_invoice: "Invoice", invoice: "Invoice", purchase_bill: "Bill", bill: "Bill",
  sale_return: "Sales return", purchase_return: "Purchase return",
  cash_sale: "Cash sale", cash_sale_reversal: "Cash sale", cash_sale_return: "Cash sale return", cash_sale_item_return: "Cash sale return",
  cash_purchase: "Cash purchase", cash_purchase_reversal: "Cash purchase", cash_purchase_item_return: "Cash purchase return",
  receipt: "Receipt", receipt_reversal: "Receipt", payment: "Payment", payment_reversal: "Payment",
  bank_transfer: "Bank transfer", inventory_adjustment: "Stock adjustment",
  customer_refund: "Refund", supplier_refund: "Refund",
  customer_opening: "Opening balance", supplier_opening: "Opening balance",
  employee_loan: "Employee loan", salary_advance: "Salary advance", payroll: "Payroll",
  investor_contribution: "Investor capital", investor_contribution_reversal: "Investor capital",
  manual_journal: "Journal",
}

export function sourceLabel(type?: string | null): string {
  if (!type) return ""
  return SOURCE_LABELS[type] || type.replace(/_/g, " ").replace(/^./, c => c.toUpperCase())
}
