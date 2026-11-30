import { createContext } from 'react'
import type { HeldSale } from '../api/types'

export type { SaleLine, HeldSale } from '../api/types'

export interface PosSessionContextValue {
  heldSales: HeldSale[]
  holdSale: (sale: Omit<HeldSale, 'id' | 'createdAt'>) => void
  /** Moves a held sale out of the list and stages it as `pendingResume` —
   * StockLookup.tsx picks that up in an effect and loads it into its own
   * local state, then calls clearPendingResume(). Two steps (instead of
   * resumeSale just returning the value) because the floating widget that
   * calls this lives outside StockLookup.tsx entirely (in AdminLayout), so
   * there's no local state on this end to hand the sale back to directly. */
  requestResume: (id: string) => void
  pendingResume: HeldSale | null
  clearPendingResume: () => void
  discardSale: (id: string) => void
}

export const PosSessionContext = createContext<PosSessionContextValue | null>(null)
