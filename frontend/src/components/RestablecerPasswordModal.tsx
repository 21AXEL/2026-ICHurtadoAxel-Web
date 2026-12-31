import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ConfirmDiscardChangesModal } from './ConfirmDiscardChangesModal';
import { ApiError } from '../services/apiClient';
import {
  formatUsuarioError,
  restablecerPasswordEmpleado,
  validatePasswordForBCrypt,
} from '../services/usuarioService';
import { getRolLabel, getRolePillClass } from '../types/auth';
import type { UsuarioItem } from '../types/usuario';

interface RestablecerPasswordModalProps {
  empleado: UsuarioItem | null;
  onClose: () => void;
  onPasswordReset: (updated: UsuarioItem) => void;
}

export function RestablecerPasswordModal({
  empleado,
  onClose,
  onPasswordReset,
}: RestablecerPasswordModalProps) {
  const navigate = useNavigate();
  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  const [nuevaPassword, setNuevaPassword] = useState('');
  const [confirmarPassword, setConfirmarPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isDiscardModalOpen, setIsDiscardModalOpen] = useState(false);

  const empleadoId = empleado?.id ?? null;
  const isDirty = nuevaPassword.length > 0 || confirmarPassword.length > 0;

  const clearSensitiveFields = useCallback(() => {
    setNuevaPassword('');
    setConfirmarPassword('');
    setShowPassword(false);
    setShowConfirm(false);
    setFormError(null);
    setIsDiscardModalOpen(false);
  }, []);

  const requestClose = useCallback(() => {
    if (isSaving) return;
    if (isDirty) {
      setIsDiscardModalOpen(true);
      return;
    }
    clearSensitiveFields();
    onClose();
  }, [clearSensitiveFields, isDirty, isSaving, onClose]);

  const handleConfirmDiscard = useCallback(() => {
    clearSensitiveFields();
    onClose();
  }, [clearSensitiveFields, onClose]);

  useEffect(() => {
    if (!empleado) {
      clearSensitiveFields();
      return;
    }
    clearSensitiveFields();
    const timer = window.setTimeout(() => {
      passwordInputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
    // Solo reiniciar cuando cambia el empleado seleccionado
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [empleadoId]);

  useEffect(() => {
    if (!empleado) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (isDiscardModalOpen) return;
        requestClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [empleado, isDiscardModalOpen, requestClose]);

  if (!empleado) {
    return null;
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSaving) return;

    setFormError(null);

    const passwordError = validatePasswordForBCrypt(nuevaPassword);
    if (passwordError) {
      setFormError(passwordError);
      return;
    }

    if (nuevaPassword !== confirmarPassword) {
      setFormError('Las contraseñas ingresadas no coinciden.');
      return;
    }

    setIsSaving(true);
    try {
      const updated = await restablecerPasswordEmpleado(empleado.id, { nuevaPassword });
      clearSensitiveFields();
      onPasswordReset(updated);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearSensitiveFields();
        onClose();
        navigate('/login', { replace: true });
        return;
      }
      setFormError(formatUsuarioError(err));
    } finally {
      setIsSaving(false);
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
          aria-labelledby="modal-reset-pwd-titulo"
        >
          <div className="modal-header mc-modal-header-compact">
            <div className="modal-title-group">
              <div className="modal-meta-row">
                <span className={getRolePillClass(empleado.rol)}>{getRolLabel(empleado.rol)}</span>
                <span className="pill pill-muted">@{empleado.username}</span>
              </div>
              <h2 id="modal-reset-pwd-titulo">Restablecer contraseña temporal</h2>
            </div>
            <div className="modal-header-actions">
              <button
                type="button"
                className="modal-close-btn"
                onClick={requestClose}
                disabled={isSaving}
                aria-label="Cerrar ventana de restablecimiento"
                title="Cerrar"
              >
                ✕
              </button>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="cat-modal-form" noValidate>
            <div className="mc-modal-body-compact">
              <div className="emp-identity-bar">
                <span>Empleado:</span>
                <strong>{empleado.nombreCompleto}</strong>
              </div>

              <div className="alert alert-warning ps-compact-alert" role="status">
                <strong>Aviso de seguridad:</strong> La contraseña anterior dejará de funcionar en
                nuevos inicios de sesión. Si el empleado tiene una sesión abierta, desactiva
                temporalmente la cuenta para cortar su acceso de inmediato.
              </div>

              {formError && (
                <div className="alert alert-error" role="alert">
                  {formError}
                </div>
              )}

              <div className="field-group">
                <label htmlFor="reset-pwd-nueva">Nueva contraseña temporal</label>
                <div className="password-input-wrapper">
                  <input
                    ref={passwordInputRef}
                    id="reset-pwd-nueva"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Mínimo 8 caracteres"
                    value={nuevaPassword}
                    onChange={(e) => setNuevaPassword(e.target.value)}
                    disabled={isSaving}
                    maxLength={72}
                    required
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() => setShowPassword((prev) => !prev)}
                    disabled={isSaving}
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
                <label htmlFor="reset-pwd-confirmar">Confirmar nueva contraseña</label>
                <div className="password-input-wrapper">
                  <input
                    id="reset-pwd-confirmar"
                    type={showConfirm ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Repite la nueva contraseña"
                    value={confirmarPassword}
                    onChange={(e) => setConfirmarPassword(e.target.value)}
                    disabled={isSaving}
                    maxLength={72}
                    required
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() => setShowConfirm((prev) => !prev)}
                    disabled={isSaving}
                    aria-label={showConfirm ? 'Ocultar confirmación' : 'Mostrar confirmación'}
                    title={showConfirm ? 'Ocultar confirmación' : 'Mostrar confirmación'}
                  >
                    {showConfirm ? (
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
              </div>
            </div>

            <div className="cat-modal-footer">
              <button
                type="button"
                className="btn btn-outline"
                onClick={requestClose}
                disabled={isSaving}
              >
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary" disabled={isSaving}>
                {isSaving ? (
                  <>
                    <span className="spinner" aria-hidden="true" />
                    <span>Actualizando contraseña...</span>
                  </>
                ) : (
                  'Guardar contraseña'
                )}
              </button>
            </div>
          </form>
        </div>
      </div>

      <ConfirmDiscardChangesModal
        isOpen={isDiscardModalOpen}
        title="¿Descartar la contraseña escrita?"
        description="Tienes una contraseña temporal escrita sin guardar. Si sales, se limpiarán los campos."
        keepEditingLabel="Seguir editando"
        discardLabel="Descartar cambios"
        onKeepEditing={() => setIsDiscardModalOpen(false)}
        onConfirmDiscard={handleConfirmDiscard}
      />
    </>
  );
}
