// Shared helpers for report drill-down (ledger -> journal entry / source document).

export function journalHref(entryId?: number | string | null): string | undefined {
  if (entryId === null || entryId === undefined || entryId === "") return undefined
  return `/dashboard/journal/${entryId}`
}

// Source document page for a journal line's source_type / source_id.
// Returns undefined when there is no single document page to open
// (the user can still open the journal entry).
export function sourceHref(sourceType?: string | null, sourceId?: number | string | null): string | undefined {
  if (!sourceType || sourceId === null || sourceId === undefined || sourceId === "") return undefined
  switch (sourceType) {
    case "sale_invoice":
    case "invoice":
      return `/dashboard/invoices/${sourceId}`
    case "purchase_bill":
    case "bill":
      return `/dashboard/bills/${sourceId}`
    case "purchase_return":
      return `/dashboard/purchase-returns/${sourceId}`
    case "sale_return":
      return `/dashboard/sales-returns/${sourceId}`
    case "cash_sale":
    case "cash_sale_reversal":
    case "cash_sale_return":
    case "cash_sale_item_return":
      return `/dashboard/cash-sales/${sourceId}`
    case "cash_purchase":
    case "cash_purchase_reversal":
    case "cash_purchase_item_return":
      return `/dashboard/cash-purchases/${sourceId}`
    case "receipt":
    case "receipt_reversal":
      return `/dashboard/receipts/${sourceId}`
    case "payment":
    case "payment_reversal":
      return `/dashboard/payments/${sourceId}`
    case "bank_transfer":
      return `/dashboard/banking/bank-transfers`
    case "inventory_adjustment":
      return `/dashboard/inventory/adjustments`
    case "customer_refund":
    case "supplier_refund":
      return `/dashboard/advance-refunds`
    case "customer_opening":
      return `/dashboard/reports/customer-ledger?customerId=${sourceId}`
    case "supplier_opening":
      return `/dashboard/reports/vendor-ledger?supplierId=${sourceId}`
    case "employee_loan":
      return `/dashboard/payroll/loans`
    case "salary_advance":
      return `/dashboard/payroll/advances`
    case "payroll":
      return `/dashboard/payroll/runs`
    case "investor_contribution":
    case "investor_contribution_reversal":
      return `/dashboard/settings/investor-capital`
    default:
      return undefined
  }
}
// Aging reports: the database function returns real documents with a positive id.
// Opening balances / advances use negative ids (no document to open).
// AR cash-sale dues use ids at or below -5,000,001 (cash sale id = -id - 5,000,000).
export function agingDocHref(kind: "ar" | "ap", id?: number | null): string | undefined {
  if (id === null || id === undefined) return undefined
  const n = Number(id)
  if (!Number.isFinite(n)) return undefined
  if (n > 0) return kind === "ar" ? `/dashboard/invoices/${n}` : `/dashboard/bills/${n}`
  if (kind === "ar" && n <= -5000001) return `/dashboard/cash-sales/${-n - 5000000}`
  // AP cash-purchase dues use ids at or below -6,000,001 (cash purchase id = -id - 6,000,000)
  if (kind === "ap" && n <= -6000001) return `/dashboard/cash-purchases/${-n - 6000000}`
  return undefined
}
// Product ledger: every stock movement stores source_type + source_id.
export function stockMoveHref(
  moveType?: string | null,
  sourceType?: string | null,
  sourceId?: number | string | null,
): string | undefined {
  if (sourceType === "adjustment" || moveType === "adjustment") return `/dashboard/inventory/adjustments`
  if (sourceId === null || sourceId === undefined || sourceId === "") return undefined
  switch (sourceType) {
    case "invoice":
      return moveType === "purchase" ? `/dashboard/bills/${sourceId}` : `/dashboard/invoices/${sourceId}`
    case "purchase_return":
      return `/dashboard/purchase-returns/${sourceId}`
    case "return":
    case "sale_return":
      return `/dashboard/sales-returns/${sourceId}`
    case "cash_sale":
    case "cash_sale_return":
    case "cash_sale_item_return":
    case "cash_sale_reversal":
      return `/dashboard/cash-sales/${sourceId}`
    case "cash_purchase":
    case "cash_purchase_reversal":
    case "cash_purchase_item_return":
      return `/dashboard/cash-purchases/${sourceId}`
    default:
      return undefined
  }
}