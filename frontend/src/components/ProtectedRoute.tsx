import type { ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getHomeRouteForRole, getRolLabel, type RolUsuario } from '../types/auth';
import { SessionLoadingScreen } from './SessionLoadingScreen';

interface ProtectedRouteProps {
  children: ReactNode;
  allowedRoles?: RolUsuario[];
}

export function ProtectedRoute({ children, allowedRoles }: ProtectedRouteProps) {
  const { isAuthenticated, isInitializing, user, hasRole } = useAuth();
  const location = useLocation();

  if (isInitializing) {
    return <SessionLoadingScreen />;
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (allowedRoles && allowedRoles.length > 0 && !hasRole(...allowedRoles)) {
    return (
      <main className="page-center">
        <section className="access-denied-card" role="alert">
          <span className="pill pill-danger">Acceso restringido</span>
          <h1>Permisos insuficientes</h1>
          <p>
            Tu rol actual (<strong>{getRolLabel(user.rol)}</strong>) no tiene autorización para
            acceder a esta sección.
          </p>
          <Link to={getHomeRouteForRole(user.rol)} className="btn btn-primary">
            Volver a mi panel
          </Link>
        </section>
      </main>
    );
  }

  return <>{children}</>;
}

