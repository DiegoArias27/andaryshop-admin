import ListSkeleton from '../components/ListSkeleton'
import SizeOptionsManager from '../components/SizeOptionsManager'
import { useSizeOptions } from '../hooks/useSizeOptions'

export default function Sizes() {
  const { sizeOptions, loading, refresh } = useSizeOptions()

  return (
    <div className="page-block">
      <div className="page-block__header">
        <h1>Tallas</h1>
      </div>
      <p className="page-block__hint">
        La lista de tallas que ofrece el selector de "Talla…" al agregar una variante en Productos — en el mismo
        orden en el que ya aparecen para los clientes (XS a XXL/Unitalla). Agrega las que falten (3XL, numéricas…) y
        arrastra para reordenar.
      </p>

      {loading ? <ListSkeleton /> : <SizeOptionsManager sizeOptions={sizeOptions} onChange={refresh} />}
    </div>
  )
}
