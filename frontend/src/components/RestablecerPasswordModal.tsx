import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../services/apiClient';
import {
  BCRYPT_MAX_UTF8_BYTES,
  formatUsuarioError,
  getUtf8ByteLength,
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

  const empleadoId = empleado?.id ?? null;
  const isDirty = nuevaPassword.length > 0 || confirmarPassword.length > 0;
  const utf8Bytes = getUtf8ByteLength(nuevaPassword);

  const clearSensitiveFields = useCallback(() => {
    setNuevaPassword('');
    setConfirmarPassword('');
    setShowPassword(false);
    setShowConfirm(false);
    setFormError(null);
  }, []);

  const requestClose = useCallback(() => {
    if (isSaving) return;
    if (isDirty) {
      const ok = window.confirm(
        'Tienes una contraseña temporal escrita sin guardar. ¿Deseas descartarla y cerrar?'
      );
      if (!ok) return;
    }
    clearSensitiveFields();
    onClose();
  }, [clearSensitiveFields, isDirty, isSaving, onClose]);

  useEffect(() => {
    if (!empleado) return;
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
        requestClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [empleado, requestClose]);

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
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          requestClose();
        }
      }}
    >
      <div
        className="modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-reset-pwd-titulo"
      >
        <div className="modal-header">
          <div className="modal-title-group">
            <div className="modal-meta-row">
              <span className={getRolePillClass(empleado.rol)}>{getRolLabel(empleado.rol)}</span>
              <span className="pill pill-muted">@{empleado.username}</span>
            </div>
            <h2 id="modal-reset-pwd-titulo">Restablecer contraseña temporal</h2>
            <p className="modal-subtitle">
              Empleado: <strong>{empleado.nombreCompleto}</strong>
            </p>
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

        <div className="modal-body">
          <div className="alert alert-warning" role="status">
            <strong>Aviso de seguridad:</strong> La contraseña anterior dejará de funcionar de
            inmediato para nuevos inicios de sesión. Sin embargo, el restablecimiento{' '}
            <strong>no revoca automáticamente</strong> un JWT ya emitido mientras el empleado siga
            activo; si necesitas cortar una sesión abierta al instante, desactiva temporalmente la
            cuenta.
          </div>

          {formError && (
            <div className="alert alert-error" role="alert">
              {formError}
            </div>
          )}

          <form onSubmit={handleSubmit} className="login-form" noValidate>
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
                Mínimo 8 caracteres y máximo {BCRYPT_MAX_UTF8_BYTES} bytes UTF-8 ({utf8Bytes}/
                {BCRYPT_MAX_UTF8_BYTES} bytes). Se almacena con hash BCrypt y nunca se conserva en el
                navegador.
              </span>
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

            <div className="action-row">
              <button type="submit" className="btn btn-primary" disabled={isSaving}>
                {isSaving ? (
                  <>
                    <span className="spinner" aria-hidden="true" />
                    <span>Actualizando contraseña...</span>
                  </>
                ) : (
                  'Establecer nueva contraseña'
                )}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={requestClose}
                disabled={isSaving}
              >
                Cancelar
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

