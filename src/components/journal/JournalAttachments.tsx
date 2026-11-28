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

export function AttachmentList({ items }: { items: JournalAttachment[] }) {
  return (
    <div className="ja-list">
      {items.map((a) => (
        <a key={a.id} href={a.file_url} target="_blank" rel="noopener noreferrer" className="ja-item ja-link">
          {isImage(a) ? <ImageIcon size={16} className="ja-ico" /> : <FileText size={16} className="ja-ico" />}
          <span className="ja-name">{a.file_name}</span>
          <span className="ja-size">{fmtSize(a.file_size)}</span>
        </a>
      ))}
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
        <span className="ja-title"><Paperclip size={15} /> Attachments {items.length > 0 && <span className="ja-count">{items.length}</span>}</span>
        <button type="button" className="oa-btn oa-btn-outline" onClick={() => fileRef.current?.click()} disabled={busy > 0}>
          <Upload size={14} /> {busy > 0 ? "Uploading…" : "Add file"}
        </button>
        <input ref={fileRef} type="file" multiple accept={ACCEPT} style={{ display: "none" }}
          onChange={(e) => { onFiles(e.target.files); e.target.value = "" }} />
      </div>

      {error && <div className="ja-error" role="alert">{error}</div>}

      {items.length === 0 ? (
        <button type="button" className="ja-drop" onClick={() => fileRef.current?.click()}>
          <Upload size={16} /> Add vouchers, bills or supporting documents (PDF, image, Word, Excel — up to 10 MB each)
        </button>
      ) : (
        <div className="ja-list">
          {items.map((a) => (
            <div key={a.id} className="ja-item">
              {isImage(a) ? <ImageIcon size={16} className="ja-ico" /> : <FileText size={16} className="ja-ico" />}
              <a href={a.file_url} target="_blank" rel="noopener noreferrer" className="ja-name ja-anchor">{a.file_name}</a>
              <span className="ja-size">{fmtSize(a.file_size)}</span>
              <button type="button" className="ja-x" onClick={() => remove(a)} title="Remove file" aria-label={`Remove ${a.file_name}`}><X size={15} /></button>
            </div>
          ))}
        </div>
      )}
      <p className="ja-note">{entryId ? "Files are added to or removed from this entry immediately." : "Files are attached to the entry when you post it."}</p>
      <style>{styles}</style>
    </div>
  )
}

const styles = `
  .ja-card { background: var(--card); border: 1px solid var(--border); border-radius: var(--radius, 12px); box-shadow: var(--shadow-sm); padding: 16px 20px; margin-bottom: 16px; }
  .ja-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
  .ja-title { display: inline-flex; align-items: center; gap: 8px; font-weight: 700; font-size: 14px; color: var(--text); }
  .ja-count { font-size: 11px; font-weight: 700; color: var(--text-muted); background: var(--bg-soft); border: 1px solid var(--border); border-radius: 999px; padding: 1px 8px; }
  .ja-list { display: flex; flex-direction: column; gap: 8px; }
  .ja-item { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); color: var(--text); text-decoration: none; min-width: 0; }
  .ja-link:hover { background: var(--card-hover); }
  .ja-ico { color: var(--primary); flex: none; }
  .ja-name { flex: 1; min-width: 0; font-size: 13px; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ja-anchor { text-decoration: none; }
  .ja-anchor:hover { text-decoration: underline; }
  .ja-size { font-size: 12px; color: var(--text-muted); flex: none; }
  .ja-x { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; border: 0; background: transparent; border-radius: 6px; color: var(--text-muted); cursor: pointer; flex: none; }
  .ja-x:hover { background: var(--card-hover); color: var(--danger); }
  .ja-drop { width: 100%; display: flex; align-items: center; justify-content: center; gap: 8px; padding: 18px 12px; border: 1.5px dashed var(--border-strong, var(--border)); border-radius: 8px; background: transparent; color: var(--text-muted); font-size: 13px; font-family: inherit; cursor: pointer; text-align: center; }
  .ja-drop:hover { background: var(--card-hover); color: var(--text); }
  .ja-error { margin-bottom: 10px; padding: 9px 12px; border: 1px solid var(--border); border-left: 4px solid var(--danger); border-radius: 8px; font-size: 13px; color: var(--text); background: var(--bg); }
  .ja-note { margin: 10px 0 0; font-size: 12px; color: var(--text-muted); }
  @media (max-width: 640px) { .ja-card { padding: 14px 16px; } .ja-size { display: none; } }
`
