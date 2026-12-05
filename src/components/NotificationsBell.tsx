import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api/client'
import type { AppNotification } from '../api/types'
import { playNotificationSound } from '../utils/sound'
import { isPushSupported, subscribeToPush } from '../utils/pushNotifications'
import NotificationRow from './NotificationRow'
import { BellIcon } from './icons'

const POLL_INTERVAL_MS = 60_000
const BELL_LIMIT = 5

/** Polls the shared notification inbox while the tab is open (refreshing the
 * badge/list and playing a short sound on anything new), and separately
 * offers a one-click opt-in to real OS push notifications for when the tab
 * is closed — see admin/src/utils/pushNotifications.ts for why those are two
 * different mechanisms with two different reach. Only shows the last 5 —
 * "Ver historial" links to the full, paginated list (NotificationsHistory).
 * Marking as read is explicit (per row, or "Marcar todas" here) instead of
 * happening automatically just from opening the panel. */
export default function NotificationsBell() {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const [rows, setRows] = useState<AppNotification[]>([])
  const [unread, setUnread] = useState(0)
  const [pushStatus, setPushStatus] = useState<'idle' | 'subscribing' | 'on' | 'denied' | 'error'>('idle')
  const [pushErrorDetail, setPushErrorDetail] = useState<string | null>(null)
  const lastSeenIdRef = useRef<number | null>(null)
  const firstLoadRef = useRef(true)

  useEffect(() => {
    if (isPushSupported() && Notification.permission === 'granted') setPushStatus('on')

    let cancelled = false
    async function poll() {
      try {
        const data = await api.getNotifications({ limit: BELL_LIMIT, unreadOnly: true })
        if (cancelled) return
        const newestId = data.rows[0]?.id ?? null
        if (!firstLoadRef.current && newestId != null && newestId !== lastSeenIdRef.current) {
          playNotificationSound()
        }
        firstLoadRef.current = false
        lastSeenIdRef.current = newestId
        setRows(data.rows)
        setUnread(data.unread)
      } catch {
        // Silent — a missed poll just retries in another minute.
      }
    }
    poll()
    const interval = setInterval(poll, POLL_INTERVAL_MS)
    return () => {
      cancelled = true
      clearInterval(interval)
    }
  }, [])

  // Closes on an outside click/tap, or on scrolling the page — scroll
  // moves the bell away from wherever the panel was positioned relative
  // to it, same reasoning ZoomImage closes its own popout on scroll for.
  useEffect(() => {
    if (!open) return
    function handleClickOutside(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    function handleScroll(e: Event) {
      // Scrolling the notification list itself (it can scroll internally
      // once there are several rows) used to close the panel too — only
      // the page/something outside it moving should.
      if (wrapRef.current && wrapRef.current.contains(e.target as Node)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    window.addEventListener('scroll', handleScroll, { passive: true, capture: true })
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      window.removeEventListener('scroll', handleScroll, { capture: true })
    }
  }, [open])

  async function handleEnablePush() {
    setPushStatus('subscribing')
    setPushErrorDetail(null)
    try {
      const result = await subscribeToPush()
      setPushStatus(result.status === 'subscribed' ? 'on' : result.status === 'denied' ? 'denied' : 'error')
      if (result.status === 'error') setPushErrorDetail(result.detail)
    } catch (err) {
      setPushStatus('error')
      setPushErrorDetail(err instanceof Error ? `${err.name}: ${err.message}` : String(err))
    }
  }

  function markReadLocally(id: number) {
    setRows((prev) => prev.map((n) => (n.id === id ? { ...n, read_at: n.read_at ?? new Date().toISOString() } : n)))
    setUnread((prev) => Math.max(0, prev - 1))
  }

  async function handleRead(id: number) {
    const wasUnread = rows.find((n) => n.id === id)?.read_at == null
    if (!wasUnread) return
    markReadLocally(id)
    try {
      await api.markNotificationRead(id)
    } catch {
      // Ignore — the next poll will correct the badge if this silently failed.
    }
  }

  function handleDelete(id: number) {
    const wasUnread = rows.find((n) => n.id === id)?.read_at == null
    setRows((prev) => prev.filter((n) => n.id !== id))
    if (wasUnread) setUnread((prev) => Math.max(0, prev - 1))
    api.deleteNotification(id).catch(() => {})
  }

  async function handleMarkAll() {
    setRows((prev) => prev.map((n) => ({ ...n, read_at: n.read_at ?? new Date().toISOString() })))
    setUnread(0)
    try {
      await api.markAllNotificationsRead()
    } catch {
      // Ignore — same as above.
    }
  }

  // Rows are fetched unread-only already, but a row marked read locally
  // (via its own "marcar leída") should disappear from the panel right
  // away too, not just on the next poll.
  const visibleRows = rows.filter((n) => !n.read_at)

  return (
    <div className="notifications-bell" ref={wrapRef}>
      {open && (
        <div className="notifications-bell__panel">
          <div className="notifications-bell__header">
            <h3>Notificaciones</h3>
            {pushStatus !== 'on' && isPushSupported() && (
              <button
                type="button"
                className="btn btn--sm btn--outline"
                onClick={handleEnablePush}
                disabled={pushStatus === 'subscribing'}
              >
                {pushStatus === 'subscribing'
                  ? 'Activando…'
                  : pushStatus === 'denied'
                    ? 'Permiso denegado'
                    : pushStatus === 'error'
                      ? 'Error — reintentar'
                      : 'Activar avisos'}
              </button>
            )}
            {pushStatus === 'error' && pushErrorDetail && <p className="form-error">{pushErrorDetail}</p>}
          </div>
          {visibleRows.length === 0 ? (
            <p className="notifications-bell__empty">Sin notificaciones por ahora.</p>
          ) : (
            <>
              {unread > 0 && (
                <button type="button" className="btn btn--ghost btn--sm notifications-bell__mark-all" onClick={handleMarkAll}>
                  Marcar todas como leídas
                </button>
              )}
              <ul className="notification-row-list">
                {visibleRows.map((n) => (
                  <NotificationRow
                    key={n.id}
                    notification={n}
                    onRead={handleRead}
                    onDelete={handleDelete}
                    onNavigate={() => setOpen(false)}
                  />
                ))}
              </ul>
            </>
          )}
          <Link to="/notificaciones" className="notifications-bell__history-link" onClick={() => setOpen(false)}>
            Ver historial
          </Link>
        </div>
      )}
      <button type="button" className="notifications-bell__button" onClick={() => setOpen((v) => !v)} aria-label="Notificaciones">
        <BellIcon />
        {unread > 0 && <span className="notifications-bell__badge">{unread}</span>}
      </button>
    </div>
  )
}
