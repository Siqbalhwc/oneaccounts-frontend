# apply_party_ledger.ps1 - Show customer / vendor on General Ledger + Product Ledger lines (and PDFs); fix ledger layout on mobile
# All-or-nothing: every edit is checked in memory first (each expected text must be found exactly once).
# Only if ALL checks pass are the files backed up (*.bak_party_ledger) and written. Otherwise nothing is changed.
$ErrorActionPreference = "Stop"
$root = "C:\Users\Shahid Iqbal\Desktop\OneAccounts\frontend"
Set-Location $root
$utf8 = New-Object System.Text.UTF8Encoding($false)

$script:texts = @{}      # relative path -> file text being edited (in memory)
$script:newFiles = @{}   # relative path -> content of a brand new file

function Add-NewFile($rel, $content) {
  $script:newFiles[$rel] = ($content -replace "`r`n", "`n")
}

function Edit-File($rel, $old, $new) {
  if (-not $script:texts.ContainsKey($rel)) {
    $p = Join-Path $root $rel
    if (-not (Test-Path -LiteralPath $p)) { throw "STOP: file not found: $rel" }
    $script:texts[$rel] = [IO.File]::ReadAllText($p, $utf8)
  }
  $text = $script:texts[$rel]
  $nl = "`n"
  if ($text.Contains("`r`n")) { $nl = "`r`n" }
  $oldN = ($old -replace "`r`n", "`n") -replace "`n", $nl
  $newN = ($new -replace "`r`n", "`n") -replace "`n", $nl
  $count = ([regex]::Matches($text, [regex]::Escape($oldN))).Count
  if ($count -ne 1) { throw "STOP: expected exactly 1 match but found $count in $rel for: $old" }
  $script:texts[$rel] = $text.Replace($oldN, $newN)
}

if (Test-Path -LiteralPath (Join-Path $root "src\lib\partyLookup.ts")) { throw "STOP: src\lib\partyLookup.ts already exists - was this script already run?" }

# ---- 1. New helper file (held in memory) ----
Add-NewFile "src\lib\partyLookup.ts" @'
// Finds the customer / vendor behind a ledger line.
//
// A ledger line (journal line or stock move) stores only a source document
// type and id. The party is looked up from that document:
//   - sale / purchase invoices and returns -> invoices.party_id
//   - receipts                              -> receipts.party_id (customer)
//   - payments                              -> payments.party_id (+ party_type)
//   - cash sales and their returns          -> cash_sales.party_id (customer, may be empty = walk-in)
//   - cash sale balance payments            -> cash_sale_payments -> cash_sales.party_id
//   - advance refunds                       -> advance_refunds.party_id (+ party_type)
//   - customer / supplier opening balances  -> the source id IS the customer / supplier id
// Anything else (manual journal, bank transfer, payroll ...) has no party.
//
// This is read-only and never throws: if a lookup fails the line simply
// shows no party, the ledger itself is not affected.

export interface PartyInfo {
  name: string
  kind: "customer" | "supplier"
}

export interface PartySource {
  source_type?: string | null
  source_id?: number | string | null
}

type PartyRef = { kind: "customer" | "supplier"; id: number }

const INVOICE_DOCS = ["sale_invoice", "purchase_bill", "sale_return", "purchase_return", "invoice", "return"]
const RECEIPT_DOCS = ["receipt", "receipt_reversal"]
const PAYMENT_DOCS = ["payment", "payment_reversal"]
const CASH_SALE_DOCS = ["cash_sale", "cash_sale_reversal", "cash_sale_return", "cash_sale_item_return"]
const CASH_BALANCE_DOCS = ["cash_sale_balance", "cash_sale_balance_reversal"]
const REFUND_DOCS = ["customer_refund", "customer_refund_reversal", "supplier_refund", "supplier_refund_reversal"]

export function partyKey(sourceType?: string | null, sourceId?: number | string | null): string {
  return `${sourceType ?? ""}:${sourceId ?? ""}`
}

// Reads rows by id in small batches so the request address never gets too long.
async function fetchByIds(supabase: any, table: string, select: string, ids: number[]): Promise<any[]> {
  const unique = Array.from(new Set(ids.filter(n => Number.isFinite(n))))
  const out: any[] = []
  for (let i = 0; i < unique.length; i += 150) {
    try {
      const { data } = await supabase.from(table).select(select).in("id", unique.slice(i, i + 150))
      if (data) out.push(...data)
    } catch {
      /* party is optional - ignore */
    }
  }
  return out
}

