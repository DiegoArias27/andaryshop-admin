import { useEffect, useState } from 'react'
import { api } from '../api/client'
import type { Collection, Order, Product, ProductVariant, ReturnType } from '../api/types'
import Modal from './Modal'
import ImageLightbox, { type LightboxImage } from './ImageLightbox'
import { productGallery } from '../utils/productGallery'
import { SearchIcon } from './icons'
import { useToast } from '../hooks/useToast'
import { formatPrice } from '../utils/currency'
import GiftPickerSkeleton from './GiftPickerSkeleton'
import NumberField from './NumberField'

/** A couple of .form-field-shaped bars for the brief gap before the real
 * form (product/type/reason fields) renders. */
function ReturnFormSkeleton() {
  return (
    <div aria-hidden="true">
      <div className="skeleton return-form-skeleton__field" />
      <div className="skeleton return-form-skeleton__field" />
    </div>
  )
}

/** Mirrors backend/src/controllers/returns.controller.js's own
 * productQualifiesForCollection() (itself a port of the storefront's
 * collectionMatchesProduct) — used here only to preview, before saving,
 * whether a chosen replacement keeps the original package price or breaks
 * it. The backend is the actual authority at save time; this just avoids
 * showing a price-diff preview that wouldn't match what gets charged. */
function collectionMatchesProduct(collection: Collection, product: Product): boolean {
  if (collection.products.some((cp) => cp.id === product.id)) return true
  if (collection.pricing_mode === 'wholesale' && collection.wholesale_any_product) {
    return collection.wholesale_category_id == null || collection.wholesale_category_id === product.category_id
  }
  if (collection.pricing_mode === 'combo' || collection.pricing_mode === 'unit' || collection.pricing_mode === 'bundle') {
    return collection.bundle_parts.some((part) => !part.is_specific && part.category_id === product.category_id)
  }
  return false
}

/** A small inline search-and-pick panel for choosing the replacement
 * product + variant in an exchange — mirrors Orders.tsx's GiftProductPicker.
 * Row layout matches the "¿qué prenda cambiar?" picker above it (image +
 * name + stock/size options), including opening the full gallery on a
 * click on the photo. */
