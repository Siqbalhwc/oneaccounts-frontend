export const SR_CSS = `
  .sr-item { border: 1px solid var(--border); border-radius: 12px; background: var(--card); margin-bottom: 12px; overflow: hidden; }
  .sr-item.active { border-color: var(--primary); box-shadow: 0 0 0 1px var(--primary); }
  .sr-item.done { opacity: .6; }
  .sr-item-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; padding: 12px 14px; background: var(--card-alt); border-bottom: 1px solid var(--border); }
  .sr-name { font-size: 14px; font-weight: 700; color: var(--text); overflow-wrap: anywhere; }
  .sr-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
  .sr-chip { font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--border); color: var(--text-muted); background: var(--card); white-space: nowrap; }
  .sr-chip.left { color: var(--text); border-color: var(--primary); }
  .sr-value { text-align: right; flex-shrink: 0; }
  .sr-value b { display: block; font-size: 15px; font-variant-numeric: tabular-nums; color: var(--text); }
  .sr-value span { font-size: 10px; letter-spacing: .06em; text-transform: uppercase; color: var(--text-muted); font-weight: 700; }
  .sr-item-body { padding: 14px; display: grid; grid-template-columns: 150px minmax(0, 1fr) 170px; gap: 14px; align-items: start; }
  .sr-qtyrow { display: flex; gap: 6px; }
  .sr-all { font-size: 11px; font-weight: 700; margin-top: 6px; }
  .sr-opts { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .sr-opt { text-align: left; display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; border-radius: 10px; border: 1.5px solid var(--border); background: var(--card); color: var(--text-muted); cursor: pointer; font-family: inherit; min-height: 62px; width: 100%; transition: border-color .12s, background .12s; }
  .sr-opt:hover:not(:disabled) { border-color: var(--border-strong); }
  .sr-opt:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
  .sr-opt:disabled { opacity: .5; cursor: not-allowed; }
  .sr-radio { width: 20px; height: 20px; border-radius: 50%; border: 2px solid var(--border-strong); flex-shrink: 0; display: flex; align-items: center; justify-content: center; color: var(--card); margin-top: 1px; }
  .sr-opt-title { display: flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 700; }
  .sr-opt-hint { font-size: 11px; line-height: 1.35; margin-top: 2px; color: var(--text-muted); }
  .sr-opt.sel { color: var(--text); }
  .sr-opt.sel.good { border-color: var(--success); background: var(--success-bg); box-shadow: 0 0 0 1px var(--success); }
  .sr-opt.sel.good .sr-radio { background: var(--success); border-color: var(--success); }
  .sr-opt.sel.scrap { border-color: var(--warning); background: var(--warning-bg); box-shadow: 0 0 0 1px var(--warning); }
  .sr-opt.sel.scrap .sr-radio { background: var(--warning); border-color: var(--warning); }
  .sr-impact { grid-column: 1 / -1; display: flex; gap: 8px; align-items: flex-start; padding: 9px 12px; border-radius: 8px; border: 1px solid var(--border); background: var(--card-alt); color: var(--text); font-size: 12px; line-height: 1.45; }
  .sr-impact.good { background: var(--success-bg); border-color: var(--success); }
  .sr-impact.scrap { background: var(--warning-bg); border-color: var(--warning); }
  .sr-impact.bad { background: var(--danger-bg); border-color: var(--danger); }
  .sr-impact svg { flex-shrink: 0; margin-top: 1px; }
  .sr-val { height: 38px; display: flex; align-items: center; justify-content: flex-end; font-weight: 700; font-variant-numeric: tabular-nums; font-size: 13px; color: var(--text); }
  .sr-sec { font-size: 10px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: var(--text-muted); margin: 14px 0 4px; padding-top: 10px; border-top: 1px solid var(--border); }
  .sr-bar { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 10px; }
  @media (max-width: 960px) { .sr-item-body { grid-template-columns: 1fr 1fr; } .sr-item-body .sr-condcol { grid-column: 1 / -1; order: 3; } }
  @media (max-width: 560px) { .sr-item-body { grid-template-columns: minmax(0, 1fr); } .sr-opts { grid-template-columns: 1fr; } .sr-opt { min-height: 56px; } .sr-item-head { flex-direction: column; } .sr-value { text-align: left; } }
`
