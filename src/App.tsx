import type { ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import { ToastProvider } from './context/ToastContext'
import { ConfirmProvider } from './context/ConfirmContext'
import { PosSessionProvider } from './context/PosSessionContext'
import { UploadQueueProvider } from './context/UploadQueueContext'
import { useAuth } from './hooks/useAuth'
import AdminLayout from './components/layout/AdminLayout'
import PullToRefresh from './components/PullToRefresh'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import ProductsList from './pages/ProductsList'
import ProductEditor from './pages/ProductEditor'
import Categories from './pages/Categories'
import Brands from './pages/Brands'
import Sizes from './pages/Sizes'
import Collections from './pages/Collections'
import Banners from './pages/Banners'
import Wholesale from './pages/Wholesale'
import StockLookup from './pages/StockLookup'
import Orders from './pages/Orders'
import Customers from './pages/Customers'
import Returns from './pages/Returns'
import PendingCatalog from './pages/PendingCatalog'
import CashCuts from './pages/CashCuts'
import RestockHistory from './pages/RestockHistory'
import Settings from './pages/Settings'
import NotificationsHistory from './pages/NotificationsHistory'

// The browser's own automatic scroll restoration on a back/forward
// navigation races against ProductsList's own manual one (sessionStorage +
// a retry loop waiting for the real table to lay out) — whichever wins
// depends on timing, so the page could land scrolled anywhere, including
// partway between the two. Turning this off hands scroll restoration
// entirely to the app, which is the only one that actually knows when the
// data has loaded.
if ('scrollRestoration' in window.history) {
  window.history.scrollRestoration = 'manual'
}

function ProtectedRoute({ children }: { children: ReactNode }) {
  const { token } = useAuth()
  if (!token) return <Navigate to="/login" replace />
  return <>{children}</>
}

// Forces a full remount when the create screen redirects to the new
// product's own /productos/:id (or when navigating between two different
// products) — otherwise React reuses the same ProductEditor instance across
// that id change, which leaves every section's own open/dirty state (and
// `loading`) stuck mid-transition instead of starting clean.
function ProductEditorRoute() {
  const { id } = useParams()
  return <ProductEditor key={id ?? 'nuevo'} />
}

function AppRoutes() {
  return (
    <>
      <PullToRefresh />
      <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        element={
          <ProtectedRoute>
            <AdminLayout />
          </ProtectedRoute>
        }
      >
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/productos" element={<ProductsList />} />
        <Route path="/productos/nuevo" element={<ProductEditorRoute />} />
        <Route path="/productos/:id" element={<ProductEditorRoute />} />
        <Route path="/categorias" element={<Categories />} />
        <Route path="/marcas" element={<Brands />} />
        <Route path="/tallas" element={<Sizes />} />
        <Route path="/colecciones" element={<Collections />} />
        <Route path="/banners" element={<Banners />} />
        <Route path="/pedidos" element={<Orders />} />
        <Route path="/clientes" element={<Customers />} />
        <Route path="/devoluciones" element={<Returns />} />
        <Route path="/cortes" element={<CashCuts />} />
        <Route path="/mayoreo" element={<Wholesale />} />
        <Route path="/stock" element={<StockLookup />} />
        <Route path="/pendientes-catalogo" element={<PendingCatalog />} />
        <Route path="/reabastecimientos" element={<RestockHistory />} />
        <Route path="/configuracion" element={<Settings />} />
        <Route path="/notificaciones" element={<NotificationsHistory />} />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Route>
      </Routes>
    </>
  )
}

export default function App() {
  return (
    <ToastProvider>
      <UploadQueueProvider>
        <ConfirmProvider>
          <AuthProvider>
            <PosSessionProvider>
              <BrowserRouter>
                <AppRoutes />
              </BrowserRouter>
            </PosSessionProvider>
          </AuthProvider>
        </ConfirmProvider>
      </UploadQueueProvider>
    </ToastProvider>
  )
}
