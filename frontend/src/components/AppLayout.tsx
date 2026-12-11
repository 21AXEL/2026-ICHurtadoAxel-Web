import { useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ROLE_NAV_ITEMS } from '../config/navigation';
import { useAuth } from '../context/AuthContext';
import { getRolLabel, getRolePanelTitle, getRolePillClass } from '../types/auth';

interface AppLayoutProps {
  children?: ReactNode;
}

export function AppLayout({ children }: AppLayoutProps) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  if (!user) {
    return null;
  }

  const navItems = ROLE_NAV_ITEMS[user.rol];
  const panelTitle = getRolePanelTitle(user.rol);
  const currentItem = navItems.find((item) => item.to === location.pathname);
  const sectionTitle = currentItem?.label ?? panelTitle;

  const handleLogout = async () => {
    setSidebarOpen(false);
    await logout('Has cerrado sesión correctamente.');
    navigate('/login', { replace: true });
  };

  return (
    <div className="app-shell">
      {sidebarOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside className={`app-sidebar ${sidebarOpen ? 'is-open' : ''}`} aria-label="Menú principal">
        <div className="sidebar-header">
          <div className="sidebar-brand">
            <span className="brand-dot" aria-hidden="true" />
            <div>
              <strong className="sidebar-brand-title">ComercialPOS</strong>
              <span className="sidebar-panel-subtitle">{panelTitle}</span>
            </div>
          </div>
          <button
            type="button"
            className="sidebar-close-btn"
            onClick={() => setSidebarOpen(false)}
            aria-label="Cerrar menú"
          >
            ✕
          </button>
        </div>

        <nav className="sidebar-nav">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `sidebar-link ${isActive ? 'is-active' : ''}`
              }
            >
              <span className="sidebar-link-label">{item.label}</span>
              {!item.implemented && (
                <span className="sidebar-tag">Pendiente</span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-user-card">
            <span className="sidebar-user-name">{user.nombreCompleto}</span>
            <span className="sidebar-user-role">{getRolLabel(user.rol)}</span>
          </div>
        </div>
      </aside>

      <div className="app-main">
        <header className="app-topbar">
          <div className="app-topbar-left">
            <button
              type="button"
              className="menu-toggle-btn"
              onClick={() => setSidebarOpen(true)}
              aria-label="Abrir menú de navegación"
            >
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>
            <div>
              <h1 className="app-topbar-title">{sectionTitle}</h1>
              <span className="app-topbar-subtitle">{panelTitle}</span>
            </div>
          </div>

          <div className="app-topbar-right">
            <div className="topbar-identity">
              <span className="topbar-user">{user.nombreCompleto}</span>
              <span className={getRolePillClass(user.rol)}>{getRolLabel(user.rol)}</span>
            </div>
            <button type="button" className="btn btn-outline btn-sm" onClick={handleLogout}>
              Cerrar sesión
            </button>
          </div>
        </header>

        <main className="app-content">{children ?? <Outlet />}</main>
      </div>
    </div>
  );
}

