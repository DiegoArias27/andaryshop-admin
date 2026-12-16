import { useEffect, useState } from 'react'
import { api } from '../api/client'
import type { SizeOption } from '../api/types'

/** The admin's own editable, orderable "Talla" option list (VariantsEditor,
 * ProductsList, Dashboard, the Tallas page) — same no-shared-cache spirit as
 * useAppSettings, a plain fetch per page since this changes rarely.
 * `refresh` lets a SizeOptionsManager pull the latest list right after an
 * add/reorder/delete without a full page reload. `loading` only matters to
 * the Tallas page itself (ListSkeleton while the first fetch is in flight);
 * everywhere else just renders the initial empty array fine. */
export function useSizeOptions() {
  const [sizeOptions, setSizeOptions] = useState<SizeOption[]>([])
  const [loading, setLoading] = useState(true)

  function refresh() {
    return api
      .getSizeOptions()
      .then(setSizeOptions)
      .catch(() => {})
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    refresh()
  }, [])

  return { sizeOptions, loading, refresh }
}
