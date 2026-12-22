import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../services/apiClient';
import {
  formatClienteError,
  registrarCliente,
  validateClienteInput,
} from '../services/clienteService';
import type { ClienteItem } from '../types/cliente';

interface NuevoClienteModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (cliente: ClienteItem) => void;
}

export function NuevoClienteModal({ isOpen, onClose, onCreated }: NuevoClienteModalProps) {
  const navigate = useNavigate();
  const identificacionInputRef = useRef<HTMLInputElement | null>(null);

  const [identificacion, setIdentificacion] = useState('');
  const [nombreCompleto, setNombreCompleto] = useState('');
  const [telefono, setTelefono] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    const timer = window.setTimeout(() => {
      identificacionInputRef.current?.focus();
    }, 30);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) {
    return null;
  }

  const handleClose = () => {
    if (isSubmitting) return;
    onClose();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    setFormError(null);
    const { error, payload } = validateClienteInput({
      identificacion,
      nombreCompleto,
      telefono,
    });
    if (error || !payload) {
      setFormError(error ?? 'Verifica los datos ingresados.');
      return;
    }

    setIsSubmitting(true);
    try {
      const creado = await registrarCliente(payload);
      setIdentificacion('');
      setNombreCompleto('');
      setTelefono('');
      setFormError(null);
      onCreated(creado);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onClose();
        navigate('/login', { replace: true });
        return;
      }
      // Conservar los datos ingresados para que el cajero pueda corregir y reintentar
      setFormError(formatClienteError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleClose();
        }
      }}
    >
      <div
        className="modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-nuevo-cliente-titulo"
      >
        <div className="modal-header">
          <div className="modal-title-group">
            <div className="modal-meta-row">
              <span className="pill pill-cashier">Registro rápido</span>
            </div>
            <h2 id="modal-nuevo-cliente-titulo">Nuevo cliente</h2>
            <p className="modal-subtitle">
              Registra el comprador sin salir de la venta. Al guardar se seleccionará
              automáticamente conservando tu carrito y el efectivo ingresado.
            </p>
          </div>
          <div className="modal-header-actions">
            <button
              type="button"
              className="modal-close-btn"
              onClick={handleClose}
              disabled={isSubmitting}
              aria-label="Cerrar ventana de nuevo cliente"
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

          <form onSubmit={handleSubmit} className="login-form" noValidate>
            <div className="field-group">
              <label htmlFor="modal-cli-identificacion">Identificación (cédula, RUC o pasaporte)</label>
              <input
                ref={identificacionInputRef}
                id="modal-cli-identificacion"
                type="text"
                maxLength={20}
                placeholder="Ej. 0801234567"
                value={identificacion}
                onChange={(e) => setIdentificacion(e.target.value)}
                disabled={isSubmitting}
                autoComplete="off"
                required
              />
              <span className="field-hint">
                Entre 5 y 20 caracteres alfanuméricos o guiones (sin espacios). Debe ser única.
              </span>
            </div>

            <div className="field-group">
              <label htmlFor="modal-cli-nombre">Nombre completo</label>
              <input
                id="modal-cli-nombre"
                type="text"
                maxLength={150}
                placeholder="Ej. María Elena Quintero"
                value={nombreCompleto}
                onChange={(e) => setNombreCompleto(e.target.value)}
                disabled={isSubmitting}
                autoComplete="off"
                required
              />
            </div>

            <div className="field-group">
              <label htmlFor="modal-cli-telefono">Teléfono (opcional)</label>
              <input
                id="modal-cli-telefono"
                type="tel"
                maxLength={25}
                placeholder="Ej. 0991234567"
                value={telefono}
                onChange={(e) => setTelefono(e.target.value)}
                disabled={isSubmitting}
                autoComplete="off"
              />
            </div>

            <div className="action-row">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <>
                    <span className="spinner" aria-hidden="true" />
                    <span>Guardando cliente...</span>
                  </>
                ) : (
                  'Registrar y seleccionar'
                )}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={handleClose}
                disabled={isSubmitting}
              >
                Volver al cobro
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

