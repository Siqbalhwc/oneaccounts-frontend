"use client"

// Lines of a recurring plan / prepared invoice. Same fields as the normal invoice screen:
// description, quantity, rate, (project for NGOs), (tax when the tax feature is on).
// Wide screens (1000px and up): one table - a single header row and one aligned row per line,
// numbers right-aligned. Phones and small windows: every line is a small card with its own labels.

import { Plus, Trash2 } from "lucide-react"
import EntityPicker from "@/components/entity-picker/EntityPicker"
import CurrencyTag from "@/components/CurrencyTag"
import { fmtMoney } from "@/lib/money"
import { lineNet, lineTax, planTotals, type PlanLine } from "@/lib/recurringShared"

export type LineState = {
  description: string
  qty: string
  unit_price: string
  project_id: number | null
  donor_id: number | null
  tax_code_id: string | null
  tax_rate: number
}

export type TaxCodeOpt = { id: string | number; code: string; rate: number; tax_category_code?: string } // STAGE-A
export type ProjectOpt = { id: number; name: string; donor_id: number | null }

export const blankLine = (): LineState => ({
  description: "",
  qty: "1",
  unit_price: "",
  project_id: null,
  donor_id: null,
  tax_code_id: null,
  tax_rate: 0,
})

// Rates show with at least 2 decimals (5000 -> 5000.00, 1250.5 -> 1250.50); more are kept up to 4.
export function fmtRateInput(n: number): string {
  if (!Number.isFinite(n)) return ""
  const s = String(Math.round(n * 10000) / 10000)
  const dec = s.includes(".") ? s.split(".")[1].length : 0
  return n.toFixed(Math.max(2, Math.min(dec, 4)))
}

export function linesFromPlan(items: PlanLine[]): LineState[] {
  if (!items || items.length === 0) return [blankLine()]
  return items.map(i => ({
    description: i.description,
    qty: String(i.qty),
    unit_price: fmtRateInput(Number(i.unit_price)),
    project_id: i.project_id,
    donor_id: i.donor_id,
    tax_code_id: i.tax_code_id,
    tax_rate: i.tax_rate,
  }))
}

export function linesToPayload(lines: LineState[]) {
  return lines.map(l => ({
    description: l.description.trim(),
    qty: Number(l.qty),
    unit_price: Number(l.unit_price),
    project_id: l.project_id,
    tax_code_id: l.tax_code_id,
  }))
}

function asPlanLines(lines: LineState[]): PlanLine[] {
  return lines.map(l => ({
    description: l.description,
    qty: Number(l.qty) || 0,
    unit_price: Number(l.unit_price) || 0,
    project_id: l.project_id,
    donor_id: l.donor_id,
    tax_code_id: l.tax_code_id,
    tax_rate: l.tax_rate,
  }))
}

const num = (v: string) => v.replace(/[^0-9.]/g, "").replace(/(\..*)\./g, "$1")

