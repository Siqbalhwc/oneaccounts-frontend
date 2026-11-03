# Session log 2026-11-03 - Recurring Billing delivered (Stage 2+3), NOT yet applied

## What was built (customers only; NGOs and service organisations first)
- Plans with several lines (description, qty, rate, project for NGO, tax if tax feature on). Donor follows the project.
- System prepares DRAFT invoices on schedule (DB job, 00:05 PKT). Admin/accountant must Post. Posting uses the existing create_invoice_transaction (same numbering, journal, customer balance) under the admin's login. Invoice reference = SUB-<plan>-<date>.
- Start / pause / resume / end per plan. Resume does NOT back-bill the paused period. Customer, frequency, day, start date are fixed after creation (end the plan and create a new one).
- Frequencies: daily, weekly, fortnightly, monthly, every 2 months, quarterly, every 4 months, half-yearly, yearly. Default day = 1st.
- Feature code recurring_billing, OFF for every company until Super Admin switches it on.
- Customer portal does not exist yet. Posted recurring invoices are ordinary invoices, so a future portal will show them. Sending today = existing WhatsApp flow (button in the banner after posting).

## Files (script: apply_fix_recurring.ps1, 15 entries)
Changed (3): src/contexts/PlanContext.tsx, src/app/admin/page.tsx, src/hooks/useNavSections.ts.
New (12): src/lib/recurringShared.ts, src/lib/recurring.ts, src/components/recurring/LinesEditor.tsx, src/app/dashboard/recurring/page.tsx, src/app/dashboard/recurring/new/page.tsx, src/app/api/recurring/{plans/route.ts, plans/[id]/route.ts, drafts/route.ts, drafts/[id]/route.ts, drafts/[id]/post/route.ts, drafts/[id]/skip/route.ts, preview/route.ts}.
Base: repo commit a2171226. DB Stage 1 already live (tables, functions, cron job 5).

## Tested here
tsc 0 errors; real next build OK; 94/94 behaviour checks on scratch Postgres with Stage 1 SQL and a stub for create_invoice_transaction; screens at 360px and 1280px; script tested (clean run byte-identical, rerun = already applied, wrong folder, CRLF+BOM kept on the 3 existing files, edited file refuses, conflicting new file refuses).

## NOT tested (needs the live test)
Live Supabase, real create_invoice_transaction journal on live data, pg_cron firing, Windows PowerShell 5.1, real phone, WhatsApp opening.
Unverified live assumption: customers.deleted_at and customers.archived_at exist. Check: select column_name from information_schema.columns where table_name='customers' and column_name in ('deleted_at','archived_at'); expect 2 rows.

## Test plan
1. Feature OFF: no menu item; /api/recurring returns 403; nothing else changes.
2. Pick a NON-live test company (NGO preferred); Super Admin switches Recurring Billing on; reload.
3. Create plan with several lines and projects, start date in the past; drafts appear; check preview dates.
4. Edit a draft, Post one; check invoice number, journal, customer balance, project/donor reports, 2 decimals, created-by = admin; Skip one; Pause/Resume/End; WhatsApp from banner; double-click Post; 360px phone and desktop.

## Open items
- Functional test of secure share links on a test company (feature OFF now); label rename to "Portal" parked.
- RPC EXECUTE grants hardening parked (see security_note_2026-11-02_rpc_execute_grants.md), needs approval.
- nuke_company_data does not know the recurring tables (orphan rows only).
- Old .bak_ files in the public repo (clutter).
