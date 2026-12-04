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

// Customer / vendor import. All rules and all posting live in the database function import_parties.
// The company always comes from the signed-in user, never from the browser.
export async function POST(request: NextRequest) {
  const { user, response } = await requireCompanyUser(["admin", "accountant"])
  if (!user) return response!

  const body = await request.json().catch(() => null)
  const kind = body?.kind
  const rows = body?.rows
  if ((kind !== "customer" && kind !== "vendor") || !Array.isArray(rows)) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 })
  }
  // the screen shows which company it prepared the file for; refuse if the user switched company meanwhile
  if (body.companyId && body.companyId !== user.companyId) {
    return NextResponse.json({ error: "Your active company changed. Reload this page and try again." }, { status: 409 })
  }

  const session = await createServerSupabase()
  const { data: { user: authUser } } = await session.auth.getUser()

  const { data, error } = await supabaseAdmin.rpc("import_parties", {
    p_company_id: user.companyId,
    p_kind: kind,
    p_rows: rows,
    p_commit: body.commit === true,
    p_allow_same_name: body.allowSameName === true,
    p_user_id: user.userId,
    p_user_email: authUser?.email || "system",
  })
  if (error) return NextResponse.json({ error: error.message }, { status: 400 })
  return NextResponse.json(data)
}
