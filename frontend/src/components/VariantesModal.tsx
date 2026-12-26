import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../services/apiClient';
import { actualizarVariante, crearVariante } from '../services/catalogoService';
import type { ProductoItem, VarianteItem } from '../types/catalogo';
import { classifyProduct, formatUsd, isAtributoEstandar } from '../utils/productPresentation';

const SKU_PATTERN = /^[a-zA-Z0-9._/-]+$/;

interface FormSnapshot {
  sku: string;
  atributo: string;
  precioMinorista: string;
  precioMayorista: string;
  activo: boolean;
}

const EMPTY_SNAPSHOT: FormSnapshot = {
  sku: '',
  atributo: '',
  precioMinorista: '',
  precioMayorista: '',
  activo: true,
};

function formatVarianteError(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.status) {
      case 400:
        return err.message || 'Verifica los datos ingresados en el formulario.';
      case 401:
        return 'Tu sesión ha expirado o no es válida. Inicia sesión nuevamente.';
      case 403:
        return 'No tienes permisos de Gerente / Dueño para modificar variantes.';
      case 404:
        return err.message || 'El producto o la variante solicitada no existe.';
      case 409:
        return err.message || 'Ya existe una variante registrada con ese SKU.';
      default:
        return err.message || 'No se pudo completar la operación.';
    }
  }
  return 'No se pudo completar la operación. Intenta nuevamente.';
}

interface VariantesModalProps {
  producto: ProductoItem | null;
  openCreateOnOpen?: boolean;
  onClose: () => void;
  onVarianteSaved: () => Promise<void>;
}

