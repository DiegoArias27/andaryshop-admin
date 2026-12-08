import type { Brand, Category } from '../api/types'

/** The categoría/marca/nombre/talla/color fields shared by "Vender sin
 * catalogar" (StockLookup.tsx) and "Editar venta" in Pendientes de catálogo
 * (PendingCatalog.tsx) — same look in both places. Autocompletar
 * nombre/precio a partir de un producto existente (if any) is specific to
 * the "vender" flow and lives there, not here — this component only
 * renders the controlled fields themselves. */
export default function PendingCatalogFields({
  categories,
  brands,
  sizeOptions,
  colorOptions,
  categoryId,
  onCategoryIdChange,
  brandId,
  onBrandIdChange,
  name,
  onNameChange,
  size,
  onSizeChange,
  colorName,
  onColorNameChange,
  nameAutoFocus,
}: {
  categories: Category[]
  brands: Brand[]
  sizeOptions: string[]
  colorOptions: { hex: string; name: string }[]
  categoryId: string
  onCategoryIdChange: (id: string) => void
  brandId: string
  onBrandIdChange: (id: string) => void
  name: string
  onNameChange: (name: string) => void
  size: string
  onSizeChange: (size: string) => void
  colorName: string
  onColorNameChange: (colorName: string) => void
  nameAutoFocus?: boolean
}) {
  return (
    <>
      <label className="form-field">
        Categoría
        <div className="scanner-search__filters">
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              className={`chip-filter ${categoryId === String(c.id) ? 'chip-filter--active' : ''}`}
              onClick={() => onCategoryIdChange(String(c.id))}
            >
              {c.name}
            </button>
          ))}
        </div>
      </label>
      <label className="form-field" style={{ marginTop: 12 }}>
        Marca
        <select value={brandId} onChange={(e) => onBrandIdChange(e.target.value)}>
          <option value="">Sin marca</option>
          {brands.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </label>
      <label className="form-field" style={{ marginTop: 12 }}>
        Nombre
        <input type="text" value={name} onChange={(e) => onNameChange(e.target.value)} required autoFocus={nameAutoFocus} />
      </label>
      <label className="form-field" style={{ marginTop: 12 }}>
        Talla
        <div className="scanner-search__filters">
          {sizeOptions.map((s) => (
            <button
              key={s}
              type="button"
              className={`chip-filter ${size === s ? 'chip-filter--active' : ''}`}
              onClick={() => onSizeChange(size === s ? '' : s)}
            >
              {s}
            </button>
          ))}
        </div>
      </label>
      <label className="form-field" style={{ marginTop: 12 }}>
        Color
        <div className="scanner-search__filters">
          {colorOptions.map((c) => (
            <button
              key={c.name}
              type="button"
              className={`chip-filter ${colorName === c.name ? 'chip-filter--active' : ''}`}
              onClick={() => onColorNameChange(colorName === c.name ? '' : c.name)}
            >
              <span className="color-dot" style={{ backgroundColor: c.hex }} />
              {c.name}
            </button>
          ))}
        </div>
      </label>
    </>
  )
}
