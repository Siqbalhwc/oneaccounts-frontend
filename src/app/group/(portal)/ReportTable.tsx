"use client"

import type { Report, ReportRow } from "@/lib/portalReports"
import { isBalanced } from "@/lib/portalReports"
import { fmtMoney } from "@/lib/money"
import { CheckCircle2, XCircle } from "lucide-react"

const CLASS: Record<ReportRow["kind"], string> = {
  section: "sec", group: "grp", line: "line", subtotal: "sub", total: "tot", grand: "gr", percent: "pct", check: "tot",
}

function Cell({ row, v }: { row: ReportRow; v: number }) {
  if (row.kind === "section") return null
  if (row.kind === "percent") return <>{v.toFixed(1)}%</>
  if (v === 0 && (row.kind === "line" || row.kind === "group")) return <span className="gp-dash">&ndash;</span>
  return <span className={v < 0 ? "gp-neg" : ""}>{fmtMoney(v)}</span>
}

export default function ReportTable({ report }: { report: Report }) {
  const multi = report.columns.length > 1
  return (
    <div>
      <div className="gp-scroll-y">
        <table className="gp-rt">
          <thead>
            <tr>
              <th>Amounts in PKR</th>
              {report.columns.map(c => <th key={c.id}>{c.name}</th>)}
              {multi && <th className="combined">Combined</th>}
            </tr>
          </thead>
          <tbody>
            {report.rows.map((row, i) => (
              <tr key={i} className={CLASS[row.kind]}>
                <td className="lbl" colSpan={row.kind === "section" ? report.columns.length + (multi ? 2 : 1) : 1}>
                  {row.kind === "line" && row.code && <span className="code">{row.code}</span>}
                  {row.label}
                </td>
                {row.kind !== "section" && row.values.map((v, k) => (
                  <td key={k} className="num"><Cell row={row} v={v} /></td>
                ))}
                {row.kind !== "section" && multi && <td className="num combined"><Cell row={row} v={row.total} /></td>}
              </tr>
            ))}
            {report.kind === "bs" && report.difference && (
              <tr className="tot">
                <td className="lbl">Balance check (assets minus liabilities &amp; equity)</td>
                {report.difference.map((d, k) => (
                  <td key={k} className="num">
                    {isBalanced(d)
                      ? <span className="gp-badge gp-badge-ok"><CheckCircle2 size={13} /> Balanced</span>
                      : <span className="gp-badge gp-badge-bad"><XCircle size={13} /> {fmtMoney(d)}</span>}
                  </td>
                ))}
                {multi && (
                  <td className="num combined">
                    {isBalanced(report.differenceTotal ?? 0)
                      ? <span className="gp-badge gp-badge-ok"><CheckCircle2 size={13} /> Balanced</span>
                      : <span className="gp-badge gp-badge-bad"><XCircle size={13} /> {fmtMoney(report.differenceTotal ?? 0)}</span>}
                  </td>
                )}
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {report.notes.map((n, i) => <div key={i} className="gp-muted" style={{ fontSize: 12, marginTop: 10 }}>{n}</div>)}
    </div>
  )
}
