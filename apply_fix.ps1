# Phase 2 - breadcrumb: back arrow + document numbers on document pages. Run from the frontend folder.
# Each file is checked first; a file that does not match is SKIPPED untouched and the rest are still patched.
$ErrorActionPreference = "Stop"
$base = Get-Location

function Count-Of($text, $needle) {
  return ($text.Split([string[]]@($needle), [System.StringSplitOptions]::None).Count - 1)
}

$jobs = @(
  @{ Rel = 'src\app\dashboard\invoices\[id]\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"
import { useBreadcrumbContext } from "@/contexts/BreadcrumbContext"', '  const [invoice, setInvoice] = useState<Invoice | null>(null)', '  const [invoice, setInvoice] = useState<Invoice | null>(null)
  const { setCurrentLabel } = useBreadcrumbContext()
  useEffect(() => { if (invoice?.invoice_no) setCurrentLabel(String(invoice?.invoice_no)) }, [invoice?.invoice_no, setCurrentLabel])', 'import { ArrowLeft, Printer, Send, Paperclip, FileText, Pencil, Undo2, Wallet } from "lucide-react"', 'import { Printer, Send, Paperclip, FileText, Pencil, Undo2, Wallet } from "lucide-react"'); Regex = @('<button\s+className="oa\-btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/invoices"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/invoices" className="oa-btn" />') },
  @{ Rel = 'src\app\dashboard\bills\[id]\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"
import { useBreadcrumbContext } from "@/contexts/BreadcrumbContext"', '  const [bill, setBill] = useState<Bill | null>(null)', '  const [bill, setBill] = useState<Bill | null>(null)
  const { setCurrentLabel } = useBreadcrumbContext()
  useEffect(() => { if (bill?.invoice_no) setCurrentLabel(String(bill?.invoice_no)) }, [bill?.invoice_no, setCurrentLabel])', 'import { ArrowLeft, Printer, Send, Package, Eye, Paperclip, FileText, Pencil, Undo2, Wallet } from "lucide-react"', 'import { Printer, Send, Package, Eye, Paperclip, FileText, Pencil, Undo2, Wallet } from "lucide-react"'); Regex = @('<button\s+className="oa\-btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/bills"\)\}>\s+<ArrowLeft\s+size=\{16\}\s+/>\s+</button>', '<BackButton fallbackHref="/dashboard/bills" className="oa-btn" />') },
  @{ Rel = 'src\app\dashboard\receipts\[id]\page.tsx'; Pairs = @('import { useEffect, useState } from "react"', 'import { useEffect, useState } from "react"
import BackButton from "@/components/BackButton"
import { useBreadcrumbContext } from "@/contexts/BreadcrumbContext"', '  const [receipt, setReceipt] = useState<Receipt | null>(null)', '  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const { setCurrentLabel } = useBreadcrumbContext()
  useEffect(() => { if (receipt?.receipt_no) setCurrentLabel(String(receipt?.receipt_no)) }, [receipt?.receipt_no, setCurrentLabel])', 'import { ArrowLeft, Printer, Send, Paperclip, FileText } from "lucide-react"', 'import { Printer, Send, Paperclip, FileText } from "lucide-react"'); Regex = @('<button\s+className="oa\-btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/receipts"\)\}>\s+<ArrowLeft\s+size=\{16\}\s+/>\s+</button>', '<BackButton fallbackHref="/dashboard/receipts" className="oa-btn" />') },
  @{ Rel = 'src\app\dashboard\payments\[id]\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"
import { useBreadcrumbContext } from "@/contexts/BreadcrumbContext"', '  const [payment, setPayment] = useState<Payment | null>(null)', '  const [payment, setPayment] = useState<Payment | null>(null)
  const { setCurrentLabel } = useBreadcrumbContext()
  useEffect(() => { if (payment?.payment_no) setCurrentLabel(String(payment?.payment_no)) }, [payment?.payment_no, setCurrentLabel])', 'import { ArrowLeft, Printer, Send, Upload, Trash2, FileText, Image, CheckCircle, Paperclip } from "lucide-react"', 'import { Printer, Send, Upload, Trash2, FileText, Image, CheckCircle, Paperclip } from "lucide-react"'); Regex = @('<button\s+className="oa\-btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/payments"\)\}>\s+<ArrowLeft\s+size=\{16\}\s+/>\s+</button>', '<BackButton fallbackHref="/dashboard/payments" className="oa-btn" />') },
  @{ Rel = 'src\app\dashboard\cash-sales\[id]\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"
import { useBreadcrumbContext } from "@/contexts/BreadcrumbContext"', '  const [sale, setSale] = useState<CashSale | null>(null)', '  const [sale, setSale] = useState<CashSale | null>(null)
  const { setCurrentLabel } = useBreadcrumbContext()
  useEffect(() => { if (sale?.sale_no) setCurrentLabel(String(sale?.sale_no)) }, [sale?.sale_no, setCurrentLabel])', 'import { ArrowLeft, Printer, Send, Pencil, Undo2, Wallet, Receipt } from "lucide-react"', 'import { Printer, Send, Pencil, Undo2, Wallet, Receipt } from "lucide-react"'); Regex = @('<button\s+className="oa\-btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/cash\-sales"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/cash-sales" className="oa-btn" />') },
  @{ Rel = 'src\app\dashboard\sales-returns\[id]\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"
import { useBreadcrumbContext } from "@/contexts/BreadcrumbContext"', '  const [ret, setRet] = useState<SalesReturn | null>(null)', '  const [ret, setRet] = useState<SalesReturn | null>(null)
  const { setCurrentLabel } = useBreadcrumbContext()
  useEffect(() => { if (ret?.invoice_no) setCurrentLabel(String(ret?.invoice_no)) }, [ret?.invoice_no, setCurrentLabel])', 'import { ArrowLeft, Printer } from "lucide-react"', 'import { Printer } from "lucide-react"'); Regex = @('<button\s+className="oa\-btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/sales\-returns"\)\}>\s+<ArrowLeft\s+size=\{16\}\s+/>\s+</button>', '<BackButton fallbackHref="/dashboard/sales-returns" className="oa-btn" />') },
  @{ Rel = 'src\app\dashboard\purchase-returns\[id]\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"
import { useBreadcrumbContext } from "@/contexts/BreadcrumbContext"', '  const [ret, setRet] = useState<PurchaseReturn | null>(null)', '  const [ret, setRet] = useState<PurchaseReturn | null>(null)
  const { setCurrentLabel } = useBreadcrumbContext()
  useEffect(() => { if (ret?.invoice_no) setCurrentLabel(String(ret?.invoice_no)) }, [ret?.invoice_no, setCurrentLabel])', 'import { ArrowLeft, Printer } from "lucide-react"', 'import { Printer } from "lucide-react"'); Regex = @('<button\s+className="oa\-btn\s+no\-print"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/purchase\-returns"\)\}>\s+<ArrowLeft\s+size=\{16\}\s+/>\s+</button>', '<BackButton fallbackHref="/dashboard/purchase-returns" className="oa-btn no-print" />') },
  @{ Rel = 'src\app\dashboard\purchase-orders\[id]\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"
import { useBreadcrumbContext } from "@/contexts/BreadcrumbContext"', '  const [po, setPo] = useState<any>(null)', '  const [po, setPo] = useState<any>(null)
  const { setCurrentLabel } = useBreadcrumbContext()
  useEffect(() => { if (po?.po_no) setCurrentLabel(String(po?.po_no)) }, [po?.po_no, setCurrentLabel])', 'import { ArrowLeft, FileText, Download, CheckCircle, Printer, Pencil } from "lucide-react"', 'import { FileText, Download, CheckCircle, Printer, Pencil } from "lucide-react"'); Regex = @('<button\s+className="oa\-btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/purchase\-orders"\)\}>\s+<ArrowLeft\s+size=\{16\}\s+/>\s+</button>', '<BackButton fallbackHref="/dashboard/purchase-orders" className="oa-btn" />') },
  @{ Rel = 'src\app\dashboard\journal\[id]\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"
import { useBreadcrumbContext } from "@/contexts/BreadcrumbContext"', '  const [entry, setEntry] = useState<Entry | null>(null)', '  const [entry, setEntry] = useState<Entry | null>(null)
  const { setCurrentLabel } = useBreadcrumbContext()
  useEffect(() => { if (entry?.entry_no) setCurrentLabel(String(entry?.entry_no)) }, [entry?.entry_no, setCurrentLabel])', 'import { ArrowLeft, ExternalLink } from "lucide-react"', 'import { ExternalLink } from "lucide-react"'); Regex = @('<button\s+className="oa\-btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/journal"\)\}>\s+<ArrowLeft\s+size=\{16\}\s+/>\s+</button>', '<BackButton fallbackHref="/dashboard/journal" className="oa-btn" />') },
  @{ Rel = 'src\app\dashboard\invoices\new\page.tsx'; Pairs = @('import { useState, useEffect, useRef, Fragment } from "react"', 'import { useState, useEffect, useRef, Fragment } from "react"
import BackButton from "@/components/BackButton"', '  ArrowLeft, Plus, Trash2, Send, Search, X, Download, CheckCircle,', '  Plus, Trash2, Send, Search, X, Download, CheckCircle,'); Regex = @('<button\s+className="inv\-btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/invoices"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/invoices" className="inv-btn" />') },
  @{ Rel = 'src\app\dashboard\bills\new\page.tsx'; Pairs = @('import { useState, useEffect, useRef, useCallback, useMemo, Fragment } from "react"', 'import { useState, useEffect, useRef, useCallback, useMemo, Fragment } from "react"
import BackButton from "@/components/BackButton"', '  ArrowLeft, Plus, Trash2, Search, X, Download, CheckCircle,', '  Plus, Trash2, Search, X, Download, CheckCircle,'); Regex = @('<button\s+className="inv\-btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/bills"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/bills" className="inv-btn" />') },
  @{ Rel = 'src\app\dashboard\receipts\new\page.tsx'; Pairs = @('import { useState, useEffect, useRef } from "react"', 'import { useState, useEffect, useRef } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, Search, X, CheckCircle, RefreshCw, Paperclip, ChevronDown, FileText, Upload, Send } from "lucide-react"', 'import { Search, X, CheckCircle, RefreshCw, Paperclip, ChevronDown, FileText, Upload, Send } from "lucide-react"'); Regex = @('<button\s+className="inv\-btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/receipts"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/receipts" className="inv-btn" />') },
  @{ Rel = 'src\app\dashboard\receipts\apply-advance\page.tsx'; Pairs = @('import { Suspense, useEffect, useMemo, useState } from "react"', 'import { Suspense, useEffect, useMemo, useState } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, CheckCircle, AlertCircle } from "lucide-react"', 'import { CheckCircle, AlertCircle } from "lucide-react"'); Regex = @('<button\s+className="oa\-btn"\s+onClick=\{\(\)\s+=>\s+router\.back\(\)\}\s+aria\-label="Back"><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/receipts" className="oa-btn" />') },
  @{ Rel = 'src\app\dashboard\payments\new\page.tsx'; Pairs = @('import { useState, useEffect, useRef } from "react"', 'import { useState, useEffect, useRef } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, Search, X, CheckCircle, RefreshCw, Paperclip, ChevronDown, FileText, Upload } from "lucide-react"', 'import { Search, X, CheckCircle, RefreshCw, Paperclip, ChevronDown, FileText, Upload } from "lucide-react"'); Regex = @('<button\s+className="pay\-btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/payments"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/payments" className="pay-btn" />') },
  @{ Rel = 'src\app\dashboard\cash-sales\new\page.tsx'; Pairs = @('import { Suspense, useState, useEffect } from "react"', 'import { Suspense, useState, useEffect } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, Plus, Trash2, CheckCircle } from "lucide-react"', 'import { Plus, Trash2, CheckCircle } from "lucide-react"'); Regex = @('<button\s+className="cs\-btn"\s+onClick=\{\(\)\s+=>\s+router\.push\(isEditMode\s+\?\s+"/dashboard/cash\-sales/"\s+\+\s+editId\s+:\s+"/dashboard/cash\-sales"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref={isEditMode ? "/dashboard/cash-sales/" + editId : "/dashboard/cash-sales"} className="cs-btn" />') },
  @{ Rel = 'src\app\dashboard\sales-returns\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"', 'import { Eye, Search, ArrowUpDown, ArrowUp, ArrowDown, ArrowLeft } from "lucide-react"', 'import { Eye, Search, ArrowUpDown, ArrowUp, ArrowDown } from "lucide-react"'); Regex = @('<button\s+className="btn\-icon"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/invoices"\)\}\s+title="Back\s+to\s+Sales\s+Invoices"\s+style=\{\{\s+padding:\s+8\s+\}\}>\s+<ArrowLeft\s+size=\{16\}\s+/>\s+</button>', '<BackButton fallbackHref="/dashboard/invoices" className="btn-icon" style={{ padding: 8 }} />') },
  @{ Rel = 'src\app\dashboard\purchase-returns\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"', 'import { Eye, Search, ArrowUpDown, ArrowUp, ArrowDown, ArrowLeft } from "lucide-react"', 'import { Eye, Search, ArrowUpDown, ArrowUp, ArrowDown } from "lucide-react"'); Regex = @('<button\s+className="btn\-icon"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/bills"\)\}\s+title="Back\s+to\s+Purchase\s+Bills"\s+style=\{\{\s+padding:\s+8\s+\}\}>\s+<ArrowLeft\s+size=\{16\}\s+/>\s+</button>', '<BackButton fallbackHref="/dashboard/bills" className="btn-icon" style={{ padding: 8 }} />') },
  @{ Rel = 'src\app\dashboard\purchase-orders\new\page.tsx'; Pairs = @('import { useState, useEffect, useRef } from "react"', 'import { useState, useEffect, useRef } from "react"
import BackButton from "@/components/BackButton"', '  ArrowLeft, Plus, Trash2, Search, X, Save, CheckCircle,', '  Plus, Trash2, Search, X, Save, CheckCircle,'); Regex = @('<button\s+className="inv\-btn"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/purchase\-orders"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/purchase-orders" className="inv-btn" />') },
  @{ Rel = 'src\app\dashboard\journal\new\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, Plus, Trash2, CheckCircle } from "lucide-react"', 'import { Plus, Trash2, CheckCircle } from "lucide-react"'); Regex = @('<button\s+className="btn\s+btn\-outline"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/journal"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/journal" className="btn btn-outline" />') },
  @{ Rel = 'src\app\dashboard\accounts\new\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, Plus, CheckCircle } from "lucide-react"', 'import { Plus, CheckCircle } from "lucide-react"'); Regex = @('<button\s+className="btn\s+btn\-outline"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/accounts"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/accounts" className="btn btn-outline" />') },
  @{ Rel = 'src\app\dashboard\customers\new\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, Plus, CheckCircle } from "lucide-react"', 'import { Plus, CheckCircle } from "lucide-react"'); Regex = @('<button\s+className="btn\s+btn\-back"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/customers"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/customers" className="btn btn-back" />') },
  @{ Rel = 'src\app\dashboard\suppliers\new\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, Plus, CheckCircle } from "lucide-react"', 'import { Plus, CheckCircle } from "lucide-react"'); Regex = @('<button\s+className="btn\s+btn\-back"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/suppliers"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/suppliers" className="btn btn-back" />') },
  @{ Rel = 'src\app\dashboard\products\new\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, Plus, CheckCircle, ImagePlus, Save } from "lucide-react"', 'import { Plus, CheckCircle, ImagePlus, Save } from "lucide-react"'); Regex = @('<button\s+className="btn\s+btn\-back"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/products"\)\}><ArrowLeft\s+size=\{16\}\s+/></button>', '<BackButton fallbackHref="/dashboard/products" className="btn btn-back" />') },
  @{ Rel = 'src\app\dashboard\products\[id]\edit\page.tsx'; Pairs = @('import { useState, useEffect } from "react"', 'import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"', 'import { ArrowLeft, Save, Trash2 } from "lucide-react"', 'import { Save, Trash2 } from "lucide-react"'); Regex = @('<button\s+className="inv\-btn\s+inv\-btn\-outline"\s+onClick=\{\(\)\s+=>\s+router\.push\("/dashboard/products"\)\}>\s+<ArrowLeft\s+size=\{16\}\s+/>\s+</button>', '<BackButton fallbackHref="/dashboard/products" className="inv-btn inv-btn-outline" />') }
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
    if ($text -match '<BackButton') { Write-Host "Already done: $($job.Rel)"; continue }
    for ($i = 0; $i -lt $job.Pairs.Count; $i += 2) {
      $old = $job.Pairs[$i]; $new = $job.Pairs[$i + 1]
      $n = Count-Of $text $old
      if ($n -ne 1) { throw "anchor found $n times (need 1): $old" }
      $text = $text.Replace($old, $new)
    }
    for ($i = 0; $i -lt $job.Regex.Count; $i += 2) {
      $pat = $job.Regex[$i]; $rep = $job.Regex[$i + 1]
      $m = [regex]::Matches($text, $pat)
      if ($m.Count -ne 1) { throw "back button found $($m.Count) times (need 1)" }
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
  if ($t -notmatch '<BackButton') { $problems += "$($job.Rel) : back arrow not converted" }
}
Write-Host ""
Write-Host "Patched $ok of $($jobs.Count) files. Skipped: $($skipped.Count)"
if ($problems.Count -eq 0) {
  Write-Host "SELF-CHECK OK: all $($jobs.Count) pages converted with their imports." -ForegroundColor Green
} else {
  Write-Host "SELF-CHECK FAILED:" -ForegroundColor Red
  $problems | ForEach-Object { Write-Host "  $_" -ForegroundColor Red }
}
