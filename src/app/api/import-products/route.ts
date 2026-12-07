import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@supabase/supabase-js"
import { createClient as createServerSupabase } from "@/lib/supabase/server"
import { requireCompanyUser } from "@/lib/apiAuth"

export const maxDuration = 60

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

// Products import (inventory items with opening stock). All rules live in the database function import_products.
// Admin and accountant (same as the New Product screen). The company always comes from the signed-in user.
export async function POST(request: NextRequest) {
  const { user, response } = await requireCompanyUser(["admin", "accountant"])
  if (!user) return response!
  const body = await request.json().catch(() => null)
  if (!body || !Array.isArray(body.rows)) return NextResponse.json({ error: "Invalid request" }, { status: 400 })
  if (body.companyId && body.companyId !== user.companyId) {
    return NextResponse.json({ error: "Your active company changed. Reload this page and try again." }, { status: 409 })
  }
  const session = await createServerSupabase()
  const { data: { user: authUser } } = await session.auth.getUser()
  const openingDate = typeof body.openingDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.openingDate) ? body.openingDate : null
  const { data, error } = await supabaseAdmin.rpc("import_products", {
    p_company_id: user.companyId,
    p_rows: body.rows,
    p_opening_date: openingDate,
    p_commit: body.commit === true,
    p_allow_same_name: body.allowSameName === true,
    p_user_id: user.userId,
    p_user_email: authUser?.email || "system",
  })
  if (error) return NextResponse.json({ error: error.message }, { status: 400 })
  return NextResponse.json(data)
}
