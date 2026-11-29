"use client"
// Attachments for MANUAL journal entries - same idea as the Receipt form:
//  - New entry: files are uploaded with a temporary key and linked to the entry after it is posted.
//  - Edit entry: files are added to / removed from the entry straight away.
// All database access goes through the journal_attachments functions (they check the company and the role).
import { useEffect, useMemo, useRef, useState } from "react"
import { createBrowserClient } from "@supabase/ssr"
import { Paperclip, Upload, FileText, Image as ImageIcon, X } from "lucide-react"

export type JournalAttachment = {
  id: number
  file_name: string
  file_url: string
  file_size: number | null
  mime_type: string | null
  uploaded_by?: string | null
  uploaded_at?: string
}

const MAX_BYTES = 10 * 1024 * 1024
const ACCEPT = ".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.csv,.txt"

const fmtSize = (n?: number | null) => {
  if (!n) return ""
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}
const isImage = (a: JournalAttachment) => (a.mime_type || "").startsWith("image/") || /\.(png|jpe?g|webp|gif)$/i.test(a.file_name)
const safeName = (name: string) => name.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "").slice(-120) || "file"
// public URL .../object/public/attachments/<path>  ->  <path>
const storagePathOf = (url: string) => {
  const m = url.split("/object/public/attachments/")[1]
  return m ? decodeURIComponent(m.split("?")[0]) : ""
}

const extOf = (name: string) => {
  const m = name.match(/\.([A-Za-z0-9]{1,5})$/)
  return (m ? m[1] : "file").toUpperCase()
}

// One compact file tile: thumbnail (images) or file-type badge, name, type + size. Same tile on the form and the detail page.
function Tile({ a, onRemove }: { a: JournalAttachment; onRemove?: (a: JournalAttachment) => void }) {
  const meta = [extOf(a.file_name), fmtSize(a.file_size)].filter(Boolean).join(" · ")
  return (
    <div className="ja-tile">
      <a href={a.file_url} target="_blank" rel="noopener noreferrer" className="ja-open" title={`Open ${a.file_name}`}>
        {isImage(a)
          ? <img src={a.file_url} alt="" className="ja-thumb" loading="lazy" />
          : <span className="ja-badge">{extOf(a.file_name)}</span>}
        <span className="ja-text">
          <span className="ja-name">{a.file_name}</span>
          <span className="ja-meta">{meta}</span>
        </span>
      </a>
      {onRemove && (
        <button type="button" className="ja-x" onClick={() => onRemove(a)} title="Remove file" aria-label={`Remove ${a.file_name}`}><X size={15} /></button>
      )}
    </div>
  )
}

export function AttachmentList({ items }: { items: JournalAttachment[] }) {
  return (
    <div className="ja-tiles">
      {items.map((a) => <Tile key={a.id} a={a} />)}
      <style>{styles}</style>
    </div>
  )
}

