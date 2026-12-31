import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ConfirmDiscardChangesModal } from './ConfirmDiscardChangesModal';
import { formatInventarioError } from '../hooks/useExistenciasLive';
import { ApiError } from '../services/apiClient';
import { listarExistencias, registrarCorreccionInventario } from '../services/inventarioService';
import type { ExistenciaVarianteItem, MovimientoInventarioItem } from '../types/inventario';
import { isAtributoEstandar } from '../utils/productPresentation';

interface RegistrarCorreccionModalProps {
  isOpen: boolean;
  variantes: ExistenciaVarianteItem[];
  initialVarianteId: number | null;
  onClose: () => void;
  onCorreccionRegistered: (result: MovimientoInventarioItem) => Promise<void>;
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

function formatDiffUnits(diff: number): string {
  if (diff === 0) return 'Sin cambios';
  const abs = Math.abs(diff);
  const unitWord = abs === 1 ? 'unidad' : 'unidades';
  return `${diff > 0 ? `+${diff}` : String(diff)} ${unitWord}`;
}

export function RegistrarCorreccionModal({
  isOpen,
  variantes,
  initialVarianteId,
  onClose,
  onCorreccionRegistered,
  onStockRefreshed,
  onGoToHistory,
}: RegistrarCorreccionModalProps) {
  const navigate = useNavigate();
  const contadoInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const submitLockRef = useRef(false);

  const [selectedVarianteId, setSelectedVarianteId] = useState<number | null>(initialVarianteId);
  const [variantSearch, setVariantSearch] = useState('');
  const [stockContado, setStockContado] = useState('');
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

  const trimmedContado = stockContado.trim();
  const isStrictNonNegInt = trimmedContado !== '' && /^\d+$/.test(trimmedContado);
  const parsedContado = isStrictNonNegInt ? Number(trimmedContado) : null;

  const diferencia =
    activeVariante && parsedContado !== null ? parsedContado - activeVariante.stockFisico : null;
  const belowReserved =
    activeVariante !== null &&
    parsedContado !== null &&
    parsedContado < activeVariante.stockReservado;
  const isZeroDiff = diferencia !== null && diferencia === 0;
  const resultingDisponible =
    activeVariante !== null && parsedContado !== null && !belowReserved
      ? parsedContado - activeVariante.stockReservado
      : null;

  const isBusy = isCheckingStock || isSubmitting;

  const isDirty =
    !ambiguousError &&
    (stockContado.trim().length > 0 ||
      motivo.trim().length > 0 ||
      (initialVarianteId === null && selectedVarianteId !== null));

  const resetModalState = useCallback((nextVarianteId: number | null) => {
    submitLockRef.current = false;
    setSelectedVarianteId(nextVarianteId);
    setVariantSearch('');
    setStockContado('');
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
        contadoInputRef.current?.focus();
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
  ): { variante: ExistenciaVarianteItem; contado: number; motivoTrimmed: string } | null => {
    if (!variante) {
      setFormError('Selecciona una variante activa para registrar la corrección.');
      return null;
    }
    if (!isStrictNonNegInt || parsedContado === null || parsedContado < 0) {
      setFormError('Ingresa el stock físico contado como un número entero mayor o igual a 0.');
      return null;
    }
    if (parsedContado < variante.stockReservado) {
      setFormError(
        `El stock físico contado (${parsedContado}) no puede ser inferior al stock reservado actual (${variante.stockReservado}), porque afectaría apartados de Plan Separe.`
      );
      return null;
    }
    if (parsedContado === variante.stockFisico) {
      setFormError(
        `El stock contado (${parsedContado}) coincide con el stock físico actual (${variante.stockFisico}); no existe diferencia para corregir.`
      );
      return null;
    }
    const motivoTrimmed = motivo.trim();
    if (motivoTrimmed.length < 3 || motivoTrimmed.length > 250) {
      setFormError('El motivo de la corrección es obligatorio (entre 3 y 250 caracteres).');
      return null;
    }
    return {
      variante,
      contado: parsedContado,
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

      // Revalidar el conteo contra las existencias vigentes obtenidas del servidor
      if (validatedLocal.contado < freshItem.stockReservado) {
        setFormError(
          `El stock vigente cambió en el servidor (físico: ${freshItem.stockFisico}, reservado: ${freshItem.stockReservado}). El conteo ingresado (${validatedLocal.contado}) ahora es inferior al stock reservado y no puede aplicarse.`
        );
        return;
      }

      if (validatedLocal.contado === freshItem.stockFisico) {
        setFormError(
          `El stock físico vigente en el servidor ya es ${freshItem.stockFisico}, igual al conteo ingresado. No existe diferencia para corregir.`
        );
        return;
      }

      setVerifiedVariante(freshItem);
      if (stockChanged) {
        const nuevaDiff = validatedLocal.contado - freshItem.stockFisico;
        setStockChangedNotice(
          `El stock vigente cambió en el servidor antes de confirmar (físico: ${validatedLocal.variante.stockFisico} → ${freshItem.stockFisico}, reservado: ${validatedLocal.variante.stockReservado} → ${freshItem.stockReservado}). La corrección todavía NO se ha registrado; la diferencia recalculada es ${formatDiffUnits(nuevaDiff)}. Revisa las cifras antes de confirmar.`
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

  const handleConfirmCorreccion = async () => {
    if (submitLockRef.current || isBusy || ambiguousError) return;
    if (!verifiedVariante || parsedContado === null) return;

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
      const result = await registrarCorreccionInventario({
        varianteId: validatedFresh.variante.varianteId,
        stockFisicoContado: validatedFresh.contado,
        motivo: validatedFresh.motivoTrimmed,
      });

      resetModalState(null);
      await onCorreccionRegistered(result);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        resetModalState(null);
        onClose();
        navigate('/login', { replace: true });
        return;
      }

      if (isAmbiguousNetworkError(err)) {
        setAmbiguousError(
          'No se recibió confirmación del servidor tras enviar la corrección. El movimiento podría haberse registrado; no reintentes automáticamente y verifica primero en «Historial de correcciones».'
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

  const previewStripClass = belowReserved
    ? 'inv-preview-strip is-danger'
    : isZeroDiff
      ? 'inv-preview-strip is-warning'
      : diferencia !== null && diferencia < 0
        ? 'inv-preview-strip is-negative'
        : 'inv-preview-strip';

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
          aria-labelledby="modal-registrar-correccion-titulo"
        >
          <div className="modal-header mc-modal-header-compact">
            <div className="modal-title-group">
              <h2 id="modal-registrar-correccion-titulo">
                {step === 'confirm'
                  ? 'Confirmar corrección de inventario'
                  : 'Registrar corrección'}
              </h2>
            </div>
            <div className="modal-header-actions">
              <button
                type="button"
                className="modal-close-btn"
                onClick={requestClose}
                disabled={isBusy}
                aria-label="Cerrar ventana de corrección"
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
                      <label htmlFor="correccion-modal-buscar">Buscar variante</label>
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
                          id="correccion-modal-buscar"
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
                      <label htmlFor="correccion-modal-variante">Producto / variante</label>
                      <select
                        id="correccion-modal-variante"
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
                            {v.stockFisico} · Res: {v.stockReservado}]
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
                  <label htmlFor="correccion-modal-contado">Stock físico contado</label>
                  <input
                    ref={contadoInputRef}
                    id="correccion-modal-contado"
                    type="number"
                    min={activeVariante ? activeVariante.stockReservado : 0}
                    step="1"
                    inputMode="numeric"
                    placeholder="Total físico real contado en estantería/bodega"
                    value={stockContado}
                    onChange={(e) => {
                      setStockContado(e.target.value);
                      setFormError(null);
                    }}
                    disabled={isBusy}
                    required
                  />
                  <span className="field-hint">
                    Ingresa el total físico contado (no la diferencia). Mínimo permitido:{' '}
                    <strong>{activeVariante ? activeVariante.stockReservado : 0}</strong>{' '}
                    (reservado).
                  </span>
                </div>

                {activeVariante && parsedContado !== null && diferencia !== null && (
                  <div className={previewStripClass} aria-live="polite">
                    {belowReserved ? (
                      <span>
                        No permitido: el conteo (<strong>{parsedContado}</strong>) es menor al stock
                        reservado (<strong>{activeVariante.stockReservado}</strong>).
                      </span>
                    ) : isZeroDiff ? (
                      <span>
                        Stock actual <strong>{activeVariante.stockFisico}</strong> · Contado{' '}
                        <strong>{parsedContado}</strong> · <strong>Sin cambios</strong>
                      </span>
                    ) : (
                      <>
                        <span>
                          Stock físico:{' '}
                          <strong className="mc-num">
                            {activeVariante.stockFisico} → {parsedContado}
                          </strong>
                        </span>
                        <span>
                          Diferencia:{' '}
                          <strong
                            className={`mc-num ${
                              diferencia > 0 ? 'metric-added' : 'metric-deducted'
                            }`}
                          >
                            {formatDiffUnits(diferencia)}
                          </strong>
                        </span>
                      </>
                    )}
                  </div>
                )}

                <div className="field-group">
                  <label htmlFor="correccion-modal-motivo">Motivo de la corrección</label>
                  <textarea
                    id="correccion-modal-motivo"
                    className="textarea-input"
                    rows={2}
                    maxLength={250}
                    placeholder="Ej. Conteo físico semanal, hallazgo en bodega, error de digitación..."
                    value={motivo}
                    onChange={(e) => {
                      setMotivo(e.target.value);
                      setFormError(null);
                    }}
                    disabled={isBusy}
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
                  className="btn btn-primary"
                  disabled={isBusy || !liveSelectedVariante}
                >
                  {isCheckingStock ? (
                    <>
                      <span className="spinner" aria-hidden="true" />
                      <span>Verificando stock...</span>
                    </>
                  ) : (
                    'Revisar corrección'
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

                {activeVariante && parsedContado !== null && diferencia !== null && (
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
                          <dt>Stock físico anterior</dt>
                          <dd className="mc-num">{activeVariante.stockFisico}</dd>
                        </div>
                        <div>
                          <dt>Stock físico contado</dt>
                          <dd className="mc-num">{parsedContado}</dd>
                        </div>
                        <div>
                          <dt>Diferencia a aplicar</dt>
                          <dd
                            className={`mc-num ${
                              diferencia > 0 ? 'metric-added' : 'metric-deducted'
                            }`}
                          >
                            {formatDiffUnits(diferencia)}
                          </dd>
                        </div>
                        <div>
                          <dt>Disponible resultante</dt>
                          <dd className="mc-num text-success">
                            {resultingDisponible ?? activeVariante.stockDisponible} (res:{' '}
                            {activeVariante.stockReservado})
                          </dd>
                        </div>
                      </dl>
                    </div>

                    <div className="emp-identity-bar">
                      <span>Motivo:</span>
                      <strong>{motivo.trim()}</strong>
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
                      onClick={() => void handleConfirmCorreccion()}
                      disabled={isSubmitting}
                    >
                      {isSubmitting ? (
                        <>
                          <span className="spinner" aria-hidden="true" />
                          <span>Aplicando...</span>
                        </>
                      ) : (
                        'Confirmar corrección'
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
        title="¿Descartar la corrección?"
        description="Tienes datos sin guardar en el formulario de corrección. Si sales, el inventario no se modificará."
        keepEditingLabel="Seguir editando"
        discardLabel="Descartar cambios"
        onKeepEditing={() => setIsDiscardModalOpen(false)}
        onConfirmDiscard={handleConfirmDiscard}
      />
    </>
  );
}

