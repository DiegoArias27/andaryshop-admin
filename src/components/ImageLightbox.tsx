import { useEffect, useRef, useState, type TouchEvent as ReactTouchEvent } from 'react'
import { createPortal } from 'react-dom'
import { CloseIcon } from './icons'
import PinchZoomImage from './PinchZoomImage'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'

// Same threshold GalleryManager's own standalone viewer uses for its swipe
// navigation — a deliberate drag, not just a finger settling after a tap.
const SWIPE_THRESHOLD = 40

export interface LightboxImage {
  url: string
  /** Shown under the counter — e.g. which product/line this photo belongs
   * to, so browsing a sale/return's several items stays legible. Omit for a
   * single, self-explanatory image (nothing to disambiguate). */
  label?: string
}

/** A full-screen "ver en grande" viewer shared by Punto de venta, Ventas and
 * Devoluciones — one big image, thumbnails underneath for the other photos
 * in this same context (hovering one previews it, same as clicking), and
 * left/right arrows (onscreen or ← →) to move between them. Renders nothing
 * useful with a single image beyond the big view itself — arrows/thumbs/
 * counter only show up once there's actually something to browse to. */
export default function ImageLightbox({
  images,
  initialIndex,
  onClose,
}: {
  images: LightboxImage[]
  initialIndex: number
  onClose: () => void
}) {
  const [index, setIndex] = useState(Math.min(Math.max(initialIndex, 0), images.length - 1))
  const hasMultiple = images.length > 1
  // This component only ever exists while open (callers mount it
  // conditionally), so the lock can just run for as long as it's mounted.
  useBodyScrollLock(true)

  function showPrev() {
    setIndex((i) => (i - 1 + images.length) % images.length)
  }

  function showNext() {
    setIndex((i) => (i + 1) % images.length)
  }

  // Swiping replaces the old onscreen prev/next arrows — a plain
  // single-finger drag at 1x zoom is deliberately left to bubble up
  // untouched by PinchZoomImage's own touch handling (see its comments),
  // so it reaches this far without needing anything special from it.
  const touchStartXRef = useRef<number | null>(null)
  function handleTouchStart(e: ReactTouchEvent) {
    touchStartXRef.current = e.touches[0].clientX
  }
  function handleTouchEnd(e: ReactTouchEvent) {
    if (touchStartXRef.current === null || !hasMultiple) return
    const dx = e.changedTouches[0].clientX - touchStartXRef.current
    touchStartXRef.current = null
    if (dx > SWIPE_THRESHOLD) showPrev()
    else if (dx < -SWIPE_THRESHOLD) showNext()
  }

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
      else if (hasMultiple && e.key === 'ArrowLeft') showPrev()
      else if (hasMultiple && e.key === 'ArrowRight') showNext()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMultiple, images.length])

  const current = images[index]
  if (!current) return null

  return createPortal(
    <div
      className="image-viewer-overlay"
      onClick={onClose}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      data-no-pull-refresh
    >
      <button type="button" className="icon-btn image-viewer-overlay__close" onClick={onClose} aria-label="Cerrar">
        <CloseIcon />
      </button>

      <div className="image-lightbox__stage" onClick={(e) => e.stopPropagation()}>
        <div className="image-lightbox__main">
          {/* key={current.url} — a fresh instance per photo, so zoom/pan
              state doesn't carry over from whatever the previous one was
              left at when moving to the next/prev image. */}
          <PinchZoomImage key={current.url} src={current.url} alt="" />
        </div>

        {hasMultiple && (
          <span className="image-lightbox__counter">
            {index + 1} / {images.length}
            {current.label ? ` · ${current.label}` : ''}
          </span>
        )}

        {hasMultiple && (
          <div className="image-lightbox__thumbs">
            {images.map((img, i) => (
              <img
                key={`${img.url}-${i}`}
                src={img.url}
                alt=""
                className={`image-lightbox__thumb ${i === index ? 'image-lightbox__thumb--active' : ''}`}
                onMouseEnter={() => setIndex(i)}
                onClick={() => setIndex(i)}
              />
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body
  )
}
