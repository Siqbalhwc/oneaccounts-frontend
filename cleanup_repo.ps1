# cleanup_repo.ps1
# Removes stray files from the repository (junk files in the project root and old .backup copies).
# Run from the frontend folder.
#   Preview only (changes nothing):   powershell -ExecutionPolicy Bypass -File cleanup_repo.ps1
#   Really delete:                    powershell -ExecutionPolicy Bypass -File cleanup_repo.ps1 -Apply
# Everything stays recoverable from git history.
param([switch]$Apply)
$ErrorActionPreference = "Stop"

# Root files that are KEPT. Everything else in the project root is treated as junk.
$keepRoot = @(
  '.gitignore','AGENTS.md','CLAUDE.md','README.md',
  'apply_fix.ps1','apply_number_format.ps1','apply_receipt_polish.ps1',
  'business_type_usage.txt','check_colors.ps1','check_file.ps1','clean-utf8.js',
  'favicon-16.png','favicon-180.png','favicon-32.png','favicon-512.png',
  'material_management_unify_masters.sql','middleware.ts','new_suppliers_route.ps1',
  'next.config.ts','package-lock.json','package.json',
  'payment_function_update.sql','payment_update_fix.sql',
  'payroll_fix_oct16.patch','payroll_fix_oct16_part2.patch',
  'pdf_all_reports.patch','pdf_header_fix.patch',
  'receipt_function_update.sql','seed_accounts_usage.txt','show_lines.ps1',
  'tailwind.config.js','test_urdu.csv','tsconfig.json','update_bill_function.sql'
)

$all = @(git -c core.quotepath=false ls-files)
$rootJunk = @($all | Where-Object { ($_ -notmatch '/') -and ($keepRoot -notcontains $_) })
$backups  = @($all | Where-Object { ($_ -match '\.backup(_[0-9]+_[0-9]+)?$') -or ($_ -match '_backup\.tsx$') })
$targets  = @($rootJunk + $backups)

Write-Host ""
Write-Host "Junk files in the project root : $($rootJunk.Count)"
$rootJunk | ForEach-Object { Write-Host "   $_" }
Write-Host ""
Write-Host "Old backup copies under src    : $($backups.Count)"
Write-Host ""

if (-not $Apply) {
  Write-Host "PREVIEW ONLY - nothing was deleted. Run again with -Apply to delete."
  exit 0
}

foreach ($f in $targets) {
  git rm -q -f -- $f
}
Write-Host "Deleted $($targets.Count) files. Now run:"
Write-Host '  git commit -m "repo cleanup"'
Write-Host '  git push'
