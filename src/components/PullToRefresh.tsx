import { useEffect, useRef, useState } from 'react'

// How far (px of actual finger travel, before RESISTANCE) the pull has to
// go before releasing triggers a reload.
const PULL_THRESHOLD = 72
// Visual cap so the indicator doesn't keep growing forever on a long drag.
const MAX_PULL = 110
// Finger has to travel further than the indicator actually moves — same
// rubber-band feel as iOS's own pull-to-refresh.
const RESISTANCE = 0.5

/** A custom "pull down at the top to reload the page" gesture — the native
 * one is disabled site-wide (see html/body's overscroll-behavior-y: none in
 * index.css, needed to stop iOS's bounce from flashing the wrong background
 * color at the edges), so without this there was no way to reload short of
 * the browser's own chrome. Only arms when a touch starts at the very top
 * of the page (window.scrollY === 0) and isn't inside something that
 * already uses touch gestures itself (an open drawer/modal, the banner
 * editor's own pinch/pan canvas, etc. — see data-no-pull-refresh and the
 * e.defaultPrevented check, which catches the canvas without needing it to
 * opt out itself, since its own touchmove handler runs first and we just
 * defer to it). */
export default function PullToRefresh() {
  const [pull, setPull] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const startY = useRef<number | null>(null)
  const tracking = useRef(false)
  const pullRef = useRef(0)

  useEffect(() => {
    function reset() {
      tracking.current = false
      startY.current = null
      pullRef.current = 0
      setPull(0)
    }

    function onTouchStart(e: TouchEvent) {
      if (refreshing || e.touches.length !== 1 || window.scrollY > 0) return
      const target = e.target as Element | null
      if (target?.closest('[data-no-pull-refresh]')) return
      startY.current = e.touches[0].clientY
      tracking.current = true
    }

    function onTouchMove(e: TouchEvent) {
      if (!tracking.current || startY.current == null) return
      if (e.touches.length !== 1 || window.scrollY > 0) {
        reset()
        return
      }
      const delta = e.touches[0].clientY - startY.current
      if (delta <= 0) {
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
      const next = Math.min(MAX_PULL, delta * RESISTANCE)
      pullRef.current = next
      setPull(next)
    }

    function onTouchEnd() {
      if (!tracking.current) return
      tracking.current = false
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
