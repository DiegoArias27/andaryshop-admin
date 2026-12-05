import type { AppNotification } from '../api/types'

/** Where clicking a notification should take the admin — a cash-cut alert
 * goes to Cortes, a WhatsApp order goes to Ventas pre-filtered to exactly
 * that (pending, WhatsApp), and a stock alert goes to that product's editor.
 * null means the notification isn't actionable (shouldn't normally happen,
 * since every current type sets one of these). */
export function notificationLink(n: AppNotification): string | null {
  if (n.type === 'cash_cut') return '/cortes'
  if (n.type === 'whatsapp_order') return '/pedidos?status=pending&source=whatsapp'
  // A customer's own self-service edit (/pedido/:token) — straight to that
  // exact order, same deep link Returns.tsx's own "Venta #X" link uses.
  if (n.type === 'order_updated' && n.order_id != null) return `/pedidos?orderId=${n.order_id}`
  // #variantes scrolls straight to Tallas e Inventario (see
  // ProductEditor.tsx) — a stock alert is always about a specific size/
  // color's count, never the product's basic info.
  if (n.product_id != null) return `/productos/${n.product_id}#variantes`
  return null
}
