# apply_column_picker_payments_receipts.ps1
# Adds a "Columns" button on the PAYMENTS and RECEIPTS lists so each user can show or hide columns (like Odoo).
# Run from the frontend folder (the one with package.json). No SQL needed.
#
# - Default view is EXACTLY as today (Payment/Receipt #, Date, Supplier/Customer, Amount, Method). Nothing changes until a user ticks more.
# - Extra fields users can tick on: Bank account, Reference, Notes, Expense account (payments) / Income-donation account (receipts),
#   Supplier/Customer code, phone, Status, Created by. Any of the 5 normal columns can also be hidden (Actions always stays).
# - The choice is remembered per user in THIS browser (per company + screen). Nothing is saved in the database.
# - Extra columns are display-only (sorting and search stay on the normal columns). On phones the cards keep their layout and
#   show any ticked extra fields as extra lines.
#
# What changes: 2 NEW files + 2 existing files:
#   NEW  src/components/ColumnPicker.tsx      (the button + tick list)
#   NEW  src/lib/useColumnPicker.ts           (remembers the choice)
#   EDIT src/app/dashboard/payments/page.tsx
#   EDIT src/app/dashboard/receipts/page.tsx
# Other lists are NOT touched (Invoices, Bills, Cash Sales/Purchases, Customers, Suppliers come in later steps).
#
# Safe by design: ALL-OR-NOTHING (every text must be found exactly the expected number of times, new files must not already exist,
# else nothing is written); backs up the 2 existing files OUTSIDE the project first; keeps each file's BOM and line endings;
# re-reads after writing and restores everything if the check fails.
# To undo: copy the 2 pages back from the _backup_column_picker_* folder (one folder up) and delete the 2 NEW files.

$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json')) -or -not (Test-Path -LiteralPath (Join-Path $root 'src'))) {
    Write-Host "STOP: run this from the frontend folder (the one that contains package.json). Nothing changed." -ForegroundColor Red
    return
}

$newFiles = @(
  @{ f='src/components/ColumnPicker.tsx'; text = @'
"use client"

// "Columns" button + tick-list to show or hide list columns (like Odoo's optional columns).
// Works on phones: the list opens under the button, never wider than the screen, and scrolls if long.
import { useEffect, useRef, useState } from "react"
import type { ColDef } from "@/lib/useColumnPicker"

export default function ColumnPicker({ cols, isOn, onToggle, onReset, isDefault }: {
  cols: ColDef[]
  isOn: (key: string) => boolean
  onToggle: (key: string) => void
  onReset: () => void
  isDefault: boolean
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: Event) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false) }
    document.addEventListener("mousedown", onDown)
    document.addEventListener("touchstart", onDown)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("mousedown", onDown)
      document.removeEventListener("touchstart", onDown)
      document.removeEventListener("keydown", onKey)
    }
  }, [open])

  const base = cols.filter(c => c.defaultOn)
  const more = cols.filter(c => !c.defaultOn)

  const row = (c: ColDef) => (
    <label key={c.key} style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 38, padding: "0 10px", borderRadius: 8, cursor: "pointer", fontSize: 13, color: "var(--text)" }}>
      <input type="checkbox" checked={isOn(c.key)} onChange={() => onToggle(c.key)} style={{ width: 16, height: 16, cursor: "pointer", flexShrink: 0 }} />
      <span style={{ wordBreak: "break-word" }}>{c.label}</span>
    </label>
  )

  const heading = (t: string) => (
    <div style={{ fontSize: 10, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--text-muted)", padding: "8px 10px 2px" }}>{t}</div>
  )

  return (
    <div ref={ref} style={{ position: "relative", display: "inline-block" }}>
      <button type="button" className="oa-btn" onClick={() => setOpen(o => !o)} aria-haspopup="true" aria-expanded={open} title="Show or hide columns" style={{ height: 38, gap: 6 }}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="2" /><line x1="9" y1="4" x2="9" y2="20" /><line x1="15" y1="4" x2="15" y2="20" />
        </svg>
        Columns
      </button>
      {open && (
        <div role="menu" style={{ position: "absolute", top: "calc(100% + 6px)", left: 0, zIndex: 60, minWidth: 220, width: "max-content", maxWidth: "min(280px, calc(100vw - 32px))", maxHeight: "60vh", overflowY: "auto", background: "var(--card)", border: "1px solid var(--border)", borderRadius: 10, boxShadow: "0 8px 24px rgba(0,0,0,0.18)", padding: 6 }}>
          {base.map(row)}
          {more.length > 0 && heading("More fields")}
          {more.map(row)}
          <div style={{ borderTop: "1px solid var(--border)", marginTop: 6, paddingTop: 6 }}>
            <button type="button" onClick={onReset} disabled={isDefault} className="oa-btn oa-btn-outline" style={{ width: "100%", justifyContent: "center", height: 34, fontSize: 12 }}>
              Reset to default
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
'@ },
  @{ f='src/lib/useColumnPicker.ts'; text = @'
"use client"

// Show / hide columns on a list screen.
// The choice is remembered in THIS browser (per company and per screen). Nothing is stored in the database.
import { useCallback, useEffect, useState } from "react"

export type ColDef = { key: string; label: string; defaultOn: boolean }

export function useColumnPicker(screen: string, cols: ColDef[], companyId: string) {
  const storageKey = `oa_cols:${companyId || "none"}:${screen}`
  const defaultKeys = cols.filter(c => c.defaultOn).map(c => c.key)
  const [on, setOn] = useState<string[]>(defaultKeys)

  // read the saved choice (after the screen has loaded, so server and browser agree)
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey)
      if (raw) {
        const saved = JSON.parse(raw)
        if (Array.isArray(saved)) {
          const known = new Set(cols.map(c => c.key))
          const clean = saved.filter((k: any) => typeof k === "string" && known.has(k))
          if (clean.length > 0) { setOn(clean); return }
        }
      }
    } catch {}
    setOn(cols.filter(c => c.defaultOn).map(c => c.key))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey])

  const save = (next: string[]) => {
    setOn(next)
    try { window.localStorage.setItem(storageKey, JSON.stringify(next)) } catch {}
  }

  const isOn = useCallback((key: string) => on.includes(key), [on])

  const toggle = (key: string) => {
    if (on.includes(key)) {
      if (on.length <= 1) return                       // always keep at least one column
      save(on.filter(k => k !== key))
    } else {
      save(cols.map(c => c.key).filter(k => k === key || on.includes(k)))   // keeps the original column order
    }
  }

  const reset = () => {
    setOn(defaultKeys)
    try { window.localStorage.removeItem(storageKey) } catch {}
  }

  const isDefault = on.length === defaultKeys.length && defaultKeys.every(k => on.includes(k))

  return { isOn, toggle, reset, isDefault }
}
'@ }
)

