import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ConfirmDiscardChangesModal } from './ConfirmDiscardChangesModal';
import { formatInventarioError } from '../hooks/useExistenciasLive';
import { ApiError } from '../services/apiClient';
import { listarExistencias, registrarBajaDanoInventario } from '../services/inventarioService';
import type { ExistenciaVarianteItem, MovimientoInventarioItem } from '../types/inventario';
import { isAtributoEstandar } from '../utils/productPresentation';

interface RegistrarBajaDanoModalProps {
  isOpen: boolean;
  variantes: ExistenciaVarianteItem[];
  initialVarianteId: number | null;
  responsableLabel: string;
  onClose: () => void;
  onBajaRegistered: (result: MovimientoInventarioItem) => Promise<void>;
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

function formatUnitsDeducted(qty: number): string {
  return `-${qty} ${qty === 1 ? 'unidad' : 'unidades'}`;
}

export function RegistrarBajaDanoModal({
  isOpen,
  variantes,
  initialVarianteId,
  responsableLabel,
  onClose,
  onBajaRegistered,
  onStockRefreshed,
  onGoToHistory,
}: RegistrarBajaDanoModalProps) {
  const navigate = useNavigate();
  const cantidadInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const submitLockRef = useRef(false);

  const [selectedVarianteId, setSelectedVarianteId] = useState<number | null>(initialVarianteId);
  const [variantSearch, setVariantSearch] = useState('');
  const [cantidad, setCantidad] = useState('');
  const [motivo, setMotivo] = useState('');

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

  const noAvailableStock = activeVariante !== null && activeVariante.stockDisponible <= 0;
  const exceedsAvailable =
    activeVariante !== null &&
    parsedCantidad !== null &&
    parsedCantidad > activeVariante.stockDisponible;

  const resultingFisico =
    activeVariante !== null && parsedCantidad !== null && !exceedsAvailable && !noAvailableStock
      ? activeVariante.stockFisico - parsedCantidad
      : null;
  const resultingDisponible =
    activeVariante !== null && parsedCantidad !== null && !exceedsAvailable && !noAvailableStock
      ? activeVariante.stockDisponible - parsedCantidad
      : null;

  const isBusy = isCheckingStock || isSubmitting;

  const isDirty =
    !ambiguousError &&
    (cantidad.trim().length > 0 ||
      motivo.trim().length > 0 ||
      (initialVarianteId === null && selectedVarianteId !== null));

  const resetModalState = useCallback((nextVarianteId: number | null) => {
    submitLockRef.current = false;
    setSelectedVarianteId(nextVarianteId);
    setVariantSearch('');
    setCantidad('');
    setMotivo('');
    setStep('form');
    setVerifiedVariante(null);
    setStockChangedNotice(null);
    setIsCheckingStock(false);
    setIsSubmitting(false);
    setFormError(null);
    setAmbiguousError(null);
    setIsDiscardModalOpen(false);
  }, []);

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

  const validateAgainstVariante = (
    variante: ExistenciaVarianteItem | null
  ): { variante: ExistenciaVarianteItem; qty: number; motivoTrimmed: string } | null => {
    if (!variante) {
      setFormError('Selecciona una variante activa para registrar la baja por daño.');
      return null;
    }
    if (variante.stockDisponible <= 0) {
      setFormError(
        `La variante ${variante.sku} no tiene unidades disponibles para dar de baja (las ${variante.stockReservado} unidades reservadas están protegidas).`
      );
      return null;
    }
    if (!isStrictPositiveInt || parsedCantidad === null || parsedCantidad < 1) {
      setFormError('Ingresa una cantidad entera mayor a 0.');
      return null;
    }
    if (parsedCantidad > variante.stockDisponible) {
      setFormError(
        `La cantidad a dar de baja (${parsedCantidad}) supera el stock disponible actual (${variante.stockDisponible}). Nunca se descuentan unidades reservadas.`
      );
      return null;
    }
    const motivoTrimmed = motivo.trim();
    if (motivoTrimmed.length < 3 || motivoTrimmed.length > 250) {
      setFormError('El motivo de la baja por daño es obligatorio (entre 3 y 250 caracteres).');
      return null;
    }
    return {
      variante,
      qty: parsedCantidad,
      motivoTrimmed,
    };
  };

  const handlePrepareConfirm = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isBusy) return;

    setFormError(null);
    setStockChangedNotice(null);
    setAmbiguousError(null);

    const validatedLocal = validateAgainstVariante(liveSelectedVariante);
    if (!validatedLocal) return;

