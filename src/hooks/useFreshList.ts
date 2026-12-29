"use client"

// Keeps a picker list on an open form up to date without refreshing the page:
// reloads when the list is opened and when the user comes back to this tab or window.
// The reload must only replace the LIST, never the values typed on the form.

import { useEffect, useRef } from "react"

export function useFreshList(listOpen: boolean, reload: () => void) {
  const reloadRef = useRef(reload)
  useEffect(() => { reloadRef.current = reload })

  useEffect(() => {
    if (listOpen) reloadRef.current()
  }, [listOpen])

  useEffect(() => {
    let last = 0
    const onReturn = () => {
      // one return fires both events: reload once
      if (document.visibilityState !== "visible" || Date.now() - last < 3000) return
      last = Date.now()
      reloadRef.current()
    }
    window.addEventListener("focus", onReturn)
    document.addEventListener("visibilitychange", onReturn)
    return () => {
      window.removeEventListener("focus", onReturn)
      document.removeEventListener("visibilitychange", onReturn)
    }
  }, [])
}
