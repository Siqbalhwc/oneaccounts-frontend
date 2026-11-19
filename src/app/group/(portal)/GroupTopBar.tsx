"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { LayoutDashboard, TrendingUp, Scale, Building2, LogOut, Network, Package, Users, Truck } from "lucide-react"
import { createClient } from "@/lib/supabase/client"

const NAV = [
  { href: "/group", label: "Dashboard", Icon: LayoutDashboard },
  { href: "/group/profit-loss", label: "Profit & Loss", Icon: TrendingUp },
  { href: "/group/balance-sheet", label: "Balance Sheet", Icon: Scale },
  { href: "/group/stock", label: "Stock", Icon: Package },
  { href: "/group/customer-balances", label: "Customers", Icon: Users },
  { href: "/group/vendor-balances", label: "Vendors", Icon: Truck },
  { href: "/group/companies", label: "Companies", Icon: Building2 },
]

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
        <div style={{ display: "flex", alignItems: "center", gap: 10, fontWeight: 800, fontSize: 15 }}>
          <span className="gp-brand"><Network size={17} /></span>
          <span>{groupName}<span style={{ fontWeight: 500, opacity: 0.75 }}> &middot; Group Portal</span></span>
        </div>
        <nav style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
          {NAV.map(({ href, label, Icon }) => (
            <Link key={href} href={href} className={pathname === href ? "active" : ""}><Icon size={15} />{label}</Link>
          ))}
        </nav>
      </div>
      <button onClick={signOut} className="gp-btn gp-btn-secondary gp-btn-sm"><LogOut size={14} /> Sign out</button>
    </div>
  )
}
