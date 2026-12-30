// AR / AP Aging: which customers / vendors are ticked in the dropdown.
//   selected = [] and excluded = []  -> all
//   excluded = [ids]                 -> all except these (a deleted record that still has a balance stays in)
//   selected = [ids]                 -> only these
//   selected = [NONE]                -> nobody (after "Deselect all")
const NONE = -1

export function partyPick(selected: number[], excluded: number[], listed: number[]) {
  const only = selected.filter((id) => id !== NONE)
  const all = selected.length === 0 && excluded.length === 0
  const none = selected.length > 0 && only.length === 0
  const isOn = (id: number) => (selected.length ? selected.includes(Number(id)) : !excluded.includes(Number(id)))
  const flip = (list: number[], id: number) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id])
  const covers = (list: number[]) => listed.length > 0 && listed.every((id) => list.includes(id))

  function toggle(id: number): { selected: number[]; excluded: number[] } {
    if (selected.length) {
      const next = flip(only, id)
      if (next.length === 0) return { selected: [NONE], excluded: [] }
      return { selected: covers(next) ? [] : next, excluded: [] }
    }
    const next = flip(excluded, id)
    return covers(next) ? { selected: [NONE], excluded: [] } : { selected: [], excluded: next }
  }

  // text on the dropdown button
  const button = (plural: string) =>
    all ? "All " + plural : none ? "None selected" : excluded.length ? "All except " + excluded.length : only.length + " selected"

  // text printed on the PDF / Excel
  const label = (singular: string, plural: string, nameOf: (id: number) => string | undefined) => {
    if (all) return "All " + plural
    if (none) return "No " + plural
    if (excluded.length) return "All " + plural + " except " + (excluded.length === 1 ? nameOf(excluded[0]) || "1" : excluded.length)
    return only.length === 1 ? nameOf(only[0]) || "Selected " + singular : only.length + " " + plural
  }

  return { isOn, toggle, button, label, none, noneIds: [NONE] }
}
