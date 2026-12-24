# apply_aging_tag_filters.ps1
# AR Aging + AP Aging: adds Location and Activity filters (based on the Default Location / Activity of each customer / vendor).
# Screen, totals, PDF and Excel all follow the filter. No SQL needed.
# Run from the frontend folder (the one with package.json).
# Changes: ar-aging/page.tsx, ap-aging/page.tsx, and adds src/components/AgingTagFilters.tsx
# Safe: all expected text must be found exactly once, otherwise NOTHING is written. Originals are backed up one folder above.

$ErrorActionPreference = 'Stop'
$root = (Get-Location).Path
if (-not (Test-Path -LiteralPath (Join-Path $root 'package.json')) -or -not (Test-Path -LiteralPath (Join-Path $root 'src'))) {
    Write-Host "STOP: run this from the frontend folder (the one that contains package.json). Nothing changed." -ForegroundColor Red
    return
}
$compPath = Join-Path $root 'src\components\AgingTagFilters.tsx'
if (Test-Path -LiteralPath $compPath) { Write-Host "STOP: AgingTagFilters.tsx already exists - looks already applied. Nothing changed." -ForegroundColor Red; return }

$targets = @()

$pairs = @()
$f = @'
import { netOffsets } from "@/lib/agingNet"

'@
$r = @'
import { netOffsets } from "@/lib/agingNet"
import { useAgingTagFilter, AgingTagFilters } from "@/components/AgingTagFilters"

'@
$pairs += ,@('import', $f, $r)
$f = @'
const [groups, setGroups] = useState<CustomerGroup[]>([])
'@
$r = @'
const [allGroups, setGroups] = useState<CustomerGroup[]>([])
'@
$pairs += ,@('unfiltered list', $f, $r)
$f = @'
  // Totals

'@
$r = @'
  // Location / Activity filter (from the default saved on each record). Screen, totals, PDF and Excel all use this list.
  const tags = useAgingTagFilter("customers")
  const groups = useMemo(() => allGroups.filter((g) => tags.matches(g.customerId)), [allGroups, tags.matches])

  // Totals

'@
$pairs += ,@('filtered list', $f, $r)
$f = @'
const allExpanded = groups.length > 0 && expanded.size === groups.length
'@
$r = @'
const allExpanded = groups.length > 0 && groups.every((g) => expanded.has(g.customerId))
'@
$pairs += ,@('expand all', $f, $r)
$f = @'
+ " | Age from: " + (ageBasis === "invoice" ? "Invoice date" : "Due date")
    exportAgingExcel
'@
$r = @'
+ " | Age from: " + (ageBasis === "invoice" ? "Invoice date" : "Due date") + tags.label
    exportAgingExcel
'@
$pairs += ,@('Excel label', $f, $r)
$f = @'
filterLabel: filterLabel + " | Age from: " + (ageBasis === "invoice" ? "Invoice date" : "Due date"),
'@
$r = @'
filterLabel: filterLabel + " | Age from: " + (ageBasis === "invoice" ? "Invoice date" : "Due date") + tags.label,
'@
$pairs += ,@('PDF label', $f, $r)
$f = @'
<option value="due">Due date</option>
        </select>

'@
$r = @'
<option value="due">Due date</option>
        </select>
        <AgingTagFilters tags={tags} className="ar-input" />

