import { useMemo, useState } from 'react'
import type { NeckType, Product, ProductVariant } from '../api/types'
import { getProductPriceInfo } from '../utils/discount'
import { productGallery } from '../utils/productGallery'
import { stockClass, stockChipLabel } from '../utils/stock'
import { useAppSettings } from '../hooks/useAppSettings'
import GiftPickerSkeleton from './GiftPickerSkeleton'
import type { LightboxImage } from './ImageLightbox'
import { FlameIcon, PercentIcon, SearchIcon, ShirtIcon, StarIcon } from './icons'

/** The product-picking UI shared by "Cambios" (ReturnModal) and "Editar
 * venta"/regalo (Orders' GiftProductPicker) — same search, filters and
 * result-row look as Punto de Venta's product search (StockLookup.tsx),
 * minus what's specific to ringing up a sale there (barcode scan mode,
 * bulk multi-select, keyboard navigation, reabastecer's any-stock sizing):
 * this always ends in picking exactly ONE variant, so none of that applies. */
export default function ProductVariantPicker({
  products,
  onPick,
  onCancel,
  onViewImage,
  initialCategoryFilter = '',
  initialBrandFilter = '',
  initialSizeFilter = '',
  initialColorFilter = '',
}: {
  products: Product[] | null
  onPick: (product: Product, variant: ProductVariant) => void
  onCancel: () => void
  onViewImage: (images: LightboxImage[]) => void
  /** Pre-seeds the filters instead of starting from "todas" — used when
   * linking a "vendí sin catalogar" line (see PendingCatalog.tsx) to a real
   * product, so the picker opens already narrowed to what was actually
   * sold instead of making the admin re-pick every filter by hand. */
  initialCategoryFilter?: string
  initialBrandFilter?: string
  initialSizeFilter?: string
  initialColorFilter?: string
}) {
  const settings = useAppSettings()
  const lowStockThreshold = settings?.low_stock_threshold ?? 5
  const lowStockEnabled = settings ? !!settings.low_stock_enabled : true

  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState(initialCategoryFilter)
  const [brandFilter, setBrandFilter] = useState(initialBrandFilter)
  const [colorFilter, setColorFilter] = useState(initialColorFilter)
  const [sizeFilter, setSizeFilter] = useState(initialSizeFilter)
  const [neckTypeFilter, setNeckTypeFilter] = useState<NeckType | ''>('')
  const [filterNew, setFilterNew] = useState(false)
  const [filterBestseller, setFilterBestseller] = useState(false)
  const [filterDiscount, setFilterDiscount] = useState(false)

  const all = products ?? []

  const categoryOptions = useMemo(() => {
    const map = new Map<number, string>()
    for (const p of all) {
      if (p.category_id != null && p.category_name) map.set(p.category_id, p.category_name)
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]))
  }, [all])

  const brandOptions = useMemo(() => {
    const map = new Map<number, string>()
    for (const p of all) {
      if (p.brand_id != null && p.brand_name) map.set(p.brand_id, p.brand_name)
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]))
  }, [all])

  const colorOptions = useMemo(() => {
    const seen = new Map<string, string>()
    for (const p of all) {
      for (const v of p.variants) {
        const name = v.color_name.trim()
        if (!name) continue
        const key = name.toLowerCase()
        if (!seen.has(key)) seen.set(key, name)
      }
    }
    return Array.from(seen.values()).sort((a, b) => a.localeCompare(b))
  }, [all])

  const sizeOptions = useMemo(() => {
    const set = new Set<string>()
    for (const p of all) for (const v of p.variants) set.add(v.size)
    return Array.from(set).sort()
  }, [all])

  const playerasCategoryId = useMemo(
    () => all.find((p) => p.category_slug === 'playeras')?.category_id ?? null,
    [all]
  )
  const showNeckTypeFilter = playerasCategoryId != null && (categoryFilter === '' || categoryFilter === String(playerasCategoryId))

  const term = search.trim().toLowerCase()
  const filtered = all
    .filter((p) => {
      if (!p.is_active) return false
      if (categoryFilter && String(p.category_id) !== categoryFilter) return false
      if (brandFilter && String(p.brand_id) !== brandFilter) return false
      if (sizeFilter && !p.variants.some((v) => v.size === sizeFilter && v.stock > 0)) return false
      if (neckTypeFilter && p.neck_type !== neckTypeFilter) return false
      if (colorFilter && !p.variants.some((v) => v.color_name.trim() === colorFilter)) return false
      if (filterNew && !p.is_new) return false
      if (filterBestseller && !p.is_bestseller) return false
      if (filterDiscount && getProductPriceInfo(p).type !== 'discount') return false
      if (!term) return true
      return p.name.toLowerCase().includes(term)
    })
    .slice(0, 30)

  return (
    <div className="gift-picker">
      <div className="scanner-search__search-row">
        <div className="search-field">
          <SearchIcon />
          <input
            placeholder="Buscar producto…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
            autoFocus
          />
        </div>
        <select className="scanner-search__size-select" value={sizeFilter} onChange={(e) => setSizeFilter(e.target.value)}>
          <option value="">Talla (todas)</option>
          {sizeOptions.map((size) => (
            <option key={size} value={size}>
              {size}
            </option>
          ))}
        </select>
      </div>

      <div className="scanner-search__menus">
        <select
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value)
            if (playerasCategoryId != null && e.target.value !== '' && e.target.value !== String(playerasCategoryId)) setNeckTypeFilter('')
          }}
        >
          <option value="">Categoría (todas)</option>
          {categoryOptions.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <select value={brandFilter} onChange={(e) => setBrandFilter(e.target.value)}>
          <option value="">Marca (todas)</option>
          {brandOptions.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <select value={colorFilter} onChange={(e) => setColorFilter(e.target.value)}>
          <option value="">Color (todos)</option>
          {colorOptions.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </div>

      <div className="scanner-search__filters">
        {showNeckTypeFilter && (
          <>
            <button
              type="button"
              className={`chip-filter ${neckTypeFilter === 'redondo' ? 'chip-filter--active' : ''}`}
              onClick={() => setNeckTypeFilter((v) => (v === 'redondo' ? '' : 'redondo'))}
            >
              <ShirtIcon width={14} height={14} style={{ color: 'var(--blue)' }} />
              Cuello redondo
            </button>
            <button
              type="button"
              className={`chip-filter ${neckTypeFilter === 'polo' ? 'chip-filter--active' : ''}`}
              onClick={() => setNeckTypeFilter((v) => (v === 'polo' ? '' : 'polo'))}
            >
              <ShirtIcon width={14} height={14} style={{ color: 'var(--green)' }} />
              Tipo polo
            </button>
          </>
        )}
        <button type="button" className={`chip-filter ${filterNew ? 'chip-filter--active' : ''}`} onClick={() => setFilterNew((v) => !v)}>
          <StarIcon width={14} height={14} fill="currentColor" style={{ color: 'var(--blue)' }} />
          Nuevo
        </button>
        <button
          type="button"
          className={`chip-filter ${filterBestseller ? 'chip-filter--active' : ''}`}
          onClick={() => setFilterBestseller((v) => !v)}
        >
          <FlameIcon width={14} height={14} fill="currentColor" style={{ color: 'var(--amber)' }} />
          Más vendido
        </button>
        <button
          type="button"
          className={`chip-filter ${filterDiscount ? 'chip-filter--active' : ''}`}
          onClick={() => setFilterDiscount((v) => !v)}
        >
          <PercentIcon width={14} height={14} fill="currentColor" style={{ color: 'var(--pink)' }} />
          Con descuento
        </button>
      </div>

      {!products && <GiftPickerSkeleton />}

      <div className="scanner-search__results">
        {filtered.map((p) => (
          <div key={p.id} className="scanner-search__result">
            <div
              className="scanner-search__result-main"
              role={p.variants.length === 1 ? 'button' : undefined}
              tabIndex={p.variants.length === 1 ? 0 : undefined}
              onClick={p.variants.length === 1 && p.variants[0].stock > 0 ? () => onPick(p, p.variants[0]) : undefined}
              onKeyDown={
                p.variants.length === 1 && p.variants[0].stock > 0
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        onPick(p, p.variants[0])
                      }
                    }
                  : undefined
              }
              style={p.variants.length !== 1 ? { cursor: 'default' } : undefined}
            >
              {p.main_image_url ? (
                <button
                  type="button"
                  className="scanner-search__result-thumb-btn"
                  onClick={(e) => {
                    e.stopPropagation()
                    onViewImage(productGallery(p))
                  }}
                  aria-label="Ver imagen en grande"
                >
                  <img src={p.main_image_url} alt="" />
                </button>
              ) : (
                <div className="scanner-search__result-thumb-empty" />
              )}
              <div className="scanner-search__result-body">
                <strong>{p.name}</strong>
                <span>
                  {p.category_name ?? 'Sin categoría'}
                  {p.brand_name ? ` · ${p.brand_name}` : ''}
                </span>
                {p.variants.length === 1 && (
                  <span className="scanner-search__result-variant-info">
                    <span className="color-dot" style={{ backgroundColor: p.variants[0].color_hex }} />
                    {p.variants[0].color_name} · {p.variants[0].size}
                    {stockChipLabel(p.variants[0].stock, lowStockThreshold, lowStockEnabled) && (
                      <span className={`stock-flag ${stockClass(p.variants[0].stock, lowStockThreshold, lowStockEnabled)}`}>
                        {' '}
                        ({stockChipLabel(p.variants[0].stock, lowStockThreshold, lowStockEnabled)})
                      </span>
                    )}
                  </span>
                )}
                <span className="scanner-search__result-tags">
                  {!!p.is_new && <span className="tag">Nuevo</span>}
                  {!!p.is_bestseller && <span className="tag">Más vendido</span>}
                  {getProductPriceInfo(p).type === 'discount' && <span className="tag tag--discount">Descuento</span>}
                </span>
              </div>
            </div>
            {p.variants.length > 1 && (
              <div className="scanner-search__variants">
                {p.variants.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    className="scanner-search__variant-chip"
                    disabled={v.stock <= 0}
                    title={v.stock <= 0 ? 'Sin stock' : undefined}
                    onClick={() => onPick(p, v)}
                  >
                    <span className="color-dot" style={{ backgroundColor: v.color_hex }} />
                    {v.color_name} · {v.size}
                    {stockChipLabel(v.stock, lowStockThreshold, lowStockEnabled) && (
                      <span className={`stock-flag ${stockClass(v.stock, lowStockThreshold, lowStockEnabled)}`}>
                        {' '}
                        ({stockChipLabel(v.stock, lowStockThreshold, lowStockEnabled)})
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
        {products && filtered.length === 0 && <p className="state-msg">Ningún producto coincide.</p>}
      </div>

      <button type="button" className="btn btn--ghost btn--sm" onClick={onCancel}>
        Cancelar
      </button>
    </div>
  )
}
