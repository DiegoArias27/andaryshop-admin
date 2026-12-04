import { useEffect, useState } from 'react'
import { api } from '../api/client'
import type { AppSettings } from '../api/types'
import { useToast } from '../hooks/useToast'
import FormSkeleton from '../components/FormSkeleton'
import ToggleSwitch from '../components/ToggleSwitch'

type DraftSettings = {
  labelWidthMm: string
  labelHeightMm: string
  lowStockThreshold: string
  lowStockEnabled: boolean
  outOfStockEnabled: boolean
  bestsellerMinQty: string
  bestsellerLimit: string
  redirectRailwayDomain: boolean
}

function toDraft(s: AppSettings): DraftSettings {
  return {
    labelWidthMm: String(s.label_width_mm),
    labelHeightMm: String(s.label_height_mm),
    lowStockThreshold: String(s.low_stock_threshold),
    lowStockEnabled: !!s.low_stock_enabled,
    outOfStockEnabled: !!s.out_of_stock_enabled,
    bestsellerMinQty: String(s.bestseller_min_qty),
    bestsellerLimit: String(s.bestseller_limit),
    redirectRailwayDomain: !!s.redirect_railway_domain,
  }
}

export default function Settings() {
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [draft, setDraft] = useState<DraftSettings | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { toast } = useToast()

  useEffect(() => {
    api
      .getSettings()
      .then((s) => {
        setSettings(s)
        setDraft(toDraft(s))
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Error al cargar la configuración'))
  }, [])

  const dirty = !!settings && !!draft && JSON.stringify(toDraft(settings)) !== JSON.stringify(draft)

  function updateField(
    key: Exclude<keyof DraftSettings, 'lowStockEnabled' | 'outOfStockEnabled' | 'redirectRailwayDomain'>,
    value: string
  ) {
    setDraft((d) => (d ? { ...d, [key]: value } : d))
  }

  async function handleSave() {
    if (!draft) return
    setSaving(true)
    setError(null)
    try {
      const updated = await api.updateSettings({
        labelWidthMm: Number(draft.labelWidthMm),
        labelHeightMm: Number(draft.labelHeightMm),
        lowStockThreshold: Number(draft.lowStockThreshold),
        lowStockEnabled: draft.lowStockEnabled,
        outOfStockEnabled: draft.outOfStockEnabled,
        bestsellerMinQty: Number(draft.bestsellerMinQty),
        bestsellerLimit: Number(draft.bestsellerLimit),
        redirectRailwayDomain: draft.redirectRailwayDomain,
      })
      setSettings(updated)
      setDraft(toDraft(updated))
      toast('Configuración guardada con éxito')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar')
    } finally {
      setSaving(false)
    }
  }

  function handleCancel() {
    if (settings) setDraft(toDraft(settings))
  }

  if (!settings || !draft) {
    return (
      <div className="page-block">
        <h1>Configuración</h1>
        {error ? <p className="state-msg state-msg--error">{error}</p> : <FormSkeleton />}
      </div>
    )
  }

  return (
    <div className="page-block">
      <h1>Configuración</h1>

      <div className="card" style={{ maxWidth: 560 }}>
        <h2>Etiquetas</h2>
        <p className="page-block__hint">Tamaño de las etiquetas impresas desde Punto de venta.</p>
        <div className="form-grid">
          <label className="form-field">
            Ancho (mm)
            <input
              type="number" inputMode="numeric"
              min="1"
              value={draft.labelWidthMm}
              onChange={(e) => updateField('labelWidthMm', e.target.value)}
            />
          </label>
          <label className="form-field">
            Alto (mm)
            <input
              type="number" inputMode="numeric"
              min="1"
              value={draft.labelHeightMm}
              onChange={(e) => updateField('labelHeightMm', e.target.value)}
            />
          </label>
        </div>

        <h2 style={{ marginTop: 24 }}>Inventario</h2>
        <ToggleSwitch
          label="Alertas de bajo stock"
          hint='Muestra "Bajo stock" en Productos y Punto de venta, y dispara una notificación — el badge no se ve afectado por este switch, solo la notificación.'
          checked={draft.lowStockEnabled}
          onChange={(checked) => setDraft((d) => (d ? { ...d, lowStockEnabled: checked } : d))}
        />
        {draft.lowStockEnabled && (
          <div className="form-grid" style={{ marginTop: 12 }}>
            <label className="form-field">
              Mínimo de bajo stock
              <input
                type="number" inputMode="numeric"
                min="1"
                value={draft.lowStockThreshold}
                onChange={(e) => updateField('lowStockThreshold', e.target.value)}
              />
            </label>
          </div>
        )}
        <ToggleSwitch
          label="Alertas de agotado"
          hint="Dispara una notificación cuando una talla/color se queda en 0 — si vendes mucho en piezas únicas esto puede llenar tus notificaciones y tapar las de pedidos. El badge de 'Agotado' en Productos y Punto de venta se sigue mostrando siempre, sin importar este switch."
          checked={draft.outOfStockEnabled}
          onChange={(checked) => setDraft((d) => (d ? { ...d, outOfStockEnabled: checked } : d))}
        />

        <h2 style={{ marginTop: 24 }}>Más vendido</h2>
        <p className="page-block__hint">
          Cuántas piezas vendidas (confirmadas, sin contar regalos) hacen falta para que un producto lleve el
          distintivo "Más vendido", y cuántos productos como máximo lo pueden llevar a la vez.
        </p>
        <div className="form-grid">
          <label className="form-field">
            Mínimo vendido
            <input
              type="number" inputMode="numeric"
              min="1"
              value={draft.bestsellerMinQty}
              onChange={(e) => updateField('bestsellerMinQty', e.target.value)}
            />
          </label>
          <label className="form-field">
            Máximo de productos
            <input
              type="number" inputMode="numeric"
              min="1"
              value={draft.bestsellerLimit}
              onChange={(e) => updateField('bestsellerLimit', e.target.value)}
            />
          </label>
        </div>

        <h2 style={{ marginTop: 24 }}>Dominio</h2>
        <ToggleSwitch
          label="Redirigir el dominio de Railway al dominio real"
          hint='Si alguien entra a la dirección de Railway (algo así como "andaryshop.up.railway.app") lo manda automáticamente a www.andaryshop.com.mx. Apágalo solo como solución de emergencia si el dominio real falla (DNS, certificado, etc.) — así la dirección de Railway queda usable de inmediato, sin esperar a arreglar el dominio ni a un nuevo despliegue.'
          checked={draft.redirectRailwayDomain}
          onChange={(checked) => setDraft((d) => (d ? { ...d, redirectRailwayDomain: checked } : d))}
        />

        {error && <p className="form-error">{error}</p>}

        {dirty && (
          <div className="variants-editor__edit-actions" style={{ marginTop: 20 }}>
            <span className="variants-editor__dirty-hint">Cambios sin guardar</span>
            <button type="button" className="btn btn--ghost btn--sm" onClick={handleCancel} disabled={saving}>
              Cancelar
            </button>
            <button type="button" className="btn btn--accent btn--sm" onClick={handleSave} disabled={saving}>
              {saving ? 'Guardando…' : 'Guardar cambios'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
