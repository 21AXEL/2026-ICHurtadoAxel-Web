import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getHomeRouteForRole, getRolePanelTitle } from '../types/auth';

interface PendingModulePageProps {
  title: string;
  description: string;
}

export function PendingModulePage({ title, description }: PendingModulePageProps) {
  const { user } = useAuth();
  const homePath = user ? getHomeRouteForRole(user.rol) : '/login';
  const panelTitle = user ? getRolePanelTitle(user.rol) : 'ComercialPOS';

  return (
    <div className="panel-page">
      <section className="pending-card" aria-labelledby="pending-module-title">
        <span className="pill pill-muted">Módulo pendiente de implementación</span>
        <h2 id="pending-module-title">{title}</h2>
        <p className="pending-description">{description}</p>
        <p className="pending-note">
          Esta sección forma parte de <strong>{panelTitle}</strong> y se habilitará en las
          próximas fases de desarrollo.
        </p>
        <div className="action-row">
          <Link to={homePath} className="btn btn-primary btn-sm">
            Volver al inicio
          </Link>
        </div>
      </section>
    </div>
  );
}