export function VariantesModal({
  producto,
  openCreateOnOpen = false,
  onClose,
  onVarianteSaved,
}: VariantesModalProps) {
  const navigate = useNavigate();

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const skuInputRef = useRef<HTMLInputElement | null>(null);
  const newButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [editingVarianteId, setEditingVarianteId] = useState<number | null>(null);
  const [varSku, setVarSku] = useState('');
  const [varAtributo, setVarAtributo] = useState('');
  const [varPrecioMinorista, setVarPrecioMinorista] = useState('');
  const [varPrecioMayorista, setVarPrecioMayorista] = useState('');
  const [varActivo, setVarActivo] = useState(true);
  const [initialSnapshot, setInitialSnapshot] = useState<FormSnapshot>(EMPTY_SNAPSHOT);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const isOpen = producto !== null;
  const productoId = producto?.id ?? null;

  const hasUnsavedChanges = useMemo(() => {
    if (!showForm) return false;
    return (
      varSku !== initialSnapshot.sku ||
      varAtributo !== initialSnapshot.atributo ||
      varPrecioMinorista !== initialSnapshot.precioMinorista ||
      varPrecioMayorista !== initialSnapshot.precioMayorista ||
      varActivo !== initialSnapshot.activo
    );
  }, [showForm, varSku, varAtributo, varPrecioMinorista, varPrecioMayorista, varActivo, initialSnapshot]);

  const confirmDiscardIfDirty = useCallback((): boolean => {
    if (!hasUnsavedChanges) return true;
    return window.confirm(
      'Tienes cambios sin guardar en el formulario de variante. ¿Deseas descartarlos?'
    );
  }, [hasUnsavedChanges]);

  const requestCloseModal = useCallback(() => {
    if (isSaving) return;
    if (!confirmDiscardIfDirty()) return;
    onClose();
  }, [confirmDiscardIfDirty, isSaving, onClose]);

  // Reiniciar estado interno cuando se abre otro producto en el modal
  useEffect(() => {
    if (!isOpen) return;
    setEditingVarianteId(null);
    setVarSku('');
    setVarAtributo('');
    setVarPrecioMinorista('');
    setVarPrecioMayorista('');
    setVarActivo(true);
    setInitialSnapshot(EMPTY_SNAPSHOT);
    setFormError(null);
    setSuccessMessage(null);
    setShowForm(openCreateOnOpen);
    if (openCreateOnOpen) {
      window.setTimeout(() => skuInputRef.current?.focus(), 35);
    }
  }, [isOpen, productoId, openCreateOnOpen]);

  // Bloqueo de scroll del fondo, gestion de foco y cierre con tecla Escape
  useEffect(() => {
    if (!isOpen) return;

    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      dialogRef.current?.focus();
    }, 20);

    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      previousFocusRef.current?.focus();
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        requestCloseModal();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, requestCloseModal]);

  if (!producto) {
    return null;
  }

  const productKind = classifyProduct(producto.variantes);

  const modalHeaderBadge =
    productKind === 'sin_variantes'
      ? { text: 'Sin precio configurado', className: 'pill pill-warning' }
      : productKind === 'simple'
        ? { text: 'Producto simple', className: 'pill pill-simple' }
        : productKind === 'unica_opcion'
          ? { text: '1 opción registrada', className: 'pill pill-admin' }
          : {
              text: `${producto.variantes.length} opciones comerciales`,
              className: 'pill pill-info',
            };

  const modalHeaderSubtitle =
    productKind === 'sin_variantes'
      ? 'Este producto aún no tiene variantes registradas y no está listo para vender. Configura su primera variante con SKU y precios.'
      : productKind === 'simple'
        ? 'Actualmente es un producto simple (presentación Estándar). Puedes actualizar su SKU y precios o añadir nuevas opciones comerciales.'
        : productKind === 'unica_opcion'
          ? 'Producto con una única opción registrada. Puedes editarla directamente o añadir más opciones cuando las necesites.'
          : 'Administra cada opción comercial de forma individual sin afectar a las demás. El stock se consulta aquí en modo solo lectura.';

  const newVariantButtonLabel =
    productKind === 'sin_variantes'
      ? '+ Agregar primera variante'
      : productKind === 'simple'
        ? '+ Agregar opción'
        : '+ Nueva variante';

  const openCreateForm = () => {
    setEditingVarianteId(null);
    setVarSku('');
    setVarAtributo('');
    setVarPrecioMinorista('');
    setVarPrecioMayorista('');
    setVarActivo(true);
    setInitialSnapshot(EMPTY_SNAPSHOT);
    setFormError(null);
    setSuccessMessage(null);
    setShowForm(true);
    window.setTimeout(() => skuInputRef.current?.focus(), 20);
  };

  const openEditForm = (variante: VarianteItem) => {
    const snap: FormSnapshot = {
      sku: variante.sku,
      atributo: variante.atributo,
      precioMinorista: String(variante.precioMinorista),
      precioMayorista: String(variante.precioMayorista),
      activo: variante.activo,
    };
    setEditingVarianteId(variante.id);
    setVarSku(snap.sku);
    setVarAtributo(snap.atributo);
    setVarPrecioMinorista(snap.precioMinorista);
    setVarPrecioMayorista(snap.precioMayorista);
    setVarActivo(snap.activo);
    setInitialSnapshot(snap);
    setFormError(null);
    setSuccessMessage(null);
    setShowForm(true);
    window.setTimeout(() => skuInputRef.current?.focus(), 20);
  };

  const resetFormAndReturnToList = () => {
    setEditingVarianteId(null);
    setVarSku('');
    setVarAtributo('');
    setVarPrecioMinorista('');
    setVarPrecioMayorista('');
    setVarActivo(true);
    setInitialSnapshot(EMPTY_SNAPSHOT);
    setFormError(null);
    setShowForm(false);
    window.setTimeout(() => {
      if (newButtonRef.current) {
        newButtonRef.current.focus();
      } else {
        dialogRef.current?.focus();
      }
    }, 20);
  };

  const handleBackToList = () => {
    if (isSaving) return;
    if (!confirmDiscardIfDirty()) return;
    resetFormAndReturnToList();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSaving) return;

    setFormError(null);
    setSuccessMessage(null);

    const sku = varSku.trim();
    if (sku.length < 2 || sku.length > 60 || !SKU_PATTERN.test(sku)) {
      setFormError(
        'El SKU es obligatorio (2 a 60 caracteres: letras, números, punto, guion, guion bajo o barra).'
      );
      return;
    }

    const minorista = Number(varPrecioMinorista);
    const mayorista = Number(varPrecioMayorista);
    if (!Number.isFinite(minorista) || minorista <= 0) {
      setFormError('El precio minorista debe ser un monto mayor a 0.');
      return;
    }
    if (!Number.isFinite(mayorista) || mayorista <= 0) {
      setFormError('El precio mayorista debe ser un monto mayor a 0.');
      return;
    }
    if (Number(mayorista.toFixed(2)) > Number(minorista.toFixed(2))) {
      setFormError('El precio mayorista no puede ser superior al precio minorista.');
      return;
    }

    const atributo = varAtributo.trim();
    if (atributo.length > 120) {
      setFormError('El atributo no puede superar 120 caracteres.');
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        sku,
        atributo: atributo || undefined,
        precioMinorista: Number(minorista.toFixed(2)),
        precioMayorista: Number(mayorista.toFixed(2)),
        activo: editingVarianteId !== null ? varActivo : true,
      };

      if (editingVarianteId !== null) {
        const updated = await actualizarVariante(editingVarianteId, payload);
        setSuccessMessage(`Variante ${updated.sku} actualizada correctamente (stock sin cambios).`);
      } else {
        const created = await crearVariante(producto.id, payload);
        setSuccessMessage(
          `Variante ${created.sku} (${created.atributo}) registrada con stock inicial en 0.`
        );
      }

      resetFormAndReturnToList();
      await onVarianteSaved();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onClose();
        navigate('/login', { replace: true });
        return;
      }
      setFormError(formatVarianteError(err));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          requestCloseModal();
        }
      }}
    >
      <div
        ref={dialogRef}
        className="modal-dialog modal-dialog-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-variantes-titulo"
        tabIndex={-1}
      >
        <header className="modal-header">
          <div className="modal-title-group">
            <div className="modal-meta-row">
              <span className="pill pill-muted">{producto.categoriaNombre}</span>
              <span className={modalHeaderBadge.className}>{modalHeaderBadge.text}</span>
              {producto.cantidadMinimaMayorista !== null ? (
                <span className="pill pill-info">
                  Mayorista desde {producto.cantidadMinimaMayorista} u.
                </span>
              ) : (
                <span className="pill pill-muted">Solo minorista</span>
              )}
            </div>
            <h2 id="modal-variantes-titulo">{producto.nombre}</h2>
            <p className="modal-subtitle">{modalHeaderSubtitle}</p>
          </div>

          <div className="modal-header-actions">
            {!showForm && (
              <button
                ref={newButtonRef}
                type="button"
                className="btn btn-primary btn-sm"
                onClick={openCreateForm}
                disabled={isSaving}
              >
                {newVariantButtonLabel}
              </button>
            )}
            <button
              type="button"
              className="modal-close-btn"
              onClick={requestCloseModal}
              disabled={isSaving}
              aria-label="Cerrar ventana de variantes"
              title="Cerrar (Esc)"
            >
              ✕
            </button>
          </div>
        </header>

        <div className="modal-body">
          {showForm ? (
            <section className="modal-form-card" aria-labelledby="modal-form-variante-titulo">
              <div className="modal-back-bar">
                <button
                  type="button"
                  className="btn btn-outline btn-sm modal-back-btn"
                  onClick={handleBackToList}
                  disabled={isSaving}
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="16"
                    height="16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <line x1="19" y1="12" x2="5" y2="12" />
                    <polyline points="12 19 5 12 12 5" />
                  </svg>
                  <span>Volver a variantes</span>
                </button>
                <h3 id="modal-form-variante-titulo" className="subpanel-title">
                  {editingVarianteId !== null ? 'Editar variante' : 'Nueva variante'}
                </h3>
              </div>

              {formError && (
                <div className="alert alert-error" role="alert">
                  {formError}
                </div>
              )}

              <form onSubmit={handleSubmit} className="login-form" noValidate>
                <div className="modal-form-grid">
                  <div className="field-group">
                    <label htmlFor="modal-var-sku">SKU único</label>
                    <input
                      ref={skuInputRef}
                      id="modal-var-sku"
                      type="text"
                      placeholder="Ej. VENT-16-BLA, ZAP-39-NEG o JUG-001"
                      value={varSku}
                      onChange={(e) => setVarSku(e.target.value)}
                      disabled={isSaving}
                      maxLength={60}
                      required
                    />
                  </div>

                  <div className="field-group">
                    <label htmlFor="modal-var-atributo">
                      Opción / presentación (opcional para producto simple)
                    </label>
                    <input
                      id="modal-var-atributo"
                      type="text"
                      placeholder="Ej. 16 pulgadas / Blanco, Negro / Talla 39, 500 ml..."
                      value={varAtributo}
                      onChange={(e) => setVarAtributo(e.target.value)}
                      disabled={isSaving}
                      maxLength={120}
                    />
                    <span className="field-hint">
                      Si se deja vacío, se registrará automáticamente como «Estándar» (producto
                      simple).
                    </span>
                  </div>

                  <div className="field-group">
                    <label htmlFor="modal-var-minorista">Precio minorista (USD)</label>
                    <input
                      id="modal-var-minorista"
                      type="number"
                      step="0.01"
                      min="0.01"
                      placeholder="0.00"
                      value={varPrecioMinorista}
                      onChange={(e) => setVarPrecioMinorista(e.target.value)}
                      disabled={isSaving}
                      required
                    />
                  </div>

                  <div className="field-group">
                    <label htmlFor="modal-var-mayorista">Precio mayorista (USD)</label>
                    <input
                      id="modal-var-mayorista"
                      type="number"
                      step="0.01"
                      min="0.01"
                      placeholder="0.00"
                      value={varPrecioMayorista}
                      onChange={(e) => setVarPrecioMayorista(e.target.value)}
                      disabled={isSaving}
                      required
                    />
                  </div>
                </div>

                {editingVarianteId !== null && (
                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={varActivo}
                      onChange={(e) => setVarActivo(e.target.checked)}
                      disabled={isSaving}
                    />
                    <span>Variante activa</span>
                  </label>
                )}

                <div className="readonly-stock-note">
                  El stock inicial siempre inicia en <strong>0</strong> y no puede modificarse desde
                  el catálogo.
                </div>

                <div className="action-row">
                  <button type="submit" className="btn btn-primary" disabled={isSaving}>
                    {isSaving ? (
                      <>
                        <span className="spinner" aria-hidden="true" />
                        <span>Guardando...</span>
                      </>
                    ) : editingVarianteId !== null ? (
                      'Guardar cambios'
                    ) : (
                      'Guardar variante'
                    )}
                  </button>
                </div>
              </form>
            </section>
          ) : (
            <section aria-labelledby="modal-lista-variantes-titulo">
              {successMessage && (
                <div className="alert alert-success" role="status" style={{ marginBottom: '1rem' }}>
                  {successMessage}
                </div>
              )}

              <div className="panel-header-row modal-list-header">
                <h3 id="modal-lista-variantes-titulo" className="subpanel-title">
                  Variantes registradas ({producto.variantes.length})
                </h3>
              </div>

              {producto.variantes.length === 0 ? (
                <p className="empty-state">
                  <strong>Sin precio configurado.</strong> Este producto todavía no tiene variantes
                  registradas y no está listo para vender. Pulsa{' '}
                  <strong>+ Agregar primera variante</strong> para definir su SKU y precios.
                </p>
              ) : (
                <div className="table-responsive">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>SKU</th>
                        <th>Opción / presentación</th>
                        <th>Minorista</th>
                        <th>Mayorista</th>
                        <th>Stock físico</th>
                        <th>Reservado</th>
                        <th>Disponible</th>
                        <th>Estado</th>
                        <th>Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {producto.variantes.map((v) => (
                        <tr key={v.id}>
                          <td>
                            <code>{v.sku}</code>
                          </td>
                          <td>
                            {isAtributoEstandar(v.atributo) ? (
                              <span className="pill pill-simple">Estándar</span>
                            ) : (
                              <strong>{v.atributo}</strong>
                            )}
                          </td>
                          <td>{formatUsd(v.precioMinorista)}</td>
                          <td>{formatUsd(v.precioMayorista)}</td>
                          <td>
                            <span className="stock-readonly">{v.stockFisico}</span>
                          </td>
                          <td>
                            <span className="stock-readonly">{v.stockReservado}</span>
                          </td>
                          <td>
                            <span
                              className={`stock-readonly ${
                                v.stockDisponible > 0 ? 'stock-available' : 'stock-empty'
                              }`}
                            >
                              {v.stockDisponible}
                            </span>
                          </td>
                          <td>
                            <span className={`pill ${v.activo ? 'pill-success' : 'pill-muted'}`}>
                              {v.activo ? 'Activa' : 'Inactiva'}
                            </span>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => openEditForm(v)}
                            >
                              Editar
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
