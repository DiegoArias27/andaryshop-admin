import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api/client'
import type { Brand, Category, PendingCatalogItem, Product, ProductVariant } from '../api/types'
import { formatPrice } from '../utils/currency'
import { useToast } from '../hooks/useToast'
import CardListSkeleton from '../components/CardListSkeleton'
import Modal from '../components/Modal'
import ProductVariantPicker from '../components/ProductVariantPicker'
import ImageLightbox, { type LightboxImage } from '../components/ImageLightbox'
import { EditIcon, LinkIcon } from '../components/icons'

/** A line sold from Punto de venta's "Vender sin catalogar" before the
 * garment existed as a real product — see StockLookup.tsx. Lives here until
 * an admin links it to the product/variant once it's finally cataloged. */
export default function PendingCatalog() {
  const [items, setItems] = useState<PendingCatalogItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [categories, setCategories] = useState<Category[]>([])
  const [brands, setBrands] = useState<Brand[]>([])
  const [products, setProducts] = useState<Product[] | null>(null)
  const [editingItem, setEditingItem] = useState<PendingCatalogItem | null>(null)
  const [linkingItem, setLinkingItem] = useState<PendingCatalogItem | null>(null)
  const [viewerImages, setViewerImages] = useState<LightboxImage[] | null>(null)
  const { toast } = useToast()

  function load() {
    api
      .getPendingCatalogItems()
      .then(setItems)
      .catch((err) => setError(err instanceof Error ? err.message : 'Error al cargar'))
  }

  useEffect(() => {
    load()
    api.getCategories().then(setCategories).catch(() => {})
    api.getBrands().then(setBrands).catch(() => {})
    api.getProducts().then(setProducts).catch(() => {})
  }, [])

  function handleLink(variant: ProductVariant) {
    if (!linkingItem) return
    api
      .linkPendingCatalogItem(linkingItem.id, variant.id)
      .then(() => {
        setItems((prev) => prev?.filter((i) => i.id !== linkingItem.id) ?? prev)
        toast(`"${linkingItem.product_name}" vinculado correctamente`)
        setLinkingItem(null)
      })
      .catch((err) => toast(err instanceof Error ? err.message : 'Error al vincular', 'error'))
  }

  return (
    <div className="page-block">
      <h1>Pendientes de catálogo</h1>
      <p className="page-block__hint">
        Mercancía vendida en Punto de venta antes de darla de alta ("Vender sin catalogar"). En cuanto el producto
        exista en el catálogo, vincula aquí la venta a su variante real — no afecta el stock, es solo para que quede
        en el historial.
      </p>

      {!items && !error && <CardListSkeleton />}
      {error && <p className="state-msg state-msg--error">{error}</p>}
      {items && items.length === 0 && <p className="state-msg">No hay ventas pendientes de catálogo.</p>}

      <div className="orders-list">
        {items?.map((item) => (
          <div className="order-card" key={item.id}>
            <div className="order-card__header">
              <div>
                <Link to={`/pedidos?orderId=${item.order_id}`} className="order-card__id order-card__id--link">
                  Venta #{item.order_id}
                </Link>
                <span className="order-card__date">{new Date(item.sold_at).toLocaleString('es-MX')}</span>
              </div>
            </div>
            <ul className="order-card__items">
              <li className="order-card__item">
                <div className="order-card__item-thumb" />
                <span className="order-card__item-info">
                  {item.product_name}
                  {item.category_name && ` — ${item.category_name}`}
                  {item.brand_name && `, ${item.brand_name}`}
                  {item.size && ` — Talla ${item.size}`}
                  {item.color_name && `, ${item.color_name}`}
                </span>
                <span className="order-card__item-qty">x{item.quantity}</span>
                <span className="order-card__item-price">{formatPrice(Number(item.unit_price) * item.quantity)}</span>
              </li>
            </ul>
            <div className="order-card__settle-row">
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => setEditingItem(item)}>
                <EditIcon width={14} height={14} /> Editar
              </button>
              <button type="button" className="btn btn--accent btn--sm" onClick={() => setLinkingItem(item)}>
                <LinkIcon width={14} height={14} /> Vincular a producto
              </button>
            </div>
          </div>
        ))}
      </div>

      {editingItem && (
        <EditPendingCatalogModal
          item={editingItem}
          categories={categories}
          brands={brands}
          onClose={() => setEditingItem(null)}
          onSaved={(updated) => {
            setItems((prev) => prev?.map((i) => (i.id === updated.id ? updated : i)) ?? prev)
            setEditingItem(null)
          }}
        />
      )}

      {linkingItem && (
        <Modal title={`Vincular "${linkingItem.product_name}"`} onClose={() => setLinkingItem(null)} maxWidth={760}>
          <ProductVariantPicker
            products={products}
            onPick={(_product, variant) => handleLink(variant)}
            onCancel={() => setLinkingItem(null)}
            onViewImage={setViewerImages}
          />
        </Modal>
      )}

      {viewerImages && viewerImages.length > 0 && (
        <ImageLightbox images={viewerImages} initialIndex={0} onClose={() => setViewerImages(null)} />
      )}
    </div>
  )
}

