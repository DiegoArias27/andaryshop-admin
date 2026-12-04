import { api } from '../api/client'

// The Push API wants the VAPID key as a raw Uint8Array, but the server hands
// it over as a URL-safe base64 string — this is the standard conversion.
function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; i++) outputArray[i] = rawData.charCodeAt(i)
  return outputArray
}

export function isPushSupported(): boolean {
  return 'serviceWorker' in navigator && 'PushManager' in window && typeof Notification !== 'undefined'
}

export type PushSubscribeResult =
  | { status: 'subscribed' }
  | { status: 'denied' }
  | { status: 'unsupported' }
  // detail names WHICH step failed and why — iPhone has no easy console
  // access, so this is what actually lets the admin report back something
  // diagnosable instead of just "it didn't work".
  | { status: 'error'; detail: string }

function describeError(err: unknown): string {
  if (err instanceof Error) return `${err.name}: ${err.message}`
  return String(err)
}

/** Requests notification permission (must be called from a user gesture),
 * registers the service worker and subscribes to push — a no-op if already
 * subscribed. Distinguishes an actual permission denial from any OTHER
 * failure (service worker registration, reaching the VAPID endpoint, the
 * subscribe call itself) — these used to all collapse into the same
 * "Permiso denegado" message in the UI, which was actively misleading for
 * debugging a real failure that had nothing to do with the permission
 * prompt. */
export async function subscribeToPush(): Promise<PushSubscribeResult> {
  if (!isPushSupported()) return { status: 'unsupported' }

  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return { status: 'denied' }

  let registration: ServiceWorkerRegistration
  try {
    registration = await navigator.serviceWorker.register('/sw.js')
    await navigator.serviceWorker.ready
  } catch (err) {
    return { status: 'error', detail: `service worker: ${describeError(err)}` }
  }

  let subscription = await registration.pushManager.getSubscription()
  if (!subscription) {
    let publicKey: string
    try {
      ;({ publicKey } = await api.getVapidPublicKey())
    } catch (err) {
      return { status: 'error', detail: `clave del servidor: ${describeError(err)}` }
    }
    if (!publicKey) {
      return { status: 'error', detail: 'clave del servidor: VAPID_PUBLIC_KEY no está configurada en el backend' }
    }
    try {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey).buffer as ArrayBuffer,
      })
    } catch (err) {
      return { status: 'error', detail: `suscripción: ${describeError(err)}` }
    }
  }

  try {
    await api.subscribeToPush(subscription.toJSON())
  } catch (err) {
    return { status: 'error', detail: `guardar en el servidor: ${describeError(err)}` }
  }

  return { status: 'subscribed' }
}

export async function getPushSubscriptionStatus(): Promise<NotificationPermission | 'unsupported'> {
  if (!isPushSupported()) return 'unsupported'
  return Notification.permission
}
