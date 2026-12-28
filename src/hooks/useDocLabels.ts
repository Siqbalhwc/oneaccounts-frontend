"use client"

import { useEffect, useState } from "react"
import { useCompany } from "@/contexts/CompanyContext"
import { DocLabels, LEGACY_LABELS, fetchDocLabels } from "@/lib/docLabels"

const cache = new Map<string, DocLabels>()

export function setCachedDocLabels(companyId: string, labels: DocLabels) {
  cache.set(companyId, labels)
}

export function useDocLabels(): DocLabels {
  const { companyId } = useCompany()
  const [labels, setLabels] = useState<DocLabels>(() => (companyId && cache.get(companyId)) || LEGACY_LABELS)

  useEffect(() => {
    if (!companyId) return
    let alive = true
    const hit = cache.get(companyId)
    if (hit) setLabels(hit)
    fetchDocLabels().then(l => {
      cache.set(companyId, l)
      if (alive) setLabels(l)
    })
    return () => { alive = false }
  }, [companyId])

  return labels
}
