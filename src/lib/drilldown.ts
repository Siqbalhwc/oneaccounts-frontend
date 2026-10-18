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
      return `/dashboard/cash-sales/${sourceId}`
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
    default:
      return undefined
  }
}