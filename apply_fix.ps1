# Phase 4 - breadcrumb: payroll pages (back arrow, labels, old duplicate breadcrumbs removed). Run from the frontend folder.
# Each file is checked first; a file that does not match is SKIPPED untouched and the rest are still patched.
$ErrorActionPreference = "Stop"
$base = Get-Location

function Count-Of($text, $needle) {
  return ($text.Split([string[]]@($needle), [System.StringSplitOptions]::None).Count - 1)
}

$jobs = @(
  @{ Rel = 'src\app\dashboard\payroll\attendance\import\page.tsx'; Pairs = @('import { useState, useEffect, useRef } from "react"', 'import { useState, useEffect, useRef } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, Upload, CheckCircle, AlertTriangle, Download } from "lucide-react"', 'import { Upload, CheckCircle, AlertTriangle, Download } from "lucide-react"'); Regex = @('<button\s+className="btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/payroll/attendance"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/payroll/attendance" className="btn" />') },
  @{ Rel = 'src\app\dashboard\payroll\attendance\verify\page.tsx'; Pairs = @('import { useState, useEffect, useMemo } from "react"', 'import { useState, useEffect, useMemo } from "react"
import BackButton from "@/components/BackButton"', '  ArrowLeft, Search, Check, X, Clock, AlertCircle,', '  Search, Check, X, Clock, AlertCircle,'); Regex = @('<button\s+className="btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/payroll/attendance"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/payroll/attendance" className="btn" />') },
  @{ Rel = 'src\app\dashboard\payroll\employees\[id]\page.tsx'; Pairs = @('import { useState, useEffect, useCallback } from "react"', 'import { useState, useEffect, useCallback } from "react"
import BackButton from "@/components/BackButton"
import { useBreadcrumbContext } from "@/contexts/BreadcrumbContext"', '  const [employee, setEmployee] = useState<any>(null)', '  const [employee, setEmployee] = useState<any>(null)
  const { setCurrentLabel } = useBreadcrumbContext()
  useEffect(() => { if (employee?.full_name) setCurrentLabel(String(employee.full_name)) }, [employee?.full_name, setCurrentLabel])', 'import { ArrowLeft, Plus, Pencil, Save, LogOut, UserCheck } from "lucide-react"', 'import { Plus, Pencil, Save, LogOut, UserCheck } from "lucide-react"'); Regex = @('<button\s+className="btn\s+btn\-back"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/payroll/employees"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/payroll/employees" className="btn btn-back" />') },
  @{ Rel = 'src\app\dashboard\payroll\employees\[id]\revisions\new\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, Plus, CheckCircle } from "lucide-react"', 'import { Plus, CheckCircle } from "lucide-react"'); Regex = @('<button\s+className="btn\s+btn\-back"\s+onClick=\{\(\)\s+=>\s+router\.push\(`/dashboard/payroll/employees/\$\{employeeId\}`\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref={`/dashboard/payroll/employees/${employeeId}`} className="btn btn-back" />') },
  @{ Rel = 'src\app\dashboard\payroll\employees\new\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, UserPlus, Plus, X } from "lucide-react"', 'import { UserPlus, Plus, X } from "lucide-react"'); Regex = @('<button\s+className="btn\s+btn\-outline"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/payroll/employees"\)\}>\s+<ArrowLeft\s+size=\{16\}\s+/>\s+Back\s+</button>', '<BackButton fallbackHref="/dashboard/payroll/employees" className="btn btn-outline" label="Back" />', '(?s)[ \t]*\{/\* Breadcrumb \*/\}\s*<div style=\{\{ fontSize: 13[^>]*>(?:(?!</div>).)*</div>[ \t]*(?:\r?\n)?', '') },
  @{ Rel = 'src\app\dashboard\payroll\reports\attendance-register\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, Download } from "lucide-react"', 'import { Download } from "lucide-react"'); Regex = @('<button\s+className="oa\-btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/payroll/reports"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/payroll/reports" className="oa-btn" />') },
  @{ Rel = 'src\app\dashboard\payroll\reports\bank-transfer\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, Download } from "lucide-react"', 'import { Download } from "lucide-react"'); Regex = @('<button\s+className="oa\-btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/payroll/reports"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/payroll/reports" className="oa-btn" />') },
  @{ Rel = 'src\app\dashboard\payroll\reports\employee-overtime\page.tsx'; Pairs = @('import { useEffect, useMemo, useState } from "react"', 'import { useEffect, useMemo, useState } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, Download } from "lucide-react"', 'import { Download } from "lucide-react"'); Regex = @('<button\s+className="btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/payroll/reports"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/payroll/reports" className="btn" />') },
  @{ Rel = 'src\app\dashboard\payroll\reports\payroll-register\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, Download } from "lucide-react"', 'import { Download } from "lucide-react"'); Regex = @('<button\s+className="oa\-btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/payroll/reports"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/payroll/reports" className="oa-btn" />') },
  @{ Rel = 'src\app\dashboard\payroll\reports\payslip\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, Download } from "lucide-react"', 'import { Download } from "lucide-react"'); Regex = @('<button\s+className="oa\-btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/payroll/reports"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/payroll/reports" className="oa-btn" />') },
  @{ Rel = 'src\app\dashboard\payroll\reports\salary-summary\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, Download } from "lucide-react"', 'import { Download } from "lucide-react"'); Regex = @('<button\s+className="oa\-btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/payroll/reports"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/payroll/reports" className="oa-btn" />') },
  @{ Rel = 'src\app\dashboard\payroll\reports\tax-deduction\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, Download } from "lucide-react"', 'import { Download } from "lucide-react"'); Regex = @('<button\s+className="oa\-btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/payroll/reports"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/payroll/reports" className="oa-btn" />') },
  @{ Rel = 'src\app\dashboard\payroll\runs\new\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, CheckCircle, AlertTriangle, Loader2 } from "lucide-react"', 'import { CheckCircle, AlertTriangle, Loader2 } from "lucide-react"'); Regex = @('<button\s+className="btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/payroll/runs"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/payroll/runs" className="btn" />', '(?s)[ \t]*\{/\* Breadcrumb \*/\}\s*<div style=\{\{ fontSize: 13[^>]*>(?:(?!</div>).)*</div>[ \t]*(?:\r?\n)?', '') },
  @{ Rel = 'src\app\dashboard\payroll\salary-components\[id]\page.tsx'; Pairs = @('import { useState, useEffect, useRef } from "react"', 'import { useState, useEffect, useRef } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, Save, CheckCircle } from "lucide-react"', 'import { Save, CheckCircle } from "lucide-react"'); Regex = @('<button\s+className="btn\s+btn\-back"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/payroll/salary\-components"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/payroll/salary-components" className="btn btn-back" />') },
  @{ Rel = 'src\app\dashboard\payroll\salary-components\new\page.tsx'; Pairs = @('import { useState, useEffect, useRef } from "react"', 'import { useState, useEffect, useRef } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, Plus, CheckCircle } from "lucide-react"', 'import { Plus, CheckCircle } from "lucide-react"'); Regex = @('<button\s+className="btn\s+btn\-back"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/payroll/salary\-components"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/payroll/salary-components" className="btn btn-back" />') },
  @{ Rel = 'src\app\dashboard\payroll\salary-structures\[id]\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"
import { useBreadcrumbContext } from "@/contexts/BreadcrumbContext"', '  const [structure, setStructure] = useState<any>(null)', '  const [structure, setStructure] = useState<any>(null)
  const { setCurrentLabel } = useBreadcrumbContext()
  useEffect(() => { if (structure?.name) setCurrentLabel(String(structure.name)) }, [structure?.name, setCurrentLabel])', 'import { ArrowLeft, Save, Plus, Trash2, ChevronDown, ChevronUp, AlertTriangle } from "lucide-react"', 'import { Save, Plus, Trash2, ChevronDown, ChevronUp, AlertTriangle } from "lucide-react"'); Regex = @('<button\s+className="btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/payroll/salary\-structures"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/payroll/salary-structures" className="btn" />', '(?s)[ \t]*\{/\* Breadcrumb \*/\}\s*<div style=\{\{ fontSize: 13[^>]*>(?:(?!</div>).)*</div>[ \t]*(?:\r?\n)?', '') },
  @{ Rel = 'src\app\dashboard\payroll\salary-structures\new\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, Plus, CheckCircle } from "lucide-react"', 'import { Plus, CheckCircle } from "lucide-react"'); Regex = @('<button\s+className="btn\s+btn\-back"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/payroll/salary\-structures"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/payroll/salary-structures" className="btn btn-back" />') },
  @{ Rel = 'src\app\dashboard\payroll\settings\approval-workflow\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, Save, CheckCircle } from "lucide-react"', 'import { Save, CheckCircle } from "lucide-react"'); Regex = @('<button\s+className="btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/payroll/runs"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/payroll/runs" className="btn" />', '(?s)[ \t]*\{/\* Breadcrumb \*/\}\s*<div style=\{\{ fontSize: 13[^>]*>(?:(?!</div>).)*</div>[ \t]*(?:\r?\n)?', '') },
  @{ Rel = 'src\app\dashboard\payroll\runs\[id]\page.tsx'; Pairs = @('import { useState, useEffect, useMemo } from "react"', 'import { useState, useEffect, useMemo } from "react"
import { useBreadcrumbContext } from "@/contexts/BreadcrumbContext"', '  const [run, setRun] = useState<any>(null)', '  const [run, setRun] = useState<any>(null)
  const { setCurrentLabel } = useBreadcrumbContext()
  useEffect(() => { if (run?.month) setCurrentLabel(new Date(run.month + "T00:00:00").toLocaleDateString("en-PK", { month: "short", year: "numeric" })) }, [run?.month, setCurrentLabel])'); Regex = @('(?s)[ \t]*\{/\* Breadcrumb \*/\}\s*<div style=\{\{ fontSize: 13[^>]*>(?:(?!</div>).)*</div>[ \t]*(?:\r?\n)?', '') }
)

$ok = 0
$skipped = @()
foreach ($job in $jobs) {
  $path = Join-Path $base $job.Rel
  try {
    if (-not (Test-Path -LiteralPath $path)) { throw "file not found" }
    $bytes = [System.IO.File]::ReadAllBytes($path)
    $hasBom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
    $text = [System.IO.File]::ReadAllText($path)
    if (($text -match '<BackButton') -or ($text -match 'setCurrentLabel')) { Write-Host "Already done: $($job.Rel)"; continue }
    for ($i = 0; $i -lt $job.Pairs.Count; $i += 2) {
      $old = $job.Pairs[$i]; $new = $job.Pairs[$i + 1]
      $n = Count-Of $text $old
      if ($n -ne 1) { throw "anchor found $n times (need 1): $old" }
      $text = $text.Replace($old, $new)
    }
    for ($i = 0; $i -lt $job.Regex.Count; $i += 2) {
      $pat = $job.Regex[$i]; $rep = $job.Regex[$i + 1]
      $m = [regex]::Matches($text, $pat)
      if ($m.Count -ne 1) { throw "pattern found $($m.Count) times (need 1)" }
      $text = [regex]::Replace($text, $pat, $rep)
    }
    $enc = New-Object System.Text.UTF8Encoding($hasBom)
    [System.IO.File]::WriteAllText($path, $text, $enc)
    Write-Host "Patched : $($job.Rel)"
    $ok++
  } catch {
    Write-Host "SKIPPED : $($job.Rel)  ->  $($_.Exception.Message)" -ForegroundColor Yellow
    $skipped += $job.Rel
  }
}

# Self-check
$problems = @()
foreach ($job in $jobs) {
  $path = Join-Path $base $job.Rel
  $t = [System.IO.File]::ReadAllText($path)
  if (($t -match '<BackButton') -and ($t -notmatch 'import BackButton')) { $problems += "$($job.Rel) : missing BackButton import" }
  if (($t -match 'setCurrentLabel') -and ($t -notmatch 'import \{ useBreadcrumbContext \}')) { $problems += "$($job.Rel) : missing useBreadcrumbContext import" }
  if ($t -match '\{/\* Breadcrumb \*/\}') { $problems += "$($job.Rel) : old local breadcrumb still present" }
}
Write-Host ""
Write-Host "Patched $ok of $($jobs.Count) files. Skipped: $($skipped.Count)"
if ($problems.Count -eq 0) {
  Write-Host "SELF-CHECK OK: all $($jobs.Count) pages converted with their imports." -ForegroundColor Green
} else {
  Write-Host "SELF-CHECK FAILED:" -ForegroundColor Red
  $problems | ForEach-Object { Write-Host "  $_" -ForegroundColor Red }
}