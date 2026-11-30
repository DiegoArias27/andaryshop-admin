// Shared by every "how urgent is this stock level" display — StockLookup.tsx,
// ProductsList.tsx, VariantsEditor.tsx and ProductVariantPicker.tsx all need
// the exact same low/out thresholding, just rendered differently.
export function stockClass(stock: number, lowStockThreshold: number, lowStockEnabled: boolean): string {
  if (stock === 0) return 'stock-flag--out'
  if (lowStockEnabled && stock <= lowStockThreshold) return 'stock-flag--low'
  return ''
}

export function stockChipLabel(stock: number, lowStockThreshold: number, lowStockEnabled: boolean): string {
  if (stock === 0) return 'Sin stock'
  if (lowStockEnabled && stock <= lowStockThreshold) return `Quedan ${stock}`
  return ''
}
