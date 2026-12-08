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
  colorHex,
  onColorHexChange,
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
  colorHex: string
  onColorHexChange: (colorHex: string) => void
  nameAutoFocus?: boolean
}) {
  const matchesKnownColor = colorOptions.some((c) => c.name === colorName)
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
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ position: 'relative', display: 'inline-flex', width: 24, height: 24 }}>
              <span
                className="color-dot"
                style={{ backgroundColor: colorHex || '#cccccc', width: 24, height: 24, margin: 0, pointerEvents: 'none' }}
              />
              <input
                type="color"
                value={colorHex || '#888888'}
                onChange={(e) => onColorHexChange(e.target.value)}
                title="Elegir un color nuevo"
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer', border: 'none', padding: 0 }}
              />
            </span>
            <input
              type="text"
              placeholder="Color nuevo…"
              value={!matchesKnownColor ? colorName : ''}
              onChange={(e) => onColorNameChange(e.target.value)}
              style={{ width: 120 }}
            />
          </span>
          {colorOptions.map((c) => (
            <button
              key={c.name}
              type="button"
              className={`chip-filter ${colorName === c.name ? 'chip-filter--active' : ''}`}
              onClick={() => {
                const deselecting = colorName === c.name
                onColorNameChange(deselecting ? '' : c.name)
                onColorHexChange(deselecting ? '' : c.hex)
              }}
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
