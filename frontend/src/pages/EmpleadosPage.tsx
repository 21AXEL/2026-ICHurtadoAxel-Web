import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { EditarEmpleadoModal } from '../components/EditarEmpleadoModal';
import { EstadoEmpleadoModal } from '../components/EstadoEmpleadoModal';
import { NuevoEmpleadoModal } from '../components/NuevoEmpleadoModal';
import { RestablecerPasswordModal } from '../components/RestablecerPasswordModal';
import { ApiError } from '../services/apiClient';
import { formatUsuarioError, listarUsuarios } from '../services/usuarioService';
import { getRolLabel, getRolePillClass, type RolUsuario } from '../types/auth';
import type { UsuarioItem } from '../types/usuario';

const POLL_INTERVAL_MS = 5000;
const FOCUS_DEBOUNCE_MS = 350;

type EstadoFilter = 'TODOS' | 'ACTIVOS' | 'INACTIVOS';
type RolFilter = 'TODOS' | RolUsuario;

function formatDate(isoDate: string): string {
  try {
    return new Intl.DateTimeFormat('es-EC', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'America/Guayaquil',
    }).format(new Date(isoDate));
  } catch {
    return isoDate;
  }
}

function formatTime(date: Date | null): string {
  if (!date) return '—';
  return new Intl.DateTimeFormat('es-EC', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'America/Guayaquil',
  }).format(date);
}

