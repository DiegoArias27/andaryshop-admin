import { useEffect, useRef, useState, type FormEvent, type MouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../api/client'
import type {
  Collection,
  Order,
  OrderItem,
  OrderItemInput,
  OrderSource,
  OrderStatus,
  OrdersResponse,
  PaymentMethod,
  FulfillmentStatus,
  Product,
  ProductStatVariant,
  ProductVariant,
  ReturnRecord,
  WholesaleTier,
} from '../api/types'
import { formatNumber, formatPrice } from '../utils/currency'
import { getProductDiscountPrice, priceCart, type PricingCartItem } from '../utils/pricing'
import { QUICK_RANGE_LABELS, computeQuickRange, type QuickRange } from '../utils/dateRanges'
import { useToast } from '../hooks/useToast'
import { useConfirm } from '../hooks/useConfirm'
import CardListSkeleton from '../components/CardListSkeleton'
import ReturnModal from '../components/ReturnModal'
import NumberField from '../components/NumberField'
import Modal from '../components/Modal'
import ProductVariantPicker from '../components/ProductVariantPicker'
import ImageLightbox, { type LightboxImage } from '../components/ImageLightbox'
import { productGallery } from '../utils/productGallery'
import {
  AwardIcon,
  CalendarIcon,
  CardIcon,
  CartIcon,
  CashIcon,
  ChartIcon,
  CheckIcon,
  ChevronRightIcon,
  CloseIcon,
  CopyIcon,
  EditIcon,
  GiftIcon,
  GoogleIcon,
  LayersIcon,
  PackageIcon,
  PhoneIcon,
  PlusIcon,
  ScissorsIcon,
  SearchIcon,
  TagIcon,
  TransferIcon,
  UserIcon,
  WhatsappIcon,
} from '../components/icons'

// VITE_STOREFRONT_URL can be "railway-url,real-domain" (comma-separated,
// same convention as the backend's FRONTEND_URL) — pick the real domain,
// not both stuck together, for the link this page copies to the clipboard.
function pickStorefrontUrl(raw: string): string {
  const candidates = raw
    .split(',')
    .map((v) => v.trim().replace(/\/$/, ''))
    .filter(Boolean)
  const real = candidates.find((v) => {
    try {
      return !new URL(v).hostname.toLowerCase().endsWith('.up.railway.app')
    } catch {
      return false
    }
  })
  return real ?? candidates[0] ?? ''
}

const STOREFRONT_URL = pickStorefrontUrl(import.meta.env.VITE_STOREFRONT_URL ?? '') || 'http://localhost:5173'

const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: 'Pendiente',
  confirmed: 'Confirmada',
  cancelled: 'Cancelada',
}

// Same threshold the backend's createOrder uses to decide when a repeat
// offender gets blocked (see ghost_orders_blocked) — a pending WhatsApp
// order this old that never even reached fulfillment_status 'missing' ->
// anything else almost certainly never had its WhatsApp message sent.
// Purely a display label here (no blocking happens from the admin side);
// just makes those orders visible instead of looking like any other
// "Pendiente" waiting on a normal reply.
const UNCONTACTED_STALE_HOURS = 48

const SOURCE_LABELS: Record<OrderSource, string> = {
  whatsapp: 'WhatsApp',
  pos: 'Mostrador',
}

const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Efectivo',
  debit: 'Tarjeta de débito',
  credit: 'Tarjeta de crédito',
  transfer: 'Transferencia',
}

// Admin-tracked progress for a WhatsApp order — separate from
// payment_method above, which only gets set once it's confirmed. Also the
// pre-confirm packaging gate: "Confirmar venta" is disabled until this
// reaches 'packaging' or later (see isPackaged below) — confirming no
// longer forces this to 'delivered', it stays wherever it already was.
// Leaving 'pending' for the first time is also when stock gets reserved
// (see the backend's updateFulfillmentStatus), which is why that stage is
// now labeled "Pago recibido" rather than just "Pedido pendiente".
const FULFILLMENT_STATUS_LABELS: Record<FulfillmentStatus, string> = {
  missing: 'Pago faltante',
  pending: 'Pago recibido',
  packaging: 'Empaquetando',
  ready: 'Paquete listo',
  shipped: 'Enviado',
  delivered: 'Entregado',
}

type StatView = 'top' | 'all' | 'packages' | 'category' | 'gifts'

const STAT_VIEW_LABELS: Record<StatView, string> = {
  top: 'Más vendidos',
  all: 'Todos los productos vendidos',
  packages: 'Paquetes más vendidos',
  category: 'Por categoría',
  gifts: 'Regalos',
}

interface OrderPackageMatch {
  order: Order
  quantity: number
}

interface StatTableRow {
  key: string
  label: string
  quantity: number
  gifts: number | null
  /** Present only for product-based rows (top/all/gifts) — expands inline
   * into the same table instead of opening a separate modal. */
  variants?: ProductStatVariant[]
  /** Present only for package rows — every sale in the current date range
   * that included this specific package, so "Paquetes más vendidos" can
   * answer "which sales was this from", not just the aggregate count. */
  orders?: OrderPackageMatch[]
}

type StatAccent = 'red' | 'amber' | 'green' | 'blue' | 'pink' | 'neutral'

/** A compact summary tile — icon, count and the top entry's name, nothing
 * else — so a long ranking never forces its own scrollbar onto the page.
 * Clicking opens the full ranking as a table further down (see StatTable).
 * The accent color is purely a scanning aid (redundant with the label). */
function StatSummaryCard({
  label,
  count,
  topLabel,
  active,
  onClick,
  icon,
  accent,
}: {
  label: string
  count: number
  topLabel?: string
  active: boolean
  onClick: () => void
  icon: ReactNode
  accent: StatAccent
}) {
  return (
    <button
      type="button"
      className={`sales-stats__card sales-stats__card--clickable sales-stats__card--${accent} ${active ? 'sales-stats__card--active' : ''}`}
      onClick={onClick}
    >
      <span className="sales-stats__card-icon">{icon}</span>
      <h3>{label}</h3>
      <p className="sales-stats__count">{formatNumber(count)}</p>
      {topLabel && <p className="sales-stats__top">Top: {topLabel}</p>}
    </button>
  )
}

/** One product's color/talla breakdown, rendered inline — same markup
 * whether it's expanded under a "Más vendidos"/"Todos"/"Regalos" row. */
function VariantBreakdown({
  variants,
  onViewImage,
}: {
  variants: ProductStatVariant[]
  onViewImage: (v: ProductStatVariant) => void
}) {
  return (
    <div className="stat-drilldown">
      {variants.map((v, idx) => (
        <div key={idx} className="stat-drilldown__row">
          {v.mainImageUrl ? (
            <button
              type="button"
              className="stat-drilldown__thumb-btn"
              onClick={() => onViewImage(v)}
              aria-label="Ver imagen en grande"
            >
              <img src={v.mainImageUrl} alt="" className="stat-drilldown__thumb" />
            </button>
          ) : (
            <div className="stat-drilldown__thumb stat-drilldown__thumb--empty" />
          )}
          <div className="stat-drilldown__info">
            <span className="stat-drilldown__variant">
              <span className="color-dot" style={{ backgroundColor: v.colorHex ?? '#d4d4d4' }} />
              {v.colorName ?? 'Sin color'}
              {v.size ? ` · Talla ${v.size}` : ''}
            </span>
            <span className="stat-drilldown__qty">
              {v.quantity > 0 && <span>{v.quantity} vendidas</span>}
              {v.gifts > 0 && (
                <span>
                  {v.gifts} regalo{v.gifts === 1 ? '' : 's'}
                </span>
              )}
            </span>
          </div>
          {v.productId ? (
            <Link to={`/productos/${v.productId}`} className="btn btn--ghost btn--sm stat-drilldown__btn">
              Ver producto <ChevronRightIcon width={14} height={14} />
            </Link>
          ) : (
            <span className="stat-drilldown__deleted">Producto eliminado</span>
          )}
        </div>
      ))}
      {variants.length === 0 && <p className="state-msg">Sin detalle disponible.</p>}
    </div>
  )
}

/** Which sales (in the currently loaded date range) included this package —
 * so "Paquetes más vendidos" can answer "which sale was this from", not
 * just show the aggregate count. Jumps to the actual order card below on
 * click instead of duplicating its details here. */
function OrderBreakdown({ orders }: { orders: OrderPackageMatch[] }) {
  function scrollToOrder(e: MouseEvent<HTMLAnchorElement>, orderId: number) {
    e.preventDefault()
    document.getElementById(`order-${orderId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  return (
    <div className="stat-drilldown">
      {orders.map(({ order, quantity }) => (
        <div key={order.id} className="stat-drilldown__row">
          <div className="stat-drilldown__info">
            <span className="stat-drilldown__variant">
              Venta #{order.id} · {new Date(order.created_at).toLocaleDateString('es-MX')}
              {order.customer_name ? ` · ${order.customer_name}` : ''}
            </span>
            <span className="stat-drilldown__qty">
              <span>
                {quantity} {quantity === 1 ? 'paquete' : 'paquetes'}
              </span>
            </span>
          </div>
          <a
            href={`#order-${order.id}`}
            className="btn btn--ghost btn--sm stat-drilldown__btn"
            onClick={(e) => scrollToOrder(e, order.id)}
          >
            Ver venta <ChevronRightIcon width={14} height={14} />
          </a>
        </div>
      ))}
      {orders.length === 0 && <p className="state-msg">Sin ventas en este rango.</p>}
    </div>
  )
}

