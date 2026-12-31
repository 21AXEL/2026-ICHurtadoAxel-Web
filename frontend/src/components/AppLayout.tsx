import { useCallback, useEffect, useState, type FocusEvent, type MouseEvent, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ROLE_NAV_ITEMS } from '../config/navigation';
import { useAuth } from '../context/AuthContext';
import { getRolLabel, getRolePanelTitle, getRolePillClass } from '../types/auth';
import {
  getUserInitials,
  isMobileViewport,
  readSidebarCollapsedPreference,
  writeSidebarCollapsedPreference,
} from '../utils/sidebarPreference';
import { LogoutIcon, NavIcon, SidebarToggleIcon } from './NavIcons';

interface AppLayoutProps {
  children?: ReactNode;
}

interface FloatingTooltipState {
  label: string;
  top: number;
  left: number;
}

export function AppLayout({ children }: AppLayoutProps) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => readSidebarCollapsedPreference());
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? isMobileViewport(window.innerWidth) : false
  );
  const [tooltip, setTooltip] = useState<FloatingTooltipState | null>(null);

  // Cerrar drawer movil y tooltip al navegar a otra ruta
  useEffect(() => {
    setMobileDrawerOpen(false);
    setTooltip(null);
  }, [location.pathname]);

  // Detectar cambio de viewport entre movil y escritorio/tablet
  useEffect(() => {
    const handleResize = () => {
      const mobileNow = isMobileViewport(window.innerWidth);
      setIsMobile(mobileNow);
      if (!mobileNow) {
        setMobileDrawerOpen(false);
      }
      setTooltip(null);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Soporte de tecla Escape para cerrar drawer movil o tooltip activo
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileDrawerOpen(false);
        setTooltip(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const effectiveCollapsed = !isMobile && isCollapsed;

  const handleToggleCollapse = useCallback(() => {
    setTooltip(null);
    setIsCollapsed((prev) => {
      const next = !prev;
      writeSidebarCollapsedPreference(next);
      return next;
    });
  }, []);

  const showCollapsedTooltip = useCallback(
    (label: string, target: HTMLElement) => {
      if (!effectiveCollapsed) return;
      const rect = target.getBoundingClientRect();
      setTooltip({
        label,
        top: rect.top + rect.height / 2,
        left: rect.right + 10,
      });
    },
    [effectiveCollapsed]
  );

  const hideTooltip = useCallback(() => {
    setTooltip(null);
  }, []);

  if (!user) {
    return null;
  }

  const navItems = ROLE_NAV_ITEMS[user.rol];
  const panelTitle = getRolePanelTitle(user.rol);
  const currentItem = navItems.find((item) => item.to === location.pathname);
  const sectionTitle = currentItem?.label ?? panelTitle;
  const userInitials = getUserInitials(user.nombreCompleto);
  const roleLabel = getRolLabel(user.rol);

  const handleLogout = async () => {
    setMobileDrawerOpen(false);
    setTooltip(null);
    await logout('Has cerrado sesión correctamente.');
    navigate('/login', { replace: true });
  };

  return (
    <div className={`app-shell ${effectiveCollapsed ? 'is-sidebar-collapsed' : ''}`}>
      {mobileDrawerOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setMobileDrawerOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        id="comercialpos-sidebar"
        className={`app-sidebar ${effectiveCollapsed ? 'is-collapsed' : ''} ${
          mobileDrawerOpen ? 'is-open' : ''
        }`}
        aria-label="Menú principal"
      >
        <div className="sidebar-header">
          {effectiveCollapsed ? (
            <button
              type="button"
              className="sidebar-collapse-btn is-expand-only"
              onClick={handleToggleCollapse}
              onMouseEnter={(e: MouseEvent<HTMLButtonElement>) =>
                showCollapsedTooltip('Expandir menú', e.currentTarget)
              }
              onMouseLeave={hideTooltip}
              onFocus={(e: FocusEvent<HTMLButtonElement>) =>
                showCollapsedTooltip('Expandir menú', e.currentTarget)
              }
              onBlur={hideTooltip}
              aria-label="Expandir menú"
              aria-expanded={false}
              aria-controls="comercialpos-sidebar-nav"
            >
              <SidebarToggleIcon collapsed={true} />
            </button>
          ) : (
            <>
              <div className="sidebar-brand">
                <span className="sidebar-brand-mark" aria-hidden="true">
                  CP
                </span>
                <div className="sidebar-brand-text">
                  <strong className="sidebar-brand-title">ComercialPOS</strong>
                  <span className="sidebar-panel-subtitle">{panelTitle}</span>
                </div>
              </div>

              {!isMobile && (
                <button
                  type="button"
                  className="sidebar-collapse-btn"
                  onClick={handleToggleCollapse}
                  aria-label="Contraer menú"
                  aria-expanded={true}
                  aria-controls="comercialpos-sidebar-nav"
                  title="Contraer menú"
                >
                  <SidebarToggleIcon collapsed={false} />
                </button>
              )}

              <button
                type="button"
                className="sidebar-close-btn"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Cerrar menú de navegación"
              >
                ✕
              </button>
            </>
          )}
        </div>

        <nav id="comercialpos-sidebar-nav" className="sidebar-nav" onScroll={hideTooltip}>
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => {
                setMobileDrawerOpen(false);
                setTooltip(null);
              }}
              onMouseEnter={(e: MouseEvent<HTMLAnchorElement>) =>
                showCollapsedTooltip(item.label, e.currentTarget)
              }
              onMouseLeave={hideTooltip}
              onFocus={(e: FocusEvent<HTMLAnchorElement>) =>
                showCollapsedTooltip(item.label, e.currentTarget)
              }
              onBlur={hideTooltip}
              aria-label={effectiveCollapsed ? item.label : undefined}
              className={({ isActive }) => `sidebar-link ${isActive ? 'is-active' : ''}`}
            >
              <span className="sidebar-link-icon">
                <NavIcon name={item.icon} size={19} />
              </span>
              {!effectiveCollapsed && (
                <>
                  <span className="sidebar-link-label">{item.label}</span>
                  {!item.implemented && <span className="sidebar-tag">Pendiente</span>}
                </>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div
            className="sidebar-user-card"
            onMouseEnter={(e: MouseEvent<HTMLDivElement>) =>
              showCollapsedTooltip(`${user.nombreCompleto} · ${roleLabel}`, e.currentTarget)
            }
            onMouseLeave={hideTooltip}
          >
            <span className="sidebar-user-avatar" aria-hidden="true">
              {userInitials}
            </span>
            {!effectiveCollapsed && (
              <div className="sidebar-user-info">
                <span className="sidebar-user-name">{user.nombreCompleto}</span>
                <span className="sidebar-user-role">{roleLabel}</span>
              </div>
            )}
          </div>

          <button
            type="button"
            className="sidebar-logout-btn"
            onClick={() => void handleLogout()}
            onMouseEnter={(e: MouseEvent<HTMLButtonElement>) =>
              showCollapsedTooltip('Cerrar sesión', e.currentTarget)
            }
            onMouseLeave={hideTooltip}
            onFocus={(e: FocusEvent<HTMLButtonElement>) =>
              showCollapsedTooltip('Cerrar sesión', e.currentTarget)
            }
            onBlur={hideTooltip}
            aria-label="Cerrar sesión"
          >
            <span className="sidebar-link-icon">
              <LogoutIcon size={18} />
            </span>
            {!effectiveCollapsed && <span>Cerrar sesión</span>}
          </button>
        </div>
      </aside>

      {effectiveCollapsed && tooltip && (
        <div
          role="tooltip"
          className="sidebar-floating-tooltip"
          style={{ top: `${tooltip.top}px`, left: `${tooltip.left}px` }}
        >
          {tooltip.label}
        </div>
      )}

      <div className="app-main">
        <header className="app-topbar">
          <div className="app-topbar-left">
            <button
              type="button"
              className="menu-toggle-btn"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Abrir menú de navegación"
              aria-expanded={mobileDrawerOpen}
              aria-controls="comercialpos-sidebar"
            >
              <svg
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>

            <div className="app-topbar-heading">
              <h1 className="app-topbar-title">{sectionTitle}</h1>
              <span className="app-topbar-subtitle">{panelTitle}</span>
            </div>
          </div>

          <div className="app-topbar-right">
            <div className="topbar-identity">
              <span className="topbar-user">{user.nombreCompleto}</span>
              <span className={getRolePillClass(user.rol)}>{roleLabel}</span>
            </div>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => void handleLogout()}
            >
              Cerrar sesión
            </button>
          </div>
        </header>

        <main className="app-content">{children ?? <Outlet />}</main>
      </div>
    </div>
  );
}
