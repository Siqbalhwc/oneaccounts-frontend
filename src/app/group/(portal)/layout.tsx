// Server-side guard for the whole Group portal.
// Anyone who is not an ACTIVE group owner (and not a company user) is sent to /group/login.
import { redirect } from "next/navigation"
import { requireGroupOwner } from "@/lib/portalServer"
import { PORTAL_CSS } from "@/lib/portalStyles"
import GroupTopBar from "./GroupTopBar"

export const dynamic = "force-dynamic"

export default async function GroupPortalLayout({ children }: { children: React.ReactNode }) {
  const o = await requireGroupOwner()
  if (o.error) {
    redirect("/group/login")
  }
  return (
    <div style={{ minHeight: "100vh", background: "var(--bg)", fontFamily: "var(--font-family)" }}>
      <style>{PORTAL_CSS}</style>
      <GroupTopBar groupName={o.groupName} />
      <div style={{ maxWidth: 1180, margin: "0 auto", padding: "24px 20px" }}>{children}</div>
    </div>
  )
}
