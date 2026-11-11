"use client"

import { useRouter } from "next/navigation"
import { ShieldCheck, ArrowRight } from "lucide-react"
import { usePlan } from "@/contexts/PlanContext"

// The old fixed table that lived here was out of date. Roles are now managed on the Roles & Access page.
export default function PermissionsPage() {
  const router = useRouter()
  const { hasFeature } = usePlan()
  const on = hasFeature("role_access")
  const target = on ? "/dashboard/settings/roles-access" : "/dashboard/admin/users"
  return (
    <div style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", color: "var(--text)", fontFamily: "'Inter', sans-serif" }}>
      <div style={{ maxWidth: 520, margin: "40px auto", background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, padding: 28, textAlign: "center" }}>
        <div style={{ color: "var(--primary)", marginBottom: 12 }}><ShieldCheck size={30} /></div>
        <h1 style={{ fontSize: 18, fontWeight: 800, margin: "0 0 6px", color: "var(--text)" }}>{on ? "Roles & Access" : "Users & Roles"}</h1>
        <p style={{ fontSize: 13, color: "var(--text-muted)", margin: "0 0 18px" }}>
          {on ? "Permissions are now managed on the Roles & Access page." : "Roles are managed on the Users & Roles page."}
        </p>
        <button className="btn" onClick={() => router.push(target)} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          {on ? "Open Roles & Access" : "Open Users & Roles"} <ArrowRight size={14} />
        </button>
      </div>
    </div>
  )
}