function StatTable({
  view,
  rows,
  onClose,
  onViewImage,
}: {
  view: StatView
  rows: StatTableRow[]
  onClose: () => void
  onViewImage: (v: ProductStatVariant) => void
}) {
  const [expandedKey, setExpandedKey] = useState<string | null>(null)
  const firstColumnLabel = view === 'packages' ? 'Paquete' : view === 'category' ? 'Categoría' : 'Producto'
  const hasDrilldown = rows.some((r) => r.variants || r.orders)

  return (
    <div className="sales-stats__table-wrap">
      <div className="sales-stats__table-header">
        <h3>{STAT_VIEW_LABELS[view]}</h3>
        <button type="button" className="btn btn--ghost btn--sm" onClick={onClose}>
          Cerrar
        </button>
      </div>
      <div className="table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>{firstColumnLabel}</th>
              <th>Vendidos</th>
              <th>Regalos</th>
              {hasDrilldown && <th></th>}
            </tr>
          </thead>
          <tbody>
            {rows.flatMap((row) => {
              const canExpand = !!(row.variants || row.orders)
              const expanded = expandedKey === row.key
              const trs = [
                <tr
                  key={row.key}
                  className={canExpand ? 'sales-stats__table-row--clickable' : ''}
                  onClick={canExpand ? () => setExpandedKey((k) => (k === row.key ? null : row.key)) : undefined}
                >
                  <td data-label={firstColumnLabel} className="admin-table__cell--title">{row.label}</td>
                  <td data-label="Vendidos">{formatNumber(row.quantity)}</td>
                  <td data-label="Regalos">{row.gifts != null ? formatNumber(row.gifts) : '—'}</td>
                  {hasDrilldown && (
                    <td>
                      {canExpand && (
                        <ChevronRightIcon
                          width={14}
                          height={14}
                          className={`sales-stats__chevron ${expanded ? 'sales-stats__chevron--open' : ''}`}
                        />
                      )}
                    </td>
                  )}
                </tr>,
              ]
              if (expanded && canExpand) {
                trs.push(
                  <tr key={`${row.key}-detail`} className="sales-stats__detail-row">
                    <td colSpan={hasDrilldown ? 4 : 3}>
                      {row.variants ? (
                        <VariantBreakdown variants={row.variants} onViewImage={onViewImage} />
                      ) : (
                        <OrderBreakdown orders={row.orders!} />
                      )}
                    </td>
                  </tr>
                )
              }
              return trs
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// outOfStock (a pending order's own items that currently have zero stock —
// see OrderCard's outOfStockVariantIds) never counts toward the total: it
// can't actually be delivered as-is, so it shouldn't still look like
// something owed. Always empty for a confirmed order — stock was already
// deducted for exactly what was charged, so a LATER stock change must never
// retroactively change a sale that already happened.
const DAY_NAMES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado']

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

/** "Hoy"/"Ayer"/"Antier", then the day name through the rest of the week,
 * instead of spelling out the date every time — that's almost always what
 * a normal Ventas session is actually looking at. Anything a week or more
 * old still falls back to the full date, same as before. */
function formatOrderDate(iso: string): string {
  const date = new Date(iso)
  const time = date.toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit' })
  const diffDays = Math.round((startOfDay(new Date()).getTime() - startOfDay(date).getTime()) / 86_400_000)
  if (diffDays === 0) return `Hoy, ${time}`
  if (diffDays === 1) return `Ayer, ${time}`
  if (diffDays === 2) return `Antier, ${time}`
  if (diffDays > 2 && diffDays < 7) return `${DAY_NAMES[date.getDay()]}, ${time}`
  return date.toLocaleString('es-MX')
}

const IMAGES_PER_ITEM = 2

/** Up to IMAGES_PER_ITEM photos for one order line — this item's own color
 * if the product has per-color shots, else the product's gallery as a
 * whole, else just the line's own frozen snapshot photo. */
function imagesForOrderItem(item: OrderItem, products: Product[] | null): string[] {
  const product = item.product_id != null ? (products ?? []).find((p) => p.id === item.product_id) : undefined
  if (!product) return item.main_image_url ? [item.main_image_url] : []
  const colorImages = product.images.filter((img) => img.color_name === item.color_name)
  const pool = colorImages.length > 0 ? colorImages : product.images
  const urls = [...pool].sort((a, b) => a.sort_order - b.sort_order).map((img) => img.image_url)
  if (urls.length > 0) return urls.slice(0, IMAGES_PER_ITEM)
  return item.main_image_url ? [item.main_image_url] : []
}

/** The whole order's photos in one swipeable set — clicking any one item's
 * thumbnail opens this instead of just that single product's own gallery,
 * capped at IMAGES_PER_ITEM per line so a big order doesn't turn into a
 * hundred-photo scroll. */
function galleryForOrderItems(items: OrderItem[], products: Product[] | null): LightboxImage[] {
  const images: LightboxImage[] = []
  for (const item of items) {
    const label = `${item.product_name}${item.size ? ` — Talla ${item.size}` : ''}${item.color_name ? `, ${item.color_name}` : ''}`
    for (const url of imagesForOrderItem(item, products)) images.push({ url, label })
  }
  return images
}

/** Where a given line's photos start within galleryForOrderItems' flat
 * list, so clicking its thumbnail opens the viewer already on its own
 * first photo instead of always at the order's very first image. */
function galleryStartIndex(items: OrderItem[], products: Product[] | null, clickedItemId: number): number {
  let idx = 0
  for (const item of items) {
    if (item.id === clickedItemId) return idx
    idx += imagesForOrderItem(item, products).length
  }
  return 0
}

function itemLineTotal(
  item: OrderItem,
  outOfStock: Set<number> = new Set(),
  repriced: Map<number, number> = new Map()
): number {
  if (item.is_gift) return 0
  if (item.variant_id != null && outOfStock.has(item.variant_id)) return 0
  const unitPrice = repriced.get(item.id) ?? Number(item.unit_price)
  return Math.max(0, unitPrice - Number(item.discount_amount)) * item.quantity
}

/** When part of a pending order's items go out of stock (see
 * outOfStockVariantIds), a surviving line that was only cheap because of a
 * bulk/Mayoreo bracket sized for the ORIGINAL quantity (e.g. 10 playeras)
 * no longer qualifies for that bracket once only 7 are actually
 * deliverable — it must re-price at whatever a fresh order of just the
 * survivors would get TODAY, same pooled-by-category engine the storefront
 * cart and the POS already use (see admin/src/utils/pricing.ts). Keyed by
 * order_item.id; only set for a line whose recalculated price actually
 * differs from what's stored, so every unaffected line keeps using
 * order_items.unit_price untouched. Cheap to skip entirely (the common
 * case): nothing runs unless this order actually has an out-of-stock line
 * right now. */
function buildProductPricingMaps(products: Product[]): {
  productCategories: Map<number, number | null>
  productDiscounts: Map<number, number>
} {
  const productCategories = new Map<number, number | null>()
  const productDiscounts = new Map<number, number>()
  for (const p of products) {
    productCategories.set(p.id, p.category_id ?? null)
    const discount = getProductDiscountPrice(p)
    if (discount !== null) productDiscounts.set(p.id, discount)
  }
  return { productCategories, productDiscounts }
}

function computeRepricedUnitPrices(
  items: OrderItem[],
  products: Product[] | null,
  outOfStock: Set<number>,
  wholesaleTiers: WholesaleTier[],
  collections: Collection[]
): Map<number, number> {
  const result = new Map<number, number>()
  if (outOfStock.size === 0 || !products) return result

  const survivors = items.filter(
    (i) => !i.is_gift && i.product_id != null && !(i.variant_id != null && outOfStock.has(i.variant_id))
  )
  if (survivors.length === 0) return result

  const productById = new Map(products.map((p) => [p.id, p]))
  const { productCategories, productDiscounts } = buildProductPricingMaps(products)

  const cartItems: PricingCartItem[] = survivors.map((i) => {
    const retail = productById.get(i.product_id!)?.price
    return { productId: i.product_id!, price: retail != null ? parseFloat(retail) : Number(i.unit_price), quantity: i.quantity }
  })
  const { pricedItems } = priceCart(cartItems, wholesaleTiers, collections, productDiscounts, productCategories)

  survivors.forEach((item, idx) => {
    const recalculated = pricedItems[idx].effectivePrice
    if (Math.abs(recalculated - Number(item.unit_price)) > 0.005) {
      result.set(item.id, recalculated)
    }
  })

  return result
}

/** Re-prices every eligible line in the draft against each other (pooled by
 * category, same engine the cart/POS/public-order-page recompute already
 * use — priceCart) — used after adding/removing a line or changing a
 * line's own quantity, since any of those can knock the total out of
 * whatever Mayoreo bracket it was in. Adding is NOT exempt from this
 * (earlier it only priced the new line, leaving survivors alone — that
 * broke a "cambio" edit, remove-then-add in the same session: removing
 * first re-pools everyone DOWN to the smaller total, and only pricing the
 * replacement line afterward never pools them back UP once it's back to
 * the original total). A manually priced line (see DraftItem.manuallyPriced
 * — the admin typed its own number into the Precio field) still counts
 * toward the pool's quantity (its piece still counts toward the bracket
 * everyone else qualifies for), but its OWN price is left exactly as
 * typed, never overwritten — and collectionId/collectionName (what
 * groupItemsByPackage displays this line under) are left alone for it too,
 * for the same reason. Every other eligible line gets both its price AND
 * its collectionId/collectionName updated together, straight from what
 * priceCart just resolved — previously only the price was written back, so
 * a line could end up priced correctly but still displayed under its OLD
 * package grouping (or wrongly dumped into "Individual"). Gift lines and
 * lines with no productId (sin catalogar) are excluded from the pool
 * entirely — neither participates in Mayoreo pooling. */
function repriceAllDraftItems(
  draftItems: DraftItem[],
  products: Product[],
  wholesaleTiers: WholesaleTier[],
  collections: Collection[]
): DraftItem[] {
  const { productCategories, productDiscounts } = buildProductPricingMaps(products)
  const productById = new Map(products.map((p) => [p.id, p]))
  const eligibleIdx: number[] = []
  const cartItems: PricingCartItem[] = []
  draftItems.forEach((item, i) => {
    if (item.isGift || item.productId == null) return
    const retail = productById.get(item.productId)?.price
    cartItems.push({
      productId: item.productId,
      price: retail != null ? parseFloat(retail) : item.unitPrice,
      quantity: item.quantity,
    })
    eligibleIdx.push(i)
  })
  if (cartItems.length === 0) return draftItems
  const { pricedItems } = priceCart(cartItems, wholesaleTiers, collections, productDiscounts, productCategories)
  const result = [...draftItems]
  eligibleIdx.forEach((idx, i) => {
    if (result[idx].manuallyPriced) return
    result[idx] = {
      ...result[idx],
      unitPrice: pricedItems[i].effectivePrice,
      collectionId: pricedItems[i].collectionId ?? null,
      collectionName: pricedItems[i].collectionName ?? null,
    }
  })
  return result
}

/** Groups an order's items by product category ("Playeras", "Sudaderas"…)
 * so the piece count can say what it's actually counting — "4 playeras x
 * $349 c/u" instead of just "4 piezas" — both for the always-visible total
 * breakdown and the collapsed items toggle. Gift lines and out-of-stock
 * lines are skipped entirely here (both are $0 via itemLineTotal — counting
 * their quantity would still inflate the piece count and drag the average
 * price down, e.g. 10 playeras bought but 3 out of stock must read "7
 * playeras" at their real unit price, not "10 playeras" at total/10); gifts
 * show up on their own instead, via orderGiftCount's badge, and out-of-stock
 * lines get their own tag next to the line. The per-unit price is an
 * average across the group, since a category can mix a couple of different
 * prices — close enough for a summary line, the exact price per line is
 * still in the expanded detail. */
function categoryBreakdown(
  items: OrderItem[],
  products: Product[] | null,
  outOfStock: Set<number> = new Set(),
  repriced: Map<number, number> = new Map()
): { label: string; qty: number; avgUnitPrice: number }[] {
  const categoryByProductId = new Map<number, string>()
  if (products) {
    for (const p of products) {
      if (p.category_name) categoryByProductId.set(p.id, p.category_name)
    }
  }
  const groups = new Map<string, { qty: number; total: number }>()
  for (const item of items) {
    if (item.is_gift) continue
    if (item.variant_id != null && outOfStock.has(item.variant_id)) continue
    const label = (item.product_id != null && categoryByProductId.get(item.product_id)) || 'Prendas'
    const g = groups.get(label) ?? { qty: 0, total: 0 }
    g.qty += item.quantity
    g.total += itemLineTotal(item, outOfStock, repriced)
    groups.set(label, g)
  }
  return Array.from(groups.entries()).map(([label, g]) => ({
    label: label.toLowerCase(),
    qty: g.qty,
    avgUnitPrice: g.qty > 0 ? g.total / g.qty : 0,
  }))
}

function orderTotal(order: Order, outOfStock: Set<number> = new Set(), repriced: Map<number, number> = new Map()): number {
  const gross = order.items.reduce((sum, i) => sum + itemLineTotal(i, outOfStock, repriced), 0)
  return Math.max(0, gross - Number(order.discount_amount))
}

/** Positive = the customer owes more than what was refunded (an exchange
 * for a pricier item); negative = they're owed money back (a plain return,
 * or an exchange for something cheaper); zero for an even-price exchange. */
function returnNetDiff(r: ReturnRecord): number {
  return Number(r.charged_amount) - Number(r.refunded_amount)
}

/** The order's own total doesn't change when a return/exchange is
 * recorded (order_items are a snapshot, never edited after the fact) — so
 * the sale would otherwise still look like it's "charging" for an item
 * that's since come back. Nets that out for display only. */
function netOrderTotal(
  order: Order,
  returns: ReturnRecord[],
  outOfStock: Set<number> = new Set(),
  repriced: Map<number, number> = new Map()
): number {
  const adjustment = returns.reduce((sum, r) => sum + returnNetDiff(r), 0)
  return Math.max(0, orderTotal(order, outOfStock, repriced) + adjustment)
}

/** Splits one order's lines into sections by which package/collection they
 * came from ("qué tipo de paquete se acopló") — items with no collection
 * (plain retail lines) land in one final "Individual" group. Preserves
 * first-appearance order for both groups and the items inside them. */
function groupItemsByPackage(items: OrderItem[]): { label: string; items: OrderItem[] }[] {
  const groups: { key: string; label: string; items: OrderItem[] }[] = []
  for (const item of items) {
    const key = item.collection_name ?? '__individual__'
    let group = groups.find((g) => g.key === key)
    if (!group) {
      group = { key, label: item.collection_name ?? 'Individual', items: [] }
      groups.push(group)
    }
    group.items.push(item)
  }
  // Keep any "Individual" group last regardless of where it first appeared.
  groups.sort((a, b) => (a.key === '__individual__' ? 1 : 0) - (b.key === '__individual__' ? 1 : 0))
  return groups
}

/** The order-editor's own draft line — OrderItemInput (what actually gets
 * sent to the backend) plus two client-only flags, both stripped back out
 * in handleSave (the backend never sees either): manuallyPriced (whether
 * its price was typed by hand rather than auto-computed — repriceAllDraftItems
 * checks this to never silently overwrite one), and protectedReturn (set
 * when this line already has a return/exchange registered against it —
 * the backend rejects removing or changing one of these, see
 * withoutProtectedReturnItems in orders.controller.js, so the row is
 * locked read-only here rather than letting the admin hit that error). */
type DraftItem = OrderItemInput & { manuallyPriced?: boolean; protectedReturn?: boolean }

function draftItemFromOrderItem(i: OrderItem, repricedUnitPrice?: number, protectedReturn?: boolean): DraftItem {
  return {
    productId: i.product_id,
    variantId: i.variant_id,
    productName: i.product_name,
    size: i.size,
    colorName: i.color_name,
    mainImageUrl: i.main_image_url,
    unitPrice: repricedUnitPrice ?? Number(i.unit_price),
    quantity: i.quantity,
    collectionId: i.collection_id,
    collectionName: i.collection_name,
    discountAmount: Number(i.discount_amount),
    discountReason: i.discount_reason,
    isGift: !!i.is_gift,
    isPreorder: !!i.is_preorder,
    ...(protectedReturn ? { protectedReturn: true } : null),
  }
}

/** "05/12" from a "2026-12-05" date-input value — just for the Periodo
 * trigger button's own summary label, nowhere else. */
function shortDate(iso: string): string {
  const [, m, d] = iso.split('-')
  return `${d}/${m}`
}

/** Periodo + Desde/Hasta used to sit inline, always taking up their own
 * row above the sales list — now tucked behind a single "Periodo: X"
 * button that opens this instead, same slide-in-from-the-edge idea as the
 * mobile nav drawer (admin-drawer), just from the right so it doesn't
 * collide with that one. Canal stays outside this panel, inline — it's
 * its own separate filter, not part of "when". */
function PeriodPanel({
  quickRange,
  from,
  to,
  onQuickRangeChange,
  onFromChange,
  onToChange,
  onClose,
}: {
  quickRange: QuickRange
  from: string
  to: string
  onQuickRangeChange: (r: QuickRange) => void
  onFromChange: (v: string) => void
  onToChange: (v: string) => void
  onClose: () => void
}) {
  return createPortal(
    <div className="period-panel-overlay" onClick={onClose} data-no-pull-refresh>
      <div className="period-panel" onClick={(e) => e.stopPropagation()}>
        <div className="period-panel__header">
          <h2>Periodo</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Cerrar">
            <CloseIcon />
          </button>
        </div>
        <div className="period-panel__body">
          <label className="form-field">
            Periodo
            <select value={quickRange} onChange={(e) => onQuickRangeChange(e.target.value as QuickRange)}>
              {(Object.keys(QUICK_RANGE_LABELS) as QuickRange[]).map((r) => (
                <option key={r} value={r}>
                  {QUICK_RANGE_LABELS[r]}
                </option>
              ))}
            </select>
          </label>
          <label className="form-field">
            Desde
            <input type="date" value={from} onChange={(e) => onFromChange(e.target.value)} />
          </label>
          <label className="form-field">
            Hasta
            <input type="date" value={to} onChange={(e) => onToChange(e.target.value)} />
          </label>
        </div>
      </div>
    </div>,
    document.body
  )
}

function OrderCard({
  order,
  returns,
  products,
  wholesaleTiers,
  collections,
  onChanged,
}: {
  order: Order
  returns: ReturnRecord[]
  products: Product[] | null
  wholesaleTiers: WholesaleTier[]
  collections: Collection[]
  onChanged: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [itemsOpen, setItemsOpen] = useState(false)
  const [showReturnModal, setShowReturnModal] = useState(false)
  const [draftItems, setDraftItems] = useState<DraftItem[]>([])
  const [draftDiscount, setDraftDiscount] = useState('0')
  const [draftNotes, setDraftNotes] = useState('')
  const [showGiftPicker, setShowGiftPicker] = useState(false)
  const [showProductPicker, setShowProductPicker] = useState(false)
  const [saving, setSaving] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showCancelConfirmedModal, setShowCancelConfirmedModal] = useState(false)
  const [cancelPassword, setCancelPassword] = useState('')
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [viewerImages, setViewerImages] = useState<LightboxImage[] | null>(null)
  const [viewerStartIndex, setViewerStartIndex] = useState(0)
  // An order item's photo is a frozen snapshot from whenever the sale was
  // made — if that exact file was later deleted/replaced (the product got a
  // new photo, or lost it entirely), the URL 404s. Tracked per key (see
  // bestItemImage below) so a broken snapshot — or the live fallback photo
  // it falls through to, if THAT somehow fails too — shows the plain
  // placeholder instead of the browser's own broken-image glyph, without
  // hiding every OTHER item's photo in the same order.
  const [brokenImageKeys, setBrokenImageKeys] = useState<Set<string>>(new Set())
  function markImageBroken(key: string) {
    setBrokenImageKeys((prev) => (prev.has(key) ? prev : new Set(prev).add(key)))
  }
  const [editingPhone, setEditingPhone] = useState(false)
  const [phoneDraft, setPhoneDraft] = useState(order.guest_phone ?? '')
  const [savingPhone, setSavingPhone] = useState(false)
  const [editingName, setEditingName] = useState(false)
  const [nameDraft, setNameDraft] = useState(order.guest_name ?? '')
  const [savingName, setSavingName] = useState(false)
  const [showPaymentPicker, setShowPaymentPicker] = useState(false)
  const [confirmPaymentMethod, setConfirmPaymentMethod] = useState<PaymentMethod>('cash')
  const [updatingFulfillmentStatus, setUpdatingFulfillmentStatus] = useState(false)
  const { toast } = useToast()
  const confirmDialog = useConfirm()

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(`${STOREFRONT_URL}/pedido/${order.public_token}`)
      toast('Link copiado')
    } catch {
      toast('No se pudo copiar el link', 'error')
    }
  }

  async function handleFulfillmentStatusChange(next: FulfillmentStatus) {
    setUpdatingFulfillmentStatus(true)
    try {
      await api.updateFulfillmentStatus(order.id, next)
      onChanged()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Error al actualizar el estado', 'error')
    } finally {
      setUpdatingFulfillmentStatus(false)
    }
  }

  function startEdit() {
    const protectedItemIds = new Set(returns.map((r) => r.order_item_id))
    setDraftItems(
      order.items.map((i) => draftItemFromOrderItem(i, repricedUnitPrices.get(i.id), protectedItemIds.has(i.id)))
    )
    setDraftDiscount(order.discount_amount)
    setDraftNotes(order.notes ?? '')
    setError(null)
    setEditing(true)
  }

  // Once stock is reserved (fulfillment_status left 'missing'), editing can
  // trigger a real stock adjustment instead of being free — warn before
  // opening the same edit table used for a still-unreserved pending order.
  async function startEditWithStockWarning() {
    if ((order.fulfillment_status ?? 'missing') !== 'missing') {
      const ok = await confirmDialog({
        title: 'Editar venta',
        message:
          'Esta venta ya tiene su stock descontado. Si cambias prendas o cantidades, el stock se ajustará solo según la diferencia.',
        confirmLabel: 'Editar',
      })
      if (!ok) return
    }
    startEdit()
  }

  // Stock is reserved the moment this order's fulfillment_status first
  // leaves 'missing' (see the backend's updateFulfillmentStatus) — once
  // that's happened, the live stock below already excludes whatever THIS
  // order itself is holding, so originallyReservedQty adds it back. Before
  // that point (still 'missing'), nothing's deducted yet and this is just
  // an early heads-up so the admin isn't surprised by a "stock
  // insuficiente" rejection later.
  function originallyReservedQty(variantId: number | null | undefined): number {
    if (variantId == null || (order.fulfillment_status ?? 'missing') === 'missing') return 0
    return order.items.filter((i) => i.variant_id === variantId).reduce((sum, i) => sum + i.quantity, 0)
  }

  function stockForVariant(variantId: number | null | undefined): number | undefined {
    if (variantId == null || !products) return undefined
    for (const p of products) {
      const v = p.variants.find((v) => v.id === variantId)
      if (v) return v.stock + originallyReservedQty(variantId)
    }
    return undefined
  }

  // Every draft line of this variant counts against the same stock pool —
  // addDraftProduct never merges lines (each "add" is its own row even for
  // a repeat variant), so a single line's own quantity isn't the whole
  // picture.
  function committedQtyInDraft(variantId: number | null | undefined, excludeIdx?: number): number {
    if (variantId == null) return 0
    return draftItems.reduce(
      (sum, it, i) => (i !== excludeIdx && it.variantId === variantId ? sum + it.quantity : sum),
      0
    )
  }

  function updateDraftItem(idx: number, changes: Partial<DraftItem>) {
    // Same guard as removeDraftItem — every field on this row is already
    // disabled in the table, this just backstops anything else that calls
    // this directly.
    if (draftItems[idx]?.protectedReturn) return
    if (changes.quantity != null) {
      const item = draftItems[idx]
      const stock = stockForVariant(item?.variantId)
      if (stock != null) {
        const maxAllowed = Math.max(0, stock - committedQtyInDraft(item.variantId, idx))
        if (changes.quantity > maxAllowed) {
          toast(`Solo hay ${stock} disponibles de "${item.productName}"${item.size ? ` — ${item.size}` : ''}.`, 'error')
          changes = { ...changes, quantity: maxAllowed }
        }
      }
    }
    // A direct edit to the Precio field itself marks the line as manually
    // priced (see DraftItem.manuallyPriced) — repriceAllDraftItems below,
    // and any future quantity-driven recompute, must leave this exact
    // number alone from here on, until the line is removed.
    if ('unitPrice' in changes) changes = { ...changes, manuallyPriced: true }
    setDraftItems((items) => {
      const updated = items.map((it, i) => (i === idx ? { ...it, ...changes } : it))
      // A quantity change (either direction) can knock the draft's total
      // out of whatever Mayoreo bracket it was in — reprice every eligible
      // line against the new total (see repriceAllDraftItems), skipping any
      // line already marked manuallyPriced. Any other kind of change (a
      // discount, toggling isGift) must NOT trigger this.
      if (changes.quantity != null && products) return repriceAllDraftItems(updated, products, wholesaleTiers, collections)
      return updated
    })
  }

  function removeDraftItem(idx: number) {
    // Mirrors the backend's own rejection (withoutProtectedReturnItems) —
    // the "Quitar" button next to a protected row is already disabled, this
    // is just the same guard for anything else that might call this.
    if (draftItems[idx]?.protectedReturn) return
    setDraftItems((items) => {
      const remaining = items.filter((_, i) => i !== idx)
      return products ? repriceAllDraftItems(remaining, products, wholesaleTiers, collections) : remaining
    })
  }

  function addDraftProduct(product: Product, variant: ProductVariant, isGift: boolean) {
    const committed = committedQtyInDraft(variant.id)
    if (committed >= variant.stock) {
      toast(
        `Ya tienes todo el stock disponible de "${product.name}" — ${variant.size}, ${variant.color_name} en esta venta (quedan ${variant.stock}).`,
        'error'
      )
      return
    }
    const retailPrice = parseFloat(product.price)
    // A gift line is always $0 toward the total regardless of unitPrice
    // (see itemLineTotal) — no point pooling it into Mayoreo, plain retail
    // is just a reference number here.
    setDraftItems((items) => {
      const updated = [
        ...items,
        {
          productId: product.id,
          variantId: variant.id,
          productName: product.name,
          size: variant.size,
          colorName: variant.color_name,
          mainImageUrl: product.main_image_url,
          unitPrice: retailPrice,
          quantity: 1,
          discountAmount: 0,
          isGift,
        },
      ]
      // A gift line is never pooled (see repriceAllDraftItems) — plain
      // retail above is just a reference number for it, no repool needed.
      return isGift || !products ? updated : repriceAllDraftItems(updated, products, wholesaleTiers, collections)
    })
    setShowGiftPicker(false)
    setShowProductPicker(false)
  }

  async function handleSave() {
    setSaving(true)
    setError(null)
    try {
      await api.updateOrder(order.id, {
        notes: draftNotes.trim() || null,
        discountAmount: Number(draftDiscount) || 0,
        items: draftItems.map(({ manuallyPriced, protectedReturn, ...rest }) => rest),
      })
      setEditing(false)
      onChanged()
      toast('Venta actualizada con éxito')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar')
    } finally {
      setSaving(false)
    }
  }

  async function handleConfirmSale() {
    setConfirming(true)
    setError(null)
    try {
      await api.confirmOrder(order.id, confirmPaymentMethod)
      setShowPaymentPicker(false)
      onChanged()
      toast('Venta confirmada — stock actualizado')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al confirmar')
    } finally {
      setConfirming(false)
    }
  }

  async function handleSavePhone() {
    setSavingPhone(true)
    try {
      await api.updateOrderPhone(order.id, phoneDraft.trim() || null)
      setEditingPhone(false)
      onChanged()
      toast('Teléfono actualizado')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Error al guardar el teléfono', 'error')
    } finally {
      setSavingPhone(false)
    }
  }

  async function handleSaveName() {
    setSavingName(true)
    try {
      await api.updateOrderName(order.id, nameDraft.trim() || null)
      setEditingName(false)
      onChanged()
      toast('Nombre actualizado')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Error al guardar el nombre', 'error')
    } finally {
      setSavingName(false)
    }
  }

  // Autoguarda el nombre solo-al-dejar-de-teclear — sin botón "Guardar". Se
  // compara contra el valor ya guardado para no disparar un PATCH de
  // más apenas se abre el editor (antes de que el admin teclee nada).
  useEffect(() => {
    if (!editingName) return
    if (nameDraft === (order.guest_name ?? '')) return
    const timer = setTimeout(() => {
      handleSaveName()
    }, 2500)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nameDraft, editingName])

  async function handleToggleUncontacted() {
    try {
      await api.updateUncontacted(order.id, !order.marked_uncontacted)
      onChanged()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Error al actualizar', 'error')
    }
  }

  async function handleCancelSale() {
    const ok = await confirmDialog({
      title: '¿Cancelar esta venta?',
      message: 'Se marcará como cancelada. Si ya se había reservado stock para este pedido, se libera automáticamente.',
      confirmLabel: 'Cancelar venta',
      danger: true,
    })
    if (!ok) return
    try {
      await api.cancelOrder(order.id)
      onChanged()
      toast('Venta cancelada')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Error al cancelar', 'error')
    }
  }

  function closeCancelConfirmedModal() {
    setShowCancelConfirmedModal(false)
    setCancelPassword('')
    setCancelError(null)
  }

  async function handleCancelConfirmedSale() {
    setCancelling(true)
    setCancelError(null)
    try {
      await api.cancelConfirmedOrder(order.id, cancelPassword)
      closeCancelConfirmedModal()
      onChanged()
      toast('Venta cancelada — stock restaurado')
    } catch (err) {
      setCancelError(err instanceof Error ? err.message : 'Error al cancelar')
    } finally {
      setCancelling(false)
    }
  }

  const isPending = order.status === 'pending'
  const isPackaged = ['packaging', 'ready', 'shipped', 'delivered'].includes(order.fulfillment_status ?? '')
  const itemGroups = groupItemsByPackage(order.items)
  const showGroupLabels = itemGroups.length > 1 || itemGroups[0]?.label !== 'Individual'

  // Clicking an item's photo should open that PRODUCT's whole gallery, not
  // just browse between the other items in this order — look it up by
  // product_id among the already-fetched products, falling back to just
  // this line's own snapshot photo if the product can't be found (deleted,
  // or products hasn't loaded yet).
  function galleryForItem(
    productId: number | null | undefined,
    fallbackUrl: string | null | undefined,
    fallbackLabel: string
  ): LightboxImage[] {
    const product = productId != null ? (products ?? []).find((p) => p.id === productId) : undefined
    if (product) return productGallery(product)
    return fallbackUrl ? [{ url: fallbackUrl, label: fallbackLabel }] : []
  }

  // Same idea as galleryForItem, for the small inline thumbnail itself —
  // once the snapshot's own URL is missing or known to be broken, falls
  // back to the live product's current cover photo instead of an empty
  // box, if one can be found. Returns the url to actually render plus the
  // brokenImageKeys key to mark if THAT one fails too — null once nothing
  // is left to try.
  function bestItemImage(
    key: string,
    snapshotUrl: string | null | undefined,
    productId: number | null | undefined
  ): { url: string; errorKey: string } | null {
    if (snapshotUrl && !brokenImageKeys.has(key)) return { url: snapshotUrl, errorKey: key }
    const product = productId != null ? (products ?? []).find((p) => p.id === productId) : undefined
    // Same source productGallery itself reaches for first — a product
    // whose own images[] gallery has entries but whose main_image_url
    // field is still blank/stale (an old sync gap) still has a real cover
    // photo to show here, same as the lightbox already finds.
    const fallbackUrl = product ? productGallery(product)[0]?.url : undefined
    const fallbackKey = `${key}-fallback`
    if (fallbackUrl && !brokenImageKeys.has(fallbackKey)) {
      return { url: fallbackUrl, errorKey: fallbackKey }
    }
    return null
  }

  // Whether this real line is the one the customer's last self-service edit
  // added — matched the same way the backend diffed it (product/size/color,
  // not quantity/price) since two lines here can otherwise share the exact
  // same name/size/color (each physical piece is its own product row).
  function wasAddedInLastEdit(item: OrderItem): boolean {
    return !!order.last_edit_diff_json?.added.some(
      (a) => a.productId === item.product_id && a.size === item.size && a.colorName === item.color_name
    )
  }

  const hasReturn = returns.some((r) => r.type === 'return')
  const hasExchange = returns.some((r) => r.type === 'exchange')
  const showsReturnStatus = order.status === 'confirmed' && (hasReturn || hasExchange)
  const returnStatusLabel = hasReturn && hasExchange ? 'Devolución y cambio' : hasReturn ? 'Devolución' : 'Cambio'
  const isUncontacted =
    order.status === 'pending' &&
    (!!order.marked_uncontacted ||
      ((order.fulfillment_status ?? 'missing') === 'missing' &&
        Date.now() - new Date(order.created_at).getTime() > UNCONTACTED_STALE_HOURS * 60 * 60 * 1000))
  const statusClass = showsReturnStatus ? 'returned' : isUncontacted ? 'uncontacted' : order.status
  const statusLabel = showsReturnStatus ? returnStatusLabel : isUncontacted ? 'Sin contacto' : STATUS_LABELS[order.status]

  // Only a pending order that hasn't reserved its own stock yet can have a
  // "no longer has stock" line — once stock is reserved (fulfillment_status
  // left 'missing'), the live stock number already excludes what this order
  // itself is holding, so it's not "out of stock" for this order's purposes.
  const outOfStockVariantIds = new Set<number>()
  if (order.status === 'pending' && (order.fulfillment_status ?? 'missing') === 'missing') {
    for (const item of order.items) {
      if (item.variant_id != null && stockForVariant(item.variant_id) === 0) outOfStockVariantIds.add(item.variant_id)
    }
  }

  function isOutOfStockItem(item: OrderItem): boolean {
    return item.variant_id != null && outOfStockVariantIds.has(item.variant_id)
  }

  const repricedUnitPrices = computeRepricedUnitPrices(order.items, products, outOfStockVariantIds, wholesaleTiers, collections)
  const grossTotal = orderTotal(order, outOfStockVariantIds, repricedUnitPrices)
  const netTotal = netOrderTotal(order, returns, outOfStockVariantIds, repricedUnitPrices)
  const pieceGroups = categoryBreakdown(order.items, products, outOfStockVariantIds, repricedUnitPrices)
  const pieceGroupsSummary = pieceGroups.map((g) => `${g.qty} ${g.label}`).join(', ')
  const orderGiftCount = order.items.filter((i) => i.is_gift).reduce((sum, i) => sum + i.quantity, 0)
  const netAdjustment = returns.reduce((sum, r) => sum + returnNetDiff(r), 0)
  // Whichever way it went (money owed to the store or back to the
  // customer), name it plainly instead of just showing a smaller number.
  const returnMoneyNote =
    returns.length === 0
      ? null
      : Math.abs(netAdjustment) < 0.01
        ? 'sin diferencia de precio'
        : netAdjustment < 0
          ? `se reembolsó ${formatPrice(-netAdjustment)}`
          : `el cliente pagó ${formatPrice(netAdjustment)} más`

  return (
    <div id={`order-${order.id}`} className={`order-card order-card--${order.status}`}>
      <div className="order-card__header">
        <div>
          <span className={`order-status order-status--${statusClass}`}>{statusLabel}</span>
          {order.status === 'pending' && (
            <button
              type="button"
              className={`btn btn--ghost btn--sm ${order.marked_uncontacted ? 'btn--ghost-active' : ''}`}
              onClick={handleToggleUncontacted}
              title={
                order.marked_uncontacted
                  ? 'Ya no esperar más — este pedido vuelve a contar como un pendiente normal'
                  : 'Márcalo si ya sabes que a este tampoco le va a llegar el WhatsApp, sin esperar las 48h'
              }
            >
              {order.marked_uncontacted ? 'Quitar sin contacto' : 'Marcar sin contacto'}
            </button>
          )}
          <span className={`tag order-card__source-tag order-card__source-tag--${order.source}`}>
            {SOURCE_LABELS[order.source]}
          </span>
          {order.customer_name ? (
            <span className="order-card__phone order-card__phone--inline">
              <span className="tag tag--account">
                <GoogleIcon width={13} height={13} />
                {order.customer_name}
                {order.customer_phone ? ` · ${order.customer_phone}` : ''}
              </span>
            </span>
          ) : (
            <span className="order-card__phone order-card__phone--inline">
              {editingName ? (
                <>
                  <input
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    placeholder="Nombre del cliente"
                    autoFocus
                  />
                  {savingName && <span className="form-field__note">Guardando…</span>}
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => {
                      setNameDraft(order.guest_name ?? '')
                      setEditingName(false)
                    }}
                  >
                    Cancelar
                  </button>
                </>
              ) : order.guest_name ? (
                <>
                  <span className="tag tag--guest">{order.guest_name}</span>
                  <button type="button" className="icon-btn icon-btn--ghost" onClick={() => setEditingName(true)} aria-label="Editar nombre">
                    <EditIcon width={14} height={14} />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="icon-btn icon-btn--ghost icon-btn--add"
                  onClick={() => setEditingName(true)}
                  aria-label="Agregar nombre"
                  title="Agregar nombre"
                >
                  <PlusIcon width={12} height={12} />
                  <UserIcon width={14} height={14} />
                </button>
              )}
            </span>
          )}
          {!order.customer_phone && (
            <span className="order-card__phone order-card__phone--inline">
              {editingPhone ? (
                <>
                  <input
                    value={phoneDraft}
                    onChange={(e) => setPhoneDraft(e.target.value)}
                    placeholder="Teléfono del cliente"
                    autoFocus
                  />
                  <button type="button" className="btn btn--accent btn--sm" onClick={handleSavePhone} disabled={savingPhone}>
                    {savingPhone ? 'Guardando…' : 'Guardar'}
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => {
                      setPhoneDraft(order.guest_phone ?? '')
                      setEditingPhone(false)
                    }}
                  >
                    Cancelar
                  </button>
                </>
              ) : order.guest_phone ? (
                <>
                  <span>📞 {order.guest_phone}</span>
                  <button type="button" className="icon-btn icon-btn--ghost" onClick={() => setEditingPhone(true)} aria-label="Editar teléfono">
                    <EditIcon width={14} height={14} />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="icon-btn icon-btn--ghost icon-btn--add"
                  onClick={() => setEditingPhone(true)}
                  aria-label="Agregar teléfono"
                  title="Agregar teléfono"
                >
                  <PlusIcon width={12} height={12} />
                  <PhoneIcon width={14} height={14} />
                </button>
              )}
            </span>
          )}
          {order.payment_method && <span className="tag">{PAYMENT_METHOD_LABELS[order.payment_method]}</span>}
          {order.source === 'whatsapp' && order.status !== 'cancelled' && (
            <select
              className={`fulfillment-status-select fulfillment-status-select--${order.fulfillment_status ?? 'missing'}`}
              value={order.fulfillment_status ?? 'missing'}
              onChange={(e) => handleFulfillmentStatusChange(e.target.value as FulfillmentStatus)}
              disabled={updatingFulfillmentStatus}
              aria-label="Estado del pedido"
            >
              {Object.entries(FULFILLMENT_STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          )}
          <strong className="order-card__id">Venta #{order.id}</strong>
          <span className="order-card__date">{formatOrderDate(order.created_at)}</span>
          {order.source === 'whatsapp' && (
            <button type="button" className="btn btn--ghost btn--sm" onClick={handleCopyLink}>
              <CopyIcon width={14} height={14} /> Link
            </button>
          )}
          {returns.length > 0 && (
            <Link to={`/devoluciones?order=${order.id}`} className="order-card__return-link">
              {hasReturn && hasExchange ? 'Ver devolución y cambio' : hasReturn ? 'Ver devolución' : 'Ver cambio'}
              {returnMoneyNote ? ` · ${returnMoneyNote}` : ''} ›
            </Link>
          )}
        </div>
        <div className="order-card__total">
          {pieceGroups.map((g) => (
            <span key={g.label} className="order-card__total-pieces">
              {g.qty} {g.label} x {formatPrice(g.avgUnitPrice)} c/u
            </span>
          ))}
          {netTotal !== grossTotal && <span className="order-card__total-original">{formatPrice(grossTotal)}</span>}
          {formatPrice(netTotal)}
        </div>
      </div>

      {!editing ? (
        <>
          <button
            type="button"
            className="order-card__items-toggle"
            onClick={() => setItemsOpen((v) => !v)}
            aria-expanded={itemsOpen}
          >
            <span className="order-card__items-summary">
              {pieceGroupsSummary}
              {orderGiftCount > 0 && (
                <span className="order-card__gift-count">
                  <GiftIcon width={12} height={12} /> {orderGiftCount}
                </span>
              )}
            </span>
            <ChevronRightIcon
              width={14}
              height={14}
              className={`order-card__items-chevron ${itemsOpen ? 'order-card__items-chevron--open' : ''}`}
            />
          </button>
          {itemsOpen &&
          itemGroups.map((group) => (
            <div key={group.label} className="order-card__group">
              {showGroupLabels && <h4 className="order-card__group-label">{group.label}</h4>}
              <ul className="order-card__items">
                {/* Out-of-stock lines sink to the bottom of their group
                    (stable within each half) instead of interleaving with
                    the ones that'll actually ship — same dimmed tone
                    (order-card__item--outofstock) already marks which is
                    which, this just stops them from breaking up the list. */}
                {[...group.items]
                  .sort((a, b) => Number(isOutOfStockItem(a)) - Number(isOutOfStockItem(b)))
                  .map((item) => {
                  const thumb = bestItemImage(`item-${item.id}`, item.main_image_url, item.product_id)
                  return (
                  <li key={item.id} className={`order-card__item${isOutOfStockItem(item) ? ' order-card__item--outofstock' : ''}`}>
                    {thumb ? (
                      <button
                        type="button"
                        className="order-card__item-thumb-btn"
                        onClick={() => {
                          setViewerImages(galleryForOrderItems(order.items, products))
                          setViewerStartIndex(galleryStartIndex(order.items, products, item.id))
                        }}
                        aria-label="Ver imagen en grande"
                      >
                        <img src={thumb.url} alt="" onError={() => markImageBroken(thumb.errorKey)} />
                      </button>
                    ) : (
                      <div className="order-card__item-thumb" />
                    )}
                    <span className="order-card__item-info">
                      {item.product_name}
                      {item.size && ` — Talla ${item.size}`}
                      {item.color_name && `, ${item.color_name}`}
                      {!!item.is_gift && (
                        <span className="tag order-card__gift-tag">
                          <GiftIcon width={12} height={12} /> Regalo
                        </span>
                      )}
                      {!item.is_gift && Number(item.discount_amount) > 0 && (
                        <span className="tag">
                          -{formatPrice(item.discount_amount)} c/u{item.discount_reason ? ` · ${item.discount_reason}` : ''}
                        </span>
                      )}
                      {item.variant_id != null && outOfStockVariantIds.has(item.variant_id) && (
                        <span className="tag tag--outofstock">Sin stock</span>
                      )}
                      {!!item.is_pending_catalog && (
                        <span
                          className="tag tag--muted"
                          title={
                            item.variant_id == null
                              ? 'Vendida antes de dar de alta el producto — pendiente de vincular en Pendientes de catálogo'
                              : 'Vendida antes de dar de alta el producto — ya vinculada'
                          }
                        >
                          {item.variant_id == null ? 'Sin catalogar' : 'Vinculado'}
                        </span>
                      )}
                      {wasAddedInLastEdit(item) && (
                        <span className="tag tag--muted" title="Se agregó esta línea en la última edición del pedido">
                          Agregado
                        </span>
                      )}
                    </span>
                    <span className="order-card__item-qty">x{item.quantity}</span>
                    <span className="order-card__item-price">
                      {repricedUnitPrices.has(item.id) && (
                        <span
                          className="order-card__item-price-chip"
                          title="Otra(s) prenda(s) de esta venta ya no tienen stock — el precio de mayoreo se recalculó para la cantidad que sí se puede entregar"
                        >
                          Recalculado
                        </span>
                      )}
                      {item.is_gift ? 'Gratis' : formatPrice(itemLineTotal(item, outOfStockVariantIds, repricedUnitPrices))}
                    </span>
                    {item.product_id != null && (
                      <Link
                        to={`/productos/${item.product_id}`}
                        className="icon-btn icon-btn--ghost order-card__item-goto"
                        aria-label="Ver en Productos"
                        title="Ver en Productos"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <PackageIcon width={14} height={14} />
                      </Link>
                    )}
                  </li>
                  )
                })}
              </ul>
            </div>
          ))}
          {itemsOpen && !!order.last_edit_diff_json?.removed.length && (
            <ul className="order-card__items order-card__items--removed">
              {order.last_edit_diff_json.removed.map((line, i) => (
                <li key={i} className="order-card__item order-card__item--removed">
                  {line.image ? (
                    <div className="order-card__item-thumb">
                      <img src={line.image} alt="" />
                    </div>
                  ) : (
                    <div className="order-card__item-thumb" />
                  )}
                  <span className="order-card__item-info">
                    {line.name}
                    {line.size && ` — Talla ${line.size}`}
                    {line.colorName && `, ${line.colorName}`}
                    <span className="tag tag--muted" title="Se quitó o reemplazó esta línea en la última edición del pedido">
                      Quitado
                    </span>
                  </span>
                  <span className="order-card__item-qty">x{line.quantity}</span>
                </li>
              ))}
            </ul>
          )}
          {Number(order.discount_amount) > 0 && (
            <p className="order-card__discount">Descuento total: -{formatPrice(order.discount_amount)}</p>
          )}
          {order.notes && <p className="order-card__notes">Notas: {order.notes}</p>}
          {order.last_edit_note && (
            <p className="order-card__edit-note">
              <EditIcon width={13} height={13} /> Última edición del pedido: {order.last_edit_note}
            </p>
          )}

          {error && <p className="form-error">{error}</p>}

          {isPending && !showPaymentPicker && (
            <div className="order-card__actions">
              <button
                type="button"
                className="btn btn--accent btn--sm"
                onClick={() => setShowPaymentPicker(true)}
                disabled={!isPackaged}
                title={!isPackaged ? 'Selecciona "Empaquetando" en el estado del pedido antes de confirmar' : undefined}
              >
                Confirmar venta
              </button>
              <button type="button" className="btn btn--ghost btn--sm" onClick={startEditWithStockWarning}>
                Editar venta
              </button>
              <button type="button" className="btn btn--ghost btn--sm" onClick={handleCancelSale}>
                Cancelar venta
              </button>
              {!isPackaged && (
                <span className="order-card__packaging-hint">
                  Selecciona "Empaquetando" en el estado del pedido antes de confirmar
                </span>
              )}
            </div>
          )}

          {isPending && showPaymentPicker && (
            <div className="order-card__confirm-payment">
              <div className="pos-payment-method">
                <span className="pos-payment-method__label">Forma de pago</span>
                <div className="pos-payment-method__row">
                  <button
                    type="button"
                    className={`pos-payment-method__btn ${confirmPaymentMethod === 'cash' ? 'pos-payment-method__btn--active' : ''}`}
                    onClick={() => setConfirmPaymentMethod('cash')}
                  >
                    <CashIcon width={16} height={16} /> Efectivo
                  </button>
                  <button
                    type="button"
                    className={`pos-payment-method__btn ${confirmPaymentMethod === 'debit' || confirmPaymentMethod === 'credit' ? 'pos-payment-method__btn--active' : ''}`}
                    onClick={() => setConfirmPaymentMethod((pm) => (pm === 'debit' || pm === 'credit' ? pm : 'credit'))}
                  >
                    <CardIcon width={16} height={16} /> Tarjeta
                  </button>
                  <button
                    type="button"
                    className={`pos-payment-method__btn ${confirmPaymentMethod === 'transfer' ? 'pos-payment-method__btn--active' : ''}`}
                    onClick={() => setConfirmPaymentMethod('transfer')}
                  >
                    <TransferIcon width={16} height={16} /> Transferencia
                  </button>
                </div>
                {(confirmPaymentMethod === 'debit' || confirmPaymentMethod === 'credit') && (
                  <div className="pos-payment-method__row pos-payment-method__row--sub">
                    <button
                      type="button"
                      className={`pos-payment-method__btn pos-payment-method__btn--sm ${confirmPaymentMethod === 'debit' ? 'pos-payment-method__btn--active' : ''}`}
                      onClick={() => setConfirmPaymentMethod('debit')}
                    >
                      Débito
                    </button>
                    <button
                      type="button"
                      className={`pos-payment-method__btn pos-payment-method__btn--sm ${confirmPaymentMethod === 'credit' ? 'pos-payment-method__btn--active' : ''}`}
                      onClick={() => setConfirmPaymentMethod('credit')}
                    >
                      Crédito
                    </button>
                  </div>
                )}
              </div>
              <div className="order-card__actions">
                <button type="button" className="btn btn--accent btn--sm" onClick={handleConfirmSale} disabled={confirming}>
                  {confirming ? 'Confirmando…' : 'Confirmar'}
                </button>
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => setShowPaymentPicker(false)} disabled={confirming}>
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {order.status === 'confirmed' && (
            <div className="order-card__actions">
              {/* A return/exchange no longer blocks this outright — the
                  specific line(s) it's registered against are still locked
                  read-only inside the edit table (see DraftItem.protectedReturn),
                  but every other line is free to add/remove/change. */}
              <button type="button" className="btn btn--ghost btn--sm" onClick={startEditWithStockWarning}>
                Editar venta
              </button>
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => setShowReturnModal(true)}>
                Devolución / Cambio
              </button>
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => setShowCancelConfirmedModal(true)}>
                Cancelar venta
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="order-card__edit">
          <div className="table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th></th>
                  <th>Producto</th>
                  <th>Precio</th>
                  <th>Cant.</th>
                  <th>Descuento (por unidad)</th>
                  <th>Regalo</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {draftItems.map((item, idx) => {
                  const itemStock = stockForVariant(item.variantId)
                  const maxQty =
                    itemStock != null
                      ? Math.max(item.quantity, itemStock - committedQtyInDraft(item.variantId, idx))
                      : undefined
                  const thumb = bestItemImage(`draft-${idx}`, item.mainImageUrl, item.productId)
                  const locked = !!item.protectedReturn
                  return (
                  <tr key={idx} className={locked ? 'order-card__edit-row--locked' : undefined}>
                    <td className="admin-table__cell--media">
                      {thumb ? (
                        <button
                          type="button"
                          className="order-card__item-thumb-btn"
                          onClick={() => setViewerImages(galleryForItem(item.productId, item.mainImageUrl, item.productName))}
                          aria-label="Ver imagen en grande"
                        >
                          <img
                            src={thumb.url}
                            alt=""
                            className="admin-table__thumb"
                            onError={() => markImageBroken(thumb.errorKey)}
                          />
                        </button>
                      ) : (
                        <div className="admin-table__thumb admin-table__thumb--empty" />
                      )}
                    </td>
                    <td className="admin-table__cell--title">
                      {item.productName}
                      {item.size && ` — ${item.size}`}
                      {item.colorName && `, ${item.colorName}`}
                      {locked && (
                        <p className="page-block__hint" title="Ya tiene una devolución/cambio registrado — usa Devolución/Cambio para modificarla">
                          Con devolución/cambio
                        </p>
                      )}
                    </td>
                    <td data-label="Precio">
                      <NumberField
                        key={idx}
                        min={0}
                        step="0.01"
                        inputMode="decimal"
                        value={item.unitPrice}
                        onValueChange={(n) => updateDraftItem(idx, { unitPrice: Math.max(0, n) })}
                        style={{ width: 80 }}
                        disabled={locked}
                      />
                      {item.manuallyPriced && (
                        <p
                          className="page-block__hint"
                          title="Este precio se tecleó a mano — quitar o cambiar la cantidad de otra línea no lo va a recalcular"
                        >
                          Manual
                        </p>
                      )}
                    </td>
                    <td data-label="Cant.">
                      <NumberField
                        key={idx}
                        min={1}
                        max={maxQty}
                        value={item.quantity}
                        onValueChange={(n) => updateDraftItem(idx, { quantity: Math.max(1, n) })}
                        style={{ width: 60 }}
                        disabled={locked}
                      />
                    </td>
                    <td data-label="Descuento (por unidad)">
                      <NumberField
                        key={idx}
                        min={0}
                        step="0.01"
                        inputMode="decimal"
                        value={item.discountAmount ?? 0}
                        onValueChange={(n) => updateDraftItem(idx, { discountAmount: n, discountReason: null })}
                        style={{ width: 80 }}
                        disabled={locked}
                      />
                      {item.discountReason && <p className="page-block__hint">{item.discountReason}</p>}
                    </td>
                    <td data-label="Regalo">
                      <input
                        type="checkbox"
                        checked={!!item.isGift}
                        onChange={(e) => updateDraftItem(idx, { isGift: e.target.checked })}
                        disabled={locked}
                      />
                    </td>
                    <td className="admin-table__actions">
                      <button type="button" className="btn btn--ghost btn--sm" onClick={() => removeDraftItem(idx)} disabled={locked}>
                        Quitar
                      </button>
                    </td>
                  </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {showProductPicker ? (
            <ProductVariantPicker
              products={products}
              onPick={(p, v) => addDraftProduct(p, v, false)}
              onCancel={() => setShowProductPicker(false)}
              onViewImage={setViewerImages}
            />
          ) : showGiftPicker ? (
            <ProductVariantPicker
              products={products}
              onPick={(p, v) => addDraftProduct(p, v, true)}
              onCancel={() => setShowGiftPicker(false)}
              onViewImage={setViewerImages}
            />
          ) : (
            <div className="order-card__actions">
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => setShowProductPicker(true)}>
                <PlusIcon width={14} height={14} /> Añadir producto
              </button>
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => setShowGiftPicker(true)}>
                <GiftIcon width={14} height={14} /> Añadir producto de regalo
              </button>
            </div>
          )}

          <div className="form-grid" style={{ marginTop: 12 }}>
            <label className="form-field">
              Descuento total (MXN)
              <input type="number" inputMode="decimal" min="0" step="0.01" value={draftDiscount} onChange={(e) => setDraftDiscount(e.target.value)} />
            </label>
            <label className="form-field">
              Notas
              <input value={draftNotes} onChange={(e) => setDraftNotes(e.target.value)} />
            </label>
          </div>

          {error && <p className="form-error">{error}</p>}

          <div className="form-actions">
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                setEditing(false)
                setError(null)
              }}
              disabled={saving}
            >
              Cancelar
            </button>
            <button type="button" className="btn btn--accent" onClick={handleSave} disabled={saving}>
              {saving ? 'Guardando…' : 'Guardar cambios'}
            </button>
          </div>
        </div>
      )}

      {showReturnModal && (
        <ReturnModal
          order={order}
          onClose={() => setShowReturnModal(false)}
          onCreated={() => {
            setShowReturnModal(false)
            onChanged()
          }}
        />
      )}

      {showCancelConfirmedModal && (
        <Modal title={`Cancelar venta #${order.id}`} onClose={closeCancelConfirmedModal}>
          <p className="page-block__hint">
            Esta venta ya está confirmada — cancelarla restaura el stock de cada artículo. Ingresa tu contraseña de
            administrador para confirmar.
          </p>
          <label className="form-field">
            Contraseña
            <input
              type="password"
              value={cancelPassword}
              onChange={(e) => setCancelPassword(e.target.value)}
              autoFocus
              onKeyDown={(e) => e.key === 'Enter' && cancelPassword && handleCancelConfirmedSale()}
            />
          </label>
          {cancelError && <p className="form-error">{cancelError}</p>}
          <div className="form-actions">
            <button type="button" className="btn btn--ghost" onClick={closeCancelConfirmedModal} disabled={cancelling}>
              Cerrar
            </button>
            <button
              type="button"
              className="btn btn--accent"
              onClick={handleCancelConfirmedSale}
              disabled={cancelling || !cancelPassword}
            >
              {cancelling ? 'Cancelando…' : 'Cancelar venta'}
            </button>
          </div>
        </Modal>
      )}

      {viewerImages && viewerImages.length > 0 && (
        <ImageLightbox
          images={viewerImages}
          initialIndex={viewerStartIndex}
          onClose={() => {
            setViewerImages(null)
            setViewerStartIndex(0)
          }}
        />
      )}
    </div>
  )
}

const DEFAULT_WEEK = computeQuickRange('this_week')!

export default function Orders() {
  const [searchParams, setSearchParams] = useSearchParams()
  // Arriving from a specific sale elsewhere (Devoluciones' "Venta #X" —
  // see Returns.tsx) — takes over from every other filter below entirely,
  // same treatment as confirmedFrom/confirmedTo.
  const orderIdFilter = searchParams.get('orderId')
  // Arriving from Cortes' "Ver ventas de este corte/periodo" link — takes
  // over the default range once, on first render, and shows a banner
  // confirming whether this exact period was already cut or not.
  // confirmedFrom/confirmedTo (exact datetimes, from a specific cut's own
  // period) take priority over from/to whenever present — see load()
  // below — and reproduce that cut's own totals precisely, instead of the
  // day-level from/to widening the range into a neighboring cut's sales.
  // Cleared the moment the admin touches any filter by hand (see
  // handleQuickRangeChange/handleManualDateChange/setStatus/setSource),
  // since editing means leaving that exact-cut view.
  const initialConfirmedFrom = searchParams.get('confirmedFrom')
  const initialConfirmedTo = searchParams.get('confirmedTo')
  const initialFrom = searchParams.get('from')
  const cutStatus = searchParams.get('cutStatus')
  const cutId = searchParams.get('cutId')
  const [confirmedFrom, setConfirmedFrom] = useState(initialConfirmedFrom)
  const [confirmedTo, setConfirmedTo] = useState(initialConfirmedTo)
  const [from, setFrom] = useState(
    initialConfirmedFrom
      ? initialConfirmedFrom.slice(0, 10)
      : // No real lower bound (e.g. the very first cash cut ever) — match
        // `to` instead of the this-week default, so the date pickers don't
        // show a nonsensical inverted range while confirmedTo does the
        // actual (unbounded-below) filtering.
        initialConfirmedTo?.slice(0, 10) || initialFrom || DEFAULT_WEEK.from
  )
  const [to, setTo] = useState(
    initialConfirmedTo ? initialConfirmedTo.slice(0, 10) : searchParams.get('to') || DEFAULT_WEEK.to
  )
  const [quickRange, setQuickRange] = useState<QuickRange>(
    initialConfirmedFrom || initialConfirmedTo || initialFrom ? 'custom' : 'this_week'
  )
  const [periodPanelOpen, setPeriodPanelOpen] = useState(false)
  // Arriving from a corte's own "Ver ventas" link defaults the status
  // filter to Confirmada — a corte's own total only ever counts confirmed
  // sales, so showing pendientes/canceladas mixed in here (even though the
  // corte itself never counted them) read as "the corte added cancelled
  // sales." An explicit ?status= still wins if one's ever present.
  const [status, setStatus] = useState<OrderStatus | ''>(
    (searchParams.get('status') as OrderStatus) || (cutStatus ? 'confirmed' : '')
  )
  const [source, setSource] = useState<OrderSource | ''>((searchParams.get('source') as OrderSource) || '')
  const [data, setData] = useState<OrdersResponse | null>(null)
  // Loaded once here (not per OrderCard) — every card's edit view needs it
  // for live stock checks while adding a product or bumping a quantity.
  const [products, setProducts] = useState<Product[] | null>(null)
  // Also loaded once here, purely so a pending order with an out-of-stock
  // line can re-price its surviving items (see computeRepricedUnitPrices) —
  // same Mayoreo tiers/collections the storefront cart and POS already use.
  const [wholesaleTiers, setWholesaleTiers] = useState<WholesaleTier[]>([])
  const [pricingCollections, setPricingCollections] = useState<Collection[]>([])
  const [statsViewerImages, setStatsViewerImages] = useState<LightboxImage[] | null>(null)

  // Clicking a stat row's photo opens that PRODUCT's whole gallery, looked
  // up among the already-fetched products by id — falling back to just
  // that variant's own snapshot photo if the product can't be found
  // (deleted, or products hasn't loaded yet).
  function galleryForStatVariant(v: ProductStatVariant): LightboxImage[] {
    const product = v.productId != null ? (products ?? []).find((p) => p.id === v.productId) : undefined
    if (product) return productGallery(product)
    return v.mainImageUrl ? [{ url: v.mainImageUrl, label: v.colorName ?? undefined }] : []
  }
  const [returnsByOrder, setReturnsByOrder] = useState<Map<number, ReturnRecord[]>>(new Map())
  // Scoped to the same from/to as the orders list (unlike returnsByOrder
  // above, which is deliberately unscoped) — just for the "Cambios"/
  // "Devoluciones" summary cards below, so their counts match whatever
  // range is currently being viewed.
  const [rangeReturns, setRangeReturns] = useState<ReturnRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [statView, setStatView] = useState<StatView | null>(null)
  const [showStatsMobile, setShowStatsMobile] = useState(false)
  // Hidden behind a toggle (like Estadísticas) instead of sitting always
  // open next to the Periodo/Canal filters — a quick "find sale #123"
  // need, not something that needs to compete for attention with the main
  // filter row on every visit to this page.
  const [showSearch, setShowSearch] = useState(false)
  const [orderNumberQuery, setOrderNumberQuery] = useState('')
  const statsRef = useRef<HTMLDivElement>(null)
  const statTableRef = useRef<HTMLDivElement>(null)
  const statusStatsRef = useRef<HTMLDivElement>(null)
  const didMountFilters = useRef(false)

  function load() {
    setLoading(true)
    api
      .getOrders({
        from,
        to,
        status: status || undefined,
        source: source || undefined,
        confirmedFrom: confirmedFrom ?? undefined,
        confirmedTo: confirmedTo ?? undefined,
        orderId: orderIdFilter ? Number(orderIdFilter) : undefined,
      })
      .then((d) => {
        setData(d)
        setLoading(false)
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Error al cargar ventas')
        setLoading(false)
      })
    // Not scoped to the same from/to — a return can be recorded well after
    // its original sale, so the order needs to know about it regardless of
    // which date range is currently being viewed.
    api
      .getReturns()
      .then((returns) => {
        const map = new Map<number, ReturnRecord[]>()
        for (const r of returns) {
          const list = map.get(r.order_id) ?? []
          list.push(r)
          map.set(r.order_id, list)
        }
        setReturnsByOrder(map)
      })
      .catch(() => {})
    api
      .getReturns({ from, to })
      .then(setRangeReturns)
      .catch(() => {})
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [from, to, status, source, confirmedFrom, confirmedTo, orderIdFilter])

  useEffect(() => {
    api.getProducts().then(setProducts).catch(() => setProducts([]))
    api.getWholesaleTiers().then(setWholesaleTiers).catch(() => {})
    api.getCollections().then(setPricingCollections).catch(() => {})
  }, [])

  // "Pendiente" can never match a mostrador sale — it's born confirmed and
  // only ever moves to cancelled (see cancelConfirmedOrder). Steer away from
  // that combination instead of silently showing an empty list.
  useEffect(() => {
    if (source === 'pos' && status === 'pending') setStatus('')
  }, [source, status])

  // Filtering (channel switch or a status card) brings the status cards
  // into view — that's the summary of the new filter, and scrolling any
  // further would bury it under the individual order cards below. Skips the
  // very first render so the page doesn't jump on load.
  useEffect(() => {
    if (!didMountFilters.current) {
      didMountFilters.current = true
      return
    }
    // Changing the channel or status leaves whatever exact-cut view a
    // Cortes link opened — a cash cut is inherently "all confirmed sales",
    // so filtering away from that no longer represents it anyway.
    setConfirmedFrom(null)
    setConfirmedTo(null)
    statusStatsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [status, source])

  // Opening a stat's table brings it into view the same way.
  useEffect(() => {
    if (statView) statTableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [statView])

  function handleQuickRangeChange(range: QuickRange) {
    setQuickRange(range)
    const computed = computeQuickRange(range)
    if (computed) {
      setFrom(computed.from)
      setTo(computed.to)
    }
    setConfirmedFrom(null)
    setConfirmedTo(null)
  }

  function handleManualDateChange(setter: (v: string) => void, value: string) {
    setter(value)
    setQuickRange('custom')
    setConfirmedFrom(null)
    setConfirmedTo(null)
  }

  function handleOrderNumberSearch(e: FormEvent) {
    e.preventDefault()
    const n = Number(orderNumberQuery)
    if (!orderNumberQuery.trim() || !Number.isFinite(n)) return
    setSearchParams({ orderId: String(n) })
  }

  // byProduct already comes sorted by quantity sold, descending — filter out
  // gift-only rows (0 sold) rather than re-sorting. Gifts get their own sort
  // since that list's order has nothing to do with units actually sold.
  const soldProducts = data ? data.summary.byProduct.filter((p) => p.quantity > 0) : []
  const topProducts = soldProducts.slice(0, 5)
  const giftProducts = data
    ? [...data.summary.byProduct].filter((p) => p.gifts > 0).sort((a, b) => b.gifts - a.gifts)
    : []
  // The summary card's big number is "how many were actually sold/given",
  // never "how many different products" — that's what soldProducts.length
  // etc. used to show, which read as the sales being much smaller than
  // they really were (e.g. "20" for 20 DIFFERENT products that between
  // them sold 200 pieces).
  const topUnitsSold = topProducts.reduce((sum, p) => sum + p.quantity, 0)
  const totalUnitsSold = soldProducts.reduce((sum, p) => sum + p.quantity, 0)
  const totalGiftsCount = giftProducts.reduce((sum, p) => sum + p.gifts, 0)
  const exchangeCount = rangeReturns.filter((r) => r.type === 'exchange').length
  const returnCount = rangeReturns.filter((r) => r.type === 'return').length
  const visibleOrders = data?.orders ?? []

  function toggleStatView(view: StatView) {
    setStatView((v) => (v === view ? null : view))
  }

  function productRow(p: { productName: string; quantity: number; gifts: number; variants: ProductStatVariant[] }): StatTableRow {
    return {
      key: p.productName,
      label: p.productName,
      quantity: p.quantity,
      gifts: p.gifts,
      variants: p.variants,
    }
  }

  // Mirrors the backend's own byPackage aggregation (confirmed orders,
  // non-gift lines only) so the drill-down's sales always add up to the
  // same total shown on the summary card.
  function ordersForPackage(collectionId: number): OrderPackageMatch[] {
    if (!data) return []
    return data.orders
      .filter((o) => o.status === 'confirmed')
      .map((order) => ({
        order,
        quantity: order.items
          .filter((i) => i.collection_id === collectionId && !i.is_gift)
          .reduce((sum, i) => sum + i.quantity, 0),
      }))
      .filter((x) => x.quantity > 0)
      .sort((a, b) => new Date(b.order.created_at).getTime() - new Date(a.order.created_at).getTime())
  }

  const statRows: Record<StatView, StatTableRow[]> = {
    top: topProducts.map(productRow),
    all: soldProducts.map(productRow),
    gifts: giftProducts.map(productRow),
    packages: data
      ? data.summary.byPackage.map((p) => ({
          key: String(p.collectionId),
          label: p.collectionName,
          quantity: p.quantity,
          gifts: null,
          orders: ordersForPackage(p.collectionId),
        }))
      : [],
    category: data
      ? data.summary.byCategory.map((c) => ({ key: c.categoryName, label: c.categoryName, quantity: c.itemsSold, gifts: c.gifts }))
      : [],
  }

  return (
    <div className="page-block">
      <h1>Ventas</h1>

      {!orderIdFilter && (
        <>
          {showSearch && (
            <div className="orders-search-panel">
              <div className="orders-search-panel__header">
                <strong>Buscar venta</strong>
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => setShowSearch(false)}>
                  Cerrar
                </button>
              </div>
              <form onSubmit={handleOrderNumberSearch} className="orders-search-panel__row">
                <label>
                  Número de venta
                  <input
                    inputMode="numeric"
                    placeholder="Ej. 128"
                    value={orderNumberQuery}
                    onChange={(e) => setOrderNumberQuery(e.target.value)}
                    autoFocus
                  />
                </label>
                <button type="submit" className="btn btn--accent btn--sm">
                  Ir a la venta
                </button>
              </form>
            </div>
          )}
          <button
            type="button"
            className="orders-search-fab"
            onClick={() => setShowSearch((v) => !v)}
            aria-label={showSearch ? 'Cerrar búsqueda' : 'Buscar venta'}
          >
            <SearchIcon width={18} height={18} />
          </button>
        </>
      )}

      {cutStatus === 'done' && (
        <div className="cash-cut-banner cash-cut-banner--done">
          <CheckIcon width={16} height={16} /> Corte #{cutId} realizado — este periodo ya está cerrado.
        </div>
      )}
      {cutStatus === 'pending' && (
        <div className="cash-cut-banner cash-cut-banner--pending">
          <ScissorsIcon width={16} height={16} /> Este periodo todavía no tiene corte de caja.
        </div>
      )}

      {orderIdFilter ? (
        <div className="orders-filters">
          <span className="chip-filter chip-filter--active">Venta #{orderIdFilter}</span>
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => setSearchParams({})}>
            Ver todas las ventas
          </button>
        </div>
      ) : (
      <div className="orders-filters">
        <button type="button" className="period-trigger" onClick={() => setPeriodPanelOpen(true)}>
          <CalendarIcon width={15} height={15} />
          Periodo: {quickRange === 'custom' ? `${shortDate(from)} – ${shortDate(to)}` : QUICK_RANGE_LABELS[quickRange]}
        </button>
        <div className="form-field">
          Canal
          <div className="channel-switch">
            <button
              type="button"
              className={`channel-switch__btn ${source === '' ? 'channel-switch__btn--active' : ''}`}
              onClick={() => setSource('')}
            >
              Todos
            </button>
            <button
              type="button"
              className={`channel-switch__btn channel-switch__btn--whatsapp ${source === 'whatsapp' ? 'channel-switch__btn--active' : ''}`}
              onClick={() => setSource('whatsapp')}
            >
              <WhatsappIcon /> WhatsApp
            </button>
            <button
              type="button"
              className={`channel-switch__btn channel-switch__btn--pos ${source === 'pos' ? 'channel-switch__btn--active' : ''}`}
              onClick={() => setSource('pos')}
            >
              <CartIcon /> Mostrador
            </button>
          </div>
        </div>
      </div>
      )}

      {periodPanelOpen && (
        <PeriodPanel
          quickRange={quickRange}
          from={from}
          to={to}
          onQuickRangeChange={handleQuickRangeChange}
          onFromChange={(v) => handleManualDateChange(setFrom, v)}
          onToChange={(v) => handleManualDateChange(setTo, v)}
          onClose={() => setPeriodPanelOpen(false)}
        />
      )}

      {data && (
        <div ref={statsRef} className={`sales-stats ${showStatsMobile ? 'sales-stats--mobile-visible' : ''}`}>
          <div className="sales-stats__card sales-stats__card--total sales-stats__card--red">
            <span className="sales-stats__card-icon">
              <CashIcon />
            </span>
            <h3>Total vendido</h3>
            <p className="sales-stats__total-value">{formatPrice(data.summary.revenue)}</p>
          </div>
          {topProducts.length > 0 && (
            <StatSummaryCard
              label="Más vendidos"
              count={topUnitsSold}
              topLabel={topProducts[0]?.productName}
              active={statView === 'top'}
              onClick={() => toggleStatView('top')}
              icon={<AwardIcon />}
              accent="amber"
            />
          )}
          {soldProducts.length > 0 && (
            <StatSummaryCard
              label="Todos los productos vendidos"
              count={totalUnitsSold}
              topLabel={soldProducts[0]?.productName}
              active={statView === 'all'}
              onClick={() => toggleStatView('all')}
              icon={<PackageIcon />}
              accent="neutral"
            />
          )}
          {data.summary.byPackage.length > 0 && (
            <StatSummaryCard
              label="Paquetes más vendidos"
              count={data.summary.byPackage.length}
              topLabel={data.summary.byPackage[0]?.collectionName}
              active={statView === 'packages'}
              onClick={() => toggleStatView('packages')}
              icon={<LayersIcon />}
              accent="green"
            />
          )}
          {data.summary.byCategory.length > 0 && (
            <StatSummaryCard
              label="Por categoría"
              count={data.summary.byCategory.length}
              topLabel={data.summary.byCategory[0]?.categoryName}
              active={statView === 'category'}
              onClick={() => toggleStatView('category')}
              icon={<TagIcon />}
              accent="blue"
            />
          )}
          {giftProducts.length > 0 && (
            <StatSummaryCard
              label="Regalos"
              count={totalGiftsCount}
              topLabel={giftProducts[0]?.productName}
              active={statView === 'gifts'}
              onClick={() => toggleStatView('gifts')}
              icon={<GiftIcon />}
              accent="pink"
            />
          )}
        </div>
      )}

      {statView && statRows[statView].length > 0 && (
        <div ref={statTableRef}>
          <StatTable
            view={statView}
            rows={statRows[statView]}
            onClose={() => setStatView(null)}
            onViewImage={(v) => setStatsViewerImages(galleryForStatVariant(v))}
          />
        </div>
      )}

      {data && (
        <button
          type="button"
          className="sales-stats__mobile-fab"
          onClick={() => {
            setShowStatsMobile((v) => {
              const next = !v
              if (next) requestAnimationFrame(() => statsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
              return next
            })
          }}
        >
          <ChartIcon /> {showStatsMobile ? 'Ocultar estadísticas' : 'Estadísticas'}
        </button>
      )}

      {data && (
        <div className="status-stats" ref={statusStatsRef}>
          <button
            type="button"
            className={`status-stats__item status-stats__item--total ${status === '' ? 'status-stats__item--active' : ''}`}
            onClick={() => setStatus('')}
          >
            <strong>{formatNumber(data.summary.totalCount)}</strong>
            <span>Todas</span>
          </button>
          <button
            type="button"
            className={`status-stats__item status-stats__item--pending ${status === 'pending' ? 'status-stats__item--active' : ''}`}
            onClick={() => setStatus((s) => (s === 'pending' ? '' : 'pending'))}
            disabled={source === 'pos'}
            title={source === 'pos' ? 'No aplica en mostrador' : undefined}
          >
            <strong>{formatNumber(data.summary.pendingCount)}</strong>
            <span>Pendientes</span>
          </button>
          <button
            type="button"
            className={`status-stats__item status-stats__item--confirmed ${status === 'confirmed' ? 'status-stats__item--active' : ''}`}
            onClick={() => setStatus((s) => (s === 'confirmed' ? '' : 'confirmed'))}
          >
            <strong>{formatNumber(data.summary.confirmedCount)}</strong>
            <span>Confirmadas</span>
          </button>
          <button
            type="button"
            className={`status-stats__item status-stats__item--cancelled ${status === 'cancelled' ? 'status-stats__item--active' : ''}`}
            onClick={() => setStatus((s) => (s === 'cancelled' ? '' : 'cancelled'))}
          >
            <strong>{formatNumber(data.summary.cancelledCount)}</strong>
            <span>Canceladas</span>
          </button>
          <Link to="/devoluciones" className="status-stats__item status-stats__item--exchange">
            <strong>{formatNumber(exchangeCount)}</strong>
            <span>Cambios</span>
          </Link>
          <Link to="/devoluciones" className="status-stats__item status-stats__item--returned">
            <strong>{formatNumber(returnCount)}</strong>
            <span>Devoluciones</span>
          </Link>
        </div>
      )}

      {loading && !data && <CardListSkeleton />}
      {error && <p className="state-msg state-msg--error">{error}</p>}
      {data && visibleOrders.length === 0 && <p className="state-msg">No hay ventas en este rango.</p>}

      <div className="orders-list">
        {visibleOrders.map((order) => (
          <OrderCard
            key={order.id}
            order={order}
            returns={returnsByOrder.get(order.id) ?? []}
            products={products}
            wholesaleTiers={wholesaleTiers}
            collections={pricingCollections}
            onChanged={load}
          />
        ))}
      </div>

      {statsViewerImages && statsViewerImages.length > 0 && (
        <ImageLightbox images={statsViewerImages} initialIndex={0} onClose={() => setStatsViewerImages(null)} />
      )}
    </div>
  )
}
