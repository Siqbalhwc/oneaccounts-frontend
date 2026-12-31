import { NextResponse } from 'next/server'

// JAZZCASH-OFF: switched off until the payment flow is rebuilt with proper verification.
export async function POST() {
  return NextResponse.json({ success: false, error: 'Online payment is not available. Please use bank transfer.' }, { status: 410 })
}
