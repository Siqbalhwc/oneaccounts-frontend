"use client"
import { useState, type InputHTMLAttributes, type ChangeEvent, type FocusEvent } from "react"

// A zero is never left sitting in an entry box: it shows as an empty box (placeholder 0),
// so typing 500 gives 500, not 0500 or 5000. The value the form works with is unchanged.
export function useZeroAsBlank(value: unknown) {
  const [draft, setDraft] = useState<string | null>(null)   // what is being typed
  const isZero = value !== "" && value !== null && value !== undefined && Number(value) === 0
  // Keep the typed text ("0.", "0.50") while it still means the same number; if the form
  // corrects the number (for example caps it at the balance), show the form's number.
  const same = draft !== null && Number(draft || 0) === Number(value || 0)
  return {
    shown: same ? draft! : isZero ? "" : ((value ?? "") as string | number),
    type: (text: string) => setDraft(text),
    done: () => setDraft(null),
  }
}

export default function NumberInput({ value, onChange, onBlur, placeholder, type = "number", ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  const z = useZeroAsBlank(value)
  return (
    <input
      {...rest}
      type={type}
      value={z.shown}
      placeholder={placeholder ?? "0"}
      onChange={(e: ChangeEvent<HTMLInputElement>) => { z.type(e.target.value); onChange?.(e) }}
      onBlur={(e: FocusEvent<HTMLInputElement>) => { z.done(); onBlur?.(e) }}
    />
  )
}