export async function resolveParties(supabase: any, items: PartySource[]): Promise<Map<string, PartyInfo>> {
  const result = new Map<string, PartyInfo>()
  const refByKey = new Map<string, PartyRef>()

  const idsFor = (types: string[]): number[] =>
    items
      .filter(i => i.source_type && types.includes(i.source_type) && i.source_id !== null && i.source_id !== undefined && i.source_id !== "")
      .map(i => Number(i.source_id))
      .filter(n => Number.isFinite(n))

  const keysFor = (types: string[]) =>
    items.filter(i => i.source_type && types.includes(i.source_type) && i.source_id !== null && i.source_id !== undefined && i.source_id !== "")

  try {
    // Invoices, bills and their returns
    const invoiceItems = keysFor(INVOICE_DOCS)
    if (invoiceItems.length) {
      const rows = await fetchByIds(supabase, "invoices", "id, party_id, type", idsFor(INVOICE_DOCS))
      const byId = new Map(rows.map(r => [Number(r.id), r]))
      for (const it of invoiceItems) {
        const r = byId.get(Number(it.source_id))
        if (r && r.party_id != null) {
          const kind = String(r.type || "").startsWith("purchase") ? "supplier" : "customer"
          refByKey.set(partyKey(it.source_type, it.source_id), { kind, id: Number(r.party_id) })
        }
      }
    }

    // Receipts (always a customer)
    const receiptItems = keysFor(RECEIPT_DOCS)
    if (receiptItems.length) {
      const rows = await fetchByIds(supabase, "receipts", "id, party_id", idsFor(RECEIPT_DOCS))
      const byId = new Map(rows.map(r => [Number(r.id), r]))
      for (const it of receiptItems) {
        const r = byId.get(Number(it.source_id))
        if (r && r.party_id != null) refByKey.set(partyKey(it.source_type, it.source_id), { kind: "customer", id: Number(r.party_id) })
      }
    }

    // Payments (normally a supplier; party_type says if not)
    const paymentItems = keysFor(PAYMENT_DOCS)
    if (paymentItems.length) {
      const rows = await fetchByIds(supabase, "payments", "id, party_id, party_type", idsFor(PAYMENT_DOCS))
      const byId = new Map(rows.map(r => [Number(r.id), r]))
      for (const it of paymentItems) {
        const r = byId.get(Number(it.source_id))
        if (r && r.party_id != null) {
          const kind = String(r.party_type || "").toLowerCase() === "customer" ? "customer" : "supplier"
          refByKey.set(partyKey(it.source_type, it.source_id), { kind, id: Number(r.party_id) })
        }
      }
    }

    // Cash sales and cash sale balance payments
    const cashItems = keysFor(CASH_SALE_DOCS)
    const cashBalanceItems = keysFor(CASH_BALANCE_DOCS)
    let balanceRows: any[] = []
    if (cashBalanceItems.length) {
      balanceRows = await fetchByIds(supabase, "cash_sale_payments", "id, cash_sale_id", idsFor(CASH_BALANCE_DOCS))
    }
    if (cashItems.length || balanceRows.length) {
      const cashIds = [...idsFor(CASH_SALE_DOCS), ...balanceRows.map(r => Number(r.cash_sale_id))]
      const rows = await fetchByIds(supabase, "cash_sales", "id, party_id", cashIds)
      const byId = new Map(rows.map(r => [Number(r.id), r]))
      for (const it of cashItems) {
        const r = byId.get(Number(it.source_id))
        if (r && r.party_id != null) refByKey.set(partyKey(it.source_type, it.source_id), { kind: "customer", id: Number(r.party_id) })
      }
      const balById = new Map(balanceRows.map(r => [Number(r.id), r]))
      for (const it of cashBalanceItems) {
        const bal = balById.get(Number(it.source_id))
        const cs = bal ? byId.get(Number(bal.cash_sale_id)) : undefined
        if (cs && cs.party_id != null) refByKey.set(partyKey(it.source_type, it.source_id), { kind: "customer", id: Number(cs.party_id) })
      }
    }

    // Advance refunds
    const refundItems = keysFor(REFUND_DOCS)
    if (refundItems.length) {
      const rows = await fetchByIds(supabase, "advance_refunds", "id, party_id, party_type", idsFor(REFUND_DOCS))
      const byId = new Map(rows.map(r => [Number(r.id), r]))
      for (const it of refundItems) {
        const r = byId.get(Number(it.source_id))
        if (r && r.party_id != null) {
          const kind = String(r.party_type || "").toLowerCase() === "customer" ? "customer" : "supplier"
          refByKey.set(partyKey(it.source_type, it.source_id), { kind, id: Number(r.party_id) })
        }
      }
    }

    // Opening balances: the source id is the customer / supplier itself
    for (const it of keysFor(["customer_opening"])) {
      refByKey.set(partyKey(it.source_type, it.source_id), { kind: "customer", id: Number(it.source_id) })
    }
    for (const it of keysFor(["supplier_opening"])) {
      refByKey.set(partyKey(it.source_type, it.source_id), { kind: "supplier", id: Number(it.source_id) })
    }

    // Names
    const customerIds = Array.from(refByKey.values()).filter(r => r.kind === "customer").map(r => r.id)
    const supplierIds = Array.from(refByKey.values()).filter(r => r.kind === "supplier").map(r => r.id)
    const customers = customerIds.length ? await fetchByIds(supabase, "customers", "id, name", customerIds) : []
    const suppliers = supplierIds.length ? await fetchByIds(supabase, "suppliers", "id, name", supplierIds) : []
    const customerName = new Map(customers.map(r => [Number(r.id), String(r.name || "")]))
    const supplierName = new Map(suppliers.map(r => [Number(r.id), String(r.name || "")]))

    refByKey.forEach((ref, key) => {
      const name = ref.kind === "customer" ? customerName.get(ref.id) : supplierName.get(ref.id)
      if (name) result.set(key, { name, kind: ref.kind })
    })
  } catch {
    /* party is optional - return whatever was resolved */
  }

  return result
}

