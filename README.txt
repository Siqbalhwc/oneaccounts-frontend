WHT PHASE 2A (Cash Purchases) - steps, in this order
1. Supabase SQL Editor: run wht_phase2a_cash_purchase.sql  (last query must show 3 rows, all true)
2. PowerShell:
   Expand-Archive -Path "$HOME\Downloads\wht_phase2a.zip" -DestinationPath "C:\Users\Shahid Iqbal\Desktop\OneAccounts\frontend" -Force
   cd "C:\Users\Shahid Iqbal\Desktop\OneAccounts\frontend"
   node apply_fix_cp.js        (expect 2 "patched:" lines then OK)
3. Deploy:
   Get-ChildItem -Recurse -Filter *.bak_* src | Remove-Item
   Remove-Item -Recurse -Force .next
   git add -A
   git commit -m "WHT phase 2A: cash purchase flexible tax on balance payments"
   git push
