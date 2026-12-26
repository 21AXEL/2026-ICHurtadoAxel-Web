import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../services/apiClient';
import { actualizarEmpleado, formatUsuarioError } from '../services/usuarioService';
import { getRolLabel, getRolePillClass } from '../types/auth';
import type { UsuarioItem } from '../types/usuario';

interface EditarEmpleadoModalProps {
  empleado: UsuarioItem | null;
  onClose: () => void;
  onUpdated: (updated: UsuarioItem) => void;
}

export function EditarEmpleadoModal({
  empleado,
  onClose,
  onUpdated,
}: EditarEmpleadoModalProps) {
  const navigate = useNavigate();
  const nombreInputRef = useRef<HTMLInputElement | null>(null);

  const [nombreCompleto, setNombreCompleto] = useState('');
  const [initialNombre, setInitialNombre] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const empleadoId = empleado?.id ?? null;
  const isDirty = empleado !== null && nombreCompleto !== initialNombre;

  const requestClose = useCallback(() => {
    if (isSaving) return;
    if (isDirty) {
      const ok = window.confirm(
        'Tienes cambios sin guardar en el nombre del empleado. ¿Deseas descartarlos?'
      );
      if (!ok) return;
    }
    onClose();
  }, [isDirty, isSaving, onClose]);

  useEffect(() => {
    if (!empleado) return;
    setNombreCompleto(empleado.nombreCompleto);
    setInitialNombre(empleado.nombreCompleto);
    setFormError(null);
    const timer = window.setTimeout(() => {
      nombreInputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
    // Solo reiniciar el formulario cuando cambia el ID seleccionado (nunca ante refrescos en vivo)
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
    const normalized = nombreCompleto.trim().replace(/\s+/g, ' ');
    if (normalized.length < 2 || normalized.length > 120) {
      setFormError('El nombre completo es obligatorio (entre 2 y 120 caracteres).');
      return;
    }

    setIsSaving(true);
    try {
      const updated = await actualizarEmpleado(empleado.id, { nombreCompleto: normalized });
      onUpdated(updated);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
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
        aria-labelledby="modal-editar-emp-titulo"
      >
        <div className="modal-header">
          <div className="modal-title-group">
            <div className="modal-meta-row">
              <span className={getRolePillClass(empleado.rol)}>{getRolLabel(empleado.rol)}</span>
              <span className={`pill ${empleado.activo ? 'pill-success' : 'pill-danger'}`}>
                {empleado.activo ? 'Activo' : 'Inactivo'}
              </span>
            </div>
            <h2 id="modal-editar-emp-titulo">Editar empleado</h2>
            <p className="modal-subtitle">
              Solo se actualiza el nombre visible. El usuario, el rol y los registros históricos se
              conservan sin cambios.
            </p>
          </div>
          <div className="modal-header-actions">
            <button
              type="button"
              className="modal-close-btn"
              onClick={requestClose}
              disabled={isSaving}
              aria-label="Cerrar ventana de edición"
              title="Cerrar"
            >
              ✕
            </button>
          </div>
        </div>

        <div className="modal-body">
          {formError && (
            <div className="alert alert-error" role="alert">
              {formError}
            </div>
          )}

          <dl className="caja-detail-grid">
            <div className="caja-detail-item">
              <dt>Usuario (solo lectura)</dt>
              <dd>
                <code>{empleado.username}</code>
              </dd>
            </div>
            <div className="caja-detail-item">
              <dt>Rol asignado (solo lectura)</dt>
              <dd>{getRolLabel(empleado.rol)}</dd>
            </div>
          </dl>

          <form onSubmit={handleSubmit} className="login-form" noValidate>
            <div className="field-group">
              <label htmlFor="edit-emp-nombre">Nombre completo</label>
              <input
                ref={nombreInputRef}
                id="edit-emp-nombre"
                type="text"
                maxLength={120}
                value={nombreCompleto}
                onChange={(e) => setNombreCompleto(e.target.value)}
                disabled={isSaving}
                required
              />
              <span className="field-hint">Entre 2 y 120 caracteres.</span>
            </div>

            <div className="action-row">
              <button type="submit" className="btn btn-primary" disabled={isSaving}>
                {isSaving ? (
                  <>
                    <span className="spinner" aria-hidden="true" />
                    <span>Guardando...</span>
                  </>
                ) : (
                  'Guardar cambios'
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

