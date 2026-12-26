import { companyTodayFor } from '@/lib/companyTimeServer'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextRequest, NextResponse } from 'next/server'
import { logDataChange } from '@/lib/audit'
import { generateNextCode } from '@/lib/generate-code'

const COUNTRY_CODES = ['+971', '+966', '+880', '+92', '+1', '+44', '+91', '+86', '+81', '+49', '+33', '+61', '+27']
const PHONE_LENGTHS: Record<string, number> = {
  '+92': 10, '+880': 10, '+1': 10, '+44': 10, '+971': 9,
  '+966': 9, '+91': 10, '+86': 11, '+81': 10,
  '+49': 10, '+33': 9, '+61': 9, '+27': 9,
}

function validatePhone(phone: string | null | undefined): string | null {
  if (!phone) return 'Phone number is required'
  const matchedCode = COUNTRY_CODES.slice().sort((a, b) => b.length - a.length).find(c => phone.startsWith(c))
  if (!matchedCode) return 'Phone number must start with a recognized country code'
  const digits = phone.slice(matchedCode.length).replace(/\D/g, '')
  const expectedLength = PHONE_LENGTHS[matchedCode]
  if (expectedLength && digits.length !== expectedLength) {
    return `Phone must be ${expectedLength} digits for ${matchedCode}. Currently ${digits.length} digits.`
  }
  return null
}

function cleanDate(s: any): string | null {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) ? s : null
}

export async function POST(request: NextRequest) {
  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll() },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          )
        },
      },
    }
  )

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const companyId = user.app_metadata?.company_id || '00000000-0000-0000-0000-000000000001'

  const { code, name, phone, email, address, country_code, payment_terms, opening_balance, ntn, strn, opening_date } = await request.json()

  const phoneError = validatePhone(phone)
  if (phoneError) {
    return NextResponse.json({ error: phoneError }, { status: 400 })
  }

  // Auto‑generate code if missing (ignores soft‑deleted rows)
  let custCode = code || ''
  if (!custCode) {
    custCode = await generateNextCode('customers', 'CUST-', companyId)
  }

  const balanceValue = opening_balance || 0

  const { data: customer, error } = await supabase
    .from('customers')
    .insert({
      company_id: companyId,
      code: custCode,
      name,
      phone,
      email,
      address,
      country_code,
      payment_terms,
      ...(ntn !== undefined ? { ntn: ntn || null } : {}),
      ...(strn !== undefined ? { strn: strn || null } : {}),
      opening_balance: balanceValue,
      ...(balanceValue !== 0 && cleanDate(opening_date) ? { opening_date: cleanDate(opening_date) } : {}),
      balance: balanceValue,
    })
    .select('*')
    .single()

  if (error || !customer) {
    return NextResponse.json({ error: error?.message || 'Insert failed' }, { status: 500 })
  }

  // ── Create journal entry for opening balance if non‑zero ──
  if (balanceValue !== 0) {
    const serviceSupabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      {
        cookies: {
          getAll() { return cookieStore.getAll() },
          setAll() {},
        },
      }
    )

    try {
      // Get required accounts
      const { data: arAccount } = await serviceSupabase
        .from('accounts')
        .select('id, balance')
        .eq('code', '1100')
        .eq('company_id', companyId)
        .maybeSingle()

      let equityAccount = null
      const { data: eqAccount } = await serviceSupabase
        .from('accounts')
        .select('id, balance')
        .eq('code', '3000')
        .eq('company_id', companyId)
        .maybeSingle()
      equityAccount = eqAccount

      // If equity account doesn't exist, create it
      if (!equityAccount) {
        const { data: newEq } = await serviceSupabase
          .from('accounts')
          .insert({
            code: '3000',
            name: 'Opening Balance Equity',
            type: 'Equity',
            company_id: companyId,
            balance: 0,
          })
          .select('id, balance')
          .single()
        equityAccount = newEq
      }

      if (arAccount && equityAccount) {
        // Insert journal entry header
        const { data: entry } = await serviceSupabase
          .from('journal_entries')
          .insert({
            company_id: companyId,
            entry_no: `JE-OP-${customer.id}-${Date.now()}`,
            date: cleanDate(opening_date) || (await companyTodayFor(companyId)),
            description: `Opening balance for customer ${customer.id}`,
          })
          .select('id')
          .single()

        if (entry) {
          // Insert lines with source tracking
          await serviceSupabase.from('journal_lines').insert([
            {
              entry_id: entry.id,
              account_id: arAccount.id,
              debit: balanceValue,
              credit: 0,
              company_id: companyId,
              source_type: 'opening_balance',
              source_id: customer.id,
            },
            {
              entry_id: entry.id,
              account_id: equityAccount.id,
              debit: 0,
              credit: balanceValue,
              company_id: companyId,
              source_type: 'opening_balance',
              source_id: customer.id,
            },
          ])

          // Update account balances
          await serviceSupabase
            .from('accounts')
            .update({ balance: (arAccount.balance || 0) + balanceValue })
            .eq('id', arAccount.id)
          await serviceSupabase
            .from('accounts')
            .update({ balance: (equityAccount.balance || 0) - balanceValue })
            .eq('id', equityAccount.id)
        }
      }
    } catch (e) {
      console.error('Failed to create opening balance journal entry:', e)
      // Non‑critical – customer is already created
    }
  }

  // Audit log
  await logDataChange('customers', String(customer.id), 'INSERT', undefined, customer)

  return NextResponse.json({ success: true, customer })
}