$edits = @(
  @{ f='src/app/dashboard/payments/page.tsx'; n=1
     find = @'
import { useServerList } from "@/hooks/useServerList"
'@
     repl = @'
import { useServerList } from "@/hooks/useServerList"
import ColumnPicker from "@/components/ColumnPicker"
import { useColumnPicker } from "@/lib/useColumnPicker"

// COLUMN-PICKER: columns a user can show or hide. The first five are the original columns (all ON by default).
const PAY_COLS = [
  { key: "payment_no", label: "Payment #", defaultOn: true },
  { key: "payment_date", label: "Date", defaultOn: true },
  { key: "supplier", label: "Supplier", defaultOn: true },
  { key: "amount", label: "Amount", defaultOn: true },
  { key: "payment_method", label: "Method", defaultOn: true },
  { key: "bank", label: "Bank account", defaultOn: false },
  { key: "reference", label: "Reference", defaultOn: false },
  { key: "notes", label: "Notes", defaultOn: false },
  { key: "expense", label: "Expense account", defaultOn: false },
  { key: "party_code", label: "Supplier code", defaultOn: false },
  { key: "phone", label: "Supplier phone", defaultOn: false },
  { key: "status", label: "Status", defaultOn: false },
  { key: "created_by", label: "Created by", defaultOn: false },
]
'@ },
  @{ f='src/app/dashboard/payments/page.tsx'; n=1
     find = @'
  const payments = list.rows
'@
     repl = @'
  const payments = list.rows
  // COLUMN-PICKER: which columns are shown (remembered in this browser) + lookups for the optional ones
  const colPick = useColumnPicker("payments", PAY_COLS, companyId)
  const isOn = colPick.isOn
  const extraOn = PAY_COLS.slice(5).filter(c => isOn(c.key))
  const colCount = PAY_COLS.slice(0, 5).filter(c => isOn(c.key)).length + extraOn.length + 1
  const [bankMap, setBankMap] = useState<Record<string, string>>({})
  const [acctMap, setAcctMap] = useState<Record<string, string>>({})
  const bankOn = isOn("bank")
  const acctOn = isOn("expense")
  useEffect(() => {
    if (!companyId || !bankOn) return
    supabase.from("bank_accounts").select("id, bank_name").eq("company_id", companyId)
      .then(({ data }) => { const m: Record<string, string> = {}; (data || []).forEach((b: any) => { m[String(b.id)] = b.bank_name }); setBankMap(m) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, bankOn])
  useEffect(() => {
    if (!companyId || !acctOn) return
    supabase.from("accounts").select("id, code, name").eq("company_id", companyId)
      .then(({ data }) => { const m: Record<string, string> = {}; (data || []).forEach((a: any) => { m[String(a.id)] = a.code + " - " + a.name }); setAcctMap(m) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, acctOn])
  const cellText = (r: any, key: string): string => {
    switch (key) {
      case "bank": return r.bank_account_id ? (bankMap[String(r.bank_account_id)] || "") : ""
      case "reference": return r.reference || ""
      case "notes": return r.notes || ""
      case "expense": return r.expense_account_id ? (acctMap[String(r.expense_account_id)] || "") : ""
      case "party_code": return r.party_code || ""
      case "phone": return r.party_phone || ""
      case "status": return r.status || ""
      case "created_by": return r.created_by || ""
      default: return ""
    }
  }
'@ },
  @{ f='src/app/dashboard/payments/page.tsx'; n=1
     find = @'
      <div style={{ position: "relative", marginBottom: 16, maxWidth: 320 }}>
        <Search size={16} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
        <input className="search-input" placeholder="Search by payment # or supplier..." value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
'@
     repl = @'
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 16 }}>
        <div style={{ position: "relative", flex: "1 1 240px", maxWidth: 320 }}>
          <Search size={16} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
          <input className="search-input" placeholder="Search by payment # or supplier..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <ColumnPicker cols={PAY_COLS} isOn={isOn} onToggle={colPick.toggle} onReset={colPick.reset} isDefault={colPick.isDefault} />
      </div>
'@ },
  @{ f='src/app/dashboard/payments/page.tsx'; n=1
     find = @'
            <colgroup>
              <col style={{ width: 130 }} /><col style={{ width: 100 }} /><col /><col style={{ width: 120 }} /><col style={{ width: 110 }} /><col style={{ width: 130 }} />
            </colgroup>
'@
     repl = @'
            <colgroup>
              {isOn("payment_no") && <col style={{ width: 130 }} />}{isOn("payment_date") && <col style={{ width: 100 }} />}{isOn("supplier") && <col />}{isOn("amount") && <col style={{ width: 120 }} />}{isOn("payment_method") && <col style={{ width: 110 }} />}{extraOn.map(c => <col key={c.key} style={{ width: 150 }} />)}<col style={{ width: 130 }} />
            </colgroup>
'@ },
  @{ f='src/app/dashboard/payments/page.tsx'; n=1
     find = @'
<table className="pay-table">
'@
     repl = @'
<table className="pay-table" style={{ minWidth: 700 + extraOn.length * 150 }}>
'@ },
  @{ f='src/app/dashboard/payments/page.tsx'; n=1
     find = @'
                <SortTh field="payment_no">Payment #</SortTh>
                <SortTh field="payment_date">Date</SortTh>
                <SortTh field="supplier" style={{ textAlign: "left" }}>Supplier</SortTh>
                <SortTh field="amount" style={{ textAlign: "right" }}>Amount (PKR)</SortTh>
                <SortTh field="payment_method" style={{ textAlign: "center" }}>Method</SortTh>
                <th style={{ ...thStyle, textAlign: "center" }}>Actions</th>
'@
     repl = @'
                {isOn("payment_no") && <SortTh field="payment_no">Payment #</SortTh>}
                {isOn("payment_date") && <SortTh field="payment_date">Date</SortTh>}
                {isOn("supplier") && <SortTh field="supplier" style={{ textAlign: "left" }}>Supplier</SortTh>}
                {isOn("amount") && <SortTh field="amount" style={{ textAlign: "right" }}>Amount (PKR)</SortTh>}
                {isOn("payment_method") && <SortTh field="payment_method" style={{ textAlign: "center" }}>Method</SortTh>}
                {extraOn.map(c => <th key={c.key} style={{ ...thStyle, textAlign: "left" }}>{c.label}</th>)}
                <th style={{ ...thStyle, textAlign: "center" }}>Actions</th>
'@ },
  @{ f='src/app/dashboard/payments/page.tsx'; n=1
     find = @'
<td colSpan={6} style={{ ...tdStyle, textAlign: "center", color: "var(--text-muted)", padding: 40 }}>No payments found.</td>
'@
     repl = @'
<td colSpan={colCount} style={{ ...tdStyle, textAlign: "center", color: "var(--text-muted)", padding: 40 }}>No payments found.</td>
'@ },
  @{ f='src/app/dashboard/payments/page.tsx'; n=1
     find = @'
                      <td style={tdStyle}>
                        <span style={{ fontWeight: 600, color: "var(--primary)" }}>{pay.payment_no}</span>
                        {isReversed && <span className="badge badge-reversed" style={{ marginLeft: 6 }}>Reversed</span>}
                        {isEdited && <span className="badge badge-edited" style={{ marginLeft: 6 }}>Edited</span>}
                      </td>
                      <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>{pay.payment_date}</td>
                      <td style={{ ...tdStyle, maxWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{suppName}</td>
                      <td style={{ ...tdStyle, textAlign: "right", fontWeight: 600, color: isReversed ? "var(--text-muted)" : "#10B981", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}><CashAmount doc={pay} /></td>
                      <td style={{ ...tdStyle, textAlign: "center", whiteSpace: "nowrap" }}>{pay.payment_method || "-"}</td>
'@
     repl = @'
                      {isOn("payment_no") && (
                        <td style={tdStyle}>
                          <span style={{ fontWeight: 600, color: "var(--primary)" }}>{pay.payment_no}</span>
                          {isReversed && <span className="badge badge-reversed" style={{ marginLeft: 6 }}>Reversed</span>}
                          {isEdited && <span className="badge badge-edited" style={{ marginLeft: 6 }}>Edited</span>}
                        </td>
                      )}
                      {isOn("payment_date") && (
                        <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>{pay.payment_date}</td>
                      )}
                      {isOn("supplier") && (
                        <td style={{ ...tdStyle, maxWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{suppName}</td>
                      )}
                      {isOn("amount") && (
                        <td style={{ ...tdStyle, textAlign: "right", fontWeight: 600, color: isReversed ? "var(--text-muted)" : "#10B981", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}><CashAmount doc={pay} /></td>
                      )}
                      {isOn("payment_method") && (
                        <td style={{ ...tdStyle, textAlign: "center", whiteSpace: "nowrap" }}>{pay.payment_method || "-"}</td>
                      )}
                      {extraOn.map(c => { const v = cellText(pay, c.key); return <td key={c.key} title={v} style={{ ...tdStyle, maxWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{v || "-"}</td> })}
'@ },
  @{ f='src/app/dashboard/payments/page.tsx'; n=1
     find = @'
                <div className="pay-card-meta">
                  <span>{pay.payment_method || "-"}</span>
                </div>
'@
     repl = @'
                <div className="pay-card-meta">
                  <span>{pay.payment_method || "-"}</span>
                </div>
                {extraOn.map(c => { const v = cellText(pay, c.key); return v ? <div key={c.key} style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4, wordBreak: "break-word" }}><span style={{ fontWeight: 600 }}>{c.label}:</span> {v}</div> : null })}
'@ },
  @{ f='src/app/dashboard/receipts/page.tsx'; n=1
     find = @'
import { useServerList } from "@/hooks/useServerList"
'@
     repl = @'
import { useServerList } from "@/hooks/useServerList"
import ColumnPicker from "@/components/ColumnPicker"
import { useColumnPicker } from "@/lib/useColumnPicker"

// COLUMN-PICKER: columns a user can show or hide. The first five are the original columns (all ON by default).
const REC_COLS = [
  { key: "receipt_no", label: "Receipt #", defaultOn: true },
  { key: "date", label: "Date", defaultOn: true },
  { key: "customer", label: "Customer", defaultOn: true },
  { key: "amount", label: "Amount", defaultOn: true },
  { key: "method", label: "Method", defaultOn: true },
  { key: "bank", label: "Bank account", defaultOn: false },
  { key: "reference", label: "Reference", defaultOn: false },
  { key: "notes", label: "Notes", defaultOn: false },
  { key: "income", label: "Income / donation account", defaultOn: false },
  { key: "party_code", label: "Customer code", defaultOn: false },
  { key: "phone", label: "Customer phone", defaultOn: false },
  { key: "status", label: "Status", defaultOn: false },
  { key: "created_by", label: "Created by", defaultOn: false },
]
'@ },
  @{ f='src/app/dashboard/receipts/page.tsx'; n=1
     find = @'
  const receipts = list.rows
'@
     repl = @'
  const receipts = list.rows
  // COLUMN-PICKER: which columns are shown (remembered in this browser) + lookups for the optional ones
  const colPick = useColumnPicker("receipts", REC_COLS, companyId)
  const isOn = colPick.isOn
  const extraOn = REC_COLS.slice(5).filter(c => isOn(c.key))
  const colCount = REC_COLS.slice(0, 5).filter(c => isOn(c.key)).length + extraOn.length + 1
  const [bankMap, setBankMap] = useState<Record<string, string>>({})
  const [acctMap, setAcctMap] = useState<Record<string, string>>({})
  const bankOn = isOn("bank")
  const acctOn = isOn("income")
  useEffect(() => {
    if (!companyId || !bankOn) return
    supabase.from("bank_accounts").select("id, bank_name").eq("company_id", companyId)
      .then(({ data }) => { const m: Record<string, string> = {}; (data || []).forEach((b: any) => { m[String(b.id)] = b.bank_name }); setBankMap(m) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, bankOn])
  useEffect(() => {
    if (!companyId || !acctOn) return
    supabase.from("accounts").select("id, code, name").eq("company_id", companyId)
      .then(({ data }) => { const m: Record<string, string> = {}; (data || []).forEach((a: any) => { m[String(a.id)] = a.code + " - " + a.name }); setAcctMap(m) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId, acctOn])
  const cellText = (r: any, key: string): string => {
    switch (key) {
      case "bank": return r.bank_account_id ? (bankMap[String(r.bank_account_id)] || "") : ""
      case "reference": return r.reference || ""
      case "notes": return r.notes || ""
      case "income": return r.income_account_id ? (acctMap[String(r.income_account_id)] || "") : ""
      case "party_code": return r.party_code || ""
      case "phone": return r.party_phone || ""
      case "status": return r.status || ""
      case "created_by": return r.created_by || ""
      default: return ""
    }
  }
'@ },
  @{ f='src/app/dashboard/receipts/page.tsx'; n=1
     find = @'
      <div style={{ position: "relative", marginBottom: 16, maxWidth: 320 }}>
        <Search size={16} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
        <input className="search-input" placeholder="Search by receipt # or customer..." value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
'@
     repl = @'
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 16 }}>
        <div style={{ position: "relative", flex: "1 1 240px", maxWidth: 320 }}>
          <Search size={16} style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
          <input className="search-input" placeholder="Search by receipt # or customer..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <ColumnPicker cols={REC_COLS} isOn={isOn} onToggle={colPick.toggle} onReset={colPick.reset} isDefault={colPick.isDefault} />
      </div>
'@ },
  @{ f='src/app/dashboard/receipts/page.tsx'; n=1
     find = @'
            <colgroup>
              <col style={{ width: 130 }} /><col style={{ width: 100 }} /><col /><col style={{ width: 120 }} /><col style={{ width: 110 }} /><col style={{ width: 130 }} />
            </colgroup>
'@
     repl = @'
            <colgroup>
              {isOn("receipt_no") && <col style={{ width: 130 }} />}{isOn("date") && <col style={{ width: 100 }} />}{isOn("customer") && <col />}{isOn("amount") && <col style={{ width: 120 }} />}{isOn("method") && <col style={{ width: 110 }} />}{extraOn.map(c => <col key={c.key} style={{ width: 150 }} />)}<col style={{ width: 130 }} />
            </colgroup>
'@ },
  @{ f='src/app/dashboard/receipts/page.tsx'; n=1
     find = @'
<table className="rec-table">
'@
     repl = @'
<table className="rec-table" style={{ minWidth: 700 + extraOn.length * 150 }}>
'@ },
  @{ f='src/app/dashboard/receipts/page.tsx'; n=1
     find = @'
                <SortTh field="receipt_no">Receipt #</SortTh>
                <SortTh field="date">Date</SortTh>
                <SortTh field="customer" style={{ textAlign: "left" }}>Customer</SortTh>
                <SortTh field="amount" style={{ textAlign: "right" }}>Amount (PKR)</SortTh>
                <SortTh field="method" style={{ textAlign: "center" }}>Method</SortTh>
                <th style={{ ...thStyle, textAlign: "center" }}>Actions</th>
'@
     repl = @'
                {isOn("receipt_no") && <SortTh field="receipt_no">Receipt #</SortTh>}
                {isOn("date") && <SortTh field="date">Date</SortTh>}
                {isOn("customer") && <SortTh field="customer" style={{ textAlign: "left" }}>Customer</SortTh>}
                {isOn("amount") && <SortTh field="amount" style={{ textAlign: "right" }}>Amount (PKR)</SortTh>}
                {isOn("method") && <SortTh field="method" style={{ textAlign: "center" }}>Method</SortTh>}
                {extraOn.map(c => <th key={c.key} style={{ ...thStyle, textAlign: "left" }}>{c.label}</th>)}
                <th style={{ ...thStyle, textAlign: "center" }}>Actions</th>
'@ },
  @{ f='src/app/dashboard/receipts/page.tsx'; n=1
     find = @'
<td colSpan={6} style={{ ...tdStyle, textAlign: "center", color: "var(--text-muted)", padding: 40 }}>No receipts found.</td>
'@
     repl = @'
<td colSpan={colCount} style={{ ...tdStyle, textAlign: "center", color: "var(--text-muted)", padding: 40 }}>No receipts found.</td>
'@ },
  @{ f='src/app/dashboard/receipts/page.tsx'; n=1
     find = @'
                      <td style={tdStyle}>
                        <span style={{ fontWeight: 600, color: "var(--primary)" }}>{rec.receipt_no}</span>
                        {isReversed && <span className="badge badge-reversed" style={{ marginLeft: 6 }}>Reversed</span>}
                        {isEdited && <span className="badge badge-edited" style={{ marginLeft: 6 }}>Edited</span>}
                      </td>
                      <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>{rec.date}</td>
                      <td style={{ ...tdStyle, maxWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{custName}</td>
                      <td style={{ ...tdStyle, textAlign: "right", fontWeight: 600, color: isReversed ? "var(--text-muted)" : "#10B981", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}><CashAmount doc={rec} /></td>
                      <td style={{ ...tdStyle, textAlign: "center", whiteSpace: "nowrap" }}>{rec.payment_method || "—"}</td>
'@
     repl = @'
                      {isOn("receipt_no") && (
                        <td style={tdStyle}>
                          <span style={{ fontWeight: 600, color: "var(--primary)" }}>{rec.receipt_no}</span>
                          {isReversed && <span className="badge badge-reversed" style={{ marginLeft: 6 }}>Reversed</span>}
                          {isEdited && <span className="badge badge-edited" style={{ marginLeft: 6 }}>Edited</span>}
                        </td>
                      )}
                      {isOn("date") && (
                        <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>{rec.date}</td>
                      )}
                      {isOn("customer") && (
                        <td style={{ ...tdStyle, maxWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{custName}</td>
                      )}
                      {isOn("amount") && (
                        <td style={{ ...tdStyle, textAlign: "right", fontWeight: 600, color: isReversed ? "var(--text-muted)" : "#10B981", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}><CashAmount doc={rec} /></td>
                      )}
                      {isOn("method") && (
                        <td style={{ ...tdStyle, textAlign: "center", whiteSpace: "nowrap" }}>{rec.payment_method || "—"}</td>
                      )}
                      {extraOn.map(c => { const v = cellText(rec, c.key); return <td key={c.key} title={v} style={{ ...tdStyle, maxWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{v || "-"}</td> })}
'@ },
  @{ f='src/app/dashboard/receipts/page.tsx'; n=1
     find = @'
                <div className="rec-card-meta">
                  <span>{rec.payment_method || "--"}</span>
                </div>
'@
     repl = @'
                <div className="rec-card-meta">
                  <span>{rec.payment_method || "--"}</span>
                </div>
                {extraOn.map(c => { const v = cellText(rec, c.key); return v ? <div key={c.key} style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4, wordBreak: "break-word" }}><span style={{ fontWeight: 600 }}>{c.label}:</span> {v}</div> : null })}
'@ }
)

# ---- Step 1: new files must not exist yet ----
foreach ($nf in $newFiles) {
    $np = Join-Path $root ($nf.f -replace '/', '\')
    if (Test-Path -LiteralPath $np) { Write-Host "STOP: $($nf.f) already exists - looks already applied. Nothing changed." -ForegroundColor Red; return }
}

# ---- Step 2: read + apply every edit IN MEMORY, check each one ----
$files = $edits | ForEach-Object { $_.f } | Select-Object -Unique
$state = @{}
foreach ($f in $files) {
    $path = Join-Path $root ($f -replace '/', '\')
    if (-not (Test-Path -LiteralPath $path)) { Write-Host "STOP: file not found: $f. Nothing changed." -ForegroundColor Red; return }
    $bytes = [IO.File]::ReadAllBytes($path)
    $bom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
    $skip = $(if ($bom) { 3 } else { 0 })
    $raw = (New-Object Text.UTF8Encoding($false)).GetString($bytes, $skip, $bytes.Length - $skip)
    $crlf = ([regex]::Matches($raw, "`r`n")).Count
    $lf   = ([regex]::Matches($raw, "(?<!`r)`n")).Count
    if ($crlf -gt 0 -and $lf -gt 0) { Write-Host "STOP: $f has mixed line endings. Nothing changed." -ForegroundColor Red; return }
    $text = $raw -replace "`r`n", "`n"
    if ($text.Contains('COLUMN-PICKER')) { Write-Host "STOP: $f already contains this feature. Nothing changed." -ForegroundColor Red; return }
    $state[$f] = @{ path = $path; bom = $bom; crlf = ($crlf -gt 0); text = $text }
}
foreach ($e in $edits) {
    $fnd = ($e.find -replace "`r`n", "`n"); $rep = ($e.repl -replace "`r`n", "`n")
    $c = ([regex]::Matches($state[$e.f].text, [regex]::Escape($fnd))).Count
    if ($c -ne $e.n) { Write-Host "STOP: in $($e.f) expected text found $c time(s) (need exactly $($e.n)). Nothing changed. Please send me this message." -ForegroundColor Red; Write-Host ("Text looked for starts with: " + $fnd.Substring(0, [Math]::Min(80, $fnd.Length))); return }
    $state[$e.f].text = $state[$e.f].text.Replace($fnd, $rep)
}

# ---- Step 3: backup OUTSIDE the project, then write ----
$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$bdir = Join-Path (Split-Path $root -Parent) "_backup_column_picker_$stamp"
New-Item -ItemType Directory -Path $bdir | Out-Null
foreach ($f in $files) { Copy-Item -LiteralPath $state[$f].path -Destination (Join-Path $bdir ($f -replace '[\\/]', '__')) }

$written = @()
foreach ($nf in $newFiles) {
    $np = Join-Path $root ($nf.f -replace '/', '\')
    $dir = Split-Path $np -Parent
    if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }
    $t = ($nf.text -replace "`r`n", "`n") + "`n"
    [IO.File]::WriteAllBytes($np, (New-Object Text.UTF8Encoding($false)).GetBytes($t))
    $written += $np
}
foreach ($f in $files) {
    $s = $state[$f]
    $out = $s.text
    if ($s.crlf) { $out = $out -replace "`n", "`r`n" }
    $enc = New-Object Text.UTF8Encoding($s.bom)
    [IO.File]::WriteAllBytes($s.path, $enc.GetPreamble() + $enc.GetBytes($out))
}

# ---- Step 4: verify by re-reading ----
$ok = $true
foreach ($e in $edits) {
    $chk = ([IO.File]::ReadAllText($state[$e.f].path, (New-Object Text.UTF8Encoding($false)))) -replace "`r`n", "`n"
    if (-not $chk.Contains(($e.repl -replace "`r`n", "`n"))) { $ok = $false }
}
foreach ($np in $written) { if (-not (Test-Path -LiteralPath $np)) { $ok = $false } }
if ($ok) {
    Write-Host "DONE. Payments and Receipts lists now have a Columns button. Backup: $bdir" -ForegroundColor Green
    Write-Host "Next: run  npm run build  (or your normal deploy). Test: Payments -> Columns -> tick Bank account, Reference, Notes." -ForegroundColor Yellow
} else {
    foreach ($f in $files) { Copy-Item -LiteralPath (Join-Path $bdir ($f -replace '[\\/]', '__')) -Destination $state[$f].path -Force }
    foreach ($np in $written) { Remove-Item -LiteralPath $np -Force -ErrorAction SilentlyContinue }
    Write-Host "STOP: verification failed, original files restored and new files removed." -ForegroundColor Red
}
