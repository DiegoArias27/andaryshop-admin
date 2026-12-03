import { useEffect, useMemo, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api/client'
import type { Category, Product } from '../api/types'
import { useAppSettings } from '../hooks/useAppSettings'
import ImageLightbox, { type LightboxImage } from '../components/ImageLightbox'
import { productGallery } from '../utils/productGallery'
import { formatPrice } from '../utils/currency'
import CardListSkeleton from '../components/CardListSkeleton'
import { PackageIcon, WarningIcon, NoStockIcon, LayersIcon, CartIcon, CashIcon, CloseIcon } from '../components/icons'
import { STATE_KEY, NO_BRAND_VALUE, type PersistedListState } from './ProductsList'
import { QUICK_RANGE_LABELS, computeQuickRange, type QuickRange } from '../utils/dateRanges'
import { stockClass } from '../utils/stock'

const DEFAULT_RANGE = computeQuickRange('this_week')!

function totalStockOf(p: Product): number {
  return p.variants.reduce((sum, v) => sum + v.stock, 0)
}

/** Mirrors ProductsList/VariantsEditor's own SIZES order — keeps "Stock por
 * talla" sorted small-to-large instead of by stock count, which would
 * otherwise jumble the rows around every time the numbers change. */
const SIZE_ORDER = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'Unitalla']

interface RankedItem {
  key: string
  label: string
  value: number
  images?: LightboxImage[]
  thumbUrl?: string | null
  onClick?: () => void
  /** Stock por marca only — each size's own stock, shown as chips under the
   * bar so a low/out size doesn't stay hidden inside the brand's total. */
  sizeBreakdown?: { size: string; stock: number }[]
}

/** A single-hue ranked bar list — every row is the same color, only the bar
 * LENGTH encodes magnitude, and the entity's own name is the identity (not
 * a color), so there's no categorical palette to coordinate here. A row
 * with an onClick is itself the click target (not just its label) — a div,
 * not a button, since it can also hold a real nested button (the thumbnail,
 * when there is one) that stops its own click from bubbling up to the row. */
