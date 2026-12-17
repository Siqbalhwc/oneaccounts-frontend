"use client"

// Shared pieces of the Sales Order screens (list, form, detail).
// Colours come only from the theme variables, so every theme works.

// Status shown to the user: the stored status (Draft / Confirmed / Cancelled)
// combined with how much of the order has been invoiced.
export function soDisplayStatus(status: string, progress?: string | null): string {
  if (status === "Cancelled") return "Cancelled"
  if (status === "Draft") return "Draft"
  if (progress === "Fully invoiced") return "Invoiced"
  if (progress === "Partly invoiced") return "Partly invoiced"
  return "Confirmed"
}

const TONES: Record<string, { bg: string; fg: string }> = {
  "Draft":           { bg: "var(--bg-soft)",      fg: "var(--text-muted)" },
  "Confirmed":       { bg: "var(--primary-bg)",   fg: "var(--primary)" },
  "Partly invoiced": { bg: "var(--warning-bg)",   fg: "var(--warning)" },
  "Invoiced":        { bg: "var(--success-bg)",   fg: "var(--success)" },
  "Cancelled":       { bg: "var(--danger-bg)",    fg: "var(--danger)" },
}

export function SoStatusPill({ label }: { label: string }) {
  const t = TONES[label] || TONES["Draft"]
  return (
    <span style={{
      display: "inline-block", padding: "3px 10px", borderRadius: 999, fontSize: 11, fontWeight: 700,
      background: t.bg, color: t.fg, border: "1px solid var(--border)", whiteSpace: "nowrap",
    }}>{label}</span>
  )
}

