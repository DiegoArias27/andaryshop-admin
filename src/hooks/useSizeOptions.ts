import { useEffect, useState } from 'react'
import { api } from '../api/client'
import type { SizeOption } from '../api/types'

/** The admin's own editable, orderable "Talla" option list (VariantsEditor,
 * ProductsList, Dashboard) — same no-shared-cache spirit as useAppSettings,
 * a plain fetch per page since this changes rarely. `refresh` lets
 * VariantsEditor's own SizeOptionsModal pull the latest list right after an
 * add/rename/reorder/delete without a full page reload. */
export function useSizeOptions() {
  const [sizeOptions, setSizeOptions] = useState<SizeOption[]>([])

  function refresh() {
    return api.getSizeOptions().then(setSizeOptions).catch(() => {})
  }

  useEffect(() => {
    refresh()
  }, [])

  return { sizeOptions, refresh }
}
