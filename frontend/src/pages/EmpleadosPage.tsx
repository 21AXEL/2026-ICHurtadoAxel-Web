import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../services/apiClient';
import { crearEmpleado, listarUsuarios } from '../services/usuarioService';
import { getRolLabel, getRolePillClass } from '../types/auth';
import type { RolEmpleado, UsuarioItem } from '../types/usuario';

const USERNAME_PATTERN = /^[a-zA-Z0-9._-]+$/;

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

function formatApiError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 400) {
      return err.message || 'Verifica los datos ingresados en el formulario.';
    }
    if (err.status === 401) {
      return 'Tu sesión ha expirado o no es válida. Inicia sesión nuevamente.';
    }
    if (err.status === 403) {
      return 'No tienes permisos de Gerente / Dueño para gestionar empleados.';
    }
    if (err.status === 409) {
      return err.message || 'El nombre de usuario ya está registrado. Elige otro.';
    }
    return err.message;
  }
  return 'No se pudo completar la operación. Intenta nuevamente.';
}

export function EmpleadosPage() {
  const navigate = useNavigate();

  const [usuarios, setUsuarios] = useState<UsuarioItem[]>([]);
  const [isLoadingList, setIsLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const [nombreCompleto, setNombreCompleto] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rol, setRol] = useState<RolEmpleado>('CAJERO');
  const [showPassword, setShowPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const cargarUsuarios = useCallback(async () => {
    setIsLoadingList(true);
    setListError(null);
    try {
      const data = await listarUsuarios();
      setUsuarios(data);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/login', { replace: true });
        return;
      }
      setListError(formatApiError(err));
    } finally {
      setIsLoadingList(false);
    }
  }, [navigate]);

  useEffect(() => {
    void cargarUsuarios();
  }, [cargarUsuarios]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    setFormError(null);
    setSuccessMessage(null);

    const trimmedNombre = nombreCompleto.trim();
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
    if (password.length < 8 || password.length > 72) {
      setFormError('La contraseña inicial debe tener entre 8 y 72 caracteres.');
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
      await cargarUsuarios();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setPassword('');
        navigate('/login', { replace: true });
        return;
      }
      setFormError(formatApiError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="panel-page">
      <div className="page-header">
        <div>
          <span className="pill pill-admin">Administración de personal</span>
          <h2>Gestión de empleados</h2>
          <p className="welcome-subtitle">
            Registra cuentas de acceso para el personal de tienda y consulta los usuarios activos.
          </p>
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
                  {usuarios.length} {usuarios.length === 1 ? 'usuario registrado' : 'usuarios registrados'}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => void cargarUsuarios()}
                disabled={isLoadingList}
              >
                {isLoadingList ? 'Actualizando...' : 'Actualizar'}
              </button>
            </div>

            {listError && (
              <div className="alert alert-error" role="alert">
                {listError}
              </div>
            )}

            {isLoadingList && usuarios.length === 0 ? (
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
                    </tr>
                  </thead>
                  <tbody>
                    {usuarios.map((item) => (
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
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
      </div>
    </div>
  );
}