function RankedBarList({
  items,
  valueLabel,
  onViewImage,
  emptyMessage,
  lowStockThreshold = 5,
  lowStockEnabled = false,
}: {
  items: RankedItem[]
  valueLabel: (value: number) => string
  onViewImage?: (images: LightboxImage[]) => void
  emptyMessage: string
  lowStockThreshold?: number
  lowStockEnabled?: boolean
}) {
  if (items.length === 0) return <p className="state-msg">{emptyMessage}</p>
  const max = Math.max(1, ...items.map((i) => i.value))

  function handleRowKeyDown(e: ReactKeyboardEvent, onClick?: () => void) {
    if (!onClick) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onClick()
    }
  }

  return (
    <div className="ranked-bars">
      {items.map((item) => (
        <div key={item.key} className="ranked-bars__item">
          <div
            className={`ranked-bars__row ${item.onClick ? 'ranked-bars__row--clickable' : ''}`}
            role={item.onClick ? 'button' : undefined}
            tabIndex={item.onClick ? 0 : undefined}
            onClick={item.onClick}
            onKeyDown={(e) => handleRowKeyDown(e, item.onClick)}
          >
            {item.thumbUrl !== undefined &&
              (item.thumbUrl ? (
                <button
                  type="button"
                  className="ranked-bars__thumb-btn"
                  onClick={(e) => {
                    e.stopPropagation()
                    if (item.images) onViewImage?.(item.images)
                  }}
                  aria-label="Ver imagen en grande"
                >
                  <img src={item.thumbUrl} alt="" className="ranked-bars__thumb" />
                </button>
              ) : (
                <div className="ranked-bars__thumb ranked-bars__thumb--empty" />
              ))}
            <span className="ranked-bars__label">{item.label}</span>
            <div className="ranked-bars__track">
              <div className="ranked-bars__fill" style={{ width: `${(item.value / max) * 100}%` }} />
            </div>
            <span className="ranked-bars__value">{valueLabel(item.value)}</span>
          </div>
          {item.sizeBreakdown && item.sizeBreakdown.length > 0 && (
            <div className="size-stock-chips">
              {item.sizeBreakdown.map(({ size, stock }) => (
                <span key={size} className={`size-stock-chip ${stockClass(stock, lowStockThreshold, lowStockEnabled)}`}>
                  {size} {stock}
                </span>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

/** The store's own at-a-glance overview — stock and sales standing, pulled
 * fresh from the same data Productos/Ventas already expose (no new
 * endpoint besides the sold-counts one Productos' own "Vendidas" column
 * already added, plus one small all-time revenue/units total). */
export default function Dashboard() {
  const navigate = useNavigate()
  const [products, setProducts] = useState<Product[] | null>(null)
  const [categories, setCategories] = useState<Category[]>([])
  const [salesCounts, setSalesCounts] = useState<Map<number, number>>(new Map())
  const [allTimeStats, setAllTimeStats] = useState<{ revenue: number; itemsSold: number } | null>(null)
  const [viewerImages, setViewerImages] = useState<LightboxImage[] | null>(null)
  const settings = useAppSettings()
  const lowStockThreshold = settings?.low_stock_threshold ?? 5
  const lowStockEnabled = settings ? !!settings.low_stock_enabled : true

  // Which category "Stock por marca" is scoped to — defaults to Playeras
  // once categories load (falling back to the first one if this shop has
  // none called that), switchable to any other from there.
  const [stockCategorySlug, setStockCategorySlug] = useState<string | null>(null)
  // "Stock por marca" itself ranks brands — picking one of its own pills
  // (null = "Todas las marcas", the default) instead switches the same
  // card over to "Stock por talla", ranking that one brand's stock broken
  // down by size, so a low-stock size doesn't stay hidden inside its
  // brand's single combined total.
  const [stockBrandKey, setStockBrandKey] = useState<string | null>(null)
  // Same idea for "Marca más vendida", but null means "todas" here (its own
  // extra option alongside the real categories) — that broader, all-
  // categories ranking is the more useful default for "which brand sells
  // best overall", with a specific category as an optional narrowing.
  const [soldCategorySlug, setSoldCategorySlug] = useState<string | null>(null)

  // "Productos vendidos"/"Total vendido" are scoped to this — hidden behind
  // a button instead of sitting open next to the KPIs (see periodPanelOpen),
  // same idea as Ventas' own Periodo filter but tucked away since this is
  // just two numbers, not a whole filtered table.
  const [quickRange, setQuickRange] = useState<QuickRange>('this_week')
  const [periodFrom, setPeriodFrom] = useState(DEFAULT_RANGE.from)
  const [periodTo, setPeriodTo] = useState(DEFAULT_RANGE.to)
  const [periodPanelOpen, setPeriodPanelOpen] = useState(false)

  function handleQuickRangeChange(range: QuickRange) {
    setQuickRange(range)
    const computed = computeQuickRange(range)
    if (computed) {
      setPeriodFrom(computed.from)
      setPeriodTo(computed.to)
    }
  }

  function handleManualDateChange(setter: (v: string) => void, value: string) {
    setter(value)
    setQuickRange('custom')
  }

  useEffect(() => {
    let ignore = false
    api
      .getProducts()
      .then((data) => {
        if (!ignore) setProducts(data)
      })
      .catch(() => {
        if (!ignore) setProducts([])
      })
    api
      .getCategories()
      .then((data) => {
        if (!ignore) setCategories(data)
      })
      .catch(() => {})
    // Its own separate call, failing silently — one missing stat is a much
    // smaller problem than blocking the whole page on it. Unscoped by
    // period on purpose — only the two period-aware KPIs below need that,
    // "Marca más vendida"/"Modelo más vendido" stay all-time.
    api
      .getProductSalesCounts()
      .then((rows) => {
        if (!ignore) setSalesCounts(new Map(rows.map((r) => [r.productId, r.sold])))
      })
      .catch(() => {})
    return () => {
      ignore = true
    }
  }, [])

  useEffect(() => {
    let ignore = false
    api
      .getOrderAllTimeStats({ from: periodFrom, to: periodTo })
      .then((data) => {
        if (!ignore) setAllTimeStats(data)
      })
      .catch(() => {})
    return () => {
      ignore = true
    }
  }, [periodFrom, periodTo])

  useEffect(() => {
    if (stockCategorySlug !== null || categories.length === 0) return
    const playeras = categories.find((c) => c.slug === 'playeras')
    setStockCategorySlug(playeras?.slug ?? categories[0].slug)
  }, [categories, stockCategorySlug])

  // Switching category can leave stockBrandKey pointing at a brand that
  // isn't even sold in the new category — back to the "Todas las marcas"
  // overview instead of silently showing an empty "Stock por talla".
  useEffect(() => {
    setStockBrandKey(null)
  }, [stockCategorySlug])

  // Writes a fresh (partial) filter state for Productos' own page to pick
  // up on its next mount — the same sessionStorage key it already persists
  // itself to, so a stat's link lands with EXACTLY that filter applied and
  // everything else reset, instead of merging into whatever was left over
  // from a previous visit there.
  function goToProducts(filter: Partial<PersistedListState>) {
    try {
      sessionStorage.setItem(STATE_KEY, JSON.stringify(filter))
    } catch {
      // Private browsing / storage disabled — still navigates, just lands
      // on the plain unfiltered list instead.
    }
    navigate('/productos')
  }

  function brandFilterValue(brandId: number | null): string {
    return brandId == null ? NO_BRAND_VALUE : String(brandId)
  }

  const activeProducts = useMemo(() => (products ?? []).filter((p) => p.is_active), [products])

  const totalStockUnits = useMemo(() => activeProducts.reduce((sum, p) => sum + totalStockOf(p), 0), [activeProducts])
  const outOfStockCount = useMemo(() => activeProducts.filter((p) => totalStockOf(p) === 0).length, [activeProducts])
  const lowStockCount = useMemo(
    () =>
      activeProducts.filter((p) => {
        const stock = totalStockOf(p)
        return stock > 0 && stock <= lowStockThreshold
      }).length,
    [activeProducts, lowStockThreshold]
  )
  // The main ask — stock of a given category (Playeras by default), grouped
  // by brand, so an admin can see at a glance which brand needs restocking
  // first. Each row remembers its own brand_id/brandKey (not just its
  // display name) so clicking it can deep-link Productos by the real id,
  // and so the brand pills below (switching to "Stock por talla" for one
  // of them) have something stable to compare stockBrandKey against.
  const stockBrandEntries = useMemo(() => {
    if (!stockCategorySlug) return []
    const map = new Map<string, { value: number; brandId: number | null; brandKey: string; bySize: Map<string, number> }>()
    for (const p of activeProducts) {
      if (p.category_slug !== stockCategorySlug) continue
      const brand = p.brand_name ?? 'Sin marca'
      const brandKey = p.brand_id == null ? NO_BRAND_VALUE : String(p.brand_id)
      const entry = map.get(brand) ?? { value: 0, brandId: p.brand_id, brandKey, bySize: new Map<string, number>() }
      entry.value += totalStockOf(p)
      for (const v of p.variants) {
        entry.bySize.set(v.size, (entry.bySize.get(v.size) ?? 0) + v.stock)
      }
      map.set(brand, entry)
    }
    return [...map.entries()].map(([label, rest]) => ({ label, ...rest })).sort((a, b) => b.value - a.value)
  }, [activeProducts, stockCategorySlug])

  const stockByBrand = useMemo(() => {
    const categoryId = categories.find((c) => c.slug === stockCategorySlug)?.id ?? null
    return stockBrandEntries.map(({ label, value, brandId, bySize }) => ({
      key: label,
      label,
      value,
      sizeBreakdown: [...bySize.entries()]
        .sort((a, b) => SIZE_ORDER.indexOf(a[0]) - SIZE_ORDER.indexOf(b[0]))
        .map(([size, stock]) => ({ size, stock })),
      onClick: () => goToProducts({ categoryId: categoryId != null ? String(categoryId) : '', brandId: brandFilterValue(brandId) }),
    }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stockBrandEntries, stockCategorySlug, categories])

  // Same category's stock for just ONE brand (stockBrandKey), broken down
  // by size instead — picking a brand pill switches "Stock por marca" over
  // to this view (see the card's own JSX) so a size running low doesn't
  // stay hidden inside that brand's single combined stock number.
  const stockBySize = useMemo(() => {
    if (!stockCategorySlug || stockBrandKey == null) return []
    const categoryId = categories.find((c) => c.slug === stockCategorySlug)?.id ?? null
    const map = new Map<string, number>()
    for (const p of activeProducts) {
      if (p.category_slug !== stockCategorySlug) continue
      const brandKey = p.brand_id == null ? NO_BRAND_VALUE : String(p.brand_id)
      if (brandKey !== stockBrandKey) continue
      for (const v of p.variants) {
        map.set(v.size, (map.get(v.size) ?? 0) + v.stock)
      }
    }
    return [...map.entries()]
      .map(([label, value]) => ({
        key: label,
        label,
        value,
        onClick: () =>
          goToProducts({
            categoryId: categoryId != null ? String(categoryId) : '',
            brandId: stockBrandKey,
            sizeFilter: label,
          }),
      }))
      .sort((a, b) => {
        const ai = SIZE_ORDER.indexOf(a.label)
        const bi = SIZE_ORDER.indexOf(b.label)
        return (ai === -1 ? SIZE_ORDER.length : ai) - (bi === -1 ? SIZE_ORDER.length : bi)
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProducts, stockCategorySlug, stockBrandKey, categories])

  // All-time confirmed, non-gift units sold (from salesCounts), rolled up
  // by brand — across the whole catalog by default (soldCategorySlug ===
  // null), or narrowed to one category via the same pill switch as "Stock
  // por marca". Clicking filters Productos by brand (plus that category,
  // when one is chosen).
  const soldByBrand = useMemo(() => {
    const categoryId = soldCategorySlug ? categories.find((c) => c.slug === soldCategorySlug)?.id ?? null : null
    const map = new Map<string, { value: number; brandId: number | null }>()
    for (const p of products ?? []) {
      if (soldCategorySlug && p.category_slug !== soldCategorySlug) continue
      const sold = salesCounts.get(p.id) ?? 0
      if (sold === 0) continue
      const brand = p.brand_name ?? 'Sin marca'
      const entry = map.get(brand) ?? { value: 0, brandId: p.brand_id }
      entry.value += sold
      map.set(brand, entry)
    }
    return [...map.entries()]
      .map(([label, { value, brandId }]) => ({
        key: label,
        label,
        value,
        onClick: () =>
          goToProducts({
            categoryId: categoryId != null ? String(categoryId) : '',
            brandId: brandFilterValue(brandId),
          }),
      }))
      .sort((a, b) => b.value - a.value)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, salesCounts, soldCategorySlug, categories])

  const topModels = useMemo(() => {
    return (products ?? [])
      .map((p) => ({ product: p, sold: salesCounts.get(p.id) ?? 0 }))
      .filter((x) => x.sold > 0)
      .sort((a, b) => b.sold - a.sold)
      .slice(0, 10)
      .map(({ product: p, sold }) => ({
        key: String(p.id),
        label: p.name,
        value: sold,
        images: productGallery(p),
        thumbUrl: productGallery(p)[0]?.url ?? null,
        onClick: () => navigate(`/productos/${p.id}`),
      }))
  }, [products, salesCounts, navigate])

  const loading = products === null

  return (
    <div className="page-block">
      <div className="page-block__header">
        <h1>Dashboard</h1>
        <button type="button" className="btn btn--ghost period-trigger" onClick={() => setPeriodPanelOpen(true)}>
          Periodo: {QUICK_RANGE_LABELS[quickRange]}
        </button>
      </div>

      {periodPanelOpen && (
        <div className="period-panel-overlay" onClick={() => setPeriodPanelOpen(false)}>
          <div className="period-panel" onClick={(e) => e.stopPropagation()}>
            <div className="period-panel__header">
              <h2>Periodo</h2>
              <button type="button" className="icon-btn" onClick={() => setPeriodPanelOpen(false)} aria-label="Cerrar">
                <CloseIcon />
              </button>
            </div>
            <p className="page-block__hint">
              Aplica a "Productos vendidos" y "Total vendido" — el resto del Dashboard siempre es de todo el tiempo.
            </p>
            <label className="form-field">
              Periodo
              <select value={quickRange} onChange={(e) => handleQuickRangeChange(e.target.value as QuickRange)}>
                {(Object.keys(QUICK_RANGE_LABELS) as QuickRange[]).map((r) => (
                  <option key={r} value={r}>
                    {QUICK_RANGE_LABELS[r]}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              Desde
              <input type="date" value={periodFrom} onChange={(e) => handleManualDateChange(setPeriodFrom, e.target.value)} />
            </label>
            <label className="form-field">
              Hasta
              <input type="date" value={periodTo} onChange={(e) => handleManualDateChange(setPeriodTo, e.target.value)} />
            </label>
          </div>
        </div>
      )}

      {loading ? (
        <CardListSkeleton rows={2} cardClassName="card" />
      ) : (
        <>
          <div className="dashboard-kpis">
            <button type="button" className="dashboard-kpi" onClick={() => goToProducts({})}>
              <PackageIcon className="dashboard-kpi__icon" style={{ color: 'var(--blue)' }} />
              <span className="dashboard-kpi__value">{activeProducts.length}</span>
              <span className="dashboard-kpi__label">Productos activos</span>
            </button>
            <button type="button" className="dashboard-kpi" onClick={() => goToProducts({})}>
              <LayersIcon className="dashboard-kpi__icon" style={{ color: 'var(--green)' }} />
              <span className="dashboard-kpi__value">{totalStockUnits}</span>
              <span className="dashboard-kpi__label">Unidades en stock</span>
            </button>
            {lowStockEnabled && (
              <button type="button" className="dashboard-kpi" onClick={() => goToProducts({ onlyLowStock: true })}>
                <WarningIcon className="dashboard-kpi__icon" style={{ color: 'var(--amber)' }} />
                <span className="dashboard-kpi__value">{lowStockCount}</span>
                <span className="dashboard-kpi__label">Con bajo stock</span>
              </button>
            )}
            <button type="button" className="dashboard-kpi" onClick={() => goToProducts({ onlyOutOfStock: true })}>
              <NoStockIcon className="dashboard-kpi__icon" style={{ color: 'var(--red)' }} />
              <span className="dashboard-kpi__value">{outOfStockCount}</span>
              <span className="dashboard-kpi__label">Agotados</span>
            </button>
            <div className="dashboard-kpi">
              <CartIcon className="dashboard-kpi__icon" style={{ color: 'var(--pink)' }} />
              <span className="dashboard-kpi__value">{allTimeStats ? allTimeStats.itemsSold : '—'}</span>
              <span className="dashboard-kpi__label">Productos vendidos</span>
            </div>
            <div className="dashboard-kpi">
              <CashIcon className="dashboard-kpi__icon" style={{ color: 'var(--black)' }} />
              <span className="dashboard-kpi__value">{allTimeStats ? formatPrice(allTimeStats.revenue) : '—'}</span>
              <span className="dashboard-kpi__label">Total vendido</span>
            </div>
          </div>

          <div className="card">
            <h2>{stockBrandKey == null ? 'Stock por marca' : `Stock por talla — ${stockBrandEntries.find((b) => b.brandKey === stockBrandKey)?.label ?? ''}`}</h2>
            {categories.length > 0 && (
              <div className="products-toolbar__checks">
                {categories.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`filter-check-pill ${stockCategorySlug === c.slug ? 'filter-check-pill--active' : ''}`}
                    onClick={() => setStockCategorySlug(c.slug)}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            )}
            {stockBrandEntries.length > 0 && (
              <div className="products-toolbar__checks" style={{ marginTop: 6 }}>
                <button
                  type="button"
                  className={`filter-check-pill ${stockBrandKey == null ? 'filter-check-pill--active' : ''}`}
                  onClick={() => setStockBrandKey(null)}
                >
                  Todas las marcas
                </button>
                {stockBrandEntries.map((b) => (
                  <button
                    key={b.brandKey}
                    type="button"
                    className={`filter-check-pill ${stockBrandKey === b.brandKey ? 'filter-check-pill--active' : ''}`}
                    onClick={() => setStockBrandKey(b.brandKey)}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            )}
            {stockBrandKey == null ? (
              <RankedBarList
                items={stockByBrand}
                valueLabel={(v) => `${v} u.`}
                emptyMessage="Aún no hay productos activos con stock en esta categoría."
                lowStockThreshold={lowStockThreshold}
                lowStockEnabled={lowStockEnabled}
              />
            ) : (
              <RankedBarList
                items={stockBySize}
                valueLabel={(v) => `${v} u.`}
                emptyMessage="Esta marca no tiene stock en esta categoría."
              />
            )}
          </div>

          <div className="dashboard-grid">
            <div className="card">
              <h2>Marca más vendida</h2>
              {categories.length > 0 && (
                <div className="products-toolbar__checks">
                  <button
                    type="button"
                    className={`filter-check-pill ${soldCategorySlug === null ? 'filter-check-pill--active' : ''}`}
                    onClick={() => setSoldCategorySlug(null)}
                  >
                    Todas
                  </button>
                  {categories.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={`filter-check-pill ${soldCategorySlug === c.slug ? 'filter-check-pill--active' : ''}`}
                      onClick={() => setSoldCategorySlug(c.slug)}
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
              )}
              <RankedBarList
                items={soldByBrand}
                valueLabel={(v) => `${v} vendidas`}
                emptyMessage="Aún no hay ventas confirmadas."
              />
            </div>

            <div className="card">
              <h2>Modelo más vendido</h2>
              <RankedBarList
                items={topModels}
                valueLabel={(v) => `${v} vendidas`}
                onViewImage={setViewerImages}
                emptyMessage="Aún no hay ventas confirmadas."
              />
            </div>
          </div>
        </>
      )}

      {viewerImages && viewerImages.length > 0 && (
        <ImageLightbox images={viewerImages} initialIndex={0} onClose={() => setViewerImages(null)} />
      )}
    </div>
  )
}
