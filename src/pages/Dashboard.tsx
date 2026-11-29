import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api/client'
import type { Product } from '../api/types'
import { useAppSettings } from '../hooks/useAppSettings'
import ImageLightbox, { type LightboxImage } from '../components/ImageLightbox'
import { productGallery } from '../utils/productGallery'
import CardListSkeleton from '../components/CardListSkeleton'
import { PackageIcon, WarningIcon, NoStockIcon, LayersIcon } from '../components/icons'

function totalStockOf(p: Product): number {
  return p.variants.reduce((sum, v) => sum + v.stock, 0)
}

interface RankedItem {
  key: string
  href?: string
  label: string
  value: number
  images?: LightboxImage[]
  thumbUrl?: string | null
}

/** A single-hue ranked bar list — every row is the same color, only the bar
 * LENGTH encodes magnitude, and the entity's own name is the identity (not
 * a color), so there's no categorical palette to coordinate here. */
function RankedBarList({
  items,
  valueLabel,
  onViewImage,
  emptyMessage,
}: {
  items: RankedItem[]
  valueLabel: (value: number) => string
  onViewImage?: (images: LightboxImage[]) => void
  emptyMessage: string
}) {
  if (items.length === 0) return <p className="state-msg">{emptyMessage}</p>
  const max = Math.max(1, ...items.map((i) => i.value))
  return (
    <div className="ranked-bars">
      {items.map((item) => (
        <div key={item.key} className="ranked-bars__row">
          {item.thumbUrl !== undefined &&
            (item.thumbUrl ? (
              <button
                type="button"
                className="ranked-bars__thumb-btn"
                onClick={() => item.images && onViewImage?.(item.images)}
                aria-label="Ver imagen en grande"
              >
                <img src={item.thumbUrl} alt="" className="ranked-bars__thumb" />
              </button>
            ) : (
              <div className="ranked-bars__thumb ranked-bars__thumb--empty" />
            ))}
          {item.href ? (
            <Link to={item.href} className="ranked-bars__label">
              {item.label}
            </Link>
          ) : (
            <span className="ranked-bars__label">{item.label}</span>
          )}
          <div className="ranked-bars__track">
            <div className="ranked-bars__fill" style={{ width: `${(item.value / max) * 100}%` }} />
          </div>
          <span className="ranked-bars__value">{valueLabel(item.value)}</span>
        </div>
      ))}
    </div>
  )
}

/** The store's own at-a-glance overview — stock and sales standing, pulled
 * fresh from the same data Productos/Ventas already expose (no new
 * endpoint besides the sold-counts one Productos' own "Vendidas" column
 * already added). */
export default function Dashboard() {
  const [products, setProducts] = useState<Product[] | null>(null)
  const [salesCounts, setSalesCounts] = useState<Map<number, number>>(new Map())
  const [viewerImages, setViewerImages] = useState<LightboxImage[] | null>(null)
  const settings = useAppSettings()
  const lowStockThreshold = settings?.low_stock_threshold ?? 5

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
      .getProductSalesCounts()
      .then((rows) => {
        if (!ignore) setSalesCounts(new Map(rows.map((r) => [r.productId, r.sold])))
      })
      .catch(() => {})
    return () => {
      ignore = true
    }
  }, [])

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

  // The main ask — stock of Playeras specifically, grouped by brand, so an
  // admin can see at a glance which brand needs restocking first.
  const playeraStockByBrand = useMemo(() => {
    const map = new Map<string, number>()
    for (const p of activeProducts) {
      if (p.category_slug !== 'playeras') continue
      const brand = p.brand_name ?? 'Sin marca'
      map.set(brand, (map.get(brand) ?? 0) + totalStockOf(p))
    }
    return [...map.entries()]
      .map(([label, value]) => ({ key: label, label, value }))
      .sort((a, b) => b.value - a.value)
  }, [activeProducts])

  // All-time confirmed, non-gift units sold (from salesCounts), rolled up
  // by brand across the whole catalog — not just Playeras, since a brand
  // can span several categories.
  const soldByBrand = useMemo(() => {
    const map = new Map<string, number>()
    for (const p of products ?? []) {
      const sold = salesCounts.get(p.id) ?? 0
      if (sold === 0) continue
      const brand = p.brand_name ?? 'Sin marca'
      map.set(brand, (map.get(brand) ?? 0) + sold)
    }
    return [...map.entries()]
      .map(([label, value]) => ({ key: label, label, value }))
      .sort((a, b) => b.value - a.value)
  }, [products, salesCounts])

  const topModels = useMemo(() => {
    return (products ?? [])
      .map((p) => ({ product: p, sold: salesCounts.get(p.id) ?? 0 }))
      .filter((x) => x.sold > 0)
      .sort((a, b) => b.sold - a.sold)
      .slice(0, 10)
      .map(({ product: p, sold }) => ({
        key: String(p.id),
        href: `/productos/${p.id}`,
        label: p.name,
        value: sold,
        images: productGallery(p),
        thumbUrl: productGallery(p)[0]?.url ?? null,
      }))
  }, [products, salesCounts])

  const loading = products === null

  return (
    <div className="page-block">
      <h1>Dashboard</h1>

      {loading ? (
        <CardListSkeleton rows={2} cardClassName="card" />
      ) : (
        <>
          <div className="dashboard-kpis">
            <div className="dashboard-kpi">
              <PackageIcon className="dashboard-kpi__icon" style={{ color: 'var(--blue)' }} />
              <span className="dashboard-kpi__value">{activeProducts.length}</span>
              <span className="dashboard-kpi__label">Productos activos</span>
            </div>
            <div className="dashboard-kpi">
              <LayersIcon className="dashboard-kpi__icon" style={{ color: 'var(--green)' }} />
              <span className="dashboard-kpi__value">{totalStockUnits}</span>
              <span className="dashboard-kpi__label">Unidades en stock</span>
            </div>
            <div className="dashboard-kpi">
              <WarningIcon className="dashboard-kpi__icon" style={{ color: 'var(--amber)' }} />
              <span className="dashboard-kpi__value">{lowStockCount}</span>
              <span className="dashboard-kpi__label">Con bajo stock</span>
            </div>
            <div className="dashboard-kpi">
              <NoStockIcon className="dashboard-kpi__icon" style={{ color: 'var(--red)' }} />
              <span className="dashboard-kpi__value">{outOfStockCount}</span>
              <span className="dashboard-kpi__label">Agotados</span>
            </div>
          </div>

          <div className="card">
            <h2>Stock de Playeras por marca</h2>
            <RankedBarList
              items={playeraStockByBrand}
              valueLabel={(v) => `${v} u.`}
              emptyMessage="Aún no hay playeras activas con stock."
            />
          </div>

          <div className="dashboard-grid">
            <div className="card">
              <h2>Marca más vendida</h2>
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
