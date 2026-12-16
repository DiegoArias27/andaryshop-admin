import { useEffect, useState, type DragEvent, type FormEvent } from 'react'
import { api } from '../api/client'
import type { SizeOption } from '../api/types'
import { useConfirm } from '../hooks/useConfirm'
import { useToast } from '../hooks/useToast'
import { DragHandleIcon } from './icons'

/** The add/reorder/delete UI shared by SizeOptionsModal (the quick popup
 * opened from VariantsEditor's own "Talla…" select) and the full Tallas
 * page (Catálogo → Tallas) — same list, same actions, just two different
 * wrappers around it. Sorted by sort_order — the same ascending XS→XXL/
 * Unitalla order the storefront's own size picker shows, seeded that way
 * by the size_options migration; dragging here only matters once the admin
 * actually wants to deviate from that. Deleting an option only removes it
 * from this list — product_variants.size is free text, so any variant
 * already using that word keeps showing it fine, it just stops being
 * offered for NEW variants. */
export default function SizeOptionsManager({ sizeOptions, onChange }: { sizeOptions: SizeOption[]; onChange: () => void }) {
  const [orderIds, setOrderIds] = useState<number[]>(sizeOptions.map((s) => s.id))
  const [dragIndex, setDragIndex] = useState<number | null>(null)
  const [reordering, setReordering] = useState(false)
  const [name, setName] = useState('')
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const confirm = useConfirm()
  const { toast } = useToast()

  useEffect(() => {
    setOrderIds(sizeOptions.map((s) => s.id))
  }, [sizeOptions])

  async function handleAdd(e: FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    setAdding(true)
    setError(null)
    try {
      await api.createSizeOption(name.trim())
      setName('')
      onChange()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al agregar la talla')
    } finally {
      setAdding(false)
    }
  }

  async function handleDelete(s: SizeOption) {
    const ok = await confirm({
      title: `¿Eliminar la talla "${s.name}"?`,
      message: 'Dejará de ofrecerse para variantes nuevas. Las variantes que ya usan esta talla no cambian.',
      confirmLabel: 'Eliminar',
      danger: true,
    })
    if (!ok) return
    try {
      await api.deleteSizeOption(s.id)
      onChange()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Error al eliminar la talla', 'error')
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

  const orderChanged = orderIds.join(',') !== sizeOptions.map((s) => s.id).join(',')

  function handleCancelOrder() {
    setOrderIds(sizeOptions.map((s) => s.id))
    setDragIndex(null)
  }

  async function handleSaveOrder() {
    setReordering(true)
    try {
      const byId = new Map(sizeOptions.map((s) => [s.id, s]))
      for (let i = 0; i < orderIds.length; i++) {
        const existing = byId.get(orderIds[i])
        if (!existing || existing.sort_order === i) continue
        await api.updateSizeOption(orderIds[i], { sortOrder: i })
      }
      onChange()
      toast('Orden de las tallas actualizado con éxito')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Error al guardar el orden', 'error')
    } finally {
      setReordering(false)
    }
  }

  const ordered = orderIds.map((id) => sizeOptions.find((s) => s.id === id)).filter((s): s is SizeOption => !!s)

  return (
    <>
      <form className="category-form" onSubmit={handleAdd}>
        <label className="form-field">
          Nueva talla
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="3XL…" autoFocus />
        </label>
        {error && <p className="form-error">{error}</p>}
        <div className="form-actions">
          <button type="submit" className="btn btn--accent btn--sm" disabled={adding || !name.trim()}>
            {adding ? 'Agregando…' : '+ Agregar'}
          </button>
        </div>
      </form>

      {orderChanged && (
        <div className="variants-editor__edit-actions">
          <span className="variants-editor__dirty-hint">Cambios sin guardar</span>
          <button type="button" className="btn btn--ghost btn--sm" onClick={handleCancelOrder} disabled={reordering}>
            Cancelar
          </button>
          <button type="button" className="btn btn--accent btn--sm" onClick={handleSaveOrder} disabled={reordering}>
            {reordering ? 'Guardando…' : 'Guardar orden'}
          </button>
        </div>
      )}

      <ul className="category-list">
        {ordered.map((s, index) => (
          <li
            key={s.id}
            className={`category-list__item ${dragIndex === index ? 'category-list__item--dragging' : ''}`}
            onDragOver={(e) => handleDragOver(e, index)}
          >
            <span className="image-thumbs__handle" draggable onDragStart={() => setDragIndex(index)} onDragEnd={handleDragEnd}>
              <DragHandleIcon />
            </span>
            <div className="category-list__info">
              <span className="category-list__name">{s.name}</span>
            </div>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => handleDelete(s)}>
              Eliminar
            </button>
          </li>
        ))}
        {ordered.length === 0 && <p className="state-msg">Aún no hay tallas.</p>}
      </ul>
    </>
  )
}
