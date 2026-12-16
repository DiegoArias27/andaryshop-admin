import type { SizeOption } from '../api/types'
import Modal from './Modal'
import SizeOptionsManager from './SizeOptionsManager'

/** Opened from VariantsEditor's own "Talla…" select — lets the admin add a
 * size the fixed XS–XXL/Unitalla range doesn't cover (3XL, a numeric run,
 * ...) or reorder the list without leaving the product they're editing.
 * The full version of this same list lives at Catálogo → Tallas
 * (pages/Sizes.tsx) for more deliberate management. */
export default function SizeOptionsModal({
  sizeOptions,
  onChange,
  onClose,
}: {
  sizeOptions: SizeOption[]
  onChange: () => void
  onClose: () => void
}) {
  return (
    <Modal title="Tallas disponibles" onClose={onClose} maxWidth={420}>
      <SizeOptionsManager sizeOptions={sizeOptions} onChange={onChange} />
    </Modal>
  )
}
