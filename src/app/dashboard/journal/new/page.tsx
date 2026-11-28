"use client"

import RoleGuard from "@/components/RoleGuard"
import JournalEntryForm from "@/components/journal/JournalEntryForm"

export default function NewJournalPage() {
  return (
    <RoleGuard allowedRoles={["admin", "accountant"]}>
      <JournalEntryForm mode="new" />
    </RoleGuard>
  )
}
