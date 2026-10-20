# Phase 0 - breadcrumb trail: patches 2 existing files (checks every anchor first, writes nothing if any check fails)
$ErrorActionPreference = "Stop"
$base = Get-Location

function Count-Of($text, $needle) {
  return ($text.Split([string[]]@($needle), [System.StringSplitOptions]::None).Count - 1)
}

$ledgerPath = Join-Path $base "src\app\dashboard\reports\customer-ledger\page.tsx"
$layoutPath = Join-Path $base "src\components\dashboard\DashboardLayoutClient.tsx"

$jobs = @(
  @{ Path = $ledgerPath; Pairs = @(
    @('import CurrencyTag from "@/components/CurrencyTag"',
      "import CurrencyTag from `"@/components/CurrencyTag`"`nimport BackButton from `"@/components/BackButton`"`nimport { usePersistedState } from `"@/hooks/useReportFilters`""),
    @('import { ArrowLeft, ArrowUpDown, ArrowUp, ArrowDown, Printer, Download } from "lucide-react"',
      'import { ArrowUpDown, ArrowUp, ArrowDown, Printer, Download } from "lucide-react"'),
    @('const [selectedCustomerId, setSelectedCustomerId] = useState<string>(urlCustomerId || "")',
      'const [selectedCustomerId, setSelectedCustomerId] = usePersistedState<string>("customerId", urlCustomerId || "")'),
    @('const [startDate, setStartDate] = useState(searchParams.get("startDate") || `${now.getFullYear()}-01-01`)',
      'const [startDate, setStartDate] = usePersistedState<string>("startDate", searchParams.get("startDate") || `${now.getFullYear()}-01-01`)'),
    @('const [endDate, setEndDate] = useState(searchParams.get("endDate") || now.toISOString().split("T")[0])',
      'const [endDate, setEndDate] = usePersistedState<string>("endDate", searchParams.get("endDate") || now.toISOString().split("T")[0])'),
    @('const [sortField, setSortField] = useState<SortField>("date")',
      'const [sortField, setSortField] = usePersistedState<SortField>("sortField", "date")'),
    @('const [sortDir, setSortDir] = useState<SortDir>("asc")',
      'const [sortDir, setSortDir] = usePersistedState<SortDir>("sortDir", "asc")')
  ); Regex = @(,
    @('<button className="oa-btn oa-btn-outline" onClick=\{\(\) => router\.push\("/dashboard/reports"\)\}>\s*<ArrowLeft size=\{16\} />\s*</button>',
      '<BackButton fallbackHref="/dashboard/reports" />')
  ) },
  @{ Path = $layoutPath; Pairs = @(
    @('<div style={{ position: "relative", minHeight: "100vh", background: "var(--bg)", paddingBottom: "60px" }}>',
      "<div style={{ position: `"relative`", minHeight: `"100vh`", background: `"var(--bg)`", paddingBottom: `"60px`" }}>`n                  <Breadcrumb />"),
    @('<MobileBottomNav onMenuClick={() => setDrawerOpen(true)} />',
      '<div data-oa-nav><MobileBottomNav onMenuClick={() => setDrawerOpen(true)} /></div>'),
    @('<MobileDrawer isOpen={drawerOpen} onClose={() => setDrawerOpen(false)} />',
      '<div data-oa-nav><MobileDrawer isOpen={drawerOpen} onClose={() => setDrawerOpen(false)} /></div>')
  ); Regex = @() }
)

# Phase 1: build all new texts, verify every anchor appears exactly once
$results = @()
foreach ($job in $jobs) {
  if (-not (Test-Path -LiteralPath $job.Path)) { throw "File not found: $($job.Path)" }
  $bytes = [System.IO.File]::ReadAllBytes($job.Path)
  $hasBom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
  $text = [System.IO.File]::ReadAllText($job.Path)
  foreach ($p in $job.Pairs) {
    $n = Count-Of $text $p[0]
    if ($n -ne 1) { throw "Anchor found $n times (need exactly 1) in $($job.Path): $($p[0])" }
    $text = $text.Replace($p[0], $p[1])
  }
  foreach ($r in $job.Regex) {
    $m = [regex]::Matches($text, $r[0])
    if ($m.Count -ne 1) { throw "Pattern found $($m.Count) times (need exactly 1) in $($job.Path): $($r[0])" }
    $text = [regex]::Replace($text, $r[0], $r[1])
  }
  $results += @{ Path = $job.Path; Text = $text; Bom = $hasBom }
}

# Phase 2: write
foreach ($r in $results) {
  $enc = New-Object System.Text.UTF8Encoding($r.Bom)
  [System.IO.File]::WriteAllText($r.Path, $r.Text, $enc)
  Write-Host "Patched: $($r.Path)"
}
Write-Host "Phase 0 patch applied OK."