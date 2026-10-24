"use client"

import { useEffect, useMemo, useState } from "react"
import { createBrowserClient } from "@supabase/ssr"
import { X, AlertTriangle, Info } from "lucide-react"
import { fmtMoney, round2 } from "@/lib/money"
import { fmtQty } from "@/lib/format-number"

/**
 * Return dialog for a cash sale - FULL or PARTIAL in one screen.
 *
 * All accounting is done by ONE database function:
 *   create_cash_sale_item_return(company, sale, date, items, refund account, ...)
 * so it either fully succeeds or changes nothing. This dialog only collects the quantities,
 * the date and (when cash has to go back) the refund account.
 *
 * It always shows CURRENT figures from get_cash_sale_return_summary():
 * sold / already returned / can still return, and which earlier return took what.
 * The money preview is an estimate; the database calculates the final amounts.
 */

export interface ReturnableCashSale {
  id: number
  sale_no: string
  date: string
  company_id: string
  bank_account_id?: number | null
}

interface BankAcc { id: number; bank_name: string; account_number?: string }

interface Props {
  sale: ReturnableCashSale
  itemLabels?: Record<number, string>   // optional: the dialog looks the names up itself when not given
  bankAccounts?: BankAcc[]              // optional: the dialog loads the bank / cash accounts itself when not given
  onClose: () => void
  onDone: (result: any) => void
}

function todayLocal(): string {
  return new Date().toLocaleDateString("en-CA")
}

const lbl: React.CSSProperties = {
  display: "block", fontSize: 11, fontWeight: 700, textTransform: "uppercase",
  letterSpacing: "0.04em", color: "var(--text-muted)", marginBottom: 4,
}
const inp: React.CSSProperties = {
  width: "100%", boxSizing: "border-box", height: 36, padding: "0 10px",
  border: "1.5px solid var(--border)", borderRadius: 8, background: "var(--card)",
  color: "var(--text)", fontSize: 13,
}