export default function LinesEditor({
  lines,
  onChange,
  isNGO,
  taxOn,
  taxCodes,
  projects,
}: {
  lines: LineState[]
  onChange: (next: LineState[]) => void
  isNGO: boolean
  taxOn: boolean
  taxCodes: TaxCodeOpt[]
  projects: ProjectOpt[]
}) {
  const setLine = (i: number, patch: Partial<LineState>) =>
    onChange(lines.map((l, idx) => (idx === i ? { ...l, ...patch } : l)))

  const pl = asPlanLines(lines)
  const totals = planTotals(pl, taxOn)

  // Column widths of the wide-screen table (the header row and every line row share them).
  const cols = [
    "minmax(160px, 1fr)",
    isNGO ? "190px" : null,
    "84px",
    "120px",
    taxOn ? "130px" : null,
    "120px",
    taxOn ? "100px" : null,
    "36px",
  ].filter(Boolean).join(" ")

  return (
    <div className="rl-wrap" style={{ ["--rl-cols" as any]: cols }}>
      <style>{`
        .rl-wrap { display: flex; flex-direction: column; gap: 10px; }
        .rl-table { display: flex; flex-direction: column; gap: 10px; }
        .rl-head { display: none; }
        .rl-row { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 12px; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
        .rl-span2 { grid-column: 1 / -1; }
        .rl-m { display: block; font-size: 10px; font-weight: 700; text-transform: uppercase; color: var(--text-muted); margin-bottom: 4px; }
        .rl-in { width: 100%; height: 38px; border: 1.5px solid var(--border); border-radius: 8px; padding: 0 10px; font-size: 13px; font-family: inherit; background: var(--card); color: var(--text); outline: none; box-sizing: border-box; }
        .rl-in:focus { border-color: var(--primary); }
        .rl-num { text-align: right; font-variant-numeric: tabular-nums; }
        .rl-amt { height: 38px; display: flex; align-items: center; justify-content: flex-end; font-weight: 700; font-size: 13px; font-variant-numeric: tabular-nums; color: var(--text); }
        .rl-amt.rl-tax { font-weight: 500; font-size: 12px; color: var(--text-muted); }
        .rl-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
        .rl-no { font-size: 11px; font-weight: 700; color: var(--text-muted); }
        .rl-del { display: none; align-items: center; justify-content: center; }
        .rl-del button { background: none; border: none; cursor: pointer; color: #EF4444; display: flex; align-items: center; justify-content: center; height: 34px; width: 34px; border-radius: 8px; padding: 0; }
        .rl-del button:hover { background: var(--card-hover); }
        .rl-totals { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px; display: flex; flex-direction: column; gap: 4px; align-items: flex-end; font-variant-numeric: tabular-nums; }
        .rl-totals-row { display: flex; justify-content: space-between; gap: 24px; min-width: 240px; font-size: 12px; color: var(--text-muted); }
        .rl-totals-grand { font-size: 16px; font-weight: 800; color: var(--text); }
        @media (min-width: 1000px) {
          .rl-table { gap: 0; background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 0 12px 4px; }
          .rl-head { display: grid; grid-template-columns: var(--rl-cols); gap: 8px; padding: 10px 0 8px; border-bottom: 2px solid var(--border); font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--text-muted); align-items: end; }
          .rl-head .r { text-align: right; }
          .rl-row { grid-template-columns: var(--rl-cols); gap: 8px; padding: 8px 0; border: 0; border-bottom: 1px solid var(--border); border-radius: 0; background: transparent; align-items: center; }
          .rl-row:last-child { border-bottom: 0; }
          .rl-span2 { grid-column: auto; }
          .rl-m, .rl-top { display: none; }
          .rl-del { display: flex; }
        }
      `}</style>

      <div className="rl-table">
        <div className="rl-head">
          <span>Description</span>
          {isNGO && <span>Project</span>}
          <span className="r">Qty</span>
          <span className="r">Rate</span>
          {taxOn && <span>Tax</span>}
          <span className="r">Amount</span>
          {taxOn && <span className="r">Tax Amt</span>}
          <span />
        </div>

        {lines.map((l, i) => {
          const pline = pl[i]
          const net = lineNet(pline)
          const tax = lineTax(pline, taxOn)
          const removeLine = () => onChange(lines.filter((_, idx) => idx !== i))
          return (
            <div className="rl-row" key={i}>
              <div className="rl-top rl-span2">
                <span className="rl-no">Line {i + 1}</span>
                {lines.length > 1 && (
                  <button type="button" className="oa-btn oa-btn-outline" style={{ padding: "4px 8px" }} onClick={removeLine} title="Remove this line">
                    <Trash2 size={14} />
                  </button>
                )}
              </div>

              <div className="rl-span2">
                <label className="rl-m">Description</label>
                <input className="rl-in" value={l.description} maxLength={300} onChange={e => setLine(i, { description: e.target.value })} placeholder="e.g. Monthly membership fee" />
              </div>

              {isNGO && (
                <div className="rl-span2">
                  <label className="rl-m">Project</label>
                  <EntityPicker
                    entityType="project"
                    value={projects.find(p => p.id === l.project_id) || null}
                    onChange={(record) => {
                      const pid = record ? Number(record.id) : null
                      const donor = pid ? projects.find(p => p.id === pid)?.donor_id ?? null : null
                      setLine(i, { project_id: pid, donor_id: donor })
                    }}
                    placeholder="— Select Project —"
                    compact
                    allowCreate={false}
                    allowedIds={projects.map(p => p.id)}
                  />
                </div>
              )}

              <div>
                <label className="rl-m">Qty</label>
                <input className="rl-in rl-num" inputMode="decimal" value={l.qty} onChange={e => setLine(i, { qty: num(e.target.value) })} />
              </div>
              <div>
                <label className="rl-m">Rate</label>
                <input className="rl-in rl-num" inputMode="decimal" value={l.unit_price} onChange={e => setLine(i, { unit_price: num(e.target.value) })} onBlur={() => { if (l.unit_price !== "" && Number.isFinite(Number(l.unit_price))) setLine(i, { unit_price: fmtRateInput(Number(l.unit_price)) }) }} placeholder="0.00" />
              </div>
              {taxOn && (
                <div className="rl-span2">
                  <label className="rl-m">Tax</label>
                  <select
                    className="rl-in"
                    value={l.tax_code_id || ""}
                    onChange={e => {
                      const tc = taxCodes.find(t => String(t.id) === e.target.value)
                      setLine(i, { tax_code_id: tc ? String(tc.id) : null, tax_rate: tc ? Number(tc.rate) || 0 : 0 })
                    }}
                  >
                    <option value="">No Tax</option>
                    {taxCodes.filter(t => t.tax_category_code !== "wht" || String(t.id) === String(l.tax_code_id)).map(t => (
                      <option key={String(t.id)} value={String(t.id)}>{t.code} ({t.rate}%)</option>
                    ))}
                  </select>
                </div>
              )}
              <div className={taxOn ? "" : "rl-span2"}>
                <label className="rl-m">Amount</label>
                <div className="rl-amt">{fmtMoney(net)}</div>
              </div>
              {taxOn && (
                <div>
                  <label className="rl-m">Tax Amt</label>
                  <div className="rl-amt rl-tax">{tax > 0 ? fmtMoney(tax) : "—"}</div>
                </div>
              )}
              <div className="rl-del">
                {lines.length > 1 && (
                  <button type="button" onClick={removeLine} title="Remove this line" aria-label={`Remove line ${i + 1}`}>
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      <div>
        <button type="button" className="oa-btn" onClick={() => onChange([...lines, blankLine()])}><Plus size={16} /> Add line</button>
      </div>

      <div className="rl-totals">
        {taxOn && totals.tax > 0 && (
          <>
            <div className="rl-totals-row"><span>Amount</span><span>{fmtMoney(totals.net)}</span></div>
            <div className="rl-totals-row"><span>Tax</span><span>{fmtMoney(totals.tax)}</span></div>
          </>
        )}
        <div className="rl-totals-row rl-totals-grand"><span>Total</span><span><CurrencyTag size={12} />{fmtMoney(totals.gross)}</span></div>
      </div>
    </div>
  )
}
