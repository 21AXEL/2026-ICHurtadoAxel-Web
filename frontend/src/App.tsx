import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from './components/AppLayout';
import { ProtectedRoute } from './components/ProtectedRoute';
import { SessionLoadingScreen } from './components/SessionLoadingScreen';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CatalogoPage } from './pages/CatalogoPage';
import { EmpleadosPage } from './pages/EmpleadosPage';
import { LoginPage } from './pages/LoginPage';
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
            <Route
              path="inventario"
              element={
                <PendingModulePage
                  title="Inventario"
                  description="Supervisión de existencias, entradas de mercancía y ajustes registrados."
                />
              }
            />
            <Route path="empleados" element={<EmpleadosPage />} />
            <Route
              path="ventas-caja"
              element={
                <PendingModulePage
                  title="Ventas y caja"
                  description="Seguimiento de ventas, cobros y cierres de caja por turno."
                />
              }
            />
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
            <Route
              path="nueva-venta"
              element={
                <PendingModulePage
                  title="Nueva venta"
                  description="Registro de ventas presenciales, cobros y emisión de comprobantes."
                />
              }
            />
            <Route
              path="productos"
              element={
                <PendingModulePage
                  title="Productos"
                  description="Consulta de catálogo, variantes, precios vigentes y stock disponible."
                />
              }
            />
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
            <Route
              path="mi-caja"
              element={
                <PendingModulePage
                  title="Mi caja"
                  description="Apertura, control de movimientos y arqueo de cierre de tu turno."
                />
              }
            />
            <Route
              path="historial"
              element={
                <PendingModulePage
                  title="Historial"
                  description="Consulta de ventas y abonos registrados en tu operación."
                />
              }
            />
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
            <Route
              path="existencias"
              element={
                <PendingModulePage
                  title="Existencias"
                  description="Revisión de stock físico, reservado en Plan Separe y disponible."
                />
              }
            />
            <Route
              path="entradas"
              element={
                <PendingModulePage
                  title="Entradas"
                  description="Registro de ingresos de nueva mercancía al inventario físico."
                />
              }
            />
            <Route
              path="correcciones"
              element={
                <PendingModulePage
                  title="Correcciones"
                  description="Ajustes justificados por conteo físico con responsable y motivo."
                />
              }
            />
            <Route
              path="bajas-danos"
              element={
                <PendingModulePage
                  title="Bajas por daños"
                  description="Registro de unidades dañadas o defectuosas fuera de venta."
                />
              }
            />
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
