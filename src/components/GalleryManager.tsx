import { useEffect, useRef, useState, type DragEvent, type MouseEvent, type TouchEvent } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { api } from '../api/client'
import type { ProductImage, SimilarProductMatch } from '../api/types'
import { formatPrice } from '../utils/currency'
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon, CropIcon, DragHandleIcon, StarIcon } from './icons'
import ImageCropModal from './ImageCropModal'
import ImageUploader from './ImageUploader'
import PinchZoomImage from './PinchZoomImage'
import { useConfirm } from '../hooks/useConfirm'
import { useToast } from '../hooks/useToast'
import { useUploadQueue } from '../hooks/useUploadQueue'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'

interface GalleryManagerProps {
  productId: number
  productName: string
  images: ProductImage[]
  colors: string[]
  onCommitted: (images: ProductImage[]) => void
}

const SWIPE_THRESHOLD = 40

export default function GalleryManager({ productId, productName, images, colors, onCommitted }: GalleryManagerProps) {
  // Only reordering stages locally (a drag then a "Guardar orden" bar) —
  // color, delete, crop and upload all save immediately now, no more
  // "activar edición" gate first.
  const [orderIds, setOrderIds] = useState<number[]>(() => images.map((img) => img.id))
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [reordering, setReordering] = useState(false)
  const [viewerIndex, setViewerIndex] = useState<number | null>(null)
  const [cropTarget, setCropTarget] = useState<ProductImage | null>(null)
  const [error, setError] = useState<string | null>(null)
  useBodyScrollLock(viewerIndex !== null)
  const touchStartXRef = useRef<number | null>(null)
  const confirm = useConfirm()
  const { toast } = useToast()
  const { enqueue, subscribe } = useUploadQueue()
  // Closed by default (less to scroll past) — reordering forces it back
  // open, and so does having zero photos yet: right after creating a
  // product this is empty, and a new admin has no reason to open a
  // collapsed, unlabeled "Imágenes" card to discover that.
  const [open, setOpen] = useState(() => images.length === 0)
  const [similar, setSimilar] = useState<SimilarProductMatch[]>([])

  useEffect(() => {
    setOrderIds(images.map((img) => img.id))
  }, [images])

  // Re-checks every time this gallery's own photos change — not just right
  // after an upload — so it also catches a match against stock that existed
  // before this feature did (see backfillImagePhash) or one that appeared
  // while this product wasn't even open (someone else's upload landed via
  // the background queue, see UploadQueueContext).
  useEffect(() => {
    const phashes = images.map((img) => img.phash).filter((h): h is string => h != null)
    if (phashes.length === 0) {
      setSimilar([])
      return
    }
    let ignore = false
    api
      .checkSimilarImages(phashes, productId)
      .then((matches) => {
        if (!ignore) setSimilar(matches)
      })
      .catch(() => {})
    return () => {
      ignore = true
    }
  }, [images, productId])

  // Uploads enqueued below keep going even if the admin navigates away
  // mid-upload (see UploadQueueContext) — this is what lets this exact
  // instance pick the result back up live if they're still here (or come
  // back to this same product) instead of only finding out on next load.
  useEffect(() => {
    return subscribe(productId, onCommitted)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId])

  // Lets any image anywhere in the browser's clipboard (a screenshot, a
  // copied photo from another tab/app) get added the same way a file picked
  // by hand would — listens on the window instead of a specific element so
  // it doesn't need its own focus/click first; a plain text paste elsewhere
  // on the page is untouched since nothing here matches without an image.
  useEffect(() => {
    function handlePaste(e: ClipboardEvent) {
      const items = e.clipboardData?.items
      if (!items) return
      const files: File[] = []
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile()
          if (file) files.push(file)
        }
      }
      if (files.length === 0) return
      e.preventDefault()
      uploadPastedFiles(files)
    }
    window.addEventListener('paste', handlePaste)
    return () => window.removeEventListener('paste', handlePaste)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function uploadPastedFiles(files: File[]) {
    for (const file of files) {
      enqueue({ file, productId, productName })
    }
  }

  const imageById = new Map(images.map((img) => [img.id, img]))
  const baselineIds = images.map((img) => img.id)
  const orderChanged = orderIds.join(',') !== baselineIds.join(',')

  useEffect(() => {
    if (orderChanged) setOpen(true)
  }, [orderChanged])

  const visibleOrder = orderIds.map((id) => imageById.get(id)).filter((img): img is ProductImage => !!img)

  function handleCancelOrder() {
    setOrderIds(baselineIds)
    setDragIndex(null)
  }

  async function handleSaveOrder() {
    setReordering(true)
    setError(null)
    try {
      const reordered = await api.reorderProductImages(productId, orderIds)
      onCommitted(reordered)
      toast('Orden de imágenes actualizado con éxito')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar el orden')
    } finally {
      setReordering(false)
    }
  }

  function handleDragOver(e: DragEvent, index: number) {
    e.preventDefault()
    if (dragIndex === null || dragIndex === index) return
    const reordered = [...orderIds]
    const [moved] = reordered.splice(dragIndex, 1)
    reordered.splice(index, 0, moved)
    setDragIndex(index)
    setOrderIds(reordered)
  }

  function handleDragEnd() {
    setDragIndex(null)
  }

  // Moves an image to the front (the cover photo) without needing to drag it
  // there — commits immediately, same as color/delete/crop below, off
  // whatever order is currently on screen (including a pending unsaved
  // drag), so nothing the admin already arranged gets lost in the process.
  async function handleMakeMain(imageId: number) {
    if (orderIds[0] === imageId) return
    const newOrder = [imageId, ...orderIds.filter((id) => id !== imageId)]
    setReordering(true)
    setError(null)
    try {
      const reordered = await api.reorderProductImages(productId, newOrder)
      onCommitted(reordered)
      toast('Imagen principal actualizada')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al actualizar la imagen principal')
    } finally {
      setReordering(false)
    }
  }

  async function handleColorChange(imageId: number, colorName: string) {
    try {
      const updated = await api.updateProductImage(imageId, colorName || null)
      onCommitted(images.map((img) => (img.id === imageId ? updated : img)))
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Error al actualizar el color', 'error')
    }
  }

  async function handleDelete(img: ProductImage) {
    const ok = await confirm({
      title: '¿Eliminar esta imagen?',
      message: 'Esta acción no se puede deshacer.',
      confirmLabel: 'Eliminar',
      danger: true,
    })
    if (!ok) return
    await api.deleteProductImage(img.id)
    onCommitted(images.filter((i) => i.id !== img.id))
    toast('Imagen eliminada con éxito')
  }

  function handleFilesPicked(files: File[]) {
    for (const file of files) {
      enqueue({ file, productId, productName })
    }
  }

  // Only the "Elegir de la galería" path still lands here — reusing an
  // already-uploaded photo's URL, no actual upload to wait out, so there's
  // nothing to gain from routing it through the background queue too.
  async function handleUploaded(url: string) {
    const updated = await api.addProductImages(productId, [url])
    onCommitted(updated)
  }

  async function handleCropSave(blob: Blob) {
    if (!cropTarget) return
    const targetId = cropTarget.id
    const oldIndex = images.findIndex((img) => img.id === targetId)
    const file = new File([blob], `crop-${targetId}.jpg`, { type: 'image/jpeg' })
    const { url } = await api.uploadImage(file)
    const afterAdd = await api.addProductImages(productId, [{ url, colorName: cropTarget.color_name }])
    const newImage = afterAdd[afterAdd.length - 1]
    await api.deleteProductImage(targetId)
    const finalOrder = images.filter((img) => img.id !== targetId)
    finalOrder.splice(oldIndex, 0, newImage)
    const reordered = await api.reorderProductImages(productId, finalOrder.map((img) => img.id))
    onCommitted(reordered)
    setCropTarget(null)
    toast('Imagen recortada con éxito')
  }

  function closeViewer() {
    setViewerIndex(null)
  }

  function showPrev(e?: MouseEvent) {
    e?.stopPropagation()
    setViewerIndex((i) => (i === null ? null : (i - 1 + visibleOrder.length) % visibleOrder.length))
  }

  function showNext(e?: MouseEvent) {
    e?.stopPropagation()
    setViewerIndex((i) => (i === null ? null : (i + 1) % visibleOrder.length))
  }

  function handleTouchStart(e: TouchEvent) {
    touchStartXRef.current = e.touches[0].clientX
  }

  function handleTouchEnd(e: TouchEvent) {
    if (touchStartXRef.current === null) return
    const dx = e.changedTouches[0].clientX - touchStartXRef.current
    touchStartXRef.current = null
    if (visibleOrder.length < 2) return
    if (dx > SWIPE_THRESHOLD) showPrev()
    else if (dx < -SWIPE_THRESHOLD) showNext()
  }

  useEffect(() => {
    if (viewerIndex === null) return
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') closeViewer()
      else if (e.key === 'ArrowLeft') showPrev()
      else if (e.key === 'ArrowRight') showNext()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewerIndex, visibleOrder.length])

  return (
    <>
      <div
        className="editable-card__header collapsible-card__toggle"
        role="button"
        tabIndex={0}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            setOpen((v) => !v)
          }
        }}
      >
        <span className="collapsible-card__toggle-label">
          <ChevronRightIcon className={`collapsible-card__chevron ${open ? 'collapsible-card__chevron--open' : ''}`} />
          <h2>Imágenes</h2>
        </span>
        {images.length === 0 ? (
          <span className="variants-editor__empty-hint">Sin fotos aún</span>
        ) : (
          orderChanged && (
            <div className="variants-editor__edit-actions" onClick={(e) => e.stopPropagation()}>
              <span className="variants-editor__dirty-hint">Cambios sin guardar</span>
              <button type="button" className="btn btn--ghost btn--sm" onClick={handleCancelOrder} disabled={reordering}>
                Cancelar
              </button>
              <button type="button" className="btn btn--accent btn--sm" onClick={handleSaveOrder} disabled={reordering}>
                {reordering ? 'Guardando…' : 'Guardar orden'}
              </button>
            </div>
          )
        )}
      </div>

      {open && (
      <>
      {similar.length > 0 && (
        <div className="duplicate-warning">
          <p className="page-block__hint page-block__hint--warning">
            ⚠️ Esta misma foto ya se usa en otro{similar.length > 1 ? 's' : ''} {similar.length} producto
            {similar.length > 1 ? 's' : ''} — revisa si ya es la misma prenda antes de seguir:
          </p>
          <div className="scanner-search__results">
            {similar.map((m) => (
              <div key={m.productId} className="scanner-search__result">
                <Link to={`/productos/${m.productId}`} target="_blank" className="scanner-search__result-main">
                  {m.mainImageUrl ? <img src={m.mainImageUrl} alt="" /> : <div className="scanner-search__result-thumb-empty" />}
                  <div className="scanner-search__result-body">
                    <strong>{m.productName}</strong>
                    <span>{m.isActive ? 'Activo' : 'Borrador'} · {formatPrice(m.price)}</span>
                  </div>
                </Link>
              </div>
            ))}
          </div>
        </div>
      )}

      {colors.length > 1 && images.length > 0 && images.every((img) => !img.color_name) && (
        <p className="page-block__hint page-block__hint--warning">
          ⚠️ Ninguna foto tiene un color asignado — en la tienda, elegir cualquiera de los {colors.length} colores de
          este producto va a mostrar siempre la misma foto. Asigna al menos una foto por color abajo.
        </p>
      )}

      {error && <p className="form-error">{error}</p>}

      {visibleOrder.length > 0 && (
        <div className="gallery-manager">
          {visibleOrder.map((img, index) => (
            <div
              key={img.id}
              className={`gallery-manager__item ${dragIndex === index ? 'gallery-manager__item--dragging' : ''}`}
              onDragOver={(e) => handleDragOver(e, index)}
            >
              <span
                className="gallery-manager__handle"
                aria-hidden
                draggable
                onDragStart={() => setDragIndex(index)}
                onDragEnd={handleDragEnd}
              >
                <DragHandleIcon />
              </span>
              <button
                type="button"
                className="gallery-manager__thumb"
                onClick={(e) => {
                  e.stopPropagation()
                  setViewerIndex(index)
                }}
                aria-label="Ver imagen en grande"
              >
                <img src={img.image_url} alt="" />
                {index === 0 && <span className="gallery-manager__main-badge">Principal</span>}
              </button>
              <select
                value={img.color_name ?? ''}
                onChange={(e) => handleColorChange(img.id, e.target.value)}
                aria-label="Color asociado"
              >
                <option value="">General (todos los colores)</option>
                {colors.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              {index !== 0 && (
                <button
                  type="button"
                  className="gallery-manager__make-main"
                  onClick={(e) => {
                    e.stopPropagation()
                    handleMakeMain(img.id)
                  }}
                  disabled={reordering}
                  aria-label="Hacer imagen principal"
                  title="Hacer imagen principal"
                >
                  <StarIcon />
                </button>
              )}
              <button
                type="button"
                className="gallery-manager__crop"
                onClick={(e) => {
                  e.stopPropagation()
                  setCropTarget(img)
                }}
                aria-label="Recortar imagen"
                title="Recortar imagen"
              >
                <CropIcon />
              </button>
              <button type="button" className="gallery-manager__remove" onClick={() => handleDelete(img)} aria-label="Eliminar">
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      <div style={{ marginTop: 10 }}>
        <ImageUploader
          variant="inline"
          sizeHint="Recomendado: 1200×1600px (relación 3:4)"
          onUploaded={handleUploaded}
          onFilesPicked={handleFilesPicked}
          multiple
        />
      </div>
      </>
      )}

      {viewerIndex !== null &&
        createPortal(
          <div
            className="image-viewer-overlay"
            onClick={closeViewer}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            data-no-pull-refresh
          >
            <button
              type="button"
              className="icon-btn image-viewer-overlay__close"
              onClick={closeViewer}
              aria-label="Cerrar"
            >
              <CloseIcon />
            </button>
            {visibleOrder.length > 1 && (
              <button
                type="button"
                className="image-viewer-overlay__nav image-viewer-overlay__nav--prev"
                onClick={showPrev}
                aria-label="Foto anterior"
              >
                <ChevronLeftIcon />
              </button>
            )}
            {/* onClick stopPropagation (same as the plain <img> this
                replaced) — otherwise a single tap bubbles up to the
                overlay's own onClick={closeViewer} and dismisses the
                viewer. key={...} gives each photo a fresh zoom/pan state
                instead of carrying over whatever the previous one was
                left at. */}
            <PinchZoomImage
              key={visibleOrder[viewerIndex].image_url}
              src={visibleOrder[viewerIndex].image_url}
              alt=""
              onClick={(e) => e.stopPropagation()}
            />
            {visibleOrder.length > 1 && (
              <button
                type="button"
                className="image-viewer-overlay__nav image-viewer-overlay__nav--next"
                onClick={showNext}
                aria-label="Foto siguiente"
              >
                <ChevronRightIcon />
              </button>
            )}
            {visibleOrder.length > 1 && (
              <span className="image-viewer-overlay__counter">
                {viewerIndex + 1} / {visibleOrder.length}
              </span>
            )}
          </div>,
          document.body
        )}

      {cropTarget && (
        <ImageCropModal imageUrl={cropTarget.image_url} onCancel={() => setCropTarget(null)} onSave={handleCropSave} />
      )}
    </>
  )
}