export const SO_CSS = `
  .so-page { --so-pad: 24px; padding: var(--so-pad); background: var(--bg); min-height: 100vh; color: var(--text); font-family: inherit; width: 100%; box-sizing: border-box; overflow-wrap: break-word; }
  .so-shell { width: 100%; max-width: none; margin: 0 auto; }
  .so-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
  .so-title { font-size: 20px; font-weight: 800; margin: 0; color: var(--text); }
  .so-sub { font-size: 12px; color: var(--text-muted); margin: 2px 0 0; }
  .so-card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 16px 18px; box-shadow: var(--shadow-sm); margin-bottom: 14px; min-width: 0; }
  .so-card h3 { font-size: 14px; font-weight: 700; margin: 0 0 12px; color: var(--text); }
  .so-label { display: block; font-size: 10px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--text-muted); margin-bottom: 4px; }
  .so-input, .so-select, .so-textarea {
    width: 100%; box-sizing: border-box; height: 38px; border: 1.5px solid var(--border); border-radius: 8px;
    padding: 0 12px; font-size: 13px; font-family: inherit; background: var(--bg); color: var(--text); outline: none;
  }
  .so-textarea { height: auto; min-height: 64px; padding: 8px 12px; resize: vertical; }
  .so-input:focus, .so-select:focus, .so-textarea:focus { border-color: var(--primary); }
  .so-input:disabled, .so-select:disabled { opacity: .6; cursor: not-allowed; }
  .so-num { text-align: right; font-variant-numeric: tabular-nums; }
  .so-grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  .so-grid3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
  .so-cols { display: grid; grid-template-columns: minmax(0, 1fr) clamp(320px, 27vw, 440px); gap: 16px; align-items: start; }
  .so-side { position: sticky; top: 12px; }
  @media (min-width: 1181px) { .so-side { max-height: calc(100vh - 24px); overflow-y: auto; scrollbar-width: thin; padding-right: 2px; } }
  .so-btn {
    display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 8px 14px; border-radius: 8px;
    font-size: 13px; font-weight: 600; cursor: pointer; border: 1.5px solid var(--border); background: transparent;
    color: var(--text); font-family: inherit; white-space: nowrap; min-height: 38px; text-decoration: none;
  }
  .so-btn:hover { background: var(--card-hover); }
  .so-btn:disabled { opacity: .55; cursor: not-allowed; }
  .so-btn-primary { background: var(--primary-solid, var(--primary)); color: var(--primary-text); border-color: var(--primary-solid, var(--primary)); }
  .so-btn-primary:hover { filter: brightness(0.92); }
  .so-btn-danger { color: var(--danger); border-color: var(--danger); }
  .so-btn-block { width: 100%; }
  .so-alert { padding: 10px 12px; border-radius: 8px; font-size: 13px; margin-bottom: 12px; border: 1px solid var(--border); }
  .so-alert-err { background: var(--danger-bg); color: var(--danger); border-color: var(--danger); }
  .so-alert-ok { background: var(--success-bg); color: var(--success); border-color: var(--success); }
  .so-alert-warn { background: var(--warning-bg); color: var(--warning); border-color: var(--warning); }
  .so-table { width: 100%; border-collapse: collapse; font-size: 13px; }
  .so-table th { text-align: left; font-size: 10px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--text-muted); padding: 8px 10px; border-bottom: 1px solid var(--border); white-space: nowrap; }
  .so-table td { padding: 10px; border-bottom: 1px solid var(--border); vertical-align: middle; }
  .so-table tr:last-child td { border-bottom: none; }
  .so-table .r { text-align: right; font-variant-numeric: tabular-nums; }
  .so-link { color: var(--primary); font-weight: 700; text-decoration: none; cursor: pointer; background: none; border: none; padding: 0; font-family: inherit; font-size: inherit; }
  .so-link:hover { text-decoration: underline; }
  .so-row { display: flex; justify-content: space-between; gap: 8px; font-size: 13px; padding: 4px 0; }
  .so-row.total { font-size: 16px; font-weight: 800; border-top: 1px solid var(--border); margin-top: 6px; padding-top: 10px; }
  .so-muted { color: var(--text-muted); }
  .so-cards { display: none; }
  .so-mobilebar { display: none; }
  .so-dd { position: absolute; top: calc(100% + 4px); left: 0; right: 0; background: var(--card); border: 1.5px solid var(--border); border-radius: 10px; max-height: 240px; overflow-y: auto; z-index: 60; box-shadow: var(--shadow-lg); }
  .so-dd-item { padding: 8px 12px; cursor: pointer; border-bottom: 1px solid var(--border); font-size: 13px; display: flex; justify-content: space-between; gap: 8px; }
  .so-dd-item:last-child { border-bottom: none; }
  .so-dd-item:hover { background: var(--card-hover); }
  .so-line { border: 1px solid var(--border); border-radius: 10px; padding: 10px; margin-bottom: 10px; background: var(--card-alt); }
  .so-line-grid { display: grid; grid-template-columns: minmax(0, 2.2fr) 90px 120px 150px 130px 120px 34px; gap: 8px; align-items: end; }
  .so-line-grid.notax { grid-template-columns: minmax(0, 2.4fr) 90px 120px 150px 120px 34px; }
  .so-steps { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
  .so-step { font-size: 11px; font-weight: 700; padding: 4px 10px; border: 1px solid var(--border); border-radius: 999px; color: var(--text-muted); background: transparent; }
  .so-step.on { background: var(--primary-bg); color: var(--primary); border-color: var(--primary); }
  @media (max-width: 1180px) {
    .so-cols { grid-template-columns: minmax(0, 1fr); }
    .so-side { position: static; max-height: none; overflow: visible; }
    .so-actions-desktop { display: none !important; }
    .so-mobilebar { display: flex; gap: 8px; position: sticky; bottom: 0; z-index: 40; background: var(--card); border-top: 1px solid var(--border); padding: 10px var(--so-pad); padding-bottom: calc(10px + env(safe-area-inset-bottom, 0px)); margin: 0 calc(var(--so-pad) * -1) calc(var(--so-pad) * -1); }
    .so-mobilebar .so-btn { flex: 1; max-width: 280px; }
  }
  @media (max-width: 960px) {
    .so-page { --so-pad: 16px; }
    .so-line-grid, .so-line-grid.notax { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .so-line-grid .so-span2 { grid-column: span 2; }
  }
  @media (max-width: 720px) {
    .so-page { --so-pad: 12px; }
    .so-tablewrap { display: none; }
    .so-cards { display: block; }
    .so-grid2, .so-grid3 { grid-template-columns: minmax(0, 1fr); }
    .so-input, .so-select, .so-textarea { font-size: 16px; }
    .so-btn { min-height: 42px; }
    .so-card { padding: 14px; }
  }
  @media (max-width: 480px) {
    .so-title { font-size: 18px; }
    .so-head > div:last-child { width: 100%; }
    .so-head > div:last-child .so-btn { flex: 1 1 auto; }
    .so-line-grid, .so-line-grid.notax { grid-template-columns: minmax(0, 1fr); }
    .so-line-grid .so-span2 { grid-column: auto; }
    .so-steps { gap: 4px; }
  }
`
