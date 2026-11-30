import { useEffect, useState, type ReactNode } from 'react'
import { api } from '../api/client'
import { useToast } from '../hooks/useToast'
import { PosSessionContext, type HeldSale } from './pos-session-context'

export function PosSessionProvider({ children }: { children: ReactNode }) {
  const [heldSales, setHeldSales] = useState<HeldSale[]>([])
  const [pendingResume, setPendingResume] = useState<HeldSale | null>(null)
  const { toast } = useToast()

  // Persisted server-side (held_sales table) instead of sessionStorage, so
  // a held sale survives closing the browser or switching devices, not
  // just reloading the same tab.
  useEffect(() => {
    api.getHeldSales().then(setHeldSales).catch(() => {})
  }, [])

  function holdSale(sale: Omit<HeldSale, 'id' | 'createdAt'>) {
    const held: HeldSale = {
      ...sale,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: Date.now(),
    }
    // Optimistic — the floating widget should show it right away, including
    // when this fires from a route-change unmount (see StockLookup.tsx),
    // not only once the request round-trips.
    setHeldSales((prev) => [...prev, held])
    api.createHeldSale(held).catch(() => {
      setHeldSales((prev) => prev.filter((s) => s.id !== held.id))
      toast('No se pudo guardar la venta en espera — revisa tu conexión', 'error')
    })
  }

  function requestResume(id: string) {
    setHeldSales((prev) => {
      const found = prev.find((s) => s.id === id)
      if (found) setPendingResume(found)
      return prev.filter((s) => s.id !== id)
    })
    api.deleteHeldSale(id).catch(() => {})
  }

  function clearPendingResume() {
    setPendingResume(null)
  }

  function discardSale(id: string) {
    setHeldSales((prev) => prev.filter((s) => s.id !== id))
    api.deleteHeldSale(id).catch(() => {})
  }

  return (
    <PosSessionContext.Provider
      value={{ heldSales, holdSale, requestResume, pendingResume, clearPendingResume, discardSale }}
    >
      {children}
    </PosSessionContext.Provider>
  )
}
