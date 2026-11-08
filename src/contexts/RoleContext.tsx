"use client"
import { createContext, useContext, useEffect, useMemo, useState, useRef } from "react"
import { createClient } from "@/lib/supabase/client"
import { buildRights, can as canDo, RIGHTS_ENFORCED, type RightsSet, type Action } from "@/lib/rights"

interface RoleContextType {
  role: string | null
  loading: boolean
  // R1: the user's detailed rights (View/Create/Edit/Delete per module). Loaded, but NOT enforced yet.
  rights: RightsSet | null
  can: (module: string, action?: Action) => boolean
  canSeeCosts: () => boolean
}

const RoleContext = createContext<RoleContextType>({
  role: null,
  loading: true,
  rights: null,
  can: () => true,
  canSeeCosts: () => true,
})

export function RoleProvider({ children }: { children: React.ReactNode }) {
  const [role, setRole] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [access, setAccess] = useState<{ role: string | null; user_permissions: any; role_permissions: any } | null>(null)
  const finishedRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    const finished = () => finishedRef.current

    // Safety timer - if role still null after 5s, default to admin
    const safetyTimer = setTimeout(() => {
      if (!cancelled && !finished()) {
        setRole("admin")
        setLoading(false)
        finishedRef.current = true
      }
    }, 5000)

    const fetchRole = async () => {
      const supabase = createClient()

      const { data: { user }, error: userError } = await supabase.auth.getUser()
      if (cancelled || finished()) return
      if (userError || !user) {
        // No user -> keep role null, but stop loading so pages won't hang
        if (!finished()) {
          setRole("admin")    // default for unauthenticated/trial users
          setLoading(false)
          finishedRef.current = true
        }
        return
      }

      // Fetch role from user_roles table ONLY - never from JWT metadata
      const { data: roleData } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user.id)
        .eq("is_active", true)
        .maybeSingle()

      if (!cancelled && !finished()) {
        clearTimeout(safetyTimer)
        setRole(roleData?.role || "admin")   // fallback for new users without a role row
        setLoading(false)
        finishedRef.current = true
      }
    }

    fetchRole()
    return () => {
      cancelled = true
      clearTimeout(safetyTimer)
    }
  }, [])

  // R1: load the detailed rights once the role is known. Completely separate from the role loading above:
  // any failure here (function not installed yet, network) is ignored and changes nothing for the user.
  useEffect(() => {
    if (loading) return
    let cancelled = false
    ;(async () => {
      try {
        const supabase = createClient()
        const { data, error } = await supabase.rpc("get_my_access")
        if (!cancelled && !error && data) setAccess(data as any)
      } catch {
        /* ignore - rights stay unloaded and nothing is restricted */
      }
    })()
    return () => { cancelled = true }
  }, [loading])

  const rights = useMemo<RightsSet | null>(
    () => (access ? buildRights(access.role, access.user_permissions, access.role_permissions) : null),
    [access]
  )

  const value = useMemo<RoleContextType>(() => ({
    role,
    loading,
    rights,
    // Until stage R3 switches enforcement on, everything is allowed exactly as before.
    can: (module: string, action: Action = "view") => {
      if (!RIGHTS_ENFORCED) return true
      if (rights) return canDo(rights, module, action)
      return role === "admin"
    },
    canSeeCosts: () => {
      if (!RIGHTS_ENFORCED) return true
      if (rights) return rights.seeCosts
      return role === "admin"
    },
  }), [role, loading, rights])

  return (
    <RoleContext.Provider value={value}>
      {children}
    </RoleContext.Provider>
  )
}

export function useRole() {
  return useContext(RoleContext)
}
