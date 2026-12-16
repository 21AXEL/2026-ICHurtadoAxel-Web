import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from './components/AppLayout';
import { ProtectedRoute } from './components/ProtectedRoute';
import { SessionLoadingScreen } from './components/SessionLoadingScreen';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AdminVentasCajaPage } from './pages/AdminVentasCajaPage';
import { BajasDanosInventarioPage } from './pages/BajasDanosInventarioPage';
import { CajeroHistorialVentasPage } from './pages/CajeroHistorialVentasPage';
import { CajeroProductosPage } from './pages/CajeroProductosPage';
import { CatalogoPage } from './pages/CatalogoPage';
import { CorreccionesInventarioPage } from './pages/CorreccionesInventarioPage';
import { EmpleadosPage } from './pages/EmpleadosPage';
import { EntradasInventarioPage } from './pages/EntradasInventarioPage';
import { ExistenciasPage } from './pages/ExistenciasPage';
import { LoginPage } from './pages/LoginPage';
import { MiCajaPage } from './pages/MiCajaPage';
import { NuevaVentaPage } from './pages/NuevaVentaPage';
import { PendingModulePage } from './pages/PendingModulePage';
import { RoleHomePage } from './pages/RoleHomePage';
import { getHomeRouteForRole } from './types/auth';

function RoleHomeRedirect() {
  const { isAuthenticated, isInitializing, user } = useAuth();
  if (isInitializing) {
    return <SessionLoadingScreen />;
  }
  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }
  return <Navigate to={getHomeRouteForRole(user.rol)} replace />;
}

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />

          {/* Panel del Gerente (ADMINISTRADOR) */}
          <Route
            path="/admin"
            element={
              <ProtectedRoute allowedRoles={['ADMINISTRADOR']}>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<RoleHomePage />} />
            <Route path="catalogo" element={<CatalogoPage />} />
            <Route path="inventario" element={<ExistenciasPage mode="gerente" />} />
            <Route path="empleados" element={<EmpleadosPage />} />
            <Route path="ventas-caja" element={<AdminVentasCajaPage />} />
            <Route
              path="analiticas"
              element={
                <PendingModulePage
                  title="Analíticas"
                  description="Indicadores de ventas por período, por cajero y productos destacados."
                />
              }
            />
            <Route
              path="metas"
              element={
                <PendingModulePage
                  title="Metas"
                  description="Configuración y seguimiento de metas mensuales de ventas."
                />
              }
            />
            <Route
              path="cierre-mensual"
              element={
                <PendingModulePage
                  title="Cierre mensual e informes"
                  description="Consolidación mensual del negocio y emisión de informes internos en PDF."
                />
              }
            />
          </Route>

          {/* Panel del Cajero (CAJERO) */}
          <Route
            path="/cajero"
            element={
              <ProtectedRoute allowedRoles={['CAJERO']}>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<RoleHomePage />} />
            <Route path="nueva-venta" element={<NuevaVentaPage />} />
            <Route path="productos" element={<CajeroProductosPage />} />
            <Route
              path="clientes"
              element={
                <PendingModulePage
                  title="Clientes"
                  description="Registro y búsqueda de clientes para ventas y Plan Separe."
                />
              }
            />
            <Route
              path="plan-separe"
              element={
                <PendingModulePage
                  title="Plan Separe"
                  description="Creación de apartados, registro de abonos y entrega de mercadería."
                />
              }
            />
            <Route path="mi-caja" element={<MiCajaPage />} />
            <Route path="historial" element={<CajeroHistorialVentasPage />} />
          </Route>

          {/* Panel de Inventario (ENCARGADO_INVENTARIO) */}
          <Route
            path="/inventario"
            element={
              <ProtectedRoute allowedRoles={['ENCARGADO_INVENTARIO']}>
                <AppLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<RoleHomePage />} />
            <Route
              path="productos"
              element={
                <PendingModulePage
                  title="Productos"
                  description="Consulta del catálogo de productos, variantes y precios establecidos."
                />
              }
            />
            <Route path="existencias" element={<ExistenciasPage mode="inventario" />} />
            <Route path="entradas" element={<EntradasInventarioPage />} />
            <Route path="correcciones" element={<CorreccionesInventarioPage />} />
            <Route path="bajas" element={<BajasDanosInventarioPage />} />
            <Route path="bajas-danos" element={<Navigate to="/inventario/bajas" replace />} />
          </Route>

          <Route path="/inicio" element={<RoleHomeRedirect />} />
          <Route path="/" element={<RoleHomeRedirect />} />
          <Route path="*" element={<RoleHomeRedirect />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