export async function PUT(request: NextRequest) {
  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll() },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          )
        },
      },
    }
  )

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id, code, name, phone, email, address, country_code, payment_terms, opening_balance, default_location_id, default_activity_id, default_sales_officer_id, ntn, strn, old_customer_id, opening_date } = await request.json()

  const phoneError = validatePhone(phone)
  if (phoneError) {
    return NextResponse.json({ error: phoneError }, { status: 400 })
  }

  // Fetch old customer values including old opening_balance
  const { data: oldCustomer } = await supabase
    .from('customers')
    .select('*')
    .eq('id', id)
    .single()

  if (!oldCustomer) {
    return NextResponse.json({ error: 'Customer not found' }, { status: 404 })
  }

  const oldOpeningBalance = oldCustomer.opening_balance || 0
  const newOpeningBalance = opening_balance || 0
  // Opening balance date: the opening is posted AS OF this date (required whenever an opening amount is posted or changed)
  const reqDate = cleanDate(opening_date)
  const isForeignParty = (oldCustomer.currency_code || 'PKR') !== 'PKR'
  const dateChanged = !isForeignParty && !!reqDate && reqDate !== (oldCustomer.opening_date || null)
  if (opening_date && !reqDate) {
    return NextResponse.json({ error: 'Opening balance date is not a valid date.' }, { status: 400 })
  }
  const amountChanged = Number(newOpeningBalance) !== Number(oldOpeningBalance)
  if (newOpeningBalance !== 0 && (amountChanged || dateChanged) && !reqDate) {
    return NextResponse.json({ error: 'Select the opening balance date. The opening balance is posted as of that date.' }, { status: 400 })
  }
  const openingChanged = amountChanged || (dateChanged && newOpeningBalance !== 0)
  // Multi-Currency: the opening balance of a foreign-currency customer is fixed in this release
  if ((oldCustomer.currency_code || 'PKR') !== 'PKR' && Number(newOpeningBalance) !== Number(oldOpeningBalance)) {
    return NextResponse.json({ error: 'The opening balance of a foreign-currency customer cannot be changed.' }, { status: 400 })
  }

  // Update customer record
  const { data: updatedCustomer, error: updateError } = await supabase
    .from('customers')
    .update({
      code, name, phone, email, address, country_code,
      payment_terms,
      ...(old_customer_id !== undefined ? { old_customer_id: String(old_customer_id || '').trim() || null } : {}),
      ...(ntn !== undefined ? { ntn: ntn || null } : {}),
      ...(strn !== undefined ? { strn: strn || null } : {}),
      opening_balance: newOpeningBalance,
      ...(opening_date !== undefined && (reqDate || newOpeningBalance === 0) ? { opening_date: newOpeningBalance === 0 ? null : reqDate } : {}),
      ...(default_location_id !== undefined ? { default_location_id } : {}),
      ...(default_activity_id !== undefined ? { default_activity_id } : {}),
      ...(default_sales_officer_id !== undefined ? { default_sales_officer_id } : {}),
    })
    .eq('id', id)
    .select('*')
    .single()

  if (updateError || !updatedCustomer) {
    if (updateError?.message?.includes('customers_old_id_company_unique')) {
      return NextResponse.json({ error: 'This Old Customer ID is already used by another customer.' }, { status: 400 })
    }
    return NextResponse.json({ error: updateError?.message || 'Update failed' }, { status: 500 })
  }

  // Use service role for journal operations (bypass RLS)
  const serviceSupabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll() },
        setAll() {},
      },
    }
  )

  const companyId = oldCustomer.company_id

  // Helper: Get AR account (1100) and Equity account (3000)
  const getAccounts = async () => {
    let { data: arAccount } = await serviceSupabase
      .from('accounts')
      .select('id, balance')
      .eq('code', '1100')
      .eq('company_id', companyId)
      .maybeSingle()

    let { data: equityAccount } = await serviceSupabase
      .from('accounts')
      .select('id, balance')
      .eq('code', '3000')
      .eq('company_id', companyId)
      .maybeSingle()

    if (!equityAccount) {
      const { data: newEq } = await serviceSupabase
        .from('accounts')
        .insert({
          code: '3000',
          name: 'Opening Balance Equity',
          type: 'Equity',
          company_id: companyId,
          balance: 0,
        })
        .select('id, balance')
        .single()
      equityAccount = newEq
    }

    if (!arAccount || !equityAccount) {
      throw new Error('Required accounts (1100 or 3000) not found')
    }
    return { arAccount, equityAccount }
  }

  // Handle opening balance change (amount and/or date)
  if (openingChanged) {
    try {
      // 1. Find the old opening balance journal entry (if any)
      // RELIABLE LOOKUP (fixed): find the MOST RECENT opening-balance journal entry
      // via source_type/source_id instead of matching journal_entries.description text.
      // The old ILIKE match broke after the first edit, since both the reversal entry
      // ("Reversal of old opening balance for customer X") and the new entry
      // ("Opening balance for customer X") contain the same substring, and unpadded
      // customer IDs could also cross-match (e.g. "customer 1" matching "customer 15").
      // Same root pattern as the B4 vendor-payment fix.
      // FIX (regression from earlier same-session fix): the ORIGINAL opening-balance
      // entry created at customer signup is tagged source_type='customer_opening' by
      // /api/customers/opening-entry/route.ts, while THIS route's own inserts use
      // source_type='opening_balance'. Checking only 'opening_balance' meant a customer's
      // FIRST edit could never find/reverse the original entry, silently double-counting
      // AR (and understating Equity) since the new entry was added without reversing the old.
      const { data: latestOpeningLine } = await serviceSupabase
        .from('journal_lines')
        .select('entry_id')
        .eq('company_id', companyId)
        .in('source_type', ['opening_balance', 'customer_opening'])
        .eq('source_id', id)
        .order('entry_id', { ascending: false })
        .limit(1)
        .maybeSingle()

      const oldEntry = latestOpeningLine ? { id: latestOpeningLine.entry_id } : null
      // The reversal is dated on the ORIGINAL opening entry's date, so the old amount cancels exactly where it was posted
      let oldEntryDate: string | null = null
      if (latestOpeningLine) {
        const { data: oldHdr } = await serviceSupabase.from('journal_entries').select('date').eq('id', latestOpeningLine.entry_id).maybeSingle()
        oldEntryDate = (oldHdr as any)?.date || null
      }

      // 2. Reverse the old entry if it exists and old balance wasn't zero
      if (oldEntry && oldOpeningBalance !== 0) {
        // Get old lines
        const { data: oldLines } = await serviceSupabase
          .from('journal_lines')
          .select('*')
          .eq('entry_id', oldEntry.id)

        if (oldLines && oldLines.length === 2) {
          // Create reversal entry
          const reversalDate = oldEntryDate || reqDate || (await companyTodayFor(companyId))
          const { data: reversalEntry, error: revError } = await serviceSupabase
            .from('journal_entries')
            .insert({
              company_id: companyId,
              entry_no: `JE-REV-${id}-${Date.now()}`,
              date: reversalDate,
              description: `Reversal of old opening balance for customer ${id}`,
            })
            .select('id')
            .single()

          if (!revError && reversalEntry) {
            // Swap debit/credit for reversal
            const reversalLines = oldLines.map(line => ({
              entry_id: reversalEntry.id,
              account_id: line.account_id,
              debit: line.credit,
              credit: line.debit,
              company_id: companyId,
              source_type: 'opening_balance',
              source_id: id,
            }))
            await serviceSupabase.from('journal_lines').insert(reversalLines)

            // Update account balances (reverse the old effect)
            const { arAccount, equityAccount } = await getAccounts()
            await serviceSupabase
              .from('accounts')
              .update({ balance: (arAccount.balance || 0) - oldOpeningBalance })
              .eq('id', arAccount.id)
            await serviceSupabase
              .from('accounts')
              .update({ balance: (equityAccount.balance || 0) + oldOpeningBalance })
              .eq('id', equityAccount.id)
          }
        }
      }

      // 3. Create new entry for the new opening balance (if non-zero)
      if (newOpeningBalance !== 0) {
        const { arAccount, equityAccount } = await getAccounts()
        const newEntryDate = reqDate || oldEntryDate || (await companyTodayFor(companyId))

        const { data: newEntry, error: newEntryErr } = await serviceSupabase
          .from('journal_entries')
          .insert({
            company_id: companyId,
            entry_no: `JE-OP-${id}-${Date.now()}`,
            date: newEntryDate,
            description: `Opening balance for customer ${id}`,
          })
          .select('id')
          .single()

        if (newEntryErr) throw newEntryErr

        const newLines = [
          { entry_id: newEntry.id, account_id: arAccount.id, debit: Math.max(newOpeningBalance, 0), credit: Math.max(-newOpeningBalance, 0), company_id: companyId, source_type: 'opening_balance', source_id: id },
          { entry_id: newEntry.id, account_id: equityAccount.id, debit: Math.max(-newOpeningBalance, 0), credit: Math.max(newOpeningBalance, 0), company_id: companyId, source_type: 'opening_balance', source_id: id },
        ]
        const { error: linesErr } = await serviceSupabase.from('journal_lines').insert(newLines)
        if (linesErr) throw linesErr

        // Update account balances
        await serviceSupabase
          .from('accounts')
          .update({ balance: (arAccount.balance || 0) + newOpeningBalance })
          .eq('id', arAccount.id)
        await serviceSupabase
          .from('accounts')
          .update({ balance: (equityAccount.balance || 0) - newOpeningBalance })
          .eq('id', equityAccount.id)
      }

      // 4. Move the stored balance by the CHANGE in the opening amount only (invoices and receipts already posted stay in it)
      const { data: freshCust } = await serviceSupabase.from('customers').select('balance').eq('id', id).maybeSingle()
      const openingDelta = Number(newOpeningBalance) - Number(oldOpeningBalance)
      await serviceSupabase
        .from('customers')
        .update({ balance: Math.round(((Number((freshCust as any)?.balance) || 0) + openingDelta) * 100) / 100 })
        .eq('id', id)

    } catch (err) {
      console.error('Error handling opening balance change:', err)
      return NextResponse.json({ error: 'Failed to update opening balance journal entry' }, { status: 500 })
    }
  }

  // Audit log
  if (oldCustomer) {
    await logDataChange('customers', String(id), 'UPDATE', oldCustomer, updatedCustomer)
  }

  return NextResponse.json({ success: true, customer: updatedCustomer })
}

export async function DELETE(request: NextRequest) {
  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll() },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          )
        },
      },
    }
  )

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { id } = await request.json()

  // Fetch old values for audit
  const { data: oldCustomer } = await supabase
    .from('customers')
    .select('*')
    .eq('id', id)
    .single()

  const { error } = await supabase
    .from('customers')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  // Audit log
  if (oldCustomer) {
    await logDataChange('customers', String(id), 'DELETE', oldCustomer, undefined)
  }

  return NextResponse.json({ success: true })
}
// stage2-sales-officer
