import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { EditarEmpleadoModal } from '../components/EditarEmpleadoModal';
import { EstadoEmpleadoModal } from '../components/EstadoEmpleadoModal';
import { RestablecerPasswordModal } from '../components/RestablecerPasswordModal';
import { ApiError } from '../services/apiClient';
import {
  BCRYPT_MAX_UTF8_BYTES,
  crearEmpleado,
  formatUsuarioError,
  getUtf8ByteLength,
  listarUsuarios,
  validatePasswordForBCrypt,
} from '../services/usuarioService';
import { getRolLabel, getRolePillClass } from '../types/auth';
import type { RolEmpleado, UsuarioItem } from '../types/usuario';

const USERNAME_PATTERN = /^[a-zA-Z0-9._-]+$/;
const POLL_INTERVAL_MS = 5000;
const FOCUS_DEBOUNCE_MS = 350;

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

  // Control de secuencia y cancelacion para refresco en vivo sin sobrescribir respuestas ni formularios
  const requestSeqRef = useRef(0);
  const activeAbortRef = useRef<AbortController | null>(null);
  const lastFocusRefreshRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);

  // Estado del formulario de creacion (conservado intacto durante refrescos automaticos)
  const [nombreCompleto, setNombreCompleto] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rol, setRol] = useState<RolEmpleado>('CAJERO');
  const [showPassword, setShowPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Modales independientes por empleado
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

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    setFormError(null);
    setSuccessMessage(null);

    const trimmedNombre = nombreCompleto.trim().replace(/\s+/g, ' ');
    const trimmedUser = username.trim();

    if (trimmedNombre.length < 2 || trimmedNombre.length > 120) {
      setFormError('El nombre completo es obligatorio (entre 2 y 120 caracteres).');
      return;
    }
    if (trimmedUser.length < 3 || trimmedUser.length > 50 || !USERNAME_PATTERN.test(trimmedUser)) {
      setFormError(
        'El usuario es obligatorio (3 a 50 caracteres; solo letras, números, punto, guion o guion bajo).'
      );
      return;
    }
    const pwdError = validatePasswordForBCrypt(password);
    if (pwdError) {
      setFormError(pwdError);
      return;
    }
    if (rol !== 'CAJERO' && rol !== 'ENCARGADO_INVENTARIO') {
      setFormError('Selecciona un rol válido para el empleado.');
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await crearEmpleado({
        nombreCompleto: trimmedNombre,
        username: trimmedUser,
        password,
        rol,
      });

      // Limpiar inmediatamente la contraseña y el formulario tras el registro exitoso
      setPassword('');
      setShowPassword(false);
      setNombreCompleto('');
      setUsername('');
      setRol('CAJERO');
      setSuccessMessage(
        `Empleado ${created.nombreCompleto} (${created.username}) registrado como ${getRolLabel(created.rol)}.`
      );

      // Actualizar listado desde el servidor sin recargar la aplicacion
      await cargarUsuarios(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setPassword('');
        navigate('/login', { replace: true });
        return;
      }
      setFormError(formatUsuarioError(err));
    } finally {
      setIsSubmitting(false);
    }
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

  const createPwdBytes = getUtf8ByteLength(password);

  return (
    <div className="panel-page">
      <div className="page-header-row">
        <div className="page-header">
          <span className="pill pill-admin">Administración de personal</span>
          <h2>Gestión de empleados</h2>
          <p className="welcome-subtitle">
            Registra cuentas operativas, edita nombres, activa o desactiva accesos y restablece
            contraseñas temporales sin eliminar registros históricos.
          </p>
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
        </div>
      </div>

      <div className="empleados-grid">
        <section className="panel-card" aria-labelledby="form-empleado-titulo">
          <h2 id="form-empleado-titulo">Registrar nuevo empleado</h2>
          <p className="panel-description">
            Solo se pueden asignar los roles operativos <strong>Cajero</strong> o{' '}
            <strong>Encargado de inventario</strong>.
          </p>

          {formError && (
            <div className="alert alert-error" role="alert">
              {formError}
            </div>
          )}

          {successMessage && (
            <div className="alert alert-success" role="status">
              {successMessage}
            </div>
          )}

          <form onSubmit={handleSubmit} className="login-form" noValidate>
            <div className="field-group">
              <label htmlFor="emp-nombre">Nombre completo</label>
              <input
                id="emp-nombre"
                name="nombreCompleto"
                type="text"
                placeholder="Ej. María Fernanda López"
                value={nombreCompleto}
                onChange={(e) => setNombreCompleto(e.target.value)}
                disabled={isSubmitting}
                maxLength={120}
                required
              />
            </div>

            <div className="field-group">
              <label htmlFor="emp-username">Nombre de usuario</label>
              <input
                id="emp-username"
                name="username"
                type="text"
                autoComplete="off"
                placeholder="Ej. maria.cajera"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={isSubmitting}
                maxLength={50}
                required
              />
              <span className="field-hint">
                3 a 50 caracteres (letras, números, punto, guion o guion bajo).
              </span>
            </div>

            <div className="field-group">
              <label htmlFor="emp-password">Contraseña inicial</label>
              <div className="password-input-wrapper">
                <input
                  id="emp-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Mínimo 8 caracteres"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={isSubmitting}
                  maxLength={72}
                  required
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword((prev) => !prev)}
                  disabled={isSubmitting}
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                  title={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                >
                  {showPassword ? (
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                      <line x1="1" y1="1" x2="23" y2="23" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  )}
                </button>
              </div>
              <span className="field-hint">
                Mínimo 8 caracteres · {createPwdBytes}/{BCRYPT_MAX_UTF8_BYTES} bytes UTF-8.
              </span>
            </div>

            <div className="field-group">
              <label htmlFor="emp-rol">Rol del empleado</label>
              <select
                id="emp-rol"
                name="rol"
                className="select-input"
                value={rol}
                onChange={(e) => setRol(e.target.value as RolEmpleado)}
                disabled={isSubmitting}
                required
              >
                <option value="CAJERO">Cajero</option>
                <option value="ENCARGADO_INVENTARIO">Encargado de inventario</option>
              </select>
            </div>

            <button type="submit" className="btn btn-primary btn-full" disabled={isSubmitting}>
              {isSubmitting ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  <span>Registrando empleado...</span>
                </>
              ) : (
                'Crear cuenta de empleado'
              )}
            </button>
          </form>
        </section>

        <section className="panel-card" aria-labelledby="lista-empleados-titulo">
          <div className="panel-header-row">
            <div>
              <h2 id="lista-empleados-titulo">Cuentas registradas</h2>
              <p className="panel-description">
                {usuarios.length}{' '}
                {usuarios.length === 1 ? 'usuario registrado' : 'usuarios registrados'} · La cuenta
                de Gerente / Dueño permanece protegida.
              </p>
            </div>
          </div>

          {actionSuccessMessage && (
            <div className="alert alert-success" role="status">
              {actionSuccessMessage}
            </div>
          )}

          {listError && (
            <div className="alert alert-error" role="alert">
              {listError}
            </div>
          )}

          {isInitialLoading && usuarios.length === 0 ? (
            <p className="empty-state">Cargando cuentas registradas...</p>
          ) : usuarios.length === 0 ? (
            <p className="empty-state">No hay cuentas registradas todavía.</p>
          ) : (
            <div className="table-responsive">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Nombre completo</th>
                    <th>Usuario</th>
                    <th>Rol</th>
                    <th>Estado</th>
                    <th>Registro</th>
                    <th>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {usuarios.map((item) => {
                    const isAdminAccount = item.rol === 'ADMINISTRADOR';
                    return (
                      <tr key={item.id}>
                        <td>
                          <strong>{item.nombreCompleto}</strong>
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
                        <td className="date-cell">{formatDate(item.creadoEn)}</td>
                        <td>
                          {isAdminAccount ? (
                            <span className="pill pill-muted">Cuenta protegida</span>
                          ) : (
                            <div className="table-actions-group">
                              <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                onClick={() => {
                                  setActionSuccessMessage(null);
                                  setEditingEmpleado(item);
                                }}
                              >
                                Editar
                              </button>
                              <button
                                type="button"
                                className={`btn btn-sm ${
                                  item.activo ? 'btn-danger-outline' : 'btn-primary'
                                }`}
                                onClick={() => {
                                  setActionSuccessMessage(null);
                                  setStatusEmpleado(item);
                                }}
                              >
                                {item.activo ? 'Desactivar' : 'Reactivar'}
                              </button>
                              <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                onClick={() => {
                                  setActionSuccessMessage(null);
                                  setPasswordEmpleado(item);
                                }}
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
      </div>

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
