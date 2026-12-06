export function formatPrice(value: number | string): string {
  const amount = typeof value === 'string' ? parseFloat(value) : value
  return `$${amount.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} MXN`
}

/** Plain integer counts (piezas, ventas, unidades…) — same comma-thousands
 * grouping as formatPrice, just without forcing decimals. */
export function formatNumber(value: number): string {
  return value.toLocaleString('es-MX')
}