    setIsCheckingStock(true);
    try {
      const freshList = await listarExistencias({ soloActivas: true });
      const freshItem =
        freshList.find(
          (item) =>
            item.varianteId === validatedLocal.variante.varianteId &&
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
        freshItem.stockFisico !== validatedLocal.variante.stockFisico ||
        freshItem.stockReservado !== validatedLocal.variante.stockReservado ||
        freshItem.stockDisponible !== validatedLocal.variante.stockDisponible;

      if (stockChanged && onStockRefreshed) {
        void onStockRefreshed();
      }

      // Revalidar contra las existencias vigentes obtenidas del servidor
      if (freshItem.stockDisponible <= 0) {
        setFormError(
          `El stock vigente cambió en el servidor (disponible: 0, reservado: ${freshItem.stockReservado}). No quedan unidades disponibles para dar de baja sin afectar reservas.`
        );
        return;
      }

      if (validatedLocal.qty > freshItem.stockDisponible) {
        setFormError(
          `El stock disponible cambió en el servidor a ${freshItem.stockDisponible} (físico: ${freshItem.stockFisico}, reservado: ${freshItem.stockReservado}). No es posible dar de baja ${validatedLocal.qty} unidades sin afectar mercancía reservada.`
        );
        return;
      }

      setVerifiedVariante(freshItem);
      if (stockChanged) {
        setStockChangedNotice(
          `El stock vigente cambió en el servidor antes de confirmar (físico: ${validatedLocal.variante.stockFisico} → ${freshItem.stockFisico}, disponible: ${validatedLocal.variante.stockDisponible} → ${freshItem.stockDisponible}). La baja todavía NO se ha registrado; revisa las cifras actualizadas antes de confirmar.`
        );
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

  const handleConfirmBaja = async () => {
    if (submitLockRef.current || isBusy || ambiguousError) return;
    if (!verifiedVariante || parsedCantidad === null) return;

    const validatedFresh = validateAgainstVariante(verifiedVariante);
    if (!validatedFresh) {
      setStep('form');
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    setFormError(null);
    setAmbiguousError(null);

    try {
      const result = await registrarBajaDanoInventario({
        varianteId: validatedFresh.variante.varianteId,
        cantidad: validatedFresh.qty,
        motivo: validatedFresh.motivoTrimmed,
      });

      resetModalState(null);
      await onBajaRegistered(result);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        resetModalState(null);
        onClose();
        navigate('/login', { replace: true });
        return;
      }

      if (isAmbiguousNetworkError(err)) {
        setAmbiguousError(
          'No se recibió confirmación del servidor tras enviar la baja por daño. El movimiento podría haberse registrado; no reintentes automáticamente y verifica primero en «Historial de bajas».'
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
          aria-labelledby="modal-registrar-baja-titulo"
        >
          <div className="modal-header mc-modal-header-compact">
            <div className="modal-title-group">
              <h2 id="modal-registrar-baja-titulo">
                {step === 'confirm' ? 'Confirmar baja por daño' : 'Registrar baja por daño'}
              </h2>
            </div>
            <div className="modal-header-actions">
              <button
                type="button"
                className="modal-close-btn"
                onClick={requestClose}
                disabled={isBusy}
                aria-label="Cerrar ventana de baja por daño"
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
                      <label htmlFor="baja-modal-buscar">Buscar variante</label>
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
                          id="baja-modal-buscar"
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
                      <label htmlFor="baja-modal-variante">Producto / variante</label>
                      <select
                        id="baja-modal-variante"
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
                            {isAtributoEstandar(v.atributo) ? 'Estándar' : v.atributo}) [Disp:{' '}
                            {v.stockDisponible} · Res: {v.stockReservado}]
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
                        <dd
                          className={`mc-num ${
                            activeVariante.stockDisponible > 0 ? 'text-success' : 'metric-deducted'
                          }`}
                        >
                          {activeVariante.stockDisponible}
                        </dd>
                      </div>
                    </dl>
                  </div>
                )}

                {activeVariante && noAvailableStock && (
                  <div className="inv-preview-strip is-danger" role="status">
                    <span>
                      Sin unidades disponibles para dar de baja. Las{' '}
                      <strong>{activeVariante.stockReservado}</strong> unidades reservadas por Plan
                      Separe están protegidas.
                    </span>
                  </div>
                )}

                <div className="field-group">
                  <label htmlFor="baja-modal-cantidad">Cantidad dañada a dar de baja</label>
                  <input
                    ref={cantidadInputRef}
                    id="baja-modal-cantidad"
                    type="number"
                    min="1"
                    max={activeVariante && activeVariante.stockDisponible > 0 ? activeVariante.stockDisponible : undefined}
                    step="1"
                    inputMode="numeric"
                    placeholder="Ej. 2"
                    value={cantidad}
                    onChange={(e) => {
                      setCantidad(e.target.value);
                      setFormError(null);
                    }}
                    disabled={isBusy || noAvailableStock}
                    required
                  />
                  <span className="field-hint">
                    Máximo permitido:{' '}
                    <strong>{activeVariante ? activeVariante.stockDisponible : 0}</strong>{' '}
                    disponibles. No afecta stock reservado ni genera venta.
                  </span>
                </div>

                {activeVariante && !noAvailableStock && parsedCantidad !== null && (
                  <div
                    className={
                      exceedsAvailable
                        ? 'inv-preview-strip is-danger'
                        : 'inv-preview-strip is-negative'
                    }
                    aria-live="polite"
                  >
                    {exceedsAvailable ? (
                      <span>
                        No permitido: supera las{' '}
                        <strong>{activeVariante.stockDisponible}</strong> unidades disponibles
                        (reservado: <strong>{activeVariante.stockReservado}</strong>).
                      </span>
                    ) : (
                      <>
                        <span>
                          Stock físico:{' '}
                          <strong className="mc-num">
                            {activeVariante.stockFisico} → {resultingFisico}
                          </strong>{' '}
                          <strong className="metric-deducted">
                            ({formatUnitsDeducted(parsedCantidad)})
                          </strong>
                        </span>
                        <span>
                          Disponible:{' '}
                          <strong className="mc-num">
                            {activeVariante.stockDisponible} → {resultingDisponible}
                          </strong>{' '}
                          · Res: <strong className="mc-num">{activeVariante.stockReservado}</strong>
                        </span>
                      </>
                    )}
                  </div>
                )}

                <div className="field-group">
                  <label htmlFor="baja-modal-motivo">Motivo de la baja por daño</label>
                  <textarea
                    id="baja-modal-motivo"
                    className="textarea-input"
                    rows={2}
                    maxLength={250}
                    placeholder="Ej. Empaque roto en bodega, suela despegada, defecto de fábrica..."
                    value={motivo}
                    onChange={(e) => {
                      setMotivo(e.target.value);
                      setFormError(null);
                    }}
                    disabled={isBusy || noAvailableStock}
                    required
                  />
                  <span className="field-hint">Obligatorio (entre 3 y 250 caracteres).</span>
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
                  className="btn btn-danger"
                  disabled={isBusy || !liveSelectedVariante || noAvailableStock}
                >
                  {isCheckingStock ? (
                    <>
                      <span className="spinner" aria-hidden="true" />
                      <span>Verificando stock...</span>
                    </>
                  ) : (
                    'Revisar baja'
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
                          <dt>Cantidad dañada</dt>
                          <dd className="mc-num metric-deducted">
                            {formatUnitsDeducted(parsedCantidad)}
                          </dd>
                        </div>
                        <div>
                          <dt>Stock físico (Ant. → Nuevo)</dt>
                          <dd className="mc-num">
                            {activeVariante.stockFisico} →{' '}
                            {activeVariante.stockFisico - parsedCantidad}
                          </dd>
                        </div>
                        <div>
                          <dt>Reservado (sin cambios)</dt>
                          <dd className="mc-num">{activeVariante.stockReservado}</dd>
                        </div>
                        <div>
                          <dt>Disponible resultante</dt>
                          <dd className="mc-num">
                            {activeVariante.stockDisponible} →{' '}
                            {activeVariante.stockDisponible - parsedCantidad}
                          </dd>
                        </div>
                      </dl>
                    </div>

                    <div className="emp-identity-bar">
                      <span>Motivo:</span>
                      <strong>{motivo.trim()}</strong>
                    </div>

                    <div className="emp-identity-bar">
                      <span>Responsable:</span>
                      <strong>{responsableLabel}</strong>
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
                      className="btn btn-danger"
                      onClick={() => void handleConfirmBaja()}
                      disabled={isSubmitting}
                    >
                      {isSubmitting ? (
                        <>
                          <span className="spinner" aria-hidden="true" />
                          <span>Registrando baja...</span>
                        </>
                      ) : (
                        'Confirmar baja'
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
        title="¿Descartar la baja por daño?"
        description="Tienes datos sin guardar en el registro de baja. Si sales, el inventario no se modificará."
        keepEditingLabel="Seguir editando"
        discardLabel="Descartar cambios"
        onKeepEditing={() => setIsDiscardModalOpen(false)}
        onConfirmDiscard={handleConfirmDiscard}
      />
    </>
  );
}

