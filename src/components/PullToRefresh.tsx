import { useEffect, useRef, useState } from 'react'

// How far (px of actual finger travel, before RESISTANCE) the pull has to
// go before releasing triggers a reload.
const PULL_THRESHOLD = 72
// Visual cap so the indicator doesn't keep growing forever on a long drag.
const MAX_PULL = 110
// Finger has to travel further than the indicator actually moves — same
// rubber-band feel as iOS's own pull-to-refresh.
const RESISTANCE = 0.5

/** True if `el` (or an ancestor, up to body) is itself a scroll container
 * with real overflow — e.g. a dropdown's own scrollable list. Scrolling
 * one of those while the PAGE happens to be at scrollY 0 isn't a pull-to-
 * refresh gesture — it's just that panel's own native scroll, which never
 * calls preventDefault on its own, so without this check it would get
 * hijacked into showing the reload spinner instead of scrolling. */
function hasScrollableAncestor(el: Element | null): boolean {
  let node: Element | null = el
  while (node && node !== document.body) {
    if (node instanceof HTMLElement) {
      const overflowY = getComputedStyle(node).overflowY
      if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight + 1) return true
    }
    node = node.parentElement
  }
  return false
}

/** A custom "pull down at the top to reload the page" gesture — the native
 * one is disabled site-wide (see html/body's overscroll-behavior-y: none in
 * index.css, needed to stop iOS's bounce from flashing the wrong background
 * color at the edges), so without this there was no way to reload short of
 * the browser's own chrome. Only arms when a touch starts at the very top
 * of the page (window.scrollY === 0), isn't inside its own scroll container
 * or something tagged data-no-pull-refresh (a drawer/modal with its own
 * touch gestures), and moves mostly downward rather than sideways (so a
 * sideways drag near the top doesn't get mistaken for a pull). Also defers
 * to e.defaultPrevented, which catches the banner editor's own pinch/pan
 * canvas without needing it to opt out itself, since its touchmove handler
 * runs first and we just back off. */
export default function PullToRefresh() {
  const [pull, setPull] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const startX = useRef<number | null>(null)
  const startY = useRef<number | null>(null)
  const tracking = useRef(false)
  const pullRef = useRef(0)

  useEffect(() => {
    function reset() {
      tracking.current = false
      startX.current = null
      startY.current = null
      pullRef.current = 0
      setPull(0)
    }

    function onTouchStart(e: TouchEvent) {
      if (refreshing || e.touches.length !== 1 || window.scrollY > 0) return
      const target = e.target as Element | null
      if (target?.closest('[data-no-pull-refresh]')) return
      if (hasScrollableAncestor(target)) return
      startX.current = e.touches[0].clientX
      startY.current = e.touches[0].clientY
      tracking.current = true
    }

    function onTouchMove(e: TouchEvent) {
      if (!tracking.current || startY.current == null || startX.current == null) return
      if (e.touches.length !== 1 || window.scrollY > 0) {
        reset()
        return
      }
      const deltaX = e.touches[0].clientX - startX.current
      const deltaY = e.touches[0].clientY - startY.current
      // A mostly-sideways drag isn't a pull — back off and let it scroll/
      // swipe normally instead of fighting it.
      if (Math.abs(deltaX) > Math.abs(deltaY)) {
        reset()
        return
      }
      if (deltaY <= 0) {
        pullRef.current = 0
        setPull(0)
        return
      }
      // Something else (a nested scroller, another gesture) already
      // claimed this move — don't fight it.
      if (e.defaultPrevented) {
        reset()
        return
      }
      e.preventDefault()
      const next = Math.min(MAX_PULL, deltaY * RESISTANCE)
      pullRef.current = next
      setPull(next)
    }

    function onTouchEnd() {
      if (!tracking.current) return
      tracking.current = false
      startX.current = null
      startY.current = null
      if (pullRef.current >= PULL_THRESHOLD) {
        setRefreshing(true)
        setPull(PULL_THRESHOLD)
        window.setTimeout(() => window.location.reload(), 400)
      } else {
        setPull(0)
      }
      pullRef.current = 0
    }

    window.addEventListener('touchstart', onTouchStart, { passive: true })
    window.addEventListener('touchmove', onTouchMove, { passive: false })
    window.addEventListener('touchend', onTouchEnd, { passive: true })
    window.addEventListener('touchcancel', onTouchEnd, { passive: true })
    return () => {
      window.removeEventListener('touchstart', onTouchStart)
      window.removeEventListener('touchmove', onTouchMove)
      window.removeEventListener('touchend', onTouchEnd)
      window.removeEventListener('touchcancel', onTouchEnd)
    }
  }, [refreshing])

  if (pull === 0 && !refreshing) return null

  const progress = Math.min(1, pull / PULL_THRESHOLD)

  return (
    <div className="pull-to-refresh" style={{ height: pull }} aria-hidden="true">
      <span
        className={`pull-to-refresh__spinner ${refreshing ? 'pull-to-refresh__spinner--spin' : ''}`}
        style={refreshing ? undefined : { transform: `rotate(${progress * 360}deg)` }}
      />
      <span className="pull-to-refresh__label">{refreshing ? 'Recargando página…' : 'Suelta para recargar'}</span>
    </div>
  )
}
