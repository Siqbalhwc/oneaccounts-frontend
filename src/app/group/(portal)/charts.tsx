"use client"

import { fmtCompact } from "@/lib/money"

// Monthly profit bars (no chart library).
export function ProfitChart({ data }: { data: { month: string; profit: number }[] }) {
  if (data.length === 0) return <div className="gp-muted" style={{ fontSize: 13 }}>No months in this period.</div>
  const W = 720, H = 220, padL = 8, padR = 8, padT = 22, padB = 28
  const maxAbs = Math.max(1, ...data.map(d => Math.abs(d.profit)))
  const hasNeg = data.some(d => d.profit < 0)
  const hasPos = data.some(d => d.profit > 0)
  const innerH = H - padT - padB
  const zeroY = padT + (hasNeg && hasPos ? innerH / 2 : hasNeg ? 0 : innerH)
  const scale = (hasNeg && hasPos ? innerH / 2 : innerH) / maxAbs
  const slot = (W - padL - padR) / data.length
  const barW = Math.min(46, slot * 0.62)
  const showVals = data.length <= 13
  // long periods: show only every few month names so they never overlap
  const labelStep = Math.max(1, Math.ceil(46 / slot))
  return (
    <div className="gp-chartwrap"><svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label="Monthly profit">
      <line x1={padL} x2={W - padR} y1={zeroY} y2={zeroY} style={{ stroke: "var(--border-strong, var(--border))" }} strokeWidth={1} />
      {data.map((d, i) => {
        const h = Math.abs(d.profit) * scale
        const x = padL + slot * i + (slot - barW) / 2
        const y = d.profit >= 0 ? zeroY - h : zeroY
        return (
          <g key={i}>
            <rect x={x} y={y} width={barW} height={Math.max(h, d.profit === 0 ? 0 : 1)} rx={3}
              style={{ fill: d.profit >= 0 ? "var(--success)" : "var(--danger)" }} />
            {showVals && (
              <text x={x + barW / 2} y={d.profit >= 0 ? y - 5 : y + h + 12} textAnchor="middle" fontSize={11}
                style={{ fill: "var(--text)" }}>{fmtCompact(d.profit)}</text>
            )}
            {i % labelStep === 0 && (
              <text x={x + barW / 2} y={H - 8} textAnchor="middle" fontSize={11} style={{ fill: "var(--text-muted)" }}>{d.month}</text>
            )}
          </g>
        )
      })}
    </svg></div>
  )
}

// Revenue / Expenses / Profit for each company side by side.
export function CompareChart({ items }: { items: { name: string; revenue: number; expenses: number; profit: number }[] }) {
  if (items.length === 0) return null
  const W = 720, H = 250, padL = 8, padR = 8, padT = 26, padB = 34
  const maxPos = Math.max(1, ...items.flatMap(i => [i.revenue, i.expenses, Math.max(i.profit, 0)]))
  const maxNeg = Math.max(0, ...items.map(i => (i.profit < 0 ? -i.profit : 0)))
  const innerH = H - padT - padB
  const scale = innerH / (maxPos + maxNeg * 1.25)
  const zeroY = padT + maxPos * scale
  const scaleUp = scale
  const scaleDown = scale
  const slot = (W - padL - padR) / items.length
  const barW = Math.min(34, (slot * 0.78) / 3)
  const series: { key: "revenue" | "expenses" | "profit"; color: string }[] = [
    { key: "revenue", color: "var(--primary)" },
    { key: "expenses", color: "var(--kpi-warn, var(--warning))" },
    { key: "profit", color: "var(--success)" },
  ]
  return (
    <div>
      <div className="gp-chartwrap"><svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label="Revenue, expenses and profit by company">
        <line x1={padL} x2={W - padR} y1={zeroY} y2={zeroY} style={{ stroke: "var(--border-strong, var(--border))" }} strokeWidth={1} />
        {items.map((it, i) => {
          const gx = padL + slot * i + (slot - barW * 3 - 8) / 2
          return (
            <g key={i}>
              {series.map((s, k) => {
                const v = it[s.key]
                const h = Math.abs(v) * (v >= 0 ? scaleUp : scaleDown)
                const x = gx + k * (barW + 4)
                const y = v >= 0 ? zeroY - h : zeroY
                const fill = s.key === "profit" && v < 0 ? "var(--danger)" : s.color
                return (
                  <g key={s.key}>
                    <rect x={x} y={y} width={barW} height={Math.max(h, v === 0 ? 0 : 1)} rx={3} style={{ fill }} />
                    <text x={x + barW / 2} y={v >= 0 ? y - 5 : y + h + 12} textAnchor="middle" fontSize={10.5} style={{ fill: "var(--text)" }}>{fmtCompact(v)}</text>
                  </g>
                )
              })}
              <text x={padL + slot * i + slot / 2} y={H - 10} textAnchor="middle" fontSize={12} fontWeight={700} style={{ fill: "var(--text)" }}>{it.name}</text>
            </g>
          )
        })}
      </svg></div>
      <div className="gp-legend">
        <span><i style={{ background: "var(--primary)" }} />Revenue</span>
        <span><i style={{ background: "var(--kpi-warn, var(--warning))" }} />Expenses</span>
        <span><i style={{ background: "var(--success)" }} />Profit</span>
      </div>
    </div>
  )
}
