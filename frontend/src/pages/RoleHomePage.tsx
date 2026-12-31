import { Link } from 'react-router-dom';
import { ROLE_NAV_ITEMS, ROLE_WELCOME_DESCRIPTIONS } from '../config/navigation';
import { useAuth } from '../context/AuthContext';
import { getRolLabel, getRolePanelTitle, getRolePillClass } from '../types/auth';

export function RoleHomePage() {
  const { user } = useAuth();

  if (!user) {
    return null;
  }

  const panelTitle = getRolePanelTitle(user.rol);
  const modules = ROLE_NAV_ITEMS[user.rol].filter((item) => !item.end);

  return (
    <div className="panel-page">
      <section className="hero-banner">
        <div className="hero-banner-text">
          <span className={getRolePillClass(user.rol)}>{panelTitle}</span>
          <h2>Hola, {user.nombreCompleto}</h2>
          <p>{ROLE_WELCOME_DESCRIPTIONS[user.rol]}</p>
        </div>
        <dl className="hero-identity-box">
          <div>
            <dt>Usuario</dt>
            <dd>{user.username}</dd>
          </div>
          <div>
            <dt>Rol asignado</dt>
            <dd>{getRolLabel(user.rol)}</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="modulos-disponibles-titulo">
        <div className="section-heading">
          <h3 id="modulos-disponibles-titulo">Accesos rápidos</h3>
        </div>

        <div className="module-grid">
          {modules.map((item) => (
            <Link key={item.to} to={item.to} className="module-card">
              <div className="module-card-header">
                <h4>{item.label}</h4>
                {!item.implemented && <span className="pill pill-muted">Pendiente</span>}
              </div>
              <p>{item.description}</p>
              <span className="module-card-cta">
                {item.implemented ? 'Abrir →' : 'Ver estado →'}
              </span>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

