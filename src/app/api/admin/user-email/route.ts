import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { createClient as createServerSupabase } from "@/lib/supabase/server"

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

export async function POST(request: NextRequest) {
  try {
    // 1. Caller must be logged in
    const supabase = await createServerSupabase()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ email: null }, { status: 401 })

    const { userId } = await request.json()
    if (!userId) return NextResponse.json({ email: null }, { status: 400 })

    // 2. Caller's company (from user_roles, never from the URL/JWT)
    const { data: me } = await supabaseAdmin
      .from("user_roles")
      .select("company_id")
      .eq("user_id", user.id)
      .eq("is_active", true)
      .limit(1)
      .maybeSingle()
    if (!me?.company_id) return NextResponse.json({ email: null }, { status: 403 })

    // 3. The user being looked up must belong (or have belonged) to the SAME company
    if (userId !== user.id) {
      const { data: theirs } = await supabaseAdmin
        .from("user_roles")
        .select("user_id")
        .eq("user_id", userId)
        .eq("company_id", me.company_id)
        .limit(1)
        .maybeSingle()
      if (!theirs) return NextResponse.json({ email: null }, { status: 404 })
    }

    const { data, error } = await supabaseAdmin.auth.admin.getUserById(userId)
    if (error || !data?.user) return NextResponse.json({ email: null }, { status: 404 })

    return NextResponse.json({ email: data.user.email || null })
  } catch {
    return NextResponse.json({ email: null }, { status: 500 })
  }
}