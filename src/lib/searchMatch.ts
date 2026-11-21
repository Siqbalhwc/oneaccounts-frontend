// Shared "search anywhere" matching used by AccountPicker and EntityPicker.
// A query is split into words; EVERY word must appear somewhere in the record
// (start, middle or end of the code, the name, the phone ...), in any order.
//   "514"          -> every account whose code or name contains 514
//   "rent exp"     -> "Rent Expense", "Prepaid Rent - Expense" ...
//   "5140 rent"    -> code 5140 + name containing rent (words may come from different fields)

/** Lower-cased words of the query; symbols such as "-" or an en dash are ignored. */
export function searchTokens(query: string): string[] {
  return String(query || "")
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => /[\p{L}\p{N}]/u.test(t))
}

/** True when every word occurs somewhere in the combined text. Empty query matches everything. */
export function matchesAllTokens(text: string, tokens: string[]): boolean {
  if (tokens.length === 0) return true
  const hay = String(text || "").toLowerCase()
  return tokens.every((t) => hay.includes(t))
}

/**
 * Lower score = better match. Code that starts with the word first, then a name word that starts
 * with it, then code contains, then name contains.
 */
export function relevanceScore(code: string, name: string, tokens: string[]): number {
  const c = String(code || "").toLowerCase()
  const n = String(name || "").toLowerCase()
  let score = 0
  for (const t of tokens) {
    if (c.startsWith(t)) score += 0
    else if (n.startsWith(t) || n.includes(" " + t)) score += 1
    else if (c.includes(t)) score += 2
    else score += 3
  }
  return score
}

export type AccountLike = { id: string | number; code?: string | null; name?: string | null; type?: string | null }

/** Filters and ranks accounts for a query. Empty query returns the list unchanged. */
export function filterAccounts<T extends AccountLike>(accounts: T[], query: string): T[] {
  const tokens = searchTokens(query)
  if (tokens.length === 0) return accounts
  return accounts
    .map((a, i) => ({ a, i }))
    .filter(({ a }) => matchesAllTokens(`${a.code ?? ""} ${a.name ?? ""}`, tokens))
    .sort((x, y) => {
      const d = relevanceScore(x.a.code ?? "", x.a.name ?? "", tokens) - relevanceScore(y.a.code ?? "", y.a.name ?? "", tokens)
      return d !== 0 ? d : x.i - y.i
    })
    .map(({ a }) => a)
}

/**
 * List-page search box: true when EVERY typed word appears somewhere in the given texts
 * (any order, start or middle). Empty search matches everything.
 *   searchMatches("ahmad ali", "CUST-014", "Ali Ahmad", "0301...")  -> true
 */
export function searchMatches(search: string, ...texts: Array<string | number | null | undefined>): boolean {
  const tokens = searchTokens(search)
  if (tokens.length === 0) return true
  return matchesAllTokens(texts.map((t) => (t == null ? "" : String(t))).join(" "), tokens)
}

/**
 * For Supabase server-side search. Returns one filter string per typed word; chain them with
 * .or(...) one after another - Supabase combines separate .or() calls with AND, so every word
 * must match at least one of the columns:
 *   for (const f of ilikeOrFilters(search, ["name", "code"])) query = query.or(f)
 * Characters that would break the filter syntax (comma, brackets, %, backslash, *) are removed.
 */
export function ilikeOrFilters(search: string, columns: string[]): string[] {
  return searchTokens(search)
    .map((t) => t.replace(/[,()%\\*]/g, ""))
    .filter((t) => t.length > 0)
    .map((t) => columns.map((c) => `${c}.ilike.%${t}%`).join(","))
}
