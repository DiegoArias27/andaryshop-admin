import type { ReactNode } from 'react'
import { CloseIcon } from './icons'

/** A full-screen takeover (not an inline card) for editing a banner — same
 * idea as Canva's own mobile editor, which opens as its own dedicated screen
 * instead of squeezing the whole design tool into a small region of a
 * bigger page. `onSave` is only passed where there's a real standalone save
 * (an existing banner being updated via its own API call) — when editing a
 * banner that's just one step of a bigger create/edit form (the hero/promo/
 * collection draft forms), there's nothing to save here on its own, so this
 * renders a plain "Listo" button that just closes back into that form. */
export default function BannerEditorFullscreen({
  title,
  onClose,
  onSave,
  saving,
  saveLabel = 'Guardar banner',
  children,
}: {
  title: string
  onClose: () => void
  onSave?: () => void
  saving?: boolean
  saveLabel?: string
  children: ReactNode
}) {
  return (
    <div className="banner-fullscreen-editor" data-no-pull-refresh>
      <div className="banner-fullscreen-editor__header">
        <button type="button" className="icon-btn icon-btn--ghost" onClick={onClose} aria-label="Cerrar">
          <CloseIcon width={18} height={18} />
        </button>
        <h2>{title}</h2>
        {onSave ? (
          <button type="button" className="btn btn--accent btn--sm" onClick={onSave} disabled={saving}>
            {saving ? 'Guardando…' : saveLabel}
          </button>
        ) : (
          <button type="button" className="btn btn--accent btn--sm" onClick={onClose}>
            Listo
          </button>
        )}
      </div>
      <div className="banner-fullscreen-editor__body">{children}</div>
    </div>
  )
}