'@

# ---- 2. Edits (held in memory, nothing written yet) ----
Edit-File "src\app\api\general-ledger\route.ts" @'
import { NextRequest, NextResponse } from 'next/server'
'@ @'
import { NextRequest, NextResponse } from 'next/server'
import { resolveParties, partyKey } from '@/lib/partyLookup'
'@

Edit-File "src\app\api\general-ledger\route.ts" @'
    let running = openingBalance
'@ @'
    // Attach the customer / vendor behind each line (looked up from its source document).
    // This is optional information: any failure here must never break the ledger.
    try {
      const parties = await resolveParties(supabase, periodLines)
      for (const l of periodLines) {
        const p = parties.get(partyKey(l.source_type, l.source_id))
        if (p) { l.party_name = p.name; l.party_kind = p.kind }
      }
    } catch { /* party is optional */ }

    let running = openingBalance
'@

Edit-File "src\app\dashboard\reports\general-ledger\page.tsx" @'
          grid-template-columns: 90px 100px 1fr 110px 110px 130px;
          padding: 12px 16px;
          background: var(--card-hover);
'@ @'
          grid-template-columns: 90px 100px minmax(140px, 1fr) minmax(120px, 0.7fr) 110px 110px 130px;
          padding: 12px 16px;
          background: var(--card-hover);
'@

Edit-File "src\app\dashboard\reports\general-ledger\page.tsx" @'
          grid-template-columns: 90px 100px 1fr 110px 110px 130px;
          padding: 12px 16px;
          border-bottom: 1px solid var(--border);
'@ @'
          grid-template-columns: 90px 100px minmax(140px, 1fr) minmax(120px, 0.7fr) 110px 110px 130px;
          padding: 12px 16px;
          border-bottom: 1px solid var(--border);
'@

Edit-File "src\app\dashboard\reports\general-ledger\page.tsx" @'
        @media (max-width: 640px) { .ledger-header, .ledger-row { grid-template-columns: 70px 80px 1fr 80px 80px 100px; } }