'@
$pairs += ,@('drop-downs', $f, $r)
$f = @'
{loading && <div style
'@
$r = @'
{(loading || tags.pending) && <div style
'@
$pairs += ,@('loading', $f, $r)
$f = @'
{!loading && groups.length === 0 && !loadError && <div
'@
$r = @'
{!loading && tags.error && <div role="alert" style={{ padding: 16, color: "var(--danger)", fontSize: 13 }}>The Location / Activity filter could not be applied: {tags.error}</div>}
        {!loading && !tags.pending && !tags.error && groups.length === 0 && !loadError && <div
'@
$pairs += ,@('empty message', $f, $r)
$targets += ,@('src/app/dashboard/reports/ar-aging/page.tsx', $pairs)

$pairs = @()
$f = @'
import { netOffsets } from "@/lib/agingNet"

'@
$r = @'
import { netOffsets } from "@/lib/agingNet"
import { useAgingTagFilter, AgingTagFilters } from "@/components/AgingTagFilters"

'@
$pairs += ,@('import', $f, $r)
$f = @'
const [groups, setGroups] = useState<SupplierGroup[]>([])
'@
$r = @'
const [allGroups, setGroups] = useState<SupplierGroup[]>([])
'@
$pairs += ,@('unfiltered list', $f, $r)
$f = @'
  // Totals

'@
$r = @'
  // Location / Activity filter (from the default saved on each record). Screen, totals, PDF and Excel all use this list.
  const tags = useAgingTagFilter("suppliers")
  const groups = useMemo(() => allGroups.filter((g) => tags.matches(g.supplierId)), [allGroups, tags.matches])

  // Totals

'@
$pairs += ,@('filtered list', $f, $r)
$f = @'
const allExpanded = groups.length > 0 && expanded.size === groups.length
'@
$r = @'
const allExpanded = groups.length > 0 && groups.every((g) => expanded.has(g.supplierId))
'@
$pairs += ,@('expand all', $f, $r)
$f = @'
+ " | Age from: " + (ageBasis === "invoice" ? "Invoice date" : "Due date")
    exportAgingExcel
'@
$r = @'
+ " | Age from: " + (ageBasis === "invoice" ? "Invoice date" : "Due date") + tags.label
    exportAgingExcel
'@
$pairs += ,@('Excel label', $f, $r)
$f = @'
filterLabel: filterLabel + " | Age from: " + (ageBasis === "invoice" ? "Invoice date" : "Due date"),
'@
$r = @'
filterLabel: filterLabel + " | Age from: " + (ageBasis === "invoice" ? "Invoice date" : "Due date") + tags.label,
'@
$pairs += ,@('PDF label', $f, $r)
$f = @'
<option value="due">Due date</option>
        </select>

'@
$r = @'
<option value="due">Due date</option>
        </select>
        <AgingTagFilters tags={tags} className="ap-input" />

'@
$pairs += ,@('drop-downs', $f, $r)
$f = @'
{loading && <div style
'@
$r = @'
{(loading || tags.pending) && <div style
'@
$pairs += ,@('loading', $f, $r)
$f = @'
{!loading && groups.length === 0 && !loadError && <div
'@
$r = @'
{!loading && tags.error && <div role="alert" style={{ padding: 16, color: "var(--danger)", fontSize: 13 }}>The Location / Activity filter could not be applied: {tags.error}</div>}
        {!loading && !tags.pending && !tags.error && groups.length === 0 && !loadError && <div
'@
$pairs += ,@('empty message', $f, $r)
$targets += ,@('src/app/dashboard/reports/ap-aging/page.tsx', $pairs)

$component = @'
"use client"

// AR / AP Aging: Location and Activity filters.
// Rule: a customer / vendor belongs to the Default Location / Activity saved on its own record,
// so the whole balance stays together (opening balance, advances and offsets included).
import { useCallback, useEffect, useState } from "react"
import { createBrowserClient } from "@supabase/ssr"
import { useCompany } from "@/contexts/CompanyContext"
import { usePlan } from "@/contexts/PlanContext"
import { usePersistedState } from "@/hooks/useReportFilters"

type Option = { id: number; name: string }
type Tag = { location: number | null; activity: number | null }

const PAGE = 1000 // the database returns at most 1000 rows per request

export function useAgingTagFilter(table: "customers" | "suppliers") {
  const { companyId } = useCompany()
  const { hasFeature, businessType } = usePlan()
  const [supabase] = useState(() => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!))

  const [locations, setLocations] = useState<Option[]>([])
  const [activities, setActivities] = useState<Option[]>([])
  const [names, setNames] = useState({ location: "Location", activity: "Activity" })
  const [partyTags, setPartyTags] = useState<Map<number, Tag> | null>(null)
  const [error, setError] = useState("")
  const [locationValue, setLocation] = usePersistedState<string>("tagLocation", "all")
  const [activityValue, setActivity] = usePersistedState<string>("tagActivity", "all")

  useEffect(() => {
    if (!companyId) return
    let stale = false
    setPartyTags(null)
    setError("")

    const load = async () => {
      const [loc, act, company] = await Promise.all([
        supabase.from("locations").select("id, name").eq("company_id", companyId).is("deleted_at", null).order("name"),
        supabase.from("activities").select("id, name").eq("company_id", companyId).is("deleted_at", null).order("name"),
        supabase.from("companies").select("location_label, activity_label").eq("id", companyId).single(),
      ])
      const map = new Map<number, Tag>()
      let failed = loc.error || act.error
      for (let from = 0; !failed; from += PAGE) {
        const { data, error: e } = await supabase
          .from(table)
          .select("id, default_location_id, default_activity_id")
          .eq("company_id", companyId)
          .order("id")
          .range(from, from + PAGE - 1)
        if (e) { failed = e; break }
        ;(data || []).forEach((r: any) => map.set(Number(r.id), { location: r.default_location_id ?? null, activity: r.default_activity_id ?? null }))
        if (!data || data.length < PAGE) break
      }
      if (stale) return
      if (failed) { setError(failed.message || "Could not load the filters."); return }
      setLocations((loc.data || []) as Option[])
      setActivities((act.data || []) as Option[])
      setNames({
        location: ((company.data as any)?.location_label || "").trim() || "Location",
        activity: ((company.data as any)?.activity_label || "").trim() || "Activity",
      })
      setPartyTags(map)
    }
    load()
    return () => { stale = true }
  }, [companyId, table, supabase])

  // Shown when optional tags are switched on, or when at least one record already has a default saved
  const tagsOn = hasFeature("analytic_tags") && !!businessType && businessType !== "ngo" && businessType !== "construction"
  const rows = partyTags ? Array.from(partyTags.values()) : []
  const showLocation = locations.length > 0 && (tagsOn || rows.some((t) => t.location != null))
  const showActivity = activities.length > 0 && (tagsOn || rows.some((t) => t.activity != null))

  // A remembered choice is kept while the lists load, and ignored if it no longer exists
  const clean = (value: string, list: Option[]) =>
    value === "all" || value === "none" || !partyTags || list.some((o) => String(o.id) === value) ? value : "all"
  const location = partyTags && !showLocation ? "all" : clean(locationValue, locations)
  const activity = partyTags && !showActivity ? "all" : clean(activityValue, activities)
  const active = location !== "all" || activity !== "all"

  const matches = useCallback(
    (partyId: number) => {
      if (location === "all" && activity === "all") return true
      if (!partyTags) return false
      const tag = partyTags.get(Number(partyId))
      const fits = (chosen: string, id: number | null | undefined, list: Option[]) => {
        if (chosen === "all") return true
        const known = id != null && list.some((o) => o.id === id)
        return chosen === "none" ? !known : known && String(id) === chosen
      }
      return fits(location, tag?.location, locations) && fits(activity, tag?.activity, activities)
    },
    [location, activity, partyTags, locations, activities]
  )

  const describe = (title: string, chosen: string, list: Option[]) =>
    chosen === "all" ? "" : " | " + title + ": " + (chosen === "none" ? "Unassigned" : list.find((o) => String(o.id) === chosen)?.name || "")

  return {
    matches,
    pending: active && !partyTags && !error,
    error: active ? error : "",
    label: describe(names.location, location, locations) + describe(names.activity, activity, activities),
    filters: [
      { key: "location", show: showLocation, title: names.location, value: location, options: locations, onChange: setLocation },
      { key: "activity", show: showActivity, title: names.activity, value: activity, options: activities, onChange: setActivity },
    ],
  }
}

export function AgingTagFilters({ tags, className }: { tags: ReturnType<typeof useAgingTagFilter>; className: string }) {
  return (
    <>
      {tags.filters.filter((f) => f.show).map((f) => (
        <div key={f.key} style={{ display: "flex", alignItems: "center", gap: 8, maxWidth: "100%" }}>
          <label style={{ fontSize: 13, color: "var(--text-muted)" }}>{f.title}:</label>
          <select className={className} aria-label={f.title} value={f.value} onChange={(e) => f.onChange(e.target.value)} style={{ maxWidth: 240, minWidth: 0 }}>
            <option value="all">All</option>
            {f.options.map((o) => <option key={o.id} value={String(o.id)}>{o.name}</option>)}
            <option value="none">Unassigned</option>
          </select>
        </div>
      ))}
    </>
  )
}

'@

# ---- read both files, apply every edit in memory, stop on any doubt ----
$prepared = @()
foreach ($t in $targets) {
    $rel = $t[0]
    $path = Join-Path $root ($rel -replace '/', '\')
    if (-not (Test-Path -LiteralPath $path)) { Write-Host "STOP: file not found: $rel. Nothing changed." -ForegroundColor Red; return }
    $bytes = [IO.File]::ReadAllBytes($path)
    $bom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
    $skip = $(if ($bom) { 3 } else { 0 })
    $raw = (New-Object Text.UTF8Encoding($false)).GetString($bytes, $skip, $bytes.Length - $skip)
    $crlf = ([regex]::Matches($raw, "`r`n")).Count
    $lf   = ([regex]::Matches($raw, "(?<!`r)`n")).Count
    if ($crlf -gt 0 -and $lf -gt 0) { Write-Host "STOP: $rel has mixed line endings. Nothing changed." -ForegroundColor Red; return }
    $text = $raw -replace "`r`n", "`n"
    foreach ($x in $t[1]) {
        $find = ($x[1] -replace "`r`n", "`n")
        $repl = ($x[2] -replace "`r`n", "`n")
        $count = ([regex]::Matches($text, [regex]::Escape($find))).Count
        if ($count -ne 1) { Write-Host "STOP: edit '$($x[0])' - expected text found $count time(s) (need exactly 1) in $rel. Nothing changed." -ForegroundColor Red; return }
        $text = $text.Replace($find, $repl)
    }
    $prepared += ,@($rel, $path, $bom, $crlf, $text)
}

# ---- backup OUTSIDE the project ----
$stamp = Get-Date -Format 'yyyyMMdd_HHmmss'
$bdir = Join-Path (Split-Path $root -Parent) "_backup_aging_tags_$stamp"
New-Item -ItemType Directory -Path $bdir | Out-Null
foreach ($p in $prepared) { Copy-Item -LiteralPath $p[1] -Destination (Join-Path $bdir (($p[0].Split('/'))[-2] + '_page.tsx')) }

# ---- write; restore everything if anything fails ----
try {
    $plain = New-Object Text.UTF8Encoding($false)
    $compText = ($component -replace "`r`n", "`n").TrimEnd() + "`n"
    if ($prepared[0][3] -gt 0) { $compText = $compText -replace "`n", "`r`n" }
    [IO.File]::WriteAllText($compPath, $compText, $plain)
    foreach ($p in $prepared) {
        $new = $p[4]
        if ($p[3] -gt 0) { $new = $new -replace "`n", "`r`n" }
        $enc = New-Object Text.UTF8Encoding($p[2])
        [IO.File]::WriteAllBytes($p[1], [byte[]]($enc.GetPreamble() + $enc.GetBytes($new)))
    }
    foreach ($p in $prepared) {
        if (-not ([IO.File]::ReadAllText($p[1]).Contains('AgingTagFilters'))) { throw "check failed for $($p[0])" }
    }
    Write-Host "DONE. Location and Activity filters added to AR Aging and AP Aging." -ForegroundColor Green
    Write-Host "Backup of the original files: $bdir" -ForegroundColor Green
    Write-Host "Next: run  npm run build" -ForegroundColor Yellow
} catch {
    foreach ($p in $prepared) { Copy-Item -LiteralPath (Join-Path $bdir (($p[0].Split('/'))[-2] + '_page.tsx')) -Destination $p[1] -Force }
    if (Test-Path -LiteralPath $compPath) { Remove-Item -LiteralPath $compPath }
    Write-Host "STOP: $($_.Exception.Message). Original files restored." -ForegroundColor Red
}
