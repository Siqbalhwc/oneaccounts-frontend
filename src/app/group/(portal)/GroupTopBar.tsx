"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { createClient } from "@/lib/supabase/client"

export default function GroupTopBar({ groupName }: { groupName: string }) {
  const supabase = createClient()
  const pathname = usePathname()
  const signOut = async () => {
    await supabase.auth.signOut()
    window.location.href = "/group/login"
  }
  return (
    <div className="gp-topbar">
      <div style={{ display: "flex", alignItems: "center", gap: 18, flexWrap: "wrap" }}>
        <div style={{ fontWeight: 800, fontSize: 15 }}>
          Group Portal <span style={{ fontWeight: 500, opacity: 0.8 }}>- {groupName}</span>
        </div>
        <nav style={{ display: "flex", gap: 6 }}>
          <Link href="/group" className={pathname === "/group" ? "active" : ""}>Dashboard</Link>
          <Link href="/group/companies" className={pathname === "/group/companies" ? "active" : ""}>Companies</Link>
        </nav>
      </div>
      <button onClick={signOut} className="gp-btn gp-btn-secondary gp-btn-sm">Sign out</button>
    </div>
  )
}
