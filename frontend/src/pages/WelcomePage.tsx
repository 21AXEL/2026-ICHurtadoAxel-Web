import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../services/apiClient';
import { getRolLabel } from '../types/auth';

export function WelcomePage() {
  const { user, logout, refreshProfile, isVerifying, hasRole } = useAuth();
  const navigate = useNavigate();
  const [verifyMessage, setVerifyMessage] = useState<string | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  if (!user) {
    return null;
  }

  const handleLogout = () => {
    logout('Has cerrado sesión correctamente.');
    navigate('/login', { replace: true });
  };

  const handleVerifySession = async () => {
    setVerifyMessage(null);
    setVerifyError(null);
    try {
      const latest = await refreshProfile();
      setVerifyMessage(
        `Sesión verificada con el servidor para ${latest.nombreCompleto} (${getRolLabel(latest.rol)}).`
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/login', { replace: true });
        return;
      }
      setVerifyError(
        err instanceof Error ? err.message : 'No se pudo validar la sesión actual.'
      );
    }
  };

  return (
    <div className="dashboard-shell">
      <header className="topbar">
        <div className="topbar-brand">
          <span className="brand-dot" aria-hidden="true" />
          <strong>ComercialPOS</strong>
        </div>
        <div className="topbar-actions">
          <span className={`pill ${user.rol === 'ADMINISTRADOR' ? 'pill-admin' : 'pill-cashier'}`}>
            {getRolLabel(user.rol)}
          </span>
          <span className="topbar-user">{user.nombreCompleto}</span>
          <button type="button" className="btn btn-outline" onClick={handleLogout}>
            Cerrar sesión
          </button>
        </div>
      </header>

      <main className="dashboard-content">
        <section className="welcome-card">
          <span className="pill pill-success">Sesión autenticada</span>
          <h1>Bienvenido, {user.nombreCompleto}</h1>
          <p className="welcome-subtitle">
            Has iniciado sesión correctamente en <strong>ComercialPOS</strong>. Esta pantalla
            provisional confirma el acceso autenticado y el control por rol antes de habilitar los
            módulos comerciales.
          </p>

          <dl className="profile-grid">
            <div className="profile-item">
              <dt>Empleado</dt>
              <dd>{user.nombreCompleto}</dd>
            </div>
            <div className="profile-item">
              <dt>Usuario</dt>
              <dd>{user.username}</dd>
            </div>
            <div className="profile-item">
              <dt>Rol</dt>
              <dd>{getRolLabel(user.rol)}</dd>
            </div>
            <div className="profile-item">
              <dt>Estado de cuenta</dt>
              <dd>{user.activo ? 'Activa' : 'Inactiva'}</dd>
            </div>
          </dl>

          {verifyMessage && (
            <div className="alert alert-success" role="status">
              {verifyMessage}
            </div>
          )}
          {verifyError && (
            <div className="alert alert-error" role="alert">
              {verifyError}
            </div>
          )}

          <div className="action-row">
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleVerifySession}
              disabled={isVerifying}
            >
              {isVerifying ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  <span>Consultando /api/auth/me...</span>
                </>
              ) : (
                'Validar sesión con el servidor'
              )}
            </button>

            {hasRole('ADMINISTRADOR') && (
              <Link to="/admin" className="btn btn-secondary">
                Área de Encargado de tienda
              </Link>
            )}

            <button type="button" className="btn btn-outline" onClick={handleLogout}>
              Cerrar sesión
            </button>
          </div>

          <p className="security-note">
            La sesión JWT se conserva exclusivamente en memoria RAM durante esta vista. Si recargas
            el navegador, el sistema solicitará iniciar sesión nuevamente.
          </p>
        </section>
      </main>
    </div>
  );
}