export default function CashSaleReturnModal({ sale, itemLabels: itemLabelsProp, bankAccounts: bankAccountsProp, onClose, onDone }: Props) {
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const today = todayLocal()
  const [summary, setSummary] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState("")
  const [qty, setQty] = useState<Record<number, string>>({})
  const [returnDate, setReturnDate] = useState<string>(today < sale.date ? sale.date : today)
  const [bankId, setBankId] = useState<string>(sale.bank_account_id ? String(sale.bank_account_id) : "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  // Discount taken back on this return: "calc" = in proportion (default), "custom" = the user's own amount
  const [discMode, setDiscMode] = useState<"calc" | "custom">("calc")
  const [discCustom, setDiscCustom] = useState("")
  const [autoLabels, setAutoLabels] = useState<Record<number, string>>({})
  const [autoBanks, setAutoBanks] = useState<BankAcc[]>([])
  const itemLabels: Record<number, string> = itemLabelsProp || autoLabels
  const bankAccounts: BankAcc[] = bankAccountsProp || autoBanks

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [busy, onClose])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const { data, error: rpcError } = await supabase.rpc("get_cash_sale_return_summary", {
        p_company_id: sale.company_id,
        p_sale_id: sale.id,
      })
      if (cancelled) return
      if (rpcError || !data) {
        setLoadError(rpcError?.message || "Could not load the current figures for this sale.")
      } else {
        setSummary(data)
        // Names of the products, only when the caller did not pass them
        if (!itemLabelsProp) {
          const ids = Array.from(new Set((data.items || []).map((i: any) => i.product_id).filter((x: any) => x != null)))
          const names: Record<number, string> = {}
          if (ids.length > 0) {
            const { data: prods } = await supabase.from("products").select("id, code, name").in("id", ids as number[])
            const pm: Record<number, any> = {}
            ;(prods || []).forEach((p: any) => { pm[p.id] = p })
            ;(data.items || []).forEach((i: any) => {
              const pr = pm[i.product_id]
              names[i.cash_sale_item_id] = pr ? `${pr.code ? pr.code + " - " : ""}${pr.name || ""}` : (i.description || "Item")
            })
          } else {
            ;(data.items || []).forEach((i: any) => { names[i.cash_sale_item_id] = i.description || "Item" })
          }
          if (!cancelled) setAutoLabels(names)
        }
        if (!bankAccountsProp) {
          const { data: banks } = await supabase.from("bank_accounts")
            .select("id, bank_name, account_number").eq("company_id", sale.company_id).eq("is_active", true)
          if (!cancelled) setAutoBanks(banks || [])
        }
      }
      setLoading(false)
    })()
    return () => { cancelled = true }
  }, [sale.id, sale.company_id])

  const items: any[] = summary?.items || []
  const priorReturns: any[] = summary?.returns || []

  const num = (id: number): number => {
    const v = Number(qty[id])
    return isFinite(v) && v > 0 ? v : 0
  }

  // ---- estimate of the money (same rules the database applies) ----
  const calc = useMemo(() => {
    if (!summary) return null
    const s = summary.sale
    let gross = 0
    let reqSum = 0
    let remainingBefore = 0
    for (const it of items) {
      const q = Math.min(num(it.cash_sale_item_id), Number(it.qty_remaining))
      gross += round2(q * Number(it.unit_price))
      reqSum += q
      remainingBefore += Number(it.qty_remaining)
    }
    gross = round2(gross)
    const fully = reqSum > 0 && remainingBefore - reqSum <= 0.0000001
    const prevDisc = priorReturns.reduce((a, r) => a + Number(r.discount_share || 0), 0)
    const prevAr = priorReturns.reduce((a, r) => a + Number(r.ar_credit || 0), 0)
    const disc = Number(s.discount_amount || 0)
    const total = Number(s.total || 0)
    const prevNet = priorReturns.reduce((a, r) => a + Number(r.net_amount || 0), 0)
    // limits for the discount taken back on THIS return (same rules as the database)
    const discLeft = Math.max(0, round2(disc - prevDisc))
    const dMax = round2(Math.min(discLeft, gross))
    const dMin = round2(Math.max(0, gross - Math.max(0, Number(s.net_total) - prevNet)))
    let calcD = 0
    if (disc > 0 && total > 0) calcD = round2((disc * gross) / total)
    calcD = round2(Math.min(Math.max(calcD, dMin), dMax))
    let d = calcD
    let dError = ""
    if (fully) {
      d = discLeft                       // the last return always takes back the whole remaining discount
    } else if (discMode === "custom") {
      d = round2(Number(discCustom) || 0)
      if (d < 0) dError = "Discount cannot be negative."
      else if (d > dMax + 0.004) dError = `Discount cannot be more than ${fmtMoney(dMax)}.`
      else if (d < dMin - 0.004) dError = `Discount cannot be less than ${fmtMoney(dMin)} - otherwise the refund would be more than the sale was worth.`
    }
    const net = round2(gross - d)
    const arOut = Math.max(0, round2(Number(s.net_total) - Number(s.amount_received) - prevAr))
    const ar = round2(Math.min(net, arOut))
    const cash = round2(net - ar)
    return { gross, d, net, ar, cash, fully, reqSum, discLeft, dMin, dMax, calcD, dError }
  }, [summary, qty, discMode, discCustom])

  const returnAll = () => {
    const next: Record<number, string> = {}
    for (const it of items) {
      if (Number(it.qty_remaining) > 0) next[it.cash_sale_item_id] = String(it.qty_remaining)
    }
    setQty(next)
    setDiscMode("calc")
    setError("")
  }

  const submit = async () => {
    if (busy || !summary) return
    setError("")
    if (!returnDate) { setError("Please choose a return date."); return }
    if (returnDate < sale.date) { setError(`Return date cannot be before the sale date (${sale.date}).`); return }

    const payload: { cash_sale_item_id: number; qty: number }[] = []
    for (const it of items) {
      const q = num(it.cash_sale_item_id)
      if (q <= 0) continue
      if (q > Number(it.qty_remaining) + 0.0000001) {
        setError(`"${itemLabels[it.cash_sale_item_id] || it.description || "Item"}": only ${fmtQty(it.qty_remaining)} can still be returned.`)
        return
      }
      payload.push({ cash_sale_item_id: it.cash_sale_item_id, qty: q })
    }
    if (payload.length === 0) { setError("Enter a quantity to return for at least one item."); return }
    if (calc && calc.dError) { setError(calc.dError); return }

    setBusy(true)
    const { data: { user } } = await supabase.auth.getUser()
    const { data, error: rpcError } = await supabase.rpc("create_cash_sale_item_return", {
      p_company_id: sale.company_id,
      p_sale_id: sale.id,
      p_return_date: returnDate,
      p_items: payload,
      p_bank_account_id: calc && calc.cash > 0 && bankId ? Number(bankId) : null,
      p_reference: "",
      p_notes: "",
      p_user_email: user?.email || "system",
      p_discount_adjustment: calc && !calc.fully && discMode === "custom" ? round2(Number(discCustom) || 0) : null,
    })

    if (rpcError) {
      setError(rpcError.message || "The return could not be completed. Nothing was changed.")
      setBusy(false)
      return
    }
    const result: any = data
    if (!result || !result.success) {
      setError("The return did not complete. Nothing was changed.")
      setBusy(false)
      return
    }
    // Leave 'busy' on: the caller reloads, so a second click can never post twice.
    onDone(result)
  }

  const nothingLeft = !!summary && !summary.totals?.can_return
  const canSubmit = !busy && !loading && !loadError && !!calc && calc.reqSum > 0 && !calc.dError

  return (
    <div
      onClick={() => { if (!busy) onClose() }}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 12 }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%", maxWidth: 760, maxHeight: "92vh", overflowY: "auto",
          background: "var(--card)", color: "var(--text)", border: "1px solid var(--border)",
          borderRadius: 14, boxShadow: "var(--shadow-lg)", padding: 20, fontFamily: "'Inter', sans-serif",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Return Cash Sale</h2>
            <p style={{ margin: "2px 0 0", fontSize: 13, color: "var(--text-muted)" }}>
              {sale.sale_no}{summary ? <> &middot; Net sale now PKR {fmtMoney(summary.totals.net_sale_after_returns)}</> : null}
            </p>
          </div>
          <button
            onClick={() => { if (!busy) onClose() }}
            disabled={busy}
            title="Close"
            style={{ background: "transparent", border: "none", cursor: busy ? "default" : "pointer", color: "var(--text-muted)", padding: 4 }}
          >
            <X size={18} />
          </button>
        </div>

        {loading && <div style={{ padding: 24, textAlign: "center", color: "var(--text-muted)" }}>Loading current figures...</div>}

        {!loading && loadError && (
          <div style={{ display: "flex", gap: 8, background: "color-mix(in srgb, var(--danger) 12%, transparent)", border: "1px solid var(--danger)", color: "var(--danger)", borderRadius: 10, padding: 12, fontSize: 13 }}>
            <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <div>{loadError}</div>
          </div>
        )}

        {!loading && summary && (
          <>
            {priorReturns.length > 0 && (
              <div style={{ background: "var(--bg-soft)", border: "1px solid var(--border)", borderRadius: 10, padding: 12, fontSize: 13, lineHeight: 1.5, marginBottom: 12 }}>
                <div style={{ display: "flex", gap: 6, alignItems: "center", fontWeight: 700, marginBottom: 4 }}>
                  <Info size={14} /> This sale already has returns - the quantities below are what is left.
                </div>
                {priorReturns.map((r: any) => (
                  <div key={r.id} style={{ color: "var(--text-muted)" }}>
                    {r.return_no} &middot; {r.return_date} &middot; {r.item_count} item{Number(r.item_count) === 1 ? "" : "s"} &middot; PKR {fmtMoney(r.net_amount)}
                  </div>
                ))}
              </div>
            )}

            {nothingLeft ? (
              <div style={{ background: "var(--bg-soft)", border: "1px solid var(--border)", borderRadius: 10, padding: 14, fontSize: 13 }}>
                Every item of this sale has already been returned. There is nothing left to return.
              </div>
            ) : (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
                  <div style={{ fontSize: 13, color: "var(--text-muted)" }}>
                    Enter the quantity coming back for each item, or return everything that is left.
                  </div>
                  <button
                    onClick={returnAll}
                    disabled={busy}
                    style={{ padding: "6px 12px", borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: "pointer", border: "1.5px solid var(--primary)", background: "transparent", color: "var(--primary)", fontFamily: "inherit" }}
                  >
                    Return all remaining
                  </button>
                </div>

                <div style={{ overflowX: "auto", border: "1px solid var(--border)", borderRadius: 10 }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 560 }}>
                    <thead>
                      <tr style={{ background: "var(--card-hover)" }}>
                        {["Item", "Sold", "Already returned", "Can return now", "Return qty", "Value"].map((h, i) => (
                          <th key={h} style={{ textAlign: i === 0 ? "left" : "right", padding: "8px 10px", fontSize: 10, fontWeight: 700, color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.04em", whiteSpace: "nowrap" }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {items.map((it: any) => {
                        const remaining = Number(it.qty_remaining)
                        const done = remaining <= 0
                        const q = Math.min(num(it.cash_sale_item_id), remaining)
                        const note = (it.returns || []).map((r: any) => `${fmtQty(r.qty)} on ${r.return_date} (${r.return_no})`).join(", ")
                        return (
                          <tr key={it.cash_sale_item_id} style={{ borderTop: "1px solid var(--border)", opacity: done ? 0.5 : 1 }}>
                            <td style={{ padding: "8px 10px", fontSize: 13 }}>
                              <div style={{ fontWeight: 600 }}>{itemLabels[it.cash_sale_item_id] || it.description || "Item"}</div>
                              {note && <div style={{ fontSize: 11, color: "var(--text-muted)" }}>Already returned: {note}</div>}
                              {done && <div style={{ fontSize: 11, color: "var(--text-muted)" }}>All returned</div>}
                            </td>
                            <td style={{ padding: "8px 10px", textAlign: "right", fontSize: 13, fontVariantNumeric: "tabular-nums" }}>{fmtQty(it.qty_sold)}</td>
                            <td style={{ padding: "8px 10px", textAlign: "right", fontSize: 13, fontVariantNumeric: "tabular-nums" }}>{fmtQty(it.qty_returned)}</td>
                            <td style={{ padding: "8px 10px", textAlign: "right", fontSize: 13, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{fmtQty(remaining)}</td>
                            <td style={{ padding: "6px 10px", textAlign: "right" }}>
                              <input
                                type="number" inputMode="decimal" min={0} step="any"
                                value={qty[it.cash_sale_item_id] ?? ""}
                                disabled={done || busy}
                                onChange={(e) => { setQty({ ...qty, [it.cash_sale_item_id]: e.target.value }); setDiscMode("calc"); setError("") }}
                                placeholder="0"
                                style={{ ...inp, width: 90, textAlign: "right", fontSize: 16 }}
                              />
                            </td>
                            <td style={{ padding: "8px 10px", textAlign: "right", fontSize: 13, fontVariantNumeric: "tabular-nums" }}>{q > 0 ? fmtMoney(round2(q * Number(it.unit_price))) : "-"}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                {calc && calc.reqSum > 0 && calc.discLeft > 0 && (
                  <div style={{ marginTop: 14, border: "1px solid var(--border)", borderRadius: 10, padding: 12 }}>
                    <label style={lbl}>Discount taken back on this return</label>
                    {calc.fully ? (
                      <div style={{ fontSize: 13 }}>
                        PKR {fmtMoney(calc.discLeft)} - this returns everything that is left, so the whole remaining discount is taken back.
                      </div>
                    ) : (
                      <>
                        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                          <input
                            type="number" inputMode="decimal" min={0} step="any"
                            value={discMode === "custom" ? discCustom : String(calc.calcD)}
                            disabled={busy}
                            onChange={(e) => { setDiscMode("custom"); setDiscCustom(e.target.value); setError("") }}
                            style={{ ...inp, width: 140, textAlign: "right", fontSize: 16 }}
                          />
                          {[
                            { label: "As calculated", on: () => setDiscMode("calc"), active: discMode === "calc" },
                            { label: "All remaining discount", on: () => { setDiscMode("custom"); setDiscCustom(String(calc.dMax)) }, active: discMode === "custom" && Math.abs((Number(discCustom) || 0) - calc.dMax) < 0.005 },
                            { label: "None", on: () => { setDiscMode("custom"); setDiscCustom(String(calc.dMin)) }, active: discMode === "custom" && Math.abs((Number(discCustom) || 0) - calc.dMin) < 0.005 },
                          ].map(b => (
                            <button
                              key={b.label} type="button" onClick={b.on} disabled={busy}
                              style={{ padding: "6px 10px", borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "inherit",
                                border: "1.5px solid " + (b.active ? "var(--primary)" : "var(--border)"),
                                background: b.active ? "color-mix(in srgb, var(--primary) 12%, transparent)" : "transparent",
                                color: b.active ? "var(--primary)" : "var(--text-muted)" }}
                            >{b.label}</button>
                          ))}
                        </div>
                        <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 6 }}>
                          Discount left on the sale: PKR {fmtMoney(calc.discLeft)}. A higher discount taken back means a smaller refund.
                          {calc.dMin > 0 ? ` Minimum here: PKR ${fmtMoney(calc.dMin)} (so the refund is never more than the sale was worth).` : ""}
                        </div>
                        {calc.dError && <div style={{ fontSize: 12, color: "var(--danger)", marginTop: 4 }}>{calc.dError}</div>}
                      </>
                    )}
                  </div>
                )}

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12, marginTop: 14 }}>
                  <div>
                    <label style={lbl}>Return date</label>
                    <input type="date" value={returnDate} min={sale.date} onChange={(e) => setReturnDate(e.target.value)} disabled={busy} style={inp} />
                  </div>
                  {calc && calc.cash > 0 && (
                    <div>
                      <label style={lbl}>Refund paid from</label>
                      <select value={bankId} onChange={(e) => setBankId(e.target.value)} disabled={busy} style={inp}>
                        <option value="">Cash (default account)</option>
                        {bankAccounts.map(b => (
                          <option key={b.id} value={b.id}>{b.bank_name}{b.account_number ? ` - ${b.account_number}` : ""}</option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                {calc && calc.reqSum > 0 && (
                  <div style={{ marginTop: 14, background: "var(--bg-soft)", border: "1px solid var(--border)", borderRadius: 10, padding: 12, fontSize: 13, lineHeight: 1.7 }}>
                    <div style={{ display: "flex", justifyContent: "space-between" }}><span>Value of returned goods</span><b style={{ fontVariantNumeric: "tabular-nums" }}>PKR {fmtMoney(calc.gross)}</b></div>
                    {calc.d > 0 && <div style={{ display: "flex", justifyContent: "space-between", color: "var(--text-muted)" }}><span>Less: discount share</span><span style={{ fontVariantNumeric: "tabular-nums" }}>PKR {fmtMoney(calc.d)}</span></div>}
                    <div style={{ display: "flex", justifyContent: "space-between", borderTop: "1px solid var(--border)", marginTop: 4, paddingTop: 4 }}><span>Net return</span><b style={{ fontVariantNumeric: "tabular-nums" }}>PKR {fmtMoney(calc.net)}</b></div>
                    {calc.ar > 0 && <div style={{ display: "flex", justifyContent: "space-between" }}><span>Reduces what the customer still owes</span><b style={{ fontVariantNumeric: "tabular-nums" }}>PKR {fmtMoney(calc.ar)}</b></div>}
                    {calc.cash > 0 && <div style={{ display: "flex", justifyContent: "space-between", color: "var(--danger)" }}><span>Refund to customer</span><b style={{ fontVariantNumeric: "tabular-nums" }}>PKR {fmtMoney(calc.cash)}</b></div>}
                    <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
                      {calc.fully ? "This takes back everything that is left on the sale. " : ""}
                      Stock returns at the original cost. Amounts are confirmed by the system when you save.
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {error && (
          <div style={{ marginTop: 14, display: "flex", gap: 8, alignItems: "flex-start", background: "color-mix(in srgb, var(--danger) 12%, transparent)", border: "1px solid var(--danger)", color: "var(--danger)", borderRadius: 10, padding: 12, fontSize: 13 }}>
            <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <div style={{ whiteSpace: "pre-wrap", lineHeight: 1.5 }}>{error}</div>
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
          <button
            onClick={onClose}
            disabled={busy}
            style={{ padding: "8px 16px", borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: busy ? "default" : "pointer", border: "1.5px solid var(--border)", background: "transparent", color: "var(--text-muted)", fontFamily: "inherit" }}
          >
            {nothingLeft ? "Close" : "Cancel"}
          </button>
          {!nothingLeft && (
            <button
              onClick={submit}
              disabled={!canSubmit}
              style={{ padding: "8px 16px", borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: canSubmit ? "pointer" : "default", border: "none", background: canSubmit ? "var(--danger)" : "var(--border)", color: "var(--primary-text)", fontFamily: "inherit" }}
            >
              {busy ? "Returning..." : calc?.fully ? "Return all remaining" : "Return selected items"}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
