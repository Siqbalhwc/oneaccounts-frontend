"use client"

import { useParams } from "next/navigation"
import RoleGuard from "@/components/RoleGuard"
import JournalEntryForm from "@/components/journal/JournalEntryForm"

export default function EditJournalPage() {
  const params = useParams()
  const id = Number(params?.id)
  if (!Number.isInteger(id) || id <= 0) {
    return <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Journal entry not found.</div>
  }
  return (
    <RoleGuard allowedRoles={["admin", "accountant"]}>
      <JournalEntryForm mode="edit" entryId={id} />
    </RoleGuard>
  )
}
