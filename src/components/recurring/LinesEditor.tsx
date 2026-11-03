"use client"

// Lines of a recurring plan / prepared invoice. Same fields as the normal invoice screen:
// description, quantity, rate, (project for NGOs), (tax when the tax feature is on).
// Phone first: every line is a small card; on wide screens the fields sit in one row.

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

export type TaxCodeOpt = { id: string | number; code: string; rate: number }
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

  return (
    <div className="rb-lines">
      <style>{`
        .rb-lines { display: flex; flex-direction: column; gap: 10px; }
        .rb-line { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 12px; display: grid; gap: 10px; }
        .rb-line-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
        .rb-lbl { display: block; font-size: 10px; font-weight: 700; text-transform: uppercase; color: var(--text-muted); margin-bottom: 4px; }
        .rb-in { width: 100%; height: 38px; border: 1.5px solid var(--border); border-radius: 8px; padding: 0 10px; font-size: 13px; background: var(--card); color: var(--text); outline: none; box-sizing: border-box; }
        .rb-in:focus { border-color: var(--primary); }
        .rb-num { text-align: right; font-variant-numeric: tabular-nums; }
        .rb-amt { height: 38px; display: flex; align-items: center; justify-content: flex-end; font-weight: 700; font-size: 13px; font-variant-numeric: tabular-nums; color: var(--text); }
        .rb-line-top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
        .rb-line-no { font-size: 11px; font-weight: 700; color: var(--text-muted); }
        .rb-totals { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px; display: flex; flex-direction: column; gap: 4px; align-items: flex-end; font-variant-numeric: tabular-nums; }
        .rb-totals-row { display: flex; justify-content: space-between; gap: 24px; min-width: 220px; font-size: 12px; color: var(--text-muted); }
        .rb-totals-grand { font-size: 16px; font-weight: 800; color: var(--text); }
        @media (min-width: 700px) {
          .rb-line-grid { grid-template-columns: 110px 140px minmax(0, 1fr); }
          .rb-line-grid.rb-has-tax { grid-template-columns: 110px 140px minmax(0, 1fr) 150px 130px; }
        }
      `}</style>

      {lines.map((l, i) => {
        const pline = pl[i]
        const net = lineNet(pline)
        const tax = lineTax(pline, taxOn)
        return (
          <div className="rb-line" key={i}>
            <div className="rb-line-top">
              <span className="rb-line-no">Line {i + 1}</span>
              {lines.length > 1 && (
                <button type="button" className="oa-btn oa-btn-outline" style={{ padding: "4px 8px" }} onClick={() => onChange(lines.filter((_, idx) => idx !== i))} title="Remove this line">
                  <Trash2 size={14} />
                </button>
              )}
            </div>

            <div>
              <label className="rb-lbl">Description</label>
              <input className="rb-in" value={l.description} maxLength={300} onChange={e => setLine(i, { description: e.target.value })} placeholder="e.g. Monthly membership fee" />
            </div>

            {isNGO && (
              <div>
                <label className="rb-lbl">Project</label>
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

            <div className={`rb-line-grid${taxOn ? " rb-has-tax" : ""}`}>
              <div>
                <label className="rb-lbl">Qty</label>
                <input className="rb-in rb-num" inputMode="decimal" value={l.qty} onChange={e => setLine(i, { qty: num(e.target.value) })} />
              </div>
              <div>
                <label className="rb-lbl">Rate</label>
                <input className="rb-in rb-num" inputMode="decimal" value={l.unit_price} onChange={e => setLine(i, { unit_price: num(e.target.value) })} onBlur={() => { if (l.unit_price !== "" && Number.isFinite(Number(l.unit_price))) setLine(i, { unit_price: fmtRateInput(Number(l.unit_price)) }) }} placeholder="0.00" />
              </div>
              {taxOn ? (
                <div>
                  <label className="rb-lbl">Tax</label>
                  <select
                    className="rb-in"
                    value={l.tax_code_id || ""}
                    onChange={e => {
                      const tc = taxCodes.find(t => String(t.id) === e.target.value)
                      setLine(i, { tax_code_id: tc ? String(tc.id) : null, tax_rate: tc ? Number(tc.rate) || 0 : 0 })
                    }}
                  >
                    <option value="">No Tax</option>
                    {taxCodes.map(t => (
                      <option key={String(t.id)} value={String(t.id)}>{t.code} ({t.rate}%)</option>
                    ))}
                  </select>
                </div>
              ) : <div style={{ display: "none" }} />}
              <div>
                <label className="rb-lbl">Amount</label>
                <div className="rb-amt">{fmtMoney(net)}</div>
              </div>
              {taxOn && (
                <div>
                  <label className="rb-lbl">Tax Amt</label>
                  <div className="rb-amt">{tax > 0 ? fmtMoney(tax) : "—"}</div>
                </div>
              )}
            </div>
          </div>
        )
      })}

      <div>
        <button type="button" className="oa-btn" onClick={() => onChange([...lines, blankLine()])}><Plus size={16} /> Add line</button>
      </div>

      <div className="rb-totals">
        {taxOn && totals.tax > 0 && (
          <>
            <div className="rb-totals-row"><span>Amount</span><span>{fmtMoney(totals.net)}</span></div>
            <div className="rb-totals-row"><span>Tax</span><span>{fmtMoney(totals.tax)}</span></div>
          </>
        )}
        <div className="rb-totals-row rb-totals-grand"><span>Total</span><span><CurrencyTag size={12} />{fmtMoney(totals.gross)}</span></div>
      </div>
    </div>
  )
}
