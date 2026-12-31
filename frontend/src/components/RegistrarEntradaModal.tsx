import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ConfirmDiscardChangesModal } from './ConfirmDiscardChangesModal';
import { formatInventarioError } from '../hooks/useExistenciasLive';
import { ApiError } from '../services/apiClient';
import { listarExistencias, registrarEntradaInventario } from '../services/inventarioService';
import type { EntradaInventarioResult, ExistenciaVarianteItem } from '../types/inventario';
import { isAtributoEstandar } from '../utils/productPresentation';

interface RegistrarEntradaModalProps {
  isOpen: boolean;
  variantes: ExistenciaVarianteItem[];
  initialVarianteId: number | null;
  onClose: () => void;
  onEntryRegistered: (result: EntradaInventarioResult) => Promise<void>;
  onStockRefreshed?: () => Promise<void>;
  onGoToHistory?: () => void;
}

type ModalStep = 'form' | 'confirm';

function isAmbiguousNetworkError(err: unknown): boolean {
  if (err instanceof ApiError) {
    return err.status === 0 || err.status === 408 || err.status === 502 || err.status === 504;
  }
  return err instanceof TypeError;
}

export function RegistrarEntradaModal({
  isOpen,
  variantes,
  initialVarianteId,
  onClose,
  onEntryRegistered,
  onStockRefreshed,
  onGoToHistory,
}: RegistrarEntradaModalProps) {
  const navigate = useNavigate();
  const cantidadInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const submitLockRef = useRef(false);

  const [selectedVarianteId, setSelectedVarianteId] = useState<number | null>(initialVarianteId);
  const [variantSearch, setVariantSearch] = useState('');
  const [cantidad, setCantidad] = useState('');
  const [observacion, setObservacion] = useState('');

  const [step, setStep] = useState<ModalStep>('form');
  const [verifiedVariante, setVerifiedVariante] = useState<ExistenciaVarianteItem | null>(null);
  const [stockChangedNotice, setStockChangedNotice] = useState<string | null>(null);

  const [isCheckingStock, setIsCheckingStock] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [ambiguousError, setAmbiguousError] = useState<string | null>(null);
  const [isDiscardModalOpen, setIsDiscardModalOpen] = useState(false);

  const variantesActivas = useMemo(
    () => variantes.filter((v) => v.varianteActiva && v.productoActivo),
    [variantes]
  );

  const filteredVariantes = useMemo(() => {
    const q = variantSearch.trim().toLowerCase();
    if (!q) return variantesActivas;
    return variantesActivas.filter(
      (v) =>
        v.sku.toLowerCase().includes(q) ||
        v.productoNombre.toLowerCase().includes(q) ||
        v.atributo.toLowerCase().includes(q) ||
        v.categoriaNombre.toLowerCase().includes(q)
    );
  }, [variantSearch, variantesActivas]);

  const liveSelectedVariante = useMemo(
    () => variantesActivas.find((v) => v.varianteId === selectedVarianteId) ?? null,
    [selectedVarianteId, variantesActivas]
  );

  const activeVariante =
    step === 'confirm' && verifiedVariante ? verifiedVariante : liveSelectedVariante;

  const trimmedCantidad = cantidad.trim();
  const isStrictPositiveInt = /^\d+$/.test(trimmedCantidad) && Number(trimmedCantidad) >= 1;
  const parsedCantidad = isStrictPositiveInt ? Number(trimmedCantidad) : null;

  const isBusy = isCheckingStock || isSubmitting;

  const isDirty =
    !ambiguousError &&
    (cantidad.trim().length > 0 ||
      observacion.trim().length > 0 ||
      (initialVarianteId === null && selectedVarianteId !== null));

  const resetModalState = useCallback(
    (nextVarianteId: number | null) => {
      submitLockRef.current = false;
      setSelectedVarianteId(nextVarianteId);
      setVariantSearch('');
      setCantidad('');
      setObservacion('');
      setStep('form');
      setVerifiedVariante(null);
      setStockChangedNotice(null);
      setIsCheckingStock(false);
      setIsSubmitting(false);
      setFormError(null);
      setAmbiguousError(null);
      setIsDiscardModalOpen(false);
    },
    []
  );

  const requestClose = useCallback(() => {
    if (isBusy) return;
    if (isDirty) {
      setIsDiscardModalOpen(true);
      return;
    }
    resetModalState(null);
    onClose();
  }, [isBusy, isDirty, onClose, resetModalState]);

  const handleConfirmDiscard = useCallback(() => {
    resetModalState(null);
    onClose();
  }, [onClose, resetModalState]);

  useEffect(() => {
    if (!isOpen) {
      resetModalState(null);
      return;
    }
    resetModalState(initialVarianteId);
    const timer = window.setTimeout(() => {
      if (initialVarianteId !== null) {
        cantidadInputRef.current?.focus();
      } else {
        searchInputRef.current?.focus();
      }
    }, 30);
    return () => window.clearTimeout(timer);
  }, [initialVarianteId, isOpen, resetModalState]);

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

  const validateBeforeVerify = (): {
    variante: ExistenciaVarianteItem;
    qty: number;
    obs: string;
  } | null => {
    if (!liveSelectedVariante) {
      setFormError('Selecciona una variante activa para registrar la entrada.');
      return null;
    }
    if (!isStrictPositiveInt || parsedCantidad === null || parsedCantidad < 1) {
      setFormError('Ingresa una cantidad entera mayor a 0.');
      return null;
    }
    const trimmedObs = observacion.trim();
    if (trimmedObs.length > 250) {
      setFormError('La observación no puede superar 250 caracteres.');
      return null;
    }
    return {
      variante: liveSelectedVariante,
      qty: parsedCantidad,
      obs: trimmedObs,
    };
  };

  const handlePrepareConfirm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy) return;

    setFormError(null);
    setStockChangedNotice(null);
    setAmbiguousError(null);

    const validated = validateBeforeVerify();
    if (!validated) return;

    setIsCheckingStock(true);
    try {
      const freshList = await listarExistencias({ soloActivas: true });
      const freshItem =
        freshList.find(
          (item) =>
            item.varianteId === validated.variante.varianteId &&
            item.varianteActiva &&
            item.productoActivo
        ) ?? null;

      if (!freshItem) {
        setFormError(
          'La variante seleccionada ya no está activa o disponible en el servidor. Actualiza el listado antes de continuar.'
        );
        if (onStockRefreshed) {
          void onStockRefreshed();
        }
        return;
      }

      const stockChanged =
        freshItem.stockFisico !== validated.variante.stockFisico ||
        freshItem.stockReservado !== validated.variante.stockReservado ||
        freshItem.stockDisponible !== validated.variante.stockDisponible;

      setVerifiedVariante(freshItem);
      if (stockChanged) {
        setStockChangedNotice(
          `El stock vigente cambió en el servidor antes de confirmar (físico: ${validated.variante.stockFisico} → ${freshItem.stockFisico}, disponible: ${validated.variante.stockDisponible} → ${freshItem.stockDisponible}). La entrada todavía NO se ha registrado; revisa las cifras actualizadas antes de confirmar.`
        );
        if (onStockRefreshed) {
          void onStockRefreshed();
        }
      }
      setStep('confirm');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        resetModalState(null);
        onClose();
        navigate('/login', { replace: true });
        return;
      }
      setFormError(
        `No se pudo verificar el stock vigente en el servidor antes de confirmar. ${formatInventarioError(err)}`
      );
    } finally {
      setIsCheckingStock(false);
    }
  };

  const handleConfirmEntry = async () => {
    if (submitLockRef.current || isBusy || ambiguousError) return;
    if (!verifiedVariante || parsedCantidad === null || parsedCantidad < 1) return;

    submitLockRef.current = true;
    setIsSubmitting(true);
    setFormError(null);
    setAmbiguousError(null);

    try {
      const trimmedObs = observacion.trim();
      const result = await registrarEntradaInventario({
        varianteId: verifiedVariante.varianteId,
        cantidad: parsedCantidad,
        observacion: trimmedObs || undefined,
      });

      resetModalState(null);
      await onEntryRegistered(result);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        resetModalState(null);
        onClose();
        navigate('/login', { replace: true });
        return;
      }

      if (isAmbiguousNetworkError(err)) {
        setAmbiguousError(
          'No se recibió confirmación del servidor tras enviar la entrada. Para evitar duplicar mercancía, no reintentes automáticamente: verifica primero en «Historial de entradas» o actualiza las existencias.'
        );
        if (onStockRefreshed) {
          void onStockRefreshed();
        }
      } else {
        setFormError(formatInventarioError(err));
      }
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
    }
  };

  const estimatedFisico =
    activeVariante && parsedCantidad !== null ? activeVariante.stockFisico + parsedCantidad : null;
  const estimatedDisponible =
    activeVariante && parsedCantidad !== null
      ? activeVariante.stockDisponible + parsedCantidad
      : null;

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
          className="modal-dialog inv-entry-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-registrar-entrada-titulo"
        >
          <div className="modal-header mc-modal-header-compact">
            <div className="modal-title-group">
              <h2 id="modal-registrar-entrada-titulo">
                {step === 'confirm' ? 'Confirmar entrada de mercancía' : 'Registrar entrada'}
              </h2>
            </div>
            <div className="modal-header-actions">
              <button
                type="button"
                className="modal-close-btn"
                onClick={requestClose}
                disabled={isBusy}
                aria-label="Cerrar ventana de entrada"
                title="Cerrar"
              >
                ✕
              </button>
            </div>
          </div>

          {step === 'form' ? (
            <form onSubmit={handlePrepareConfirm} className="cat-modal-form" noValidate>
              <div className="mc-modal-body-compact">
                {formError && (
                  <div className="alert alert-error" role="alert">
                    {formError}
                  </div>
                )}

                {initialVarianteId === null ? (
                  <>
                    <div className="field-group">
                      <label htmlFor="entrada-modal-buscar">Buscar variante</label>
                      <div className="inv-modal-search-wrap">
                        <svg
                          className="inv-modal-search-icon"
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
                          ref={searchInputRef}
                          id="entrada-modal-buscar"
                          type="search"
                          className="search-input inv-modal-search-input"
                          placeholder="Producto, SKU, presentación o categoría..."
                          value={variantSearch}
                          onChange={(e) => setVariantSearch(e.target.value)}
                          disabled={isBusy}
                        />
                      </div>
                    </div>

                    <div className="field-group">
                      <label htmlFor="entrada-modal-variante">Producto / variante</label>
                      <select
                        id="entrada-modal-variante"
                        className="select-input"
                        value={selectedVarianteId ?? ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setSelectedVarianteId(val ? Number(val) : null);
                          setFormError(null);
                        }}
                        disabled={isBusy || variantesActivas.length === 0}
                        required
                      >
                        <option value="">
                          {variantesActivas.length === 0
                            ? 'No hay variantes activas registradas'
                            : `Selecciona una variante (${filteredVariantes.length})`}
                        </option>
                        {filteredVariantes.map((v) => (
                          <option key={v.varianteId} value={v.varianteId}>
                            {v.sku} — {v.productoNombre} (
                            {isAtributoEstandar(v.atributo) ? 'Estándar' : v.atributo}) [Físico:{' '}
                            {v.stockFisico}]
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                ) : null}

                {activeVariante && (
                  <div className="inv-variant-summary" aria-live="polite">
                    <div className="inv-variant-summary-head">
                      <div>
                        <strong>{activeVariante.productoNombre}</strong>
                        <div className="avc-inline-meta">
                          {activeVariante.categoriaNombre} ·{' '}
                          {isAtributoEstandar(activeVariante.atributo)
                            ? 'Estándar'
                            : activeVariante.atributo}
                        </div>
                      </div>
                      <code title="SKU (solo lectura)">{activeVariante.sku}</code>
                    </div>

                    <dl className="inv-stock-grid">
                      <div>
                        <dt>Stock físico</dt>
                        <dd className="mc-num">{activeVariante.stockFisico}</dd>
                      </div>
                      <div>
                        <dt>Reservado</dt>
                        <dd className="mc-num">{activeVariante.stockReservado}</dd>
                      </div>
                      <div>
                        <dt>Disponible</dt>
                        <dd className="mc-num text-success">{activeVariante.stockDisponible}</dd>
                      </div>
                    </dl>
                  </div>
                )}

                <div className="field-group">
                  <label htmlFor="entrada-modal-cantidad">Cantidad que ingresa</label>
                  <input
                    ref={cantidadInputRef}
                    id="entrada-modal-cantidad"
                    type="number"
                    min="1"
                    step="1"
                    inputMode="numeric"
                    placeholder="Ej. 12"
                    value={cantidad}
                    onChange={(e) => {
                      setCantidad(e.target.value);
                      setFormError(null);
                    }}
                    disabled={isBusy}
                    required
                  />
                </div>

                {activeVariante && estimatedFisico !== null && estimatedDisponible !== null && (
                  <div className="inv-preview-strip" aria-live="polite">
                    <span>
                      Stock físico estimado:{' '}
                      <strong className="mc-num">
                        {activeVariante.stockFisico} → {estimatedFisico}
                      </strong>{' '}
                      <span className="metric-added">(+{parsedCantidad})</span>
                    </span>
                    <span>
                      Disponible estimado:{' '}
                      <strong className="mc-num">
                        {activeVariante.stockDisponible} → {estimatedDisponible}
                      </strong>
                    </span>
                  </div>
                )}

                <div className="field-group">
                  <label htmlFor="entrada-modal-observacion">Observación (opcional)</label>
                  <textarea
                    id="entrada-modal-observacion"
                    className="textarea-input"
                    rows={2}
                    maxLength={250}
                    placeholder="Ej. Reposición proveedor, factura interna #45..."
                    value={observacion}
                    onChange={(e) => setObservacion(e.target.value)}
                    disabled={isBusy}
                  />
                  <span className="field-hint">
                    Si se deja vacía, se registrará como «Entrada de mercancía».
                  </span>
                </div>
              </div>

              <div className="cat-modal-footer">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={requestClose}
                  disabled={isBusy}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={isBusy || !liveSelectedVariante}
                >
                  {isCheckingStock ? (
                    <>
                      <span className="spinner" aria-hidden="true" />
                      <span>Verificando stock...</span>
                    </>
                  ) : (
                    'Registrar entrada'
                  )}
                </button>
              </div>
            </form>
          ) : (
            <div className="cat-modal-form">
              <div className="mc-modal-body-compact">
                {stockChangedNotice && (
                  <div className="alert alert-warning ps-compact-alert" role="status">
                    <strong>Stock actualizado en el servidor:</strong> {stockChangedNotice}
                  </div>
                )}

                {ambiguousError && (
                  <div className="alert alert-warning ps-compact-alert" role="alert">
                    <strong>Verificación requerida:</strong> {ambiguousError}
                  </div>
                )}

                {formError && (
                  <div className="alert alert-error" role="alert">
                    {formError}
                  </div>
                )}

                {activeVariante && parsedCantidad !== null && (
                  <>
                    <div className="inv-variant-summary">
                      <div className="inv-variant-summary-head">
                        <div>
                          <strong>{activeVariante.productoNombre}</strong>
                          <div className="avc-inline-meta">
                            {activeVariante.categoriaNombre} ·{' '}
                            {isAtributoEstandar(activeVariante.atributo)
                              ? 'Estándar'
                              : activeVariante.atributo}
                          </div>
                        </div>
                        <code>{activeVariante.sku}</code>
                      </div>

                      <dl className="mc-review-grid">
                        <div>
                          <dt>Cantidad que ingresa</dt>
                          <dd className="mc-num metric-added">+{parsedCantidad}</dd>
                        </div>
                        <div>
                          <dt>Stock físico estimado</dt>
                          <dd className="mc-num">
                            {activeVariante.stockFisico} →{' '}
                            {activeVariante.stockFisico + parsedCantidad}
                          </dd>
                        </div>
                        <div>
                          <dt>Reservado vigente</dt>
                          <dd className="mc-num">{activeVariante.stockReservado}</dd>
                        </div>
                        <div>
                          <dt>Disponible estimado</dt>
                          <dd className="mc-num text-success">
                            {activeVariante.stockDisponible} →{' '}
                            {activeVariante.stockDisponible + parsedCantidad}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    <div className="emp-identity-bar">
                      <span>Motivo:</span>
                      <strong>{observacion.trim() || 'Entrada de mercancía'}</strong>
                    </div>
                  </>
                )}
              </div>

              <div className="cat-modal-footer">
                {ambiguousError ? (
                  <>
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => {
                        resetModalState(null);
                        onClose();
                      }}
                    >
                      Cerrar
                    </button>
                    {onGoToHistory && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => {
                          resetModalState(null);
                          onClose();
                          onGoToHistory();
                        }}
                      >
                        Revisar historial
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => {
                        setStep('form');
                        setFormError(null);
                        setStockChangedNotice(null);
                      }}
                      disabled={isSubmitting}
                    >
                      Volver
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void handleConfirmEntry()}
                      disabled={isSubmitting}
                    >
                      {isSubmitting ? (
                        <>
                          <span className="spinner" aria-hidden="true" />
                          <span>Registrando...</span>
                        </>
                      ) : (
                        'Confirmar entrada'
                      )}
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <ConfirmDiscardChangesModal
        isOpen={isDiscardModalOpen}
        title="¿Descartar la entrada?"
        description="Tienes datos sin guardar en el registro de entrada. Si sales, no se modificará el inventario."
        keepEditingLabel="Seguir editando"
        discardLabel="Descartar cambios"
        onKeepEditing={() => setIsDiscardModalOpen(false)}
        onConfirmDiscard={handleConfirmDiscard}
      />
    </>
  );
}