'@ @'
        @media (max-width: 640px) {
          .ledger-header { display: none; }
          .ledger-row { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px 10px; padding: 12px 14px; }
          .ledger-row > :nth-child(1) { grid-column: 1 / 3; }
          .ledger-row > :nth-child(2) { grid-column: 3; text-align: right; }
          .ledger-row > :nth-child(3) { grid-column: 1 / -1; white-space: normal !important; overflow: visible !important; text-overflow: clip !important; word-break: break-word; }
          .ledger-row > :nth-child(4) { grid-column: 1 / -1; }
          .ledger-row > :nth-child(5)::before { content: 'Debit'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
          .ledger-row > :nth-child(6)::before { content: 'Credit'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
          .ledger-row > :nth-child(7)::before { content: 'Balance'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
        }
'@

Edit-File "src\app\dashboard\reports\general-ledger\page.tsx" @'
                  <span>Description</span>
'@ @'
                  <span>Description</span>
                  <span>Party</span>
'@

Edit-File "src\app\dashboard\reports\general-ledger\page.tsx" @'
{line.description}</DrillLink></span>
'@ @'
{line.description}</DrillLink></span>
                    <span title={line.party_name ? ((line.party_kind === "supplier" ? "Vendor: " : "Customer: ") + line.party_name) : ""} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 12, color: "var(--text-muted)" }}>{line.party_name || ""}</span>
'@

Edit-File "src\app\dashboard\reports\ledger\page.tsx" @'
.ledger-header { display: grid; grid-template-columns: 90px 130px 1fr 110px 110px 130px;
'@ @'
.ledger-header { display: grid; grid-template-columns: 90px 130px minmax(140px, 1fr) minmax(120px, 0.7fr) 110px 110px 130px;
'@

Edit-File "src\app\dashboard\reports\ledger\page.tsx" @'
.ledger-row { display: grid; grid-template-columns: 90px 130px 1fr 110px 110px 130px;
'@ @'
.ledger-row { display: grid; grid-template-columns: 90px 130px minmax(140px, 1fr) minmax(120px, 0.7fr) 110px 110px 130px;
'@

Edit-File "src\app\dashboard\reports\ledger\page.tsx" @'
        @media (max-width: 640px) { .ledger-header, .ledger-row { grid-template-columns: 70px 90px 1fr 80px 80px 100px; } }
'@ @'
        @media (max-width: 640px) {
          .ledger-header { display: none; }
          .ledger-row { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px 10px; padding: 12px 14px; }
          .ledger-row > :nth-child(1) { grid-column: 1 / 3; }
          .ledger-row > :nth-child(2) { grid-column: 3; text-align: right; }
          .ledger-row > :nth-child(3) { grid-column: 1 / -1; white-space: normal !important; overflow: visible !important; text-overflow: clip !important; word-break: break-word; }
          .ledger-row > :nth-child(4) { grid-column: 1 / -1; }
          .ledger-row > :nth-child(5)::before { content: 'Debit'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
          .ledger-row > :nth-child(6)::before { content: 'Credit'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
          .ledger-row > :nth-child(7)::before { content: 'Balance'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
        }
'@

Edit-File "src\app\dashboard\reports\ledger\page.tsx" @'
{getSortIcon("description")}</button>
'@ @'
{getSortIcon("description")}</button>
                <span>Party</span>
'@

Edit-File "src\app\dashboard\reports\ledger\page.tsx" @'
<span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{line.description}</span>
'@ @'
<span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{line.description}</span>
                  <span title={line.party_name ? ((line.party_kind === "supplier" ? "Vendor: " : "Customer: ") + line.party_name) : ""} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 12, color: "var(--text-muted)" }}>{line.party_name || ""}</span>
'@

Edit-File "src\app\dashboard\reports\product-ledger\page.tsx" @'
import { stockMoveHref } from "@/lib/drilldown"
'@ @'
import { stockMoveHref } from "@/lib/drilldown"
import { resolveParties, partyKey, type PartyInfo } from "@/lib/partyLookup"
'@

Edit-File "src\app\dashboard\reports\product-ledger\page.tsx" @'
    const allLines: any[] = []
    if (moves) {
'@ @'
    // Customer / vendor behind each movement (optional - never blocks the ledger)
    let partyByMove: Map<string, PartyInfo> = new Map()
    try { if (moves && moves.length) partyByMove = await resolveParties(supabase, moves) } catch { /* party is optional */ }

    const allLines: any[] = []
    if (moves) {
'@

Edit-File "src\app\dashboard\reports\product-ledger\page.tsx" @'
          href: stockMoveHref(move.move_type, move.source_type, move.source_id),
'@ @'
          href: stockMoveHref(move.move_type, move.source_type, move.source_id),
          party_name: partyByMove.get(partyKey(move.source_type, move.source_id))?.name || "",
          party_kind: partyByMove.get(partyKey(move.source_type, move.source_id))?.kind || "",
'@

Edit-File "src\app\dashboard\reports\product-ledger\page.tsx" @'
          grid-template-columns: 90px 100px 1fr 80px 80px 100px;
          padding: 12px 16px;
          background: var(--card-hover);
'@ @'
          grid-template-columns: 90px 100px minmax(120px, 1fr) minmax(130px, 1fr) 80px 80px 110px;
          padding: 12px 16px;
          background: var(--card-hover);
'@

Edit-File "src\app\dashboard\reports\product-ledger\page.tsx" @'
          grid-template-columns: 90px 100px 1fr 80px 80px 100px;
          padding: 12px 16px;
          border-bottom: 1px solid var(--border);
'@ @'
          grid-template-columns: 90px 100px minmax(120px, 1fr) minmax(130px, 1fr) 80px 80px 110px;
          padding: 12px 16px;
          border-bottom: 1px solid var(--border);
'@

Edit-File "src\app\dashboard\reports\product-ledger\page.tsx" @'
        @media (max-width: 640px) {
          .ledger-header, .ledger-row { grid-template-columns: 70px 80px 1fr 60px 60px 80px; }
        }
'@ @'
        @media (max-width: 640px) {
          .ledger-header { display: none; }
          .ledger-row { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px 10px; padding: 12px 14px; }
          .ledger-row > :nth-child(1) { grid-column: 1 / 3; }
          .ledger-row > :nth-child(2) { grid-column: 3; text-align: right; }
          .ledger-row > :nth-child(3) { grid-column: 1 / -1; white-space: normal !important; overflow: visible !important; text-overflow: clip !important; word-break: break-word; }
          .ledger-row > :nth-child(4) { grid-column: 1 / -1; }
          .ledger-row > :nth-child(5)::before { content: 'Inflow'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
          .ledger-row > :nth-child(6)::before { content: 'Outflow'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
          .ledger-row > :nth-child(7)::before { content: 'Balance'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
        }
'@

Edit-File "src\app\dashboard\reports\product-ledger\page.tsx" @'
>Ref # {getSortIcon("ref")}</button>
'@ @'
>Ref # {getSortIcon("ref")}</button>
            <span>Party</span>
'@

Edit-File "src\app\dashboard\reports\product-ledger\page.tsx" @'
{line.ref || "Opening Balance"}</DrillLink>
              </span>
'@ @'
{line.ref || "Opening Balance"}</DrillLink>
              </span>
              <span title={line.party_name ? ((line.party_kind === "supplier" ? "Vendor: " : "Customer: ") + line.party_name) : ""} style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: 12, color: "var(--text-muted)" }}>{line.party_name || ""}</span>
'@

Edit-File "src\app\dashboard\reports\customer-ledger\page.tsx" @'
        @media (max-width: 640px) {
          .ledger-header, .ledger-row {
            grid-template-columns: 70px 120px 1fr 100px 100px 120px;
          }
        }
'@ @'
        @media (max-width: 640px) {
          .ledger-header { display: none; }
          .ledger-row { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px 10px; padding: 12px 14px; }
          .ledger-row > :nth-child(1) { grid-column: 1 / 3; }
          .ledger-row > :nth-child(2) { grid-column: 3; text-align: right; }
          .ledger-row > :nth-child(3) { grid-column: 1 / -1; white-space: normal !important; overflow: visible !important; text-overflow: clip !important; word-break: break-word; }
          .ledger-row > :nth-child(4)::before { content: 'Debit'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
          .ledger-row > :nth-child(5)::before { content: 'Credit'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
          .ledger-row > :nth-child(6)::before { content: 'Balance'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
        }
'@

Edit-File "src\app\dashboard\reports\vendor-ledger\page.tsx" @'
        @media (max-width: 640px) {
          .ledger-header, .ledger-row {
            grid-template-columns: 70px 120px 1fr 100px 100px 120px;
          }
        }
'@ @'
        @media (max-width: 640px) {
          .ledger-header { display: none; }
          .ledger-row { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px 10px; padding: 12px 14px; }
          .ledger-row > :nth-child(1) { grid-column: 1 / 3; }
          .ledger-row > :nth-child(2) { grid-column: 3; text-align: right; }
          .ledger-row > :nth-child(3) { grid-column: 1 / -1; white-space: normal !important; overflow: visible !important; text-overflow: clip !important; word-break: break-word; }
          .ledger-row > :nth-child(4)::before { content: 'Debit'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
          .ledger-row > :nth-child(5)::before { content: 'Credit'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
          .ledger-row > :nth-child(6)::before { content: 'Balance'; display: block; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
        }
'@

Edit-File "src\lib\pdf\generalLedgerPDF.ts" @'
  description: string
  debit: number
  credit: number
  running_balance: number
  isOpening?: boolean
}
'@ @'
  description: string
  party_name?: string
  debit: number
  credit: number
  running_balance: number
  isOpening?: boolean
}
'@

Edit-File "src\lib\pdf\generalLedgerPDF.ts" @'
const headers = ["Date", "Entry #", "Description", "Debit (PKR)", "Credit (PKR)", "Balance (PKR)"]
'@ @'
const headers = ["Date", "Entry #", "Description", "Party", "Debit (PKR)", "Credit (PKR)", "Balance (PKR)"]
'@

Edit-File "src\lib\pdf\generalLedgerPDF.ts" @'
    line.description,
    line.debit > 0 ? pkr(line.debit) : 
'@ @'
    line.description,
    line.party_name || "",
    line.debit > 0 ? pkr(line.debit) : 
'@

Edit-File "src\lib\pdf\generalLedgerPDF.ts" @'
rows.push(["", "", "Total", pkr(data.totalDebit)
'@ @'
rows.push(["", "", "Total", "", pkr(data.totalDebit)
'@

Edit-File "src\lib\pdf\generalLedgerPDF.ts" @'
      3: { cellWidth: 38, halign: "right" },
      4: { cellWidth: 38, halign: "right" },
      5: { cellWidth: 42, halign: "right" },
'@ @'
      3: { cellWidth: 38 },
      4: { cellWidth: 36, halign: "right" },
      5: { cellWidth: 36, halign: "right" },
      6: { cellWidth: 40, halign: "right" },
'@

Edit-File "src\lib\pdf\productLedgerPDF.ts" @'
invoice_no:string; qty_in:number;
'@ @'
invoice_no:string; ref?:string; party_name?:string; qty_in:number;
'@

Edit-File "src\lib\pdf\productLedgerPDF.ts" @'
const headers=["Date","Type","Invoice #","Inflow","Outflow","Balance"]
'@ @'
const headers=["Date","Type","Ref #","Party","Inflow","Outflow","Balance"]
'@

Edit-File "src\lib\pdf\productLedgerPDF.ts" @'
    l.type==="Opening"?"Opening":l.type==="purchase"?"Purchase":"Sale",
    l.invoice_no||"",
'@ @'
    l.type==="Opening"?"Opening":String(l.type||"").replace(/_/g," ").replace(/\b\w/g,c=>c.toUpperCase()),
    l.ref||l.invoice_no||"",
    l.party_name||"",
'@

Edit-File "src\lib\pdf\productLedgerPDF.ts" @'
rows.push(["","","Total",
'@ @'
rows.push(["","","Total","",
'@

Edit-File "src\lib\pdf\productLedgerPDF.ts" @'
3:{cellWidth:28,halign:"right"},4:{cellWidth:28,halign:"right"},5:{cellWidth:32,halign:"right"}},
'@ @'
3:{cellWidth:44},4:{cellWidth:26,halign:"right"},5:{cellWidth:26,halign:"right"},6:{cellWidth:32,halign:"right"}},
'@

# ---- 3. All checks passed: back up, then write ----
foreach ($rel in $script:texts.Keys) {
  $p = Join-Path $root $rel
  Copy-Item -LiteralPath $p -Destination ($p + ".bak_party_ledger") -Force
}
foreach ($rel in $script:texts.Keys) {
  [IO.File]::WriteAllText((Join-Path $root $rel), $script:texts[$rel], $utf8)
  Write-Host "Edited:  $rel"
}
foreach ($rel in $script:newFiles.Keys) {
  [IO.File]::WriteAllText((Join-Path $root $rel), $script:newFiles[$rel], $utf8)
  Write-Host "Created: $rel"
}
Write-Host ""
Write-Host "DONE. Backups are next to each file as *.bak_party_ledger. Now run your normal build/dev step and check the ledgers on desktop and mobile." -ForegroundColor Green
