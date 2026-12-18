"use client"
import type { OfficerRow } from "@/lib/useDocOfficer"

type Props = {
  officers: OfficerRow[]
  value: number | null
  onChange: (id: number | null) => void
  labelClass?: string
  inputClass?: string
  disabled?: boolean
}

export default function SalesOfficerField({ officers, value, onChange, labelClass, inputClass, disabled }: Props) {
  const list = officers.filter(o => o.is_active || o.id === value)
  return (
    <div>
      <label className={labelClass}>Sales Officer</label>
      <select className={inputClass} value={value ?? ""} disabled={disabled}
        onChange={e => onChange(e.target.value ? Number(e.target.value) : null)}>
        <option value="">None</option>
        {list.map(o => <option key={o.id} value={o.id}>{o.name}{o.is_active ? "" : " (inactive)"}</option>)}
      </select>
    </div>
  )
}
