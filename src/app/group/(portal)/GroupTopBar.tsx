"use client"

import { createClient } from "@/lib/supabase/client"

export default function GroupTopBar({ groupName }: { groupName: string }) {
  const supabase = createClient()
  const signOut = async () => {
    await supabase.auth.signOut()
    window.location.href = "/group/login"
  }
  return (
    <div style={{
      background: "var(--topbar-bg)", borderBottom: "1px solid var(--topbar-border)",
      padding: "0 20px", height: 52, display: "flex", alignItems: "center",
      justifyContent: "space-between",
    }}>
      <div style={{ fontWeight: 800, fontSize: 15, color: "var(--text)" }}>
        Group Portal <span style={{ fontWeight: 500, color: "var(--text-muted)" }}>- {groupName}</span>
      </div>
      <button onClick={signOut} style={{
        border: "1px solid var(--border)", background: "var(--card)", color: "var(--text)",
        borderRadius: 8, padding: "6px 12px", fontSize: 13, cursor: "pointer",
      }}>
        Sign out
      </button>
    </div>
  )
}