function ReplacementPicker({
  products,
  onPick,
  onCancel,
  onViewImage,
}: {
  products: Product[] | null
  onPick: (product: Product, variant: ProductVariant) => void
  onCancel: () => void
  onViewImage: (images: LightboxImage[]) => void
}) {
  const [search, setSearch] = useState('')

  const term = search.trim().toLowerCase()
  const filtered = (products ?? []).filter((p) => !term || p.name.toLowerCase().includes(term))

  return (
    <div className="gift-picker">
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
      {!products && <GiftPickerSkeleton />}
      <div className="exchange-item-picker">
        {filtered.slice(0, 30).map((p) => (
          <div key={p.id} className="exchange-item-picker__row">
            {p.main_image_url ? (
              <button
                type="button"
                className="exchange-item-picker__thumb-btn"
                onClick={() => onViewImage(productGallery(p))}
                aria-label="Ver imagen en grande"
              >
                <img src={p.main_image_url} alt="" className="exchange-item-picker__thumb" />
              </button>
            ) : (
              <div className="exchange-item-picker__thumb exchange-item-picker__thumb--empty" />
            )}
            <span className="exchange-item-picker__info">
              <strong>{p.name}</strong>
              <div className="exchange-item-picker__variants">
                {p.variants.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    className="btn btn--ghost btn--sm"
                    disabled={v.stock <= 0}
                    title={v.stock <= 0 ? 'Sin stock' : undefined}
                    onClick={() => onPick(p, v)}
                  >
                    {v.size} / {v.color_name} ({v.stock})
                  </button>
                ))}
              </div>
            </span>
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

export default function ReturnModal({
  order,
  onClose,
  onCreated,
}: {
  order: Order
  onClose: () => void
  onCreated: () => void
}) {
  const [remainingByItem, setRemainingByItem] = useState<Map<number, number> | null>(null)
  const [orderItemId, setOrderItemId] = useState<number | null>(null)
  const [type, setType] = useState<ReturnType>('return')
  const [quantity, setQuantity] = useState(1)
  const [reason, setReason] = useState('')
  // One slot per unit being exchanged — each piece can go for a different
  // replacement product, not just N copies of the same one.
  const [replacements, setReplacements] = useState<({ product: Product; variant: ProductVariant } | null)[]>([null])
  const [pickerIndex, setPickerIndex] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [packageCollection, setPackageCollection] = useState<Collection | null>(null)
  const [products, setProducts] = useState<Product[] | null>(null)
  const [viewerImages, setViewerImages] = useState<LightboxImage[] | null>(null)
  const { toast } = useToast()

  // Shared by both pickers below (the original item and its replacement) —
  // fetched once here instead of each one fetching its own copy.
  useEffect(() => {
    api.getProducts().then(setProducts).catch(() => setProducts([]))
  }, [])

  // Clicking an item's photo opens that PRODUCT's whole gallery, looked up
  // among the already-fetched products by product_id — falling back to
  // just this line's own snapshot photo if the product can't be found
  // (deleted, or products hasn't loaded yet).
  function galleryForItem(productId: number | null, fallbackUrl: string | null, fallbackLabel: string): LightboxImage[] {
    const product = productId != null ? (products ?? []).find((p) => p.id === productId) : undefined
    if (product) return productGallery(product)
    return fallbackUrl ? [{ url: fallbackUrl, label: fallbackLabel }] : []
  }

  useEffect(() => {
    api
      .getReturns({ orderId: order.id })
      .then((returns) => {
        const map = new Map<number, number>()
        for (const item of order.items) map.set(item.id, item.quantity)
        for (const r of returns) map.set(r.order_item_id, (map.get(r.order_item_id) ?? 0) - r.quantity)
        setRemainingByItem(map)
        const firstAvailable = order.items.find((i) => (map.get(i.id) ?? 0) > 0)
        setOrderItemId(firstAvailable?.id ?? null)
      })
      .catch(() => setRemainingByItem(new Map(order.items.map((i) => [i.id, i.quantity]))))
  }, [order])

  const selectedItem = order.items.find((i) => i.id === orderItemId) ?? null
  const remaining = orderItemId != null ? remainingByItem?.get(orderItemId) ?? 0 : 0

  // Keep one replacement slot per unit being exchanged, in sync with the
  // quantity field (growing/shrinking the array as it changes).
  useEffect(() => {
    setReplacements((prev) => {
      if (prev.length === quantity) return prev
      const next = prev.slice(0, quantity)
      while (next.length < quantity) next.push(null)
      return next
    })
  }, [quantity])

  // The original line came from a package deal — fetch it so a same-
  // package replacement can be recognized as keeping the same price
  // instead of previewing a diff based on its own regular price.
  useEffect(() => {
    if (!selectedItem?.collection_id) {
      setPackageCollection(null)
      return
    }
    api
      .getCollection(selectedItem.collection_id)
      .then(setPackageCollection)
      .catch(() => setPackageCollection(null))
  }, [selectedItem?.collection_id])

  // One unit's worth of what's being given up — each replacement slot is
  // exactly one piece, so the diff below is never multiplied by quantity.
  const unitRefund = selectedItem ? Math.max(0, Number(selectedItem.unit_price) - Number(selectedItem.discount_amount)) : 0

  // Positive = the customer owes more for the pricier replacement;
  // negative = they're owed a refund for a cheaper one — mirrors exactly
  // what the backend will snapshot as refunded_amount/charged_amount for
  // that one piece. A same-package swap keeps the amount already paid,
  // whatever the replacement's own regular price is.
  function diffForReplacement(product: Product): { withinPackage: boolean; priceDiff: number } {
    const withinPackage = !!(packageCollection && collectionMatchesProduct(packageCollection, product))
    return { withinPackage, priceDiff: withinPackage ? 0 : Number(product.price) - unitRefund }
  }

  const activeReplacements = replacements.slice(0, quantity)

  async function handleSubmit() {
    if (!selectedItem) return
    if (quantity < 1 || quantity > remaining) {
      setError(`La cantidad debe ser entre 1 y ${remaining}`)
      return
    }
    if (type === 'exchange' && activeReplacements.some((r) => !r)) {
      setError('Elige el producto de reemplazo para cada pieza')
      return
    }
    setSaving(true)
    setError(null)
    let done = 0
    try {
      if (type === 'exchange') {
        for (const r of activeReplacements) {
          if (!r) continue
          await api.createReturn({
            orderId: order.id,
            orderItemId: selectedItem.id,
            type: 'exchange',
            quantity: 1,
            reason: reason.trim() || null,
            newProductId: r.product.id,
            newVariantId: r.variant.id,
          })
          done += 1
        }
      } else {
        await api.createReturn({
          orderId: order.id,
          orderItemId: selectedItem.id,
          type: 'return',
          quantity,
          reason: reason.trim() || null,
        })
        done = quantity
      }
      toast(type === 'return' ? 'Devolución registrada con éxito' : 'Cambio registrado con éxito')
      onCreated()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error al registrar'
      if (done > 0) {
        toast(`Se registraron ${done} de ${quantity} piezas — ${message}`, 'error')
        onCreated()
      } else {
        setError(message)
      }
    } finally {
      setSaving(false)
    }
  }

  const availableItems = order.items.filter((i) => (remainingByItem?.get(i.id) ?? 0) > 0)

  return (
    <Modal title={`Devolución / Cambio — Venta #${order.id}`} onClose={onClose}>
      {!remainingByItem ? (
        <ReturnFormSkeleton />
      ) : availableItems.length === 0 ? (
        <p className="state-msg">Ya no quedan unidades de esta venta sin devolver o cambiar.</p>
      ) : (
        <>
          <div className="form-field">
            Producto
            <div className="exchange-item-picker">
              {availableItems.map((i) => {
                const selected = i.id === orderItemId
                const left = remainingByItem.get(i.id)
                return (
                  <div
                    key={i.id}
                    role="button"
                    tabIndex={0}
                    className={`exchange-item-picker__row exchange-item-picker__row--clickable ${selected ? 'exchange-item-picker__row--selected' : ''}`}
                    onClick={() => setOrderItemId(i.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setOrderItemId(i.id)
                      }
                    }}
                  >
                    {i.main_image_url ? (
                      <button
                        type="button"
                        className="exchange-item-picker__thumb-btn"
                        onClick={(e) => {
                          e.stopPropagation()
                          setViewerImages(galleryForItem(i.product_id, i.main_image_url, i.product_name))
                        }}
                        aria-label="Ver imagen en grande"
                      >
                        <img src={i.main_image_url} alt="" className="exchange-item-picker__thumb" />
                      </button>
                    ) : (
                      <div className="exchange-item-picker__thumb exchange-item-picker__thumb--empty" />
                    )}
                    <span className="exchange-item-picker__info">
                      <strong>{i.product_name}</strong>
                      <span>
                        {i.size}
                        {i.color_name ? `, ${i.color_name}` : ''} — {left} disponible{left === 1 ? '' : 's'}
                        {i.collection_name ? ` · Paquete: ${i.collection_name}` : ''}
                      </span>
                    </span>
                  </div>
                )
              })}
            </div>
          </div>

          {type === 'exchange' && selectedItem?.collection_name && (
            <p className="form-field__note">
              Este producto es parte del paquete "{selectedItem.collection_name}" — si eliges un reemplazo del mismo
              paquete (misma categoría), se mantiene el precio ya pagado. Si eliges algo fuera del paquete, se cobra
              al precio actual.
            </p>
          )}

          <div className="form-grid">
            <label className="form-field">
              Tipo
              <select value={type} onChange={(e) => setType(e.target.value as ReturnType)}>
                <option value="return">Devolución</option>
                <option value="exchange">Cambio</option>
              </select>
            </label>
            <label className="form-field">
              Cantidad
              <NumberField
                key={orderItemId}
                min={1}
                max={remaining}
                value={quantity}
                onValueChange={(n) => setQuantity(Math.max(1, Math.min(remaining, n)))}
              />
            </label>
          </div>

          {type === 'exchange' && (
            <div className="form-field">
              Producto{quantity > 1 ? 's' : ''} de reemplazo
              {activeReplacements.map((r, i) => (
                <div key={i} style={{ marginTop: i > 0 ? 12 : 0 }}>
                  {quantity > 1 && (
                    <p className="form-field__note" style={{ marginTop: 0 }}>
                      Pieza {i + 1} de {quantity}
                    </p>
                  )}
                  {r ? (
                    <>
                      <div className="exchange-item-picker__row" style={{ marginTop: 6 }}>
                        {r.product.main_image_url ? (
                          <button
                            type="button"
                            className="exchange-item-picker__thumb-btn"
                            onClick={() => setViewerImages(productGallery(r.product))}
                            aria-label="Ver imagen en grande"
                          >
                            <img src={r.product.main_image_url} alt="" className="exchange-item-picker__thumb" />
                          </button>
                        ) : (
                          <div className="exchange-item-picker__thumb exchange-item-picker__thumb--empty" />
                        )}
                        <span className="exchange-item-picker__info">
                          <strong>{r.product.name}</strong>
                          <span>
                            {r.variant.size}, {r.variant.color_name} · {formatPrice(r.product.price)}
                          </span>
                        </span>
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          onClick={() => setReplacements((prev) => prev.map((p, idx) => (idx === i ? null : p)))}
                        >
                          Quitar
                        </button>
                      </div>
                      {selectedItem &&
                        (() => {
                          const { withinPackage, priceDiff } = diffForReplacement(r.product)
                          return (
                            <p
                              className={`form-field__note ${
                                priceDiff < 0 ? 'form-field__note--refund' : priceDiff > 0 ? 'form-field__note--charge' : ''
                              }`}
                            >
                              {withinPackage
                                ? 'Dentro del mismo paquete — se mantiene el precio ya pagado, sin diferencia.'
                                : Math.abs(priceDiff) < 0.01
                                  ? 'Mismo precio — sin diferencia.'
                                  : priceDiff > 0
                                    ? `El cliente debe pagar ${formatPrice(priceDiff)} más.`
                                    : `Se le debe reembolsar ${formatPrice(-priceDiff)}.`}
                            </p>
                          )
                        })()}
                    </>
                  ) : pickerIndex === i ? (
                    <ReplacementPicker
                      products={products}
                      onPick={(product, variant) => {
                        setReplacements((prev) => prev.map((p, idx) => (idx === i ? { product, variant } : p)))
                        setPickerIndex(null)
                      }}
                      onCancel={() => setPickerIndex(null)}
                      onViewImage={setViewerImages}
                    />
                  ) : (
                    <button type="button" className="btn btn--ghost btn--sm" style={{ marginTop: 6 }} onClick={() => setPickerIndex(i)}>
                      Elegir producto…
                    </button>
                  )}
                </div>
              ))}
              {quantity > 1 &&
                activeReplacements.filter((r) => r).length > 1 &&
                (() => {
                  const total = activeReplacements.reduce((sum, r) => (r ? sum + diffForReplacement(r.product).priceDiff : sum), 0)
                  return (
                    <p className="form-field__note" style={{ marginTop: 12 }}>
                      Total: {Math.abs(total) < 0.01 ? 'sin diferencia' : total > 0 ? `el cliente debe pagar ${formatPrice(total)} más` : `se le debe reembolsar ${formatPrice(-total)}`}
                    </p>
                  )
                })()}
            </div>
          )}

          <label className="form-field">
            Motivo (opcional)
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ej. No le quedó la talla" />
          </label>

          {error && <p className="form-error">{error}</p>}

          <div className="form-actions">
            <button type="button" className="btn btn--ghost" onClick={onClose} disabled={saving}>
              Cancelar
            </button>
            <button type="button" className="btn btn--accent" onClick={handleSubmit} disabled={saving}>
              {saving ? 'Guardando…' : type === 'return' ? 'Registrar devolución' : 'Registrar cambio'}
            </button>
          </div>
        </>
      )}
      {viewerImages && viewerImages.length > 0 && (
        <ImageLightbox images={viewerImages} initialIndex={0} onClose={() => setViewerImages(null)} />
      )}
    </Modal>
  )
}
