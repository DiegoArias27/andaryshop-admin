import { useRef, useState, type MouseEvent as ReactMouseEvent, type TouchEvent as ReactTouchEvent } from 'react'
import { Link } from 'react-router-dom'
import type { AppNotification } from '../api/types'
import { notificationLink } from '../utils/notificationLink'
import ImageLightbox from './ImageLightbox'
import { CheckIcon, EditIcon, NoStockIcon, ScissorsIcon, TrashIcon, WarningIcon, WhatsappIcon } from './icons'

// How far (px) a horizontal drag has to travel before release counts as a
// swipe-to-delete instead of snapping back — same kind of threshold as a
// phone's own notification-center swipe.
const SWIPE_THRESHOLD = 80

function iconFor(type: AppNotification['type']) {
  if (type === 'out_of_stock') return <NoStockIcon width={16} height={16} fill="currentColor" style={{ color: 'var(--red)' }} />
  if (type === 'cash_cut') return <ScissorsIcon width={16} height={16} style={{ color: 'var(--green)' }} />
  if (type === 'whatsapp_order') return <WhatsappIcon width={16} height={16} style={{ color: 'var(--green)' }} />
  if (type === 'order_updated') return <EditIcon width={16} height={16} style={{ color: 'var(--blue)' }} />
  return <WarningIcon width={16} height={16} fill="currentColor" style={{ color: 'var(--amber)' }} />
}

function timeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diffMs / 60_000)
  if (mins < 1) return 'ahora'
  if (mins < 60) return `hace ${mins} min`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `hace ${hours} h`
  return `hace ${Math.floor(hours / 24)} d`
}

/** One notification row, shared by the bell's dropdown and the full history
 * page — the thumbnail (when there's a product photo) opens a lightbox
 * in-place, "marcar leída" clears the unread flag without navigating away,
 * and clicking anywhere else on the row marks it read AND takes the admin to
 * wherever that notification is about (see notificationLink). */
export default function NotificationRow({
  notification,
  onRead,
  onDelete,
  onNavigate,
}: {
  notification: AppNotification
  onRead: (id: number) => void
  onDelete?: (id: number) => void
  /** Called right before following the row's link — lets the bell's
   * dropdown close itself instead of staying open over the page it just
   * navigated to. */
  onNavigate?: () => void
}) {
  const [viewerOpen, setViewerOpen] = useState(false)
  const [dragX, setDragX] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [removing, setRemoving] = useState(false)
  const touchRef = useRef<{ x: number; y: number; swiping: boolean } | null>(null)
  const justSwipedRef = useRef(false)
  const unread = !notification.read_at
  const link = notificationLink(notification)

  function handleTouchStart(e: ReactTouchEvent) {
    if (!onDelete || removing) return
    const t = e.touches[0]
    touchRef.current = { x: t.clientX, y: t.clientY, swiping: false }
  }

  function handleTouchMove(e: ReactTouchEvent) {
    const start = touchRef.current
    if (!start) return
    const t = e.touches[0]
    const dx = t.clientX - start.x
    const dy = t.clientY - start.y
    if (!start.swiping) {
      if (Math.abs(dx) < 10) return
      if (Math.abs(dy) > Math.abs(dx)) {
        // Mostly vertical — this is a scroll, not a swipe. Back off.
        touchRef.current = null
        return
      }
      start.swiping = true
      setDragging(true)
    }
    setDragX(dx)
  }

  function handleTouchEnd() {
    const start = touchRef.current
    touchRef.current = null
    if (!start?.swiping) return
    setDragging(false)
    justSwipedRef.current = true
    if (Math.abs(dragX) > SWIPE_THRESHOLD && onDelete) {
      setRemoving(true)
      setDragX(dragX < 0 ? -400 : 400)
      window.setTimeout(() => onDelete(notification.id), 180)
    } else {
      setDragX(0)
    }
  }

  function handleLinkClick(e: ReactMouseEvent) {
    if (justSwipedRef.current) {
      justSwipedRef.current = false
      e.preventDefault()
      return
    }
    onRead(notification.id)
    onNavigate?.()
  }

  const body = (
    <>
      {notification.product_image_url ? (
        <button
          type="button"
          className="notification-row__thumb-btn"
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            setViewerOpen(true)
          }}
          aria-label="Ver imagen en grande"
        >
          <img src={notification.product_image_url} alt="" />
        </button>
      ) : (
        <span className="notification-row__icon">{iconFor(notification.type)}</span>
      )}
      <div className="notification-row__body">
        <strong>{notification.title}</strong>
        <span>{notification.body}</span>
        <time>{timeAgo(notification.created_at)}</time>
      </div>
      {unread && (
        <button
          type="button"
          className="icon-btn icon-btn--ghost notification-row__read-btn"
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            onRead(notification.id)
          }}
          aria-label="Marcar como leída"
          title="Marcar como leída"
        >
          <CheckIcon width={14} height={14} />
        </button>
      )}
      {onDelete && (
        <button
          type="button"
          className="icon-btn icon-btn--ghost notification-row__delete-btn"
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            onDelete(notification.id)
          }}
          aria-label="Eliminar notificación"
          title="Eliminar notificación"
        >
          <TrashIcon width={14} height={14} />
        </button>
      )}
    </>
  )

  return (
    <li
      className={`notification-row ${unread ? 'notification-row--unread' : ''}`}
      style={{
        transform: dragX ? `translateX(${dragX}px)` : undefined,
        opacity: removing ? 0 : 1,
        transition: dragging ? 'none' : 'transform 0.2s ease, opacity 0.2s ease',
      }}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {link ? (
        <Link to={link} className="notification-row__link" onClick={handleLinkClick}>
          {body}
        </Link>
      ) : (
        <div className="notification-row__link">{body}</div>
      )}
      {viewerOpen && notification.product_image_url && (
        <ImageLightbox
          images={[{ url: notification.product_image_url, label: notification.product_name ?? undefined }]}
          initialIndex={0}
          onClose={() => setViewerOpen(false)}
        />
      )}
    </li>
  )
}
