"use client"

import { useState, useEffect } from "react"
import BackButton from "@/components/BackButton"
import { useRouter, useSearchParams } from "next/navigation"
import { createBrowserClient } from "@supabase/ssr"
import { Plus, CheckCircle, ImagePlus, Save } from "lucide-react"

export default function ProductFormPage() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const editId = searchParams.get("id")

  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  const [companyId, setCompanyId] = useState("")
  const [productCode, setProductCode] = useState("")
  const [name, setName] = useState("")
  const [category, setCategory] = useState("")
  const [categoryList, setCategoryList] = useState<string[]>([])
  const [showCategoryDropdown, setShowCategoryDropdown] = useState(false)
  const [altName, setAltName] = useState("")
  const [unit, setUnit] = useState("PCS")
  const [salePrice, setSalePrice] = useState("")
  const [openingCostPrice, setOpeningCostPrice] = useState("")
  const [openingQty, setOpeningQty] = useState("")
  const [existingImageUrl, setExistingImageUrl] = useState<string | null>(null)
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [imagePreview, setImagePreview] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [flash, setFlash] = useState<string | null>(null)

  const qty = parseFloat(openingQty) || 0
  const cost = parseFloat(openingCostPrice) || 0
  const totalCost = qty * cost

  const categoryQuery = category.trim().toLowerCase()
  const filteredCategories = categoryQuery
    ? categoryList.filter(c => c.toLowerCase().startsWith(categoryQuery))
    : categoryList
  const categoryExists = categoryList.some(c => c.toLowerCase() === categoryQuery)

  useEffect(() => {
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      const cid = (user?.app_metadata as any)?.company_id
      if (!cid) return
      setCompanyId(cid)

      if (editId) {
        const { data: product } = await supabase
          .from("products")
          .select("*")
          .eq("id", editId)
          .eq("company_id", cid)
          .single()
        if (product) {
          setProductCode(product.code)
          setName(product.name)
          setCategory(product.category || "")
          setUnit(product.unit || "PCS")
          setAltName(product.alt_name || "")
          setSalePrice(String(product.sale_price || ""))
          setOpeningCostPrice(String(product.opening_cost_price ?? product.cost_price ?? ""))
          setOpeningQty(String(product.opening_qty || ""))
          setExistingImageUrl(product.image_path || null)
          if (product.image_path) setImagePreview(product.image_path)
        }
      } else {
        const { data } = await supabase
          .from("products")
          .select("code")
          .eq("company_id", cid)
          .ilike("code", "PROD-%")
          .order("code", { ascending: false })
          .limit(1)
        let nextNum = 1
        if (data && data.length > 0) {
          const match = data[0].code?.match(/PROD-(\d+)/)
          if (match) nextNum = parseInt(match[1], 10) + 1
        }
        setProductCode(`PROD-${String(nextNum).padStart(3, "0")}`)
      }
    })
  }, [editId])

  useEffect(() => {
    if (!companyId) return
    supabase
      .from("products")
      .select("category")
      .eq("company_id", companyId)
      .is("deleted_at", null)
      .not("category", "is", null)
      .then(({ data }) => {
        if (data) {
          const unique = Array.from(new Set(data.map((item: any) => item.category).filter(Boolean))) as string[]
          setCategoryList(unique.sort())
        }
      })
  }, [companyId])

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setImageFile(file)
    setImagePreview(URL.createObjectURL(file))
  }

  const uploadImage = async (file: File): Promise<string> => {
    const ext = file.name.split('.').pop()
    const fileName = `${Date.now()}-${Math.random().toString(36).substring(2)}.${ext}`
    const { data: upload, error: uploadErr } = await supabase.storage
      .from("product-images")
      .upload(`public/${fileName}`, file, { cacheControl: "3600", upsert: false })
    if (uploadErr) throw new Error("Image upload failed: " + uploadErr.message)
    const { data: publicData } = supabase.storage
      .from("product-images")
      .getPublicUrl(`public/${fileName}`)
    return publicData.publicUrl
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError("")

    if (!name.trim()) { setError("Product name is required."); setLoading(false); return }
    if (!companyId) { setError("Company not loaded."); setLoading(false); return }

    let imageUrl = existingImageUrl || ""
    if (imageFile) {
      try {
        imageUrl = await uploadImage(imageFile)
      } catch (err: any) {
        setError(err.message)
        setLoading(false)
        return
      }
    }

    const openingCostVal = parseFloat(openingCostPrice) || 0

    const payload: Record<string, any> = {
      company_id: companyId,
      code: productCode,
      name: name.trim(),
      category: category.trim() || null,
      unit: unit,
      alt_name: altName.trim() || null,
      sale_price: parseFloat(salePrice) || 0,
      opening_qty: parseFloat(openingQty) || 0,
      opening_cost_price: openingCostVal,
      image_path: imageUrl || null,
    }

    if (editId) {
      const { error: updateErr } = await supabase
        .from("products")
        .update(payload)
        .eq("id", editId)
        .eq("company_id", companyId)
      if (updateErr) { setError(updateErr.message); setLoading(false); return }

      // Opening qty/cost may have just changed - recompute the running average
      // from scratch (opening + full purchase history) rather than leaving the
      // old average in place.
      const { error: recalcErr } = await supabase.rpc("recalculate_product_avg_cost", {
        p_product_id: Number(editId),
        p_company_id: companyId,
      })
      if (recalcErr) { setError("Product saved, but average cost recalculation failed: " + recalcErr.message); setLoading(false); return }

      setFlash("Product updated successfully!")
    } else {
      // Brand new product - no purchases yet, so cost_price starts equal to the opening cost.
      payload.cost_price = openingCostVal

      const { error: insertErr } = await supabase
        .from("products")
        .insert(payload)
      if (insertErr) { setError(insertErr.message); setLoading(false); return }
      setFlash(`Product ${productCode} created successfully!`)
    }

    if (!editId) {
      setName("")
      setCategory("")
      setAltName("")
      setSalePrice("")
      setOpeningCostPrice("")
      setOpeningQty("")
      setImageFile(null)
      setImagePreview(null)
      setExistingImageUrl(null)
      const { data } = await supabase
        .from("products")
        .select("code")
        .eq("company_id", companyId)
        .ilike("code", "PROD-%")
        .order("code", { ascending: false })
        .limit(1)
      let nextNum = 1
      if (data && data.length > 0) {
        const match = data[0].code?.match(/PROD-(\d+)/)
        if (match) nextNum = parseInt(match[1], 10) + 1
      }
      setProductCode(`PROD-${String(nextNum).padStart(3, "0")}`)
    }

    setLoading(false)
    setTimeout(() => setFlash(null), 4000)
  }

  if (!companyId) return <div style={{ padding: 40, textAlign: "center", color: "var(--text-muted)" }}>Loading company data...</div>

  return (
    <div className="page-wrap" style={{ padding: 24, background: "var(--bg)", minHeight: "100vh", fontFamily: "'Inter', sans-serif", color: "var(--text)" }}>
      <style>{`
        .card {
          background: var(--card); border: 1px solid var(--border); border-radius: 12px;
          padding: 20px; margin-bottom: 16px; box-shadow: var(--shadow-sm);
        }
        .label { font-size: 10px; font-weight: 600; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 4px; display: block; }
        .input, .select {
          width: 100%; height: 38px; border: 1.5px solid var(--border); border-radius: 8px;
          padding: 0 12px; font-size: 13px; box-sizing: border-box;
          font-family: inherit; background: var(--bg); color: var(--text); outline: none;
        }
        .input:focus, .select:focus { border-color: var(--primary); box-shadow: 0 0 0 3px rgba(37,99,235,0.1); }
        .input:disabled { opacity: 0.7; cursor: not-allowed; }
        .btn {
          padding: 8px 14px; border-radius: 8px; border: 1.5px solid var(--border); font-weight: 600;
          font-size: 13px; cursor: pointer; display: inline-flex; align-items: center; gap: 6px;
          background: transparent; color: var(--text-muted); transition: 0.2s;
        }
        .btn:hover { background: var(--card-hover); }
        .btn-back { padding: 6px 12px; }
        .btn-submit { width: 100%; justify-content: center; }
        .inline-group { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
        .header-grid { display: grid; grid-template-columns: 1fr 280px; gap: 16px; align-items: start; }

        /* Mobile save bar: hidden on desktop, shown + sticky to bottom on mobile */
        .mobile-save-bar { display: none; }

        /* -- Mobile (<=900px): single column, form first, Save button moves to a
           sticky bottom bar instead of sitting above the form (previously used
           order: -1, which put Save before any fields were even visible) -- */
        @media (max-width: 900px) {
          .header-grid { grid-template-columns: 1fr; }
          .summary-side .desktop-save { display: none; }
          .mobile-save-bar {
            display: flex;
            position: sticky;
            bottom: 0;
            background: var(--card);
            border-top: 1px solid var(--border);
            padding: 10px 0;
            margin-top: 16px;
            z-index: 50;
          }
        }
        @media (max-width: 600px) {
          .inline-group { grid-template-columns: 1fr; }
          .page-wrap { padding: 12px !important; }
          .mobile-save-bar { margin-left: -12px; margin-right: -12px; padding: 10px 12px; }
          /* 16px stops iOS Safari auto-zooming the page when a field is tapped */
          .input, .select { font-size: 16px; }
        }
      `}</style>

      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20, flexWrap: "wrap" }}>
        <BackButton fallbackHref="/dashboard/products" className="btn btn-back" />
        <div style={{ flex: 1 }}>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: "var(--text)", margin: 0 }}>
            {editId ? "Edit Product" : "Add New Product"}
          </h1>
          <p style={{ color: "var(--text-muted)", fontSize: 13 }}>
            {editId ? "Modify product details" : "Add a product to your inventory"}
          </p>
        </div>
      </div>

      {error && <div style={{ background: "var(--card)", color: "#FCA5A5", padding: "10px 14px", borderRadius: 8, marginBottom: 12, fontSize: 13, border: "1px solid #FECACA" }}>{error}</div>}
      {flash && <div style={{ background: "var(--card)", border: "1px solid #065F46", color: "#6EE7B7", padding: "10px 14px", borderRadius: 8, marginBottom: 12, fontSize: 13, display: "flex", alignItems: "center", gap: 8 }}><CheckCircle size={16} /> {flash}</div>}

      <form onSubmit={handleSubmit}>
        <div className="header-grid">
          {/* Left: Form fields (no button) */}
          <div className="card">
            <div style={{ marginBottom: 16 }}>
              <label className="label">Product Code</label>
              <input className="input" value={productCode} disabled />
            </div>

            <div style={{ marginBottom: 16 }}>
              <label className="label">Product Name *</label>
              <input className="input" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Widget A" />
            </div>

            <div style={{ marginBottom: 16 }}>
              <label className="label">Alt Name / SKU (optional)</label>
              <input className="input" value={altName} onChange={e => setAltName(e.target.value)} placeholder="e.g. SKU-1234 or any other name" maxLength={100} />
            </div>

            <div style={{ marginBottom: 16, position: "relative" }}>
              <label className="label">Category (optional)</label>
              <input
                className="input"
                value={category}
                onChange={e => { setCategory(e.target.value); setShowCategoryDropdown(true) }}
                onFocus={() => setShowCategoryDropdown(true)}
                onBlur={() => setTimeout(() => setShowCategoryDropdown(false), 150)}
                onKeyDown={e => { if (e.key === "Escape") setShowCategoryDropdown(false) }}
                placeholder="e.g. Cabinet Handles, Cabinet Knobs"
                autoComplete="off"
              />
              {showCategoryDropdown && (
                <div
                  style={{
                    position: "absolute", top: "100%", left: 0, right: 0, marginTop: 4,
                    background: "var(--card)", border: "1.5px solid var(--border)", borderRadius: 8,
                    boxShadow: "var(--shadow-sm)", zIndex: 20, maxHeight: 220, overflowY: "auto",
                  }}
                >
                  {filteredCategories.map(c => (
                    <div
                      key={c}
                      onMouseDown={e => { e.preventDefault(); setCategory(c); setShowCategoryDropdown(false) }}
                      style={{ padding: "8px 12px", fontSize: 13, cursor: "pointer", color: "var(--text)" }}
                      onMouseEnter={e => (e.currentTarget.style.background = "var(--card-hover)")}
                      onMouseLeave={e => (e.currentTarget.style.background = "transparent")}
                    >
                      {c}
                    </div>
                  ))}
                  {categoryQuery && !categoryExists && (
                    <div
                      onMouseDown={e => { e.preventDefault(); setShowCategoryDropdown(false) }}
                      style={{
                        padding: "8px 12px", fontSize: 13, cursor: "pointer", color: "var(--primary)",
                        borderTop: filteredCategories.length > 0 ? "1px solid var(--border)" : "none",
                      }}
                      onMouseEnter={e => (e.currentTarget.style.background = "var(--card-hover)")}
                      onMouseLeave={e => (e.currentTarget.style.background = "transparent")}
                    >
                      + Add "{category.trim()}" as new category
                    </div>
                  )}
                  {filteredCategories.length === 0 && !categoryQuery && (
                    <div style={{ padding: "8px 12px", fontSize: 12, color: "var(--text-muted)" }}>No categories yet</div>
                  )}
                </div>
              )}
            </div>

            <div style={{ marginBottom: 16 }}>
              <label className="label">Unit of Measurement</label>
              <select className="input" value={unit} onChange={e => setUnit(e.target.value)}>
                <option value="PCS">Pieces (PCS)</option>
                <option value="KG">Kilogram (KG)</option>
                <option value="Gram">Gram</option>
                <option value="Liter">Liter</option>
                <option value="Meter">Meter</option>
                <option value="Yard">Yard</option>
                <option value="Feet">Feet</option>
                <option value="Dozen">Dozen</option>
                <option value="Box">Box</option>
                <option value="Carton">Carton</option>
                <option value="Set">Set</option>
                <option value="Pair">Pair</option>
                <option value="Roll">Roll</option>
                <option value="Bag">Bag</option>
                <option value="Ton">Ton</option>
              </select>
            </div>

            <div className="inline-group" style={{ marginBottom: 16 }}>
              <div>
                <label className="label">Sale Price (PKR)</label>
                <input className="input" type="number" value={salePrice} onChange={e => setSalePrice(e.target.value)} placeholder="0" />
              </div>
              <div>
                <label className="label">Opening Cost Price (PKR)</label>
                <input className="input" type="number" value={openingCostPrice} onChange={e => setOpeningCostPrice(e.target.value)} placeholder="0" />
              </div>
            </div>

            <div style={{ marginBottom: 16 }}>
              <label className="label">Opening Quantity</label>
              <input className="input" type="number" value={openingQty} onChange={e => setOpeningQty(e.target.value)} placeholder="0" />
              <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
                Opening quantity and cost can be corrected later even after purchases exist -
                the average cost will be recalculated automatically when you save.
              </div>
            </div>

            <div style={{ marginBottom: 8 }}>
              <label className="label">Product Image (optional)</label>
              <div style={{ marginTop: 4, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <label className="btn" style={{ cursor: "pointer" }}>
                  <ImagePlus size={14} /> Choose File
                  <input type="file" accept="image/*" onChange={handleImageChange} style={{ display: "none" }} />
                </label>
                {imagePreview && (
                  <img src={imagePreview} alt="Preview" style={{ maxWidth: 100, maxHeight: 100, borderRadius: 8, objectFit: "cover" }} />
                )}
              </div>
            </div>
          </div>

          {/* Right: Summary card and Save button card stacked */}
          <div className="summary-side" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="card">
              <h3 style={{ fontSize: 15, fontWeight: 700, color: "var(--text)", margin: "0 0 10px" }}>Summary</h3>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, fontWeight: 600, marginBottom: 6 }}>
                <span>Units in Hand</span>
                <span>{qty.toLocaleString()}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, fontWeight: 600 }}>
                <span>Total Cost</span>
                <span style={{ color: "#F59E0B" }}>PKR {totalCost.toLocaleString()}</span>
              </div>
            </div>
            <div className="card desktop-save" style={{ padding: "16px" }}>
              <button className="btn btn-submit" type="submit" disabled={loading}>
                {loading ? "Saving..." : editId ? <><Save size={16} /> Update Product</> : <><Plus size={16} /> Create Product</>}
              </button>
            </div>
          </div>
        </div>

        {/* Mobile-only: Save stays reachable at the bottom of the screen while
            scrolling through the form, instead of sitting above the fields. */}
        <div className="mobile-save-bar">
          <button className="btn btn-submit" type="submit" disabled={loading}>
            {loading ? "Saving..." : editId ? <><Save size={16} /> Update Product</> : <><Plus size={16} /> Create Product</>}
          </button>
        </div>
      </form>
    </div>
  )
}