export default function JournalAttachments({
  companyId, entryId, tempKey,
}: { companyId: string; entryId: number | null; tempKey: string }) {
  const supabase = useMemo(
    () => createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!),
    []
  )
  const [items, setItems] = useState<JournalAttachment[]>([])
  const [busy, setBusy] = useState(0)
  const [error, setError] = useState("")
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!entryId || !companyId) return
    supabase.rpc("get_journal_attachments", { p_company_id: companyId, p_journal_entry_id: entryId })
      .then(({ data, error: e }) => { if (e) setError(e.message); else setItems((data as JournalAttachment[]) || []) })
  }, [entryId, companyId, supabase])

  const upload = async (file: File) => {
    if (file.size > MAX_BYTES) { setError(`"${file.name}" is larger than 10 MB.`); return }
    setBusy((n) => n + 1)
    const path = `${companyId}/journal/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${safeName(file.name)}`
    try {
      const { error: upErr } = await supabase.storage.from("attachments").upload(path, file, { contentType: file.type || undefined })
      if (upErr) { setError(`Upload failed: ${upErr.message}`); return }
      const { data: pub } = supabase.storage.from("attachments").getPublicUrl(path)
      const { data, error: rpcErr } = await supabase.rpc("insert_journal_attachment", {
        p_company_id: companyId,
        p_journal_entry_id: entryId,
        p_temp_key: entryId ? null : tempKey,
        p_file_name: file.name.slice(0, 255),
        p_file_url: pub.publicUrl,
        p_file_size: file.size,
        p_mime_type: file.type || null,
      })
      if (rpcErr || !data) {
        await supabase.storage.from("attachments").remove([path])   // do not leave an orphan file behind
        setError(rpcErr?.message || "Could not save the attachment.")
        return
      }
      setItems((prev) => [...prev, data as JournalAttachment])
    } finally {
      setBusy((n) => n - 1)
    }
  }

  const onFiles = (files: FileList | null) => {
    if (!files) return
    setError("")
    Array.from(files).forEach((f) => { void upload(f) })
  }

  const remove = async (a: JournalAttachment) => {
    setError("")
    const { data: url, error: e } = await supabase.rpc("delete_journal_attachment", { p_company_id: companyId, p_attachment_id: a.id })
    if (e) { setError(e.message); return }
    setItems((prev) => prev.filter((x) => x.id !== a.id))
    const p = storagePathOf(String(url || a.file_url))
    if (p) { try { await supabase.storage.from("attachments").remove([p]) } catch { /* the record is gone; a stray file is harmless */ } }
  }

  return (
    <div className="ja-card">
      <div className="ja-head">
        <div className="ja-headtext">
          <span className="ja-title"><Paperclip size={15} /> Attachments {items.length > 0 && <span className="ja-count">{items.length}</span>}</span>
          <span className="ja-hint">{items.length === 0 ? "Add vouchers, bills or supporting documents · PDF, image, Word, Excel · up to 10 MB each" : entryId ? "Changes to attachments are saved immediately." : "Files are attached to the entry when you post it."}</span>
        </div>
        <button type="button" className="oa-btn oa-btn-outline" onClick={() => fileRef.current?.click()} disabled={busy > 0}>
          <Upload size={14} /> {busy > 0 ? "Uploading…" : "Add file"}
        </button>
        <input ref={fileRef} type="file" multiple accept={ACCEPT} style={{ display: "none" }}
          onChange={(e) => { onFiles(e.target.files); e.target.value = "" }} />
      </div>

      {error && <div className="ja-error" role="alert">{error}</div>}

      {items.length > 0 && (
        <div className="ja-tiles">
          {items.map((a) => <Tile key={a.id} a={a} onRemove={remove} />)}
        </div>
      )}
      <style>{styles}</style>
    </div>
  )
}

const styles = `
  .ja-card { background: var(--card); border: 1px solid var(--border); border-radius: var(--radius, 12px); box-shadow: var(--shadow-sm); padding: 14px 20px; margin-bottom: 16px; }
  .ja-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
  .ja-headtext { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .ja-title { display: inline-flex; align-items: center; gap: 8px; font-weight: 700; font-size: 14px; color: var(--text); }
  .ja-count { font-size: 11px; font-weight: 700; color: var(--text-muted); background: var(--bg-soft); border: 1px solid var(--border); border-radius: 999px; padding: 1px 8px; }
  .ja-hint { font-size: 12px; color: var(--text-muted); }
  .ja-head .oa-btn { flex: none; }

  /* compact tiles: a fixed width, so one file never stretches across the page */
  .ja-tiles { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
  .ja-tile { position: relative; width: 280px; max-width: 100%; box-sizing: border-box; display: flex; align-items: center; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); }
  .ja-tile:hover { background: var(--card-hover); }
  .ja-open { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; padding: 8px 36px 8px 8px; text-decoration: none; color: var(--text); }
  .ja-thumb { width: 44px; height: 44px; flex: none; border-radius: 8px; object-fit: cover; border: 1px solid var(--border); background: var(--bg-soft); }
  .ja-badge { width: 44px; height: 44px; flex: none; display: inline-flex; align-items: center; justify-content: center; border-radius: 8px; border: 1px solid var(--border); background: var(--bg-soft); color: var(--text); font-size: 11px; font-weight: 800; letter-spacing: .02em; }
  .ja-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .ja-name { font-size: 13px; font-weight: 600; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ja-open:hover .ja-name { text-decoration: underline; }
  .ja-meta { font-size: 11px; color: var(--text-muted); }
  .ja-x { position: absolute; top: 50%; right: 6px; transform: translateY(-50%); display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border: 0; background: transparent; border-radius: 6px; color: var(--text-muted); cursor: pointer; }
  .ja-x:hover { background: var(--card); color: var(--danger); }

  .ja-error { margin-top: 10px; padding: 9px 12px; border: 1px solid var(--border); border-left: 4px solid var(--danger); border-radius: 8px; font-size: 13px; color: var(--text); background: var(--bg); }
  @media (max-width: 640px) {
    .ja-card { padding: 14px 16px; }
    .ja-head { align-items: flex-start; }
    .ja-tile { width: 100%; }
  }
`
