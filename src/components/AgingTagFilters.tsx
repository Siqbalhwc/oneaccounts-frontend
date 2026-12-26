"use client"

// AR / AP Aging: Location and Activity filters.
// Rule: a customer / vendor belongs to the Default Location / Activity saved on its own record,
// so the whole balance stays together (opening balance, advances and offsets included).
import { useCallback, useEffect, useState } from "react"
import { createBrowserClient } from "@supabase/ssr"
import { useCompany } from "@/contexts/CompanyContext"
import { usePlan } from "@/contexts/PlanContext"
import { useTagsOff } from "@/hooks/useTagsOff"
import { usePersistedState } from "@/hooks/useReportFilters"

type Option = { id: number; name: string }
type Tag = { location: number | null; activity: number | null }

const PAGE = 1000 // the database returns at most 1000 rows per request

export function useAgingTagFilter(table: "customers" | "suppliers") {
  const { companyId } = useCompany()
  const { hasFeature, businessType } = usePlan()
  const [supabase] = useState(() => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!))

  const tagsOff = useTagsOff()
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
  const showLocation = !tagsOff && locations.length > 0 && (tagsOn || rows.some((t) => t.location != null))
  const showActivity = !tagsOff && activities.length > 0 && (tagsOn || rows.some((t) => t.activity != null))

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
