// GROUP PORTAL - shared look. Every colour pair here is chosen so the text is readable
// in ALL three themes (light, dark, OneAccounts). Only theme variables are used.
// Why a class sheet and not inline styles: dark theme needs DIFFERENT text colour on
// buttons (dark text on the light-blue button), which inline styles cannot do.
export const PORTAL_CSS = `
.gp-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:9px 16px;border-radius:8px;font-size:14px;font-weight:700;cursor:pointer;border:1px solid transparent;line-height:1.2;font-family:inherit;text-decoration:none;transition:filter .15s,background .15s}
.gp-btn:disabled{opacity:.55;cursor:not-allowed}
.gp-btn-sm{padding:6px 12px;font-size:13px}

.gp-btn-primary{background:var(--primary);color:var(--primary-text);border-color:var(--primary)}
.gp-btn-primary:hover:not(:disabled){background:var(--primary-hover);border-color:var(--primary-hover)}
[data-theme="dark"] .gp-btn-primary{color:var(--bg)}

.gp-btn-secondary{background:var(--card);color:var(--text);border-color:var(--border-strong,var(--border))}
.gp-btn-secondary:hover:not(:disabled){background:var(--card-hover,var(--bg-soft))}

.gp-btn-danger{background:var(--danger);color:#fff;border-color:var(--danger)}
.gp-btn-danger{background:color-mix(in srgb,var(--danger) 68%,black);border-color:color-mix(in srgb,var(--danger) 68%,black)}
.gp-btn-danger:hover:not(:disabled){filter:brightness(1.12)}

.gp-chip{padding:7px 14px;border-radius:999px;font-size:13px;font-weight:600;cursor:pointer;font-family:inherit;background:var(--card);color:var(--text);border:1px solid var(--border-strong,var(--border))}
.gp-chip:hover{background:var(--card-hover,var(--bg-soft))}
.gp-chip.active{background:var(--primary);color:var(--primary-text);border-color:var(--primary)}
[data-theme="dark"] .gp-chip.active{color:var(--bg)}

.gp-card{background:var(--card);border:1px solid var(--border);border-radius:12px;padding:20px;margin-bottom:20px;box-shadow:var(--shadow-sm,none);color:var(--text)}
.gp-input{padding:10px 12px;border:1px solid var(--border-strong,var(--border));border-radius:8px;background:var(--bg);color:var(--text);font-size:14px;font-family:inherit}
.gp-muted{color:var(--text-muted)}
.gp-h1{font-size:20px;font-weight:800;color:var(--text);margin:0 0 4px}
.gp-h2{font-size:15px;font-weight:700;color:var(--text);margin:0 0 12px}

.gp-msg{padding:10px 12px;border-radius:8px;font-size:13px;color:var(--text);border:1px solid var(--border)}
.gp-msg-ok{background:color-mix(in srgb,var(--success) 14%,var(--card));border-color:var(--success)}
.gp-msg-err{background:color-mix(in srgb,var(--danger) 14%,var(--card));border-color:var(--danger)}
.gp-msg-warn{background:color-mix(in srgb,var(--warning) 16%,var(--card));border-color:var(--warning)}

.gp-topbar{background:var(--topbar-bg);border-bottom:1px solid var(--topbar-border);color:var(--text);padding:0 20px;min-height:52px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
[data-theme="oneaccounts"] .gp-topbar{color:#fff}
.gp-topbar a{color:inherit;text-decoration:none;font-size:14px;font-weight:600;padding:6px 10px;border-radius:8px;opacity:.85}
.gp-topbar a:hover{opacity:1;background:rgba(127,127,127,.15)}
.gp-topbar a.active{opacity:1;box-shadow:inset 0 -2px 0 currentColor;border-radius:0}

.gp-table{width:100%;border-collapse:collapse;font-size:13px;color:var(--text)}
.gp-table th{text-align:left;font-weight:700;padding:9px 10px;border-bottom:1px solid var(--border-strong,var(--border));color:var(--text-muted);white-space:nowrap}
.gp-table td{padding:9px 10px;border-bottom:1px solid var(--border);white-space:nowrap}
.gp-table .num{text-align:right;font-variant-numeric:tabular-nums}
.gp-table tr.total td{font-weight:800;background:var(--bg-soft);border-top:1px solid var(--border-strong,var(--border))}
.gp-scroll{overflow-x:auto}
.gp-neg{color:var(--danger)}
.gp-neg{color:color-mix(in srgb,var(--danger) 80%,black)}
[data-theme="dark"] .gp-neg{color:var(--danger)}

.gp-kpis{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-bottom:20px}
.gp-kpi{background:var(--card);border:1px solid var(--border);border-radius:12px;padding:16px;color:var(--text)}
.gp-kpi .lbl{font-size:12px;font-weight:600;color:var(--text-muted);margin-bottom:6px}
.gp-kpi .val{font-size:22px;font-weight:800;font-variant-numeric:tabular-nums}
.gp-kpi .sub{font-size:11px;color:var(--text-muted);margin-top:4px}

/* ===== enterprise layer (G4) ===== */
.gp-brand{width:30px;height:30px;border-radius:8px;display:inline-grid;place-items:center;background:var(--primary);color:var(--primary-text);flex:none}
[data-theme="dark"] .gp-brand{color:var(--bg)}
[data-theme="oneaccounts"] .gp-brand{background:rgba(255,255,255,.18);color:#fff}
.gp-topbar nav a{display:inline-flex;align-items:center;gap:7px}
.gp-topbar{position:sticky;top:0;z-index:20}

.gp-pagehead{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;flex-wrap:wrap;margin-bottom:18px}
.gp-pagehead h1{font-size:22px;font-weight:800;color:var(--text);margin:0;letter-spacing:-.01em}
.gp-pagehead p{font-size:13px;color:var(--text-muted);margin:4px 0 0}
.gp-actions{display:flex;gap:8px;flex-wrap:wrap}

.gp-filter{display:flex;flex-direction:row;flex-wrap:wrap;gap:10px 12px;align-items:center}
.gp-filter .note{flex:1 1 100%;font-size:12px;color:var(--text-muted);padding-top:2px}
.gp-select{padding:10px 12px;border:1px solid var(--border-strong,var(--border));border-radius:8px;background:var(--bg);color:var(--text);font-size:14px;font-family:inherit;cursor:pointer;min-width:150px}
.gp-select:focus-visible,.gp-dd-btn:focus-visible,.gp-dd-link:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
.gp-dd{position:relative;display:inline-block}
.gp-dd-btn{display:inline-flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:1px solid var(--border-strong,var(--border));border-radius:8px;background:var(--bg);color:var(--text);font-size:14px;font-family:inherit;font-weight:600;cursor:pointer;max-width:100%;min-width:190px}
.gp-dd-btn:hover{background:var(--card-hover,var(--bg-soft))}
.gp-dd-panel{position:absolute;z-index:40;top:calc(100% + 6px);left:0;min-width:270px;max-width:min(380px,92vw);background:var(--card);color:var(--text);border:1px solid var(--border-strong,var(--border));border-radius:10px;box-shadow:0 10px 30px color-mix(in srgb,var(--text) 18%,transparent);padding:6px}
.gp-dd-search{display:flex;align-items:center;gap:8px;padding:6px 10px;margin-bottom:4px;border-bottom:1px solid var(--border);color:var(--text-muted)}
.gp-dd-search input{flex:1;border:none;outline:none;background:transparent;color:var(--text);font-size:14px;font-family:inherit;padding:4px 0}
.gp-dd-list{max-height:260px;overflow:auto}
.gp-dd-item{display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:6px;cursor:pointer;font-size:14px;color:var(--text)}
.gp-dd-item:hover{background:var(--card-hover,var(--bg-soft))}
.gp-dd-item input{width:16px;height:16px;accent-color:var(--primary);flex-shrink:0}
.gp-dd-empty{padding:12px 10px;font-size:13px;color:var(--text-muted)}
.gp-dd-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:4px;padding:8px 10px 4px;border-top:1px solid var(--border);font-size:12px;color:var(--text-muted)}
.gp-dd-link{background:none;border:none;padding:2px 0;font-size:13px;font-weight:600;font-family:inherit;color:var(--primary);cursor:pointer}
.gp-dd-link:disabled{color:var(--text-muted);cursor:default;opacity:.7}

.gp-kpi{position:relative;display:flex;flex-direction:column;gap:2px;padding:16px 16px 14px}
.gp-kpi .top{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}
.gp-kpi .ico{width:34px;height:34px;border-radius:10px;display:grid;place-items:center;background:color-mix(in srgb,var(--ic,var(--primary)) 14%,var(--card));color:var(--ic,var(--primary))}
.gp-kpi .val{font-size:22px;line-height:1.2}
.gp-kpi.ok{--ic:var(--kpi-positive,var(--success))}
.gp-kpi.bad{--ic:var(--kpi-negative,var(--danger))}
.gp-kpi.info{--ic:var(--kpi-info,var(--primary))}
.gp-kpi.warn{--ic:var(--kpi-warn,var(--warning))}
.gp-kpi.link{--ic:var(--kpi-link,var(--primary))}

.gp-badge{display:inline-flex;align-items:center;gap:5px;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:700;color:var(--text);border:1px solid var(--border)}
.gp-badge-ok{background:color-mix(in srgb,var(--success) 14%,var(--card));border-color:var(--success)}
.gp-badge-bad{background:color-mix(in srgb,var(--danger) 14%,var(--card));border-color:var(--danger)}

.gp-skel{background:linear-gradient(90deg,var(--bg-soft) 25%,var(--card-hover,var(--bg-soft)) 50%,var(--bg-soft) 75%);background-size:200% 100%;animation:gp-shimmer 1.3s infinite linear;border-radius:10px}
@keyframes gp-shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}

.gp-scroll-y{max-height:max(440px,calc(100vh - 190px));overflow:auto;border:1px solid var(--border);border-radius:10px}
.gp-scroll-y .gp-table th,.gp-scroll-y .gp-rt th{position:sticky;top:0;background:var(--card);z-index:2;border-bottom:1px solid var(--border-strong,var(--border))}
.gp-rt{width:100%;border-collapse:separate;border-spacing:0;font-size:13px;color:var(--text)}
.gp-rt th{text-align:right;font-weight:700;padding:10px 12px;white-space:nowrap;color:var(--text-muted);font-size:12px}
.gp-rt th:first-child{text-align:left}
.gp-rt td{padding:8px 12px;border-bottom:1px solid var(--border);white-space:nowrap;font-variant-numeric:tabular-nums}
.gp-rt td.num{text-align:right}
.gp-rt td.lbl{white-space:normal;min-width:260px}
.gp-rt td.lbl .code{color:var(--text-muted);font-size:11px;margin-right:8px;font-variant-numeric:tabular-nums}
.gp-rt tr.line:hover td{background:var(--card-hover,var(--bg-soft))}
.gp-rt tr.line td.lbl{padding-left:30px}
.gp-rt tr.sec td{background:var(--bg-soft);font-weight:800;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--text-muted);padding-top:12px}
.gp-rt tr.grp td{font-weight:700;padding-left:12px}
.gp-rt tr.grp td.lbl{padding-left:16px}
.gp-rt tr.sub td{font-weight:800;border-top:1px solid var(--border-strong,var(--border));background:color-mix(in srgb,var(--primary) 6%,var(--card))}
.gp-rt tr.tot td{font-weight:800;border-top:1px solid var(--border-strong,var(--border))}
.gp-rt tr.gr td{font-weight:800;background:var(--primary);color:var(--primary-text);border-bottom:none;font-size:14px}
[data-theme="dark"] .gp-rt tr.gr td{color:var(--bg)}
.gp-rt tr.pct td{color:var(--text-muted);font-style:italic}
.gp-rt .combined{border-left:1px solid var(--border-strong,var(--border));font-weight:700}
.gp-rt tr.gr .gp-neg{color:inherit}

.gp-legend{display:flex;gap:16px;flex-wrap:wrap;font-size:12px;color:var(--text-muted);margin-top:8px}
.gp-legend i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;vertical-align:-1px}

@media (max-width:900px){ .gp-kpis{grid-template-columns:repeat(2,1fr)} }
@media (max-width:640px){
  .gp-pagehead h1{font-size:19px}
  .gp-kpis{gap:10px}
  .gp-kpi{padding:12px}
  .gp-kpi .val{font-size:clamp(12.5px,4.1vw,16px);display:flex;flex-wrap:wrap;align-items:baseline;column-gap:5px}
  .gp-kpi .val > span{white-space:nowrap}
  .gp-kpi .ico{width:28px;height:28px}
  .gp-filter > *{flex:1 1 100%}
  .gp-dd{width:100%}
  .gp-dd-btn{width:100%}
  .gp-dd-panel{min-width:0;width:100%;max-width:100%}
}
.gp-dash{color:var(--text-muted);opacity:.7}
.gp-chartwrap{overflow-x:auto}
.gp-chartwrap svg{min-width:560px}
@media print{
  .gp-topbar,.gp-noprint{display:none!important}
  body{background:#fff!important}
  .gp-card,.gp-kpi{box-shadow:none!important;break-inside:avoid}
  .gp-scroll-y{max-height:none!important;overflow:visible!important;border:none}
  .gp-rt th{position:static!important}
}
`
