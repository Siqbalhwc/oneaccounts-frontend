import { NextResponse } from "next/server"

// The old CSV import saved balances without any journal entry. It is replaced by /api/import-parties.
export async function POST() {
  return NextResponse.json(
    { success: false, error: "This old import is switched off. Reload the page and use the new Import button." },
    { status: 410 }
  )
}
