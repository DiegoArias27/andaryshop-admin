import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api/client'
import type { Brand, Category, PendingCatalogItem, Product, ProductVariant } from '../api/types'
import { formatPrice } from '../utils/currency'
import { useToast } from '../hooks/useToast'
import { useConfirm } from '../hooks/useConfirm'
import CardListSkeleton from '../components/CardListSkeleton'
import Modal from '../components/Modal'
import PendingCatalogFields from '../components/PendingCatalogFields'
import ProductVariantPicker from '../components/ProductVariantPicker'
import ImageLightbox, { type LightboxImage } from '../components/ImageLightbox'
import { EditIcon, LinkIcon, UnlinkIcon } from '../components/icons'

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
  const confirm = useConfirm()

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

  // Mismas tallas/colores "que hay en sistema" que Punto de venta usa para
  // sus chips de "Vender sin catalogar" — ver StockLookup.tsx.
  const sizeOptions = useMemo(() => {
    const set = new Set<string>()
    for (const p of products ?? []) for (const v of p.variants) set.add(v.size)
    return Array.from(set).sort()
  }, [products])

  const colorOptions = useMemo(() => {
    const seen = new Map<string, { hex: string; name: string }>()
    for (const p of products ?? []) {
      for (const v of p.variants) {
        const name = v.color_name.trim()
        if (!name) continue
        const key = name.toLowerCase()
        if (!seen.has(key)) seen.set(key, { hex: v.color_hex, name })
      }
    }
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name))
  }, [products])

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

  async function handleMarkUnique(item: PendingCatalogItem) {
    const ok = await confirm({
      title: `¿"${item.product_name}" es una prenda única?`,
      message: 'No se vinculará a ningún producto y dejará de aparecer en esta lista.',
      confirmLabel: 'Sí, es única',
    })
    if (!ok) return
    api
      .markPendingCatalogItemUnique(item.id)
      .then(() => {
        setItems((prev) => prev?.filter((i) => i.id !== item.id) ?? prev)
        toast(`"${item.product_name}" marcado como prenda única`)
      })
      .catch((err) => toast(err instanceof Error ? err.message : 'Error al marcar', 'error'))
  }

  return (
    <div className="page-block">
      <h1>Pendientes de catálogo</h1>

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
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => handleMarkUnique(item)}>
                <UnlinkIcon width={14} height={14} /> Prenda única, no vincular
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
          products={products}
          sizeOptions={sizeOptions}
          colorOptions={colorOptions}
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
            initialCategoryFilter={linkingItem.category_id != null ? String(linkingItem.category_id) : ''}
            initialBrandFilter={linkingItem.brand_id != null ? String(linkingItem.brand_id) : ''}
            initialSizeFilter={linkingItem.size ?? ''}
            initialColorFilter={linkingItem.color_name ?? ''}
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
  products,
  sizeOptions,
  colorOptions,
  onClose,
  onSaved,
}: {
  item: PendingCatalogItem
  categories: Category[]
  brands: Brand[]
  products: Product[] | null
  sizeOptions: string[]
  colorOptions: { hex: string; name: string }[]
  onClose: () => void
  onSaved: (updated: PendingCatalogItem) => void
}) {
  const [name, setName] = useState(item.product_name)
  const [categoryId, setCategoryId] = useState(item.category_id != null ? String(item.category_id) : '')
  const [brandId, setBrandId] = useState(item.brand_id != null ? String(item.brand_id) : '')
  const [size, setSize] = useState(item.size ?? '')
  const [colorName, setColorName] = useState(item.color_name ?? '')
  const [colorHex, setColorHex] = useState(() => colorOptions.find((c) => c.name === item.color_name)?.hex ?? '')
  const [saving, setSaving] = useState(false)
  const { toast } = useToast()

  // Igual que en "Vender sin catalogar": al cambiar categoría/marca el
  // nombre se vuelve a derivar, mientras siga igual al último valor que
  // este mismo efecto puso (si el admin ya lo editó a mano, se respeta).
  // No corre en el montaje inicial — solo ante un cambio real de
  // categoría/marca — para no pisar el nombre ya guardado al abrir el modal.
  const lastAutofillRef = useRef({ name: item.product_name, categoryId, brandId })
  useEffect(() => {
    const prev = lastAutofillRef.current
    if (categoryId === prev.categoryId && brandId === prev.brandId) return
    if (!categoryId) return
    const category = categories.find((c) => String(c.id) === categoryId)
    if (!category) return
    const brand = brandId ? brands.find((b) => String(b.id) === brandId) : null

    const sameCategory = (products ?? []).filter((p) => p.category_id === category.id).sort((a, b) => b.id - a.id)
    const exactMatch = brand == null ? undefined : sameCategory.find((p) => p.brand_id === brand.id)
    const nameValue = brand == null ? category.name : exactMatch ? exactMatch.name : `${category.name} ${brand.name}`

    setName((current) => (current === '' || current === prev.name ? nameValue : current))
    lastAutofillRef.current = { name: nameValue, categoryId, brandId }
  }, [categoryId, brandId, products, categories, brands])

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
      <PendingCatalogFields
        categories={categories}
        brands={brands}
        sizeOptions={sizeOptions}
        colorOptions={colorOptions}
        categoryId={categoryId}
        onCategoryIdChange={setCategoryId}
        brandId={brandId}
        onBrandIdChange={setBrandId}
        name={name}
        onNameChange={setName}
        size={size}
        onSizeChange={setSize}
        colorName={colorName}
        onColorNameChange={setColorName}
        colorHex={colorHex}
        onColorHexChange={setColorHex}
      />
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
