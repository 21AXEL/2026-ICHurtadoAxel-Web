import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ConfirmDiscardChangesModal } from './ConfirmDiscardChangesModal';
import { ApiError } from '../services/apiClient';
import {
  crearEmpleado,
  formatUsuarioError,
  validatePasswordForBCrypt,
} from '../services/usuarioService';
import type { RolEmpleado, UsuarioItem } from '../types/usuario';

const USERNAME_PATTERN = /^[a-zA-Z0-9._-]+$/;

interface NuevoEmpleadoModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (created: UsuarioItem) => void;
}

export function NuevoEmpleadoModal({ isOpen, onClose, onCreated }: NuevoEmpleadoModalProps) {
  const navigate = useNavigate();
  const nombreInputRef = useRef<HTMLInputElement | null>(null);

  const [nombreCompleto, setNombreCompleto] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rol, setRol] = useState<RolEmpleado>('CAJERO');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isDiscardModalOpen, setIsDiscardModalOpen] = useState(false);

  const isDirty =
    nombreCompleto.trim().length > 0 ||
    username.trim().length > 0 ||
    password.length > 0 ||
    rol !== 'CAJERO';

  const resetFormState = useCallback(() => {
    setNombreCompleto('');
    setUsername('');
    setPassword('');
    setRol('CAJERO');
    setShowPassword(false);
    setFormError(null);
    setIsDiscardModalOpen(false);
  }, []);

  const requestClose = useCallback(() => {
    if (isSubmitting) return;
    if (isDirty) {
      setIsDiscardModalOpen(true);
      return;
    }
    resetFormState();
    onClose();
  }, [isDirty, isSubmitting, onClose, resetFormState]);

  const handleConfirmDiscard = useCallback(() => {
    resetFormState();
    onClose();
  }, [onClose, resetFormState]);

  useEffect(() => {
    if (!isOpen) {
      resetFormState();
      return;
    }
    resetFormState();
    const timer = window.setTimeout(() => {
      nombreInputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [isOpen, resetFormState]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (isDiscardModalOpen) return;
        requestClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isDiscardModalOpen, isOpen, requestClose]);

  if (!isOpen) {
    return null;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    setFormError(null);

    const trimmedNombre = nombreCompleto.trim().replace(/\s+/g, ' ');
    const trimmedUser = username.trim();

    if (trimmedNombre.length < 2 || trimmedNombre.length > 120) {
      setFormError('El nombre completo es obligatorio (entre 2 y 120 caracteres).');
      return;
    }
    if (
      trimmedUser.length < 3 ||
      trimmedUser.length > 50 ||
      !USERNAME_PATTERN.test(trimmedUser)
    ) {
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

      resetFormState();
      onCreated(created);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        resetFormState();
        onClose();
        navigate('/login', { replace: true });
        return;
      }
      setFormError(formatUsuarioError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <div
        className="modal-backdrop"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            requestClose();
          }
        }}
      >
        <div
          className="modal-dialog emp-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-nuevo-emp-titulo"
        >
          <div className="modal-header mc-modal-header-compact">
            <div className="modal-title-group">
              <h2 id="modal-nuevo-emp-titulo">Nuevo empleado</h2>
            </div>
            <div className="modal-header-actions">
              <button
                type="button"
                className="modal-close-btn"
                onClick={requestClose}
                disabled={isSubmitting}
                aria-label="Cerrar ventana de nuevo empleado"
                title="Cerrar"
              >
                ✕
              </button>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="cat-modal-form" noValidate>
            <div className="mc-modal-body-compact">
              {formError && (
                <div className="alert alert-error" role="alert">
                  {formError}
                </div>
              )}

              <div className="field-group">
                <label htmlFor="emp-nombre">Nombre completo</label>
                <input
                  ref={nombreInputRef}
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
                      <svg
                        viewBox="0 0 24 24"
                        width="20"
                        height="20"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        aria-hidden="true"
                      >
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                        <line x1="1" y1="1" x2="23" y2="23" />
                      </svg>
                    ) : (
                      <svg
                        viewBox="0 0 24 24"
                        width="20"
                        height="20"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        aria-hidden="true"
                      >
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    )}
                  </button>
                </div>
                <span className="field-hint">Mínimo 8 caracteres.</span>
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
            </div>

            <div className="cat-modal-footer">
              <button
                type="button"
                className="btn btn-outline"
                onClick={requestClose}
                disabled={isSubmitting}
              >
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary" disabled={isSubmitting}>
                {isSubmitting ? (
                  <>
                    <span className="spinner" aria-hidden="true" />
                    <span>Creando...</span>
                  </>
                ) : (
                  'Crear empleado'
                )}
              </button>
            </div>
          </form>
        </div>
      </div>

      <ConfirmDiscardChangesModal
        isOpen={isDiscardModalOpen}
        title="¿Descartar los cambios?"
        description="Tienes datos sin guardar para el nuevo empleado. Si sales, el formulario se limpiará."
        keepEditingLabel="Seguir editando"
        discardLabel="Descartar cambios"
        onKeepEditing={() => setIsDiscardModalOpen(false)}
        onConfirmDiscard={handleConfirmDiscard}
      />
    </>
  );
}

