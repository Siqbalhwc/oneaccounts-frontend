// Features are switched on and off by the OneAccounts super admin only.
// Companies choose what they want on the Plan & Billing page.
import { redirect } from "next/navigation"

export default function FeatureManagerPage() {
  redirect("/dashboard/upgrade")
}