function EditPendingCatalogModal({
  item,
  categories,
  brands,
  onClose,
  onSaved,
}: {
  item: PendingCatalogItem
  categories: Category[]
  brands: Brand[]
  onClose: () => void
  onSaved: (updated: PendingCatalogItem) => void
}) {
  const [name, setName] = useState(item.product_name)
  const [categoryId, setCategoryId] = useState(item.category_id != null ? String(item.category_id) : '')
  const [brandId, setBrandId] = useState(item.brand_id != null ? String(item.brand_id) : '')
  const [size, setSize] = useState(item.size ?? '')
  const [colorName, setColorName] = useState(item.color_name ?? '')
  const [saving, setSaving] = useState(false)
  const { toast } = useToast()

  function handleSubmit() {
    const category = categories.find((c) => String(c.id) === categoryId)
    if (!name.trim() || !category) {
      toast('Nombre y categoría son obligatorios.', 'error')
      return
    }
    const brand = brands.find((b) => String(b.id) === brandId)
    setSaving(true)
    api
      .updatePendingCatalogItem(item.id, {
        name: name.trim(),
        categoryId: category.id,
        categoryName: category.name,
        brandId: brand?.id ?? null,
        brandName: brand?.name ?? null,
        size: size.trim() || null,
        colorName: colorName.trim() || null,
      })
      .then(onSaved)
      .catch((err) => toast(err instanceof Error ? err.message : 'Error al guardar', 'error'))
      .finally(() => setSaving(false))
  }

  return (
    <Modal title="Editar venta sin catalogar" onClose={onClose} maxWidth={420}>
      <label className="form-field">
        Categoría
        <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} autoFocus>
          <option value="">Selecciona una categoría…</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className="form-field" style={{ marginTop: 12 }}>
        Marca
        <select value={brandId} onChange={(e) => setBrandId(e.target.value)}>
          <option value="">Sin marca</option>
          {brands.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </label>
      <label className="form-field" style={{ marginTop: 12 }}>
        Nombre
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="form-grid" style={{ marginTop: 12 }}>
        <label className="form-field">
          Talla
          <input type="text" value={size} onChange={(e) => setSize(e.target.value)} />
        </label>
        <label className="form-field">
          Color
          <input type="text" value={colorName} onChange={(e) => setColorName(e.target.value)} />
        </label>
      </div>
      <div className="form-actions" style={{ marginTop: 16 }}>
        <button type="button" className="btn btn--ghost" onClick={onClose} disabled={saving}>
          Cancelar
        </button>
        <button type="button" className="btn btn--accent" onClick={handleSubmit} disabled={saving}>
          {saving ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </Modal>
  )
}
