// Location / Activity are always on for NGO and Construction.
// Trading / Service companies need the "analytic_tags" switch.
import { usePlan } from "@/contexts/PlanContext"

export const NO_TAGS: never[] = []

// true only when we know the company needs the switch and the switch is off
export function useTagsOff(): boolean {
  const { hasFeature, businessType, loading } = usePlan()
  if (loading || !businessType || businessType === "ngo" || businessType === "construction") return false
  return !hasFeature("analytic_tags")
}
