"use client"

// Shared look for financial statements: theme-aware band colour (one place, per theme)
// and a clean print layout (hides the app chrome, keeps the report header).
export default function ReportStyles() {
  return (
    <style>{`
      :root, [data-theme] { --report-band: #07085B; --report-band-text: #FFFFFF; }
      :root:not([data-theme]), [data-theme="light"] { --report-band: #064E2B; }
      [data-theme="oneaccounts"] { --report-band: #07085B; }
      [data-theme="ledger"] { --report-band: #0F2A24; }
      [data-theme="dark"] { --report-band: #1E2638; --report-band-text: #F1F5F9; }

      .rpt-drill { cursor: pointer; text-decoration: underline dotted; text-underline-offset: 3px; }
      .rpt-drill:hover { color: var(--primary); }
      .rpt-error { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin: 0 32px 16px; padding: 12px 16px; border-radius: 10px;
        background: var(--danger-bg); border: 1px solid var(--danger-border); color: var(--danger); font-size: 13px; }
      .rpt-warn { color: var(--danger); font-size: 12px; font-weight: 600; }

      @media print {
        .dl-sidebar, .dl-topbar, .mobile-bottom-nav, .dl-hamburger, .filter-bar, .oa-no-print, .rpt-error { display: none !important; }
        .dl-main { margin-left: 0 !important; }
        html, body { background: #fff !important; }
        * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        .rpt-drill { text-decoration: none; }
      }
      @media (max-width: 900px) { .rpt-error { margin-left: 16px; margin-right: 16px; } }
    `}</style>
  )
}
