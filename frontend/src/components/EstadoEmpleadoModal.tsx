import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../services/apiClient';
import { cambiarEstadoEmpleado, formatUsuarioError } from '../services/usuarioService';
import { getRolLabel, getRolePillClass } from '../types/auth';
import type { UsuarioItem } from '../types/usuario';

interface EstadoEmpleadoModalProps {
  empleado: UsuarioItem | null;
  onClose: () => void;
  onStatusChanged: (updated: UsuarioItem) => void;
}

export function EstadoEmpleadoModal({
  empleado,
  onClose,
  onStatusChanged,
}: EstadoEmpleadoModalProps) {
  const navigate = useNavigate();

  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const empleadoId = empleado?.id ?? null;

  useEffect(() => {
    setError(null);
  }, [empleadoId]);

  useEffect(() => {
    if (!empleado) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSaving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [empleado, isSaving, onClose]);

  if (!empleado) {
    return null;
  }

  const targetActivo = !empleado.activo;
  const isDeactivating = !targetActivo;

  const handleConfirm = async () => {
    if (isSaving) return;
    setError(null);
    setIsSaving(true);
    try {
      const updated = await cambiarEstadoEmpleado(empleado.id, { activo: targetActivo });
      onStatusChanged(updated);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onClose();
        navigate('/login', { replace: true });
        return;
      }
      setError(formatUsuarioError(err));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSaving) {
          onClose();
        }
      }}
    >
      <div
        className="modal-dialog emp-modal-sm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-estado-emp-titulo"
      >
        <div className="modal-header mc-modal-header-compact">
          <div className="modal-title-group">
            <div className="modal-meta-row">
              <span className={getRolePillClass(empleado.rol)}>{getRolLabel(empleado.rol)}</span>
              <span className={`pill ${empleado.activo ? 'pill-success' : 'pill-danger'}`}>
                Estado actual: {empleado.activo ? 'Activo' : 'Inactivo'}
              </span>
            </div>
            <h2 id="modal-estado-emp-titulo">
              {isDeactivating ? 'Desactivar cuenta de empleado' : 'Reactivar cuenta de empleado'}
            </h2>
          </div>
          <div className="modal-header-actions">
            <button
              type="button"
              className="modal-close-btn"
              onClick={() => {
                if (!isSaving) onClose();
              }}
              disabled={isSaving}
              aria-label="Cerrar ventana"
              title="Cerrar"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="mc-modal-body-compact">
          {error && (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          )}

          <dl className="mc-review-grid">
            <div>
              <dt>Empleado</dt>
              <dd>{empleado.nombreCompleto}</dd>
            </div>
            <div>
              <dt>Usuario</dt>
              <dd>
                <code>@{empleado.username}</code>
              </dd>
            </div>
          </dl>

          {isDeactivating ? (
            <div className="alert alert-warning ps-compact-alert" role="status">
              <strong>Confirmación requerida:</strong> Al desactivar esta cuenta,{' '}
              <strong>{empleado.nombreCompleto}</strong> perderá inmediatamente el acceso al
              sistema: no podrá iniciar sesión y cualquier sesión abierta será rechazada en su
              siguiente solicitud. Los registros históricos se conservan y podrás reactivarla
              después.
              {empleado.rol === 'CAJERO' && (
                <>
                  {' '}
                  Si el cajero tiene una caja <strong>ABIERTA</strong>, primero deberá cerrarla
                  antes de desactivar la cuenta.
                </>
              )}
            </div>
          ) : (
            <div className="confirm-action-box" role="status">
              <strong>Reactivar acceso operativo</strong>
              <p>
                La cuenta <strong>@{empleado.username}</strong> volverá a estar{' '}
                <strong>Activa</strong> y podrá iniciar sesión nuevamente con su rol de{' '}
                <strong>{getRolLabel(empleado.rol)}</strong>.
              </p>
            </div>
          )}
        </div>

        <div className="cat-modal-footer">
          <button
            type="button"
            className="btn btn-outline"
            onClick={onClose}
            disabled={isSaving}
          >
            Cancelar
          </button>
          <button
            type="button"
            className={`btn ${isDeactivating ? 'btn-danger' : 'btn-primary'}`}
            onClick={() => void handleConfirm()}
            disabled={isSaving}
          >
            {isSaving ? (
              <>
                <span className="spinner" aria-hidden="true" />
                <span>{isDeactivating ? 'Desactivando...' : 'Reactivando...'}</span>
              </>
            ) : isDeactivating ? (
              'Confirmar desactivación'
            ) : (
              'Confirmar reactivación'
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
