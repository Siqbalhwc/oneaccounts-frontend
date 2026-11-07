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

.gp-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:14px;margin-bottom:20px}
.gp-kpi{background:var(--card);border:1px solid var(--border);border-radius:12px;padding:16px;color:var(--text)}
.gp-kpi .lbl{font-size:12px;font-weight:600;color:var(--text-muted);margin-bottom:6px}
.gp-kpi .val{font-size:22px;font-weight:800;font-variant-numeric:tabular-nums}
.gp-kpi .sub{font-size:11px;color:var(--text-muted);margin-top:4px}
`