export function EmpleadosPage() {
  const navigate = useNavigate();

  const [usuarios, setUsuarios] = useState<UsuarioItem[]>([]);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);
  const [actionSuccessMessage, setActionSuccessMessage] = useState<string | null>(null);

  // Filtros ligeros sobre el listado cargado
  const [searchTerm, setSearchTerm] = useState('');
  const [rolFilter, setRolFilter] = useState<RolFilter>('TODOS');
  const [estadoFilter, setEstadoFilter] = useState<EstadoFilter>('TODOS');

  // Control de secuencia y cancelacion para refresco en vivo sin sobrescribir respuestas ni modales
  const requestSeqRef = useRef(0);
  const activeAbortRef = useRef<AbortController | null>(null);
  const lastFocusRefreshRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);

  // Modales mutuamente excluyentes (nunca anidados)
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [editingEmpleado, setEditingEmpleado] = useState<UsuarioItem | null>(null);
  const [statusEmpleado, setStatusEmpleado] = useState<UsuarioItem | null>(null);
  const [passwordEmpleado, setPasswordEmpleado] = useState<UsuarioItem | null>(null);

  const cargarUsuarios = useCallback(
    async (background = false) => {
      activeAbortRef.current?.abort();
      const controller = new AbortController();
      activeAbortRef.current = controller;

      const seq = ++requestSeqRef.current;

      if (!background && !hasLoadedOnceRef.current) {
        setIsInitialLoading(true);
      } else {
        setIsRefreshing(true);
      }

      try {
        const data = await listarUsuarios(controller.signal);
        if (seq !== requestSeqRef.current) {
          return;
        }
        hasLoadedOnceRef.current = true;
        setUsuarios(data);
        setListError(null);
        setLastUpdatedAt(new Date());
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        if (seq !== requestSeqRef.current) {
          return;
        }
        if (err instanceof ApiError && err.status === 401) {
          navigate('/login', { replace: true });
          return;
        }
        setListError(formatUsuarioError(err));
      } finally {
        if (seq === requestSeqRef.current) {
          setIsInitialLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [navigate]
  );

  useEffect(() => {
    void cargarUsuarios(false);
    return () => {
      activeAbortRef.current?.abort();
    };
  }, [cargarUsuarios]);

  useEffect(() => {
    const triggerVisibleRefresh = () => {
      if (document.visibilityState !== 'visible') {
        return;
      }
      const now = Date.now();
      if (now - lastFocusRefreshRef.current < FOCUS_DEBOUNCE_MS) {
        return;
      }
      lastFocusRefreshRef.current = now;
      void cargarUsuarios(true);
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void cargarUsuarios(true);
      }
    }, POLL_INTERVAL_MS);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        triggerVisibleRefresh();
      }
    };

    const handleWindowFocus = () => {
      triggerVisibleRefresh();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleWindowFocus);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, [cargarUsuarios]);

  const activosCount = useMemo(
    () => usuarios.filter((item) => item.activo).length,
    [usuarios]
  );
  const inactivosCount = usuarios.length - activosCount;

  const hasActiveFilters =
    searchTerm.trim().length > 0 || rolFilter !== 'TODOS' || estadoFilter !== 'TODOS';

  const usuariosFiltrados = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return usuarios.filter((item) => {
      if (rolFilter !== 'TODOS' && item.rol !== rolFilter) {
        return false;
      }
      if (estadoFilter === 'ACTIVOS' && !item.activo) {
        return false;
      }
      if (estadoFilter === 'INACTIVOS' && item.activo) {
        return false;
      }
      if (
        query.length > 0 &&
        !item.nombreCompleto.toLowerCase().includes(query) &&
        !item.username.toLowerCase().includes(query)
      ) {
        return false;
      }
      return true;
    });
  }, [estadoFilter, rolFilter, searchTerm, usuarios]);

  const closeAllModals = () => {
    setIsCreateModalOpen(false);
    setEditingEmpleado(null);
    setStatusEmpleado(null);
    setPasswordEmpleado(null);
  };

  const openCreateModal = () => {
    closeAllModals();
    setActionSuccessMessage(null);
    setIsCreateModalOpen(true);
  };

  const openEditModal = (item: UsuarioItem) => {
    closeAllModals();
    setActionSuccessMessage(null);
    setEditingEmpleado(item);
  };

  const openStatusModal = (item: UsuarioItem) => {
    closeAllModals();
    setActionSuccessMessage(null);
    setStatusEmpleado(item);
  };

  const openPasswordModal = (item: UsuarioItem) => {
    closeAllModals();
    setActionSuccessMessage(null);
    setPasswordEmpleado(item);
  };

  const handleEmpleadoCreated = (created: UsuarioItem) => {
    setIsCreateModalOpen(false);
    setActionSuccessMessage(
      `Empleado ${created.nombreCompleto} (@${created.username}) registrado como ${getRolLabel(created.rol)}.`
    );
    void cargarUsuarios(true);
  };

  const handleEmpleadoUpdated = (updated: UsuarioItem) => {
    setEditingEmpleado(null);
    setActionSuccessMessage(
      `Nombre actualizado correctamente: ${updated.nombreCompleto} (@${updated.username}).`
    );
    void cargarUsuarios(true);
  };

  const handleEmpleadoStatusChanged = (updated: UsuarioItem) => {
    setStatusEmpleado(null);
    setActionSuccessMessage(
      updated.activo
        ? `Cuenta de ${updated.nombreCompleto} (@${updated.username}) reactivada correctamente.`
        : `Cuenta de ${updated.nombreCompleto} (@${updated.username}) desactivada. Ya no podrá iniciar sesión ni operar.`
    );
    void cargarUsuarios(true);
  };

  const handleEmpleadoPasswordReset = (updated: UsuarioItem) => {
    setPasswordEmpleado(null);
    setActionSuccessMessage(
      `Contraseña temporal restablecida para ${updated.nombreCompleto} (@${updated.username}). Comparte la nueva clave de forma segura.`
    );
    void cargarUsuarios(true);
  };

  return (
    <div className="panel-page mc-page">
      <div className="page-header-row mc-top-bar">
        <div className="mc-header-left">
          <div className="page-header">
            <h2>Gestión de empleados</h2>
          </div>
        </div>

        <div className="live-status-bar">
          <span
            className="live-indicator"
            title="Actualización automática cada 5 segundos cuando esta pestaña está visible"
          >
            <span className={`live-dot ${isRefreshing ? 'is-syncing' : ''}`} aria-hidden="true" />
            <span>En vivo · {formatTime(lastUpdatedAt)}</span>
          </span>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => void cargarUsuarios(true)}
            disabled={isRefreshing}
          >
            {isRefreshing ? 'Actualizando...' : 'Actualizar'}
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={openCreateModal}>
            + Nuevo empleado
          </button>
        </div>
      </div>

      {actionSuccessMessage && (
        <div className="alert alert-success mc-closed-banner" role="status">
          <span>{actionSuccessMessage}</span>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setActionSuccessMessage(null)}
          >
            Cerrar
          </button>
        </div>
      )}

      <section className="panel-card avc-panel" aria-labelledby="lista-empleados-titulo">
        <div className="avc-panel-head">
          <h3 id="lista-empleados-titulo">Cuentas registradas ({usuarios.length})</h3>
          {usuarios.length > 0 && (
            <div className="avc-summary-pills">
              <span className="avc-summary-chip">
                Activos: <strong>{activosCount}</strong>
              </span>
              {inactivosCount > 0 && (
                <span className="avc-summary-chip">
                  Inactivos: <strong>{inactivosCount}</strong>
                </span>
              )}
              {hasActiveFilters && (
                <span className="avc-summary-chip">
                  Mostrando: <strong>{usuariosFiltrados.length}</strong>
                </span>
              )}
            </div>
          )}
        </div>

        <div className="emp-filter-bar">
          <div className="emp-search-wrap">
            <svg
              className="ps-search-icon"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="search"
              className="search-input emp-search-input"
              aria-label="Buscar empleado"
              placeholder="Buscar por nombre o usuario..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <select
            aria-label="Filtrar por rol"
            className="select-input emp-filter-select"
            value={rolFilter}
            onChange={(e) => setRolFilter(e.target.value as RolFilter)}
          >
            <option value="TODOS">Todos los roles</option>
            <option value="ADMINISTRADOR">Gerente / Dueño</option>
            <option value="CAJERO">Cajero</option>
            <option value="ENCARGADO_INVENTARIO">Encargado de inventario</option>
          </select>

          <select
            aria-label="Filtrar por estado"
            className="select-input emp-filter-select"
            value={estadoFilter}
            onChange={(e) => setEstadoFilter(e.target.value as EstadoFilter)}
          >
            <option value="TODOS">Todos los estados</option>
            <option value="ACTIVOS">Activos</option>
            <option value="INACTIVOS">Inactivos</option>
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                setSearchTerm('');
                setRolFilter('TODOS');
                setEstadoFilter('TODOS');
              }}
            >
              Limpiar
            </button>
          )}
        </div>

        {listError && (
          <div className="alert alert-error" role="alert">
            {listError}
          </div>
        )}

        {isInitialLoading && usuarios.length === 0 ? (
          <p className="empty-state">Cargando cuentas registradas...</p>
        ) : usuarios.length === 0 ? (
          <p className="empty-state">No hay cuentas registradas todavía.</p>
        ) : usuariosFiltrados.length === 0 ? (
          <p className="empty-state">
            No se encontraron cuentas que coincidan con los filtros actuales.
          </p>
        ) : (
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Nombre</th>
                  <th>Usuario</th>
                  <th>Rol</th>
                  <th>Estado</th>
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {usuariosFiltrados.map((item) => {
                  const isAdminAccount = item.rol === 'ADMINISTRADOR';
                  return (
                    <tr key={item.id}>
                      <td>
                        <div className="emp-name-cell">
                          <strong>{item.nombreCompleto}</strong>
                          <span className="avc-inline-meta">
                            Alta: {formatDate(item.creadoEn)}
                          </span>
                        </div>
                      </td>
                      <td>
                        <code>{item.username}</code>
                      </td>
                      <td>
                        <span className={getRolePillClass(item.rol)}>
                          {getRolLabel(item.rol)}
                        </span>
                      </td>
                      <td>
                        <span className={`pill ${item.activo ? 'pill-success' : 'pill-danger'}`}>
                          {item.activo ? 'Activo' : 'Inactivo'}
                        </span>
                      </td>
                      <td>
                        {isAdminAccount ? (
                          <span className="pill pill-muted">Cuenta protegida</span>
                        ) : (
                          <div className="table-actions-group">
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => openEditModal(item)}
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              className={`btn btn-sm ${
                                item.activo ? 'btn-danger-outline' : 'btn-primary'
                              }`}
                              onClick={() => openStatusModal(item)}
                            >
                              {item.activo ? 'Desactivar' : 'Reactivar'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => openPasswordModal(item)}
                            >
                              Contraseña
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <NuevoEmpleadoModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onCreated={handleEmpleadoCreated}
      />

      <EditarEmpleadoModal
        empleado={editingEmpleado}
        onClose={() => setEditingEmpleado(null)}
        onUpdated={handleEmpleadoUpdated}
      />

      <EstadoEmpleadoModal
        empleado={statusEmpleado}
        onClose={() => setStatusEmpleado(null)}
        onStatusChanged={handleEmpleadoStatusChanged}
      />

      <RestablecerPasswordModal
        empleado={passwordEmpleado}
        onClose={() => setPasswordEmpleado(null)}
        onPasswordReset={handleEmpleadoPasswordReset}
      />
    </div>
  );
}
