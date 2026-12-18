"use client"
// Sales Officer on a new document (invoice, cash sale, receipt, sales order).
// The database already fills the customer's default officer when a document is created.
// This hook (a) offers the officer list, (b) remembers a manual choice, and (c) after the
// document is saved, calls set_document_officer only when the user changed it.
import { useCallback, useEffect, useRef, useState } from "react"

export type OfficerKind = "invoice" | "cash_sale" | "receipt" | "sales_order"
export type OfficerRow = { id: number; name: string; is_active: boolean }

export function useDocOfficer(supabase: any, companyId: string, enabled: boolean) {
  const [officers, setOfficers] = useState<OfficerRow[]>([])
  const [officerId, setOfficerId] = useState<number | null>(null)
  const touched = useRef(false)

  useEffect(() => {
    if (!enabled || !companyId) return
    supabase.from("sales_officers").select("id, name, is_active")
      .eq("company_id", companyId).is("deleted_at", null).order("name")
      .then((r: any) => { if (r?.data) setOfficers(r.data) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, companyId])

  // picking or clearing a customer resets the officer to that customer's default
  const fromCustomer = useCallback((rec: any) => {
    touched.current = false
    setOfficerId(rec?.default_sales_officer_id ?? null)
  }, [])
  // a default that is not a manual choice (for example from a sales order)
  const setDefault = useCallback((id: number | null) => { touched.current = false; setOfficerId(id) }, [])
  // a manual choice by the user
  const choose = useCallback((id: number | null) => { touched.current = true; setOfficerId(id) }, [])
  const reset = useCallback(() => { touched.current = false; setOfficerId(null) }, [])

  // returns an error message, or null when nothing needed doing / it worked
  const save = useCallback(async (kind: OfficerKind, docId: any, force = false): Promise<string | null> => {
    if (!enabled || !docId) return null
    if (!force && !touched.current) return null
    try {
      const { error } = await supabase.rpc("set_document_officer", {
        p_company_id: companyId, p_kind: kind, p_id: Number(docId), p_officer: officerId,
      })
      return error ? error.message : null
    } catch (e: any) {
      return e?.message || "Network error"
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, companyId, officerId])

  return { officers, officerId, choose, fromCustomer, setDefault, reset, save }
}
