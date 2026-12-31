import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CierreMensualSnapshotDetail } from '../components/CierreMensualSnapshotDetail';
import { ApiError } from '../services/apiClient';
import {
  confirmarCierreMensual,
  descargarInformePdfCierre,
  formatCierreMensualError,
  listarCierresMensuales,
  listarPeriodosDisponibles,
  obtenerCierreMensualPorId,
  obtenerCierreMensualPorPeriodo,
  previsualizarCierreMensual,
  triggerBrowserPdfDownload,
} from '../services/cierreMensualService';
import type {
  CierreMensual,
  CierreMensualResumen,
  PeriodoCierreDisponible,
  PrevisualizacionCierreMensual,
} from '../types/cierreMensual';
import {
  ANIO_MINIMO_COMERCIAL,
  MESES_ES,
  getCurrentEcuadorYearMonth,
} from '../utils/analiticasHelpers';
import {
  MAX_OBSERVACION_CIERRE_LENGTH,
  buildConfirmCierrePayload,
  formatEcuadorDateTime,
  formatSignedUsd,
  getEstadoPeriodoMeta,
  getValidacionBadgeMeta,
  isPeriodoConfirmable,
  isPreviewSyncedWithSelection,
  resolvePostConfirmFailure,
  validateObservacionCierre,
} from '../utils/cierreMensualHelpers';
import { formatUsd } from '../utils/productPresentation';

type CierreTab = 'previsualizar' | 'confirmar' | 'historial';

export function CierreMensualPage() {
  const navigate = useNavigate();
  const currentYm = useMemo(() => getCurrentEcuadorYearMonth(), []);

  const [activeTab, setActiveTab] = useState<CierreTab>('previsualizar');
  const [selectedAnio, setSelectedAnio] = useState<number>(currentYm.anio);
  const [selectedMes, setSelectedMes] = useState<number>(currentYm.mes);

  // Periodos disponibles del anio seleccionado
  const [periodos, setPeriodos] = useState<PeriodoCierreDisponible[]>([]);
  const [isLoadingPeriodos, setIsLoadingPeriodos] = useState(true);
  const [periodosError, setPeriodosError] = useState<string | null>(null);

  // Previsualizacion del periodo seleccionado
  const [preview, setPreview] = useState<PrevisualizacionCierreMensual | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(true);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Flujo de confirmacion en dos pasos
  const [confirmStep, setConfirmStep] = useState<1 | 2>(1);
  const [observacionInput, setObservacionInput] = useState('');
  const [confirmCheckbox, setConfirmCheckbox] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [uncertainNotice, setUncertainNotice] = useState<string | null>(null);
  const [confirmedCierre, setConfirmedCierre] = useState<CierreMensual | null>(null);
  const [confirmSuccessNotice, setConfirmSuccessNotice] = useState<string | null>(null);

  // Historial de cierres confirmados
  const [historyAnioFilter, setHistoryAnioFilter] = useState<string>('');
  const [historial, setHistorial] = useState<CierreMensualResumen[]>([]);
  const [isLoadingHistorial, setIsLoadingHistorial] = useState(true);
  const [historialError, setHistorialError] = useState<string | null>(null);

  // Modal de detalle historico
  const [detailModalCierre, setDetailModalCierre] = useState<CierreMensual | null>(null);
  const [isLoadingDetailModal, setIsLoadingDetailModal] = useState(false);
  const [detailModalError, setDetailModalError] = useState<string | null>(null);

  // Estado de descarga PDF autenticada (por ID de cierre)
  const [downloadingPdfId, setDownloadingPdfId] = useState<number | null>(null);
  const [pdfDownloadError, setPdfDownloadError] = useState<{
    cierreId: number;
    numeroInforme: string | null;
    message: string;
  } | null>(null);
  const [pdfDownloadSuccess, setPdfDownloadSuccess] = useState<string | null>(null);

  // Referencias para evitar condiciones de carrera y dobles envios
  const periodosAbortRef = useRef<AbortController | null>(null);
  const periodosSeqRef = useRef(0);
  const previewAbortRef = useRef<AbortController | null>(null);
  const previewSeqRef = useRef(0);
  const historialAbortRef = useRef<AbortController | null>(null);
  const historialSeqRef = useRef(0);
  const confirmLockRef = useRef(false);
  const pdfLockRef = useRef(false);

  // Solo permite consultar anios desde 2024 hasta el anio actual en America/Guayaquil (nunca futuros)
  const yearOptions = useMemo(() => {
    const years: number[] = [];
    for (let y = currentYm.anio; y >= ANIO_MINIMO_COMERCIAL; y -= 1) {
      years.push(y);
    }
    return years;
  }, [currentYm.anio]);

  const maxMesForSelectedAnio = selectedAnio === currentYm.anio ? currentYm.mes : 12;

  const monthOptions = useMemo(() => {
    return MESES_ES.filter((m) => m.value <= maxMesForSelectedAnio);
  }, [maxMesForSelectedAnio]);

  const periodosDelAnioSeleccionado = useMemo(
    () => periodos.filter((p) => p.anio === selectedAnio),
    [periodos, selectedAnio]
  );

  const selectedPeriodoInfo = useMemo(
    () =>
      periodosDelAnioSeleccionado.find((p) => p.anio === selectedAnio && p.mes === selectedMes) ??
      null,
    [periodosDelAnioSeleccionado, selectedAnio, selectedMes]
  );

  const syncedPreview = useMemo(
    () => (isPreviewSyncedWithSelection(preview, selectedAnio, selectedMes) ? preview : null),
    [preview, selectedAnio, selectedMes]
  );

  const canConfirmSelected = useMemo(
    () => isPeriodoConfirmable(syncedPreview, selectedAnio, selectedMes),
    [syncedPreview, selectedAnio, selectedMes]
  );

  const handleUnauthorized = useCallback(
    (err: unknown): boolean => {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/login', { replace: true });
        return true;
      }
      return false;
    },
    [navigate]
  );

  const fetchPeriodos = useCallback(
    async (anio: number) => {
      periodosAbortRef.current?.abort();
      const controller = new AbortController();
      periodosAbortRef.current = controller;
      const seq = ++periodosSeqRef.current;

      setIsLoadingPeriodos(true);
      setPeriodos([]);
      setPeriodosError(null);
      try {
        const data = await listarPeriodosDisponibles(anio, controller.signal);
        if (seq !== periodosSeqRef.current) return;
        setPeriodos(data);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (seq !== periodosSeqRef.current) return;
        if (handleUnauthorized(err)) return;
        setPeriodosError(formatCierreMensualError(err));
      } finally {
        if (seq === periodosSeqRef.current) {
          setIsLoadingPeriodos(false);
        }
      }
    },
    [handleUnauthorized]
  );

  const fetchPreview = useCallback(
    async (anio: number, mes: number) => {
      previewAbortRef.current?.abort();
      const controller = new AbortController();
      previewAbortRef.current = controller;
      const seq = ++previewSeqRef.current;

      setIsLoadingPreview(true);
      setPreview(null);
      setPreviewError(null);
      try {
        const data = await previsualizarCierreMensual(anio, mes, controller.signal);
        if (seq !== previewSeqRef.current) return;
        setPreview(data);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (seq !== previewSeqRef.current) return;
        if (handleUnauthorized(err)) return;
        setPreview(null);
        setPreviewError(formatCierreMensualError(err));
      } finally {
        if (seq === previewSeqRef.current) {
          setIsLoadingPreview(false);
        }
      }
    },
    [handleUnauthorized]
  );

  const fetchHistorial = useCallback(
    async (anioFilter: string) => {
      historialAbortRef.current?.abort();
      const controller = new AbortController();
      historialAbortRef.current = controller;
      const seq = ++historialSeqRef.current;

      setIsLoadingHistorial(true);
      setHistorialError(null);
      try {
        const anioNum = anioFilter ? Number(anioFilter) : undefined;
        const data = await listarCierresMensuales(anioNum, controller.signal);
        if (seq !== historialSeqRef.current) return;
        setHistorial(data);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (seq !== historialSeqRef.current) return;
        if (handleUnauthorized(err)) return;
        setHistorialError(formatCierreMensualError(err));
      } finally {
        if (seq === historialSeqRef.current) {
          setIsLoadingHistorial(false);
        }
      }
    },
    [handleUnauthorized]
  );

  useEffect(() => {
    void fetchPeriodos(selectedAnio);
    return () => periodosAbortRef.current?.abort();
  }, [fetchPeriodos, selectedAnio]);

  useEffect(() => {
    setConfirmStep(1);
    setConfirmCheckbox(false);
    setObservacionInput('');
    setConfirmError(null);
    setUncertainNotice(null);
    setConfirmedCierre(null);
    setConfirmSuccessNotice(null);
    setPdfDownloadError(null);
    setPdfDownloadSuccess(null);
    void fetchPreview(selectedAnio, selectedMes);
    return () => previewAbortRef.current?.abort();
  }, [fetchPreview, selectedAnio, selectedMes]);

  useEffect(() => {
    void fetchHistorial(historyAnioFilter);
    return () => historialAbortRef.current?.abort();
  }, [fetchHistorial, historyAnioFilter]);

  const handleSelectAnio = (newAnio: number) => {
    if (isConfirming) return;
    setSelectedAnio(newAnio);
    const maxM = newAnio === currentYm.anio ? currentYm.mes : 12;
    if (selectedMes > maxM) {
      setSelectedMes(maxM);
    }
  };

  const handleSelectMes = (newMes: number) => {
    if (isConfirming) return;
    setSelectedMes(newMes);
  };

  const handleRefreshAll = () => {
    setPdfDownloadError(null);
    setPdfDownloadSuccess(null);
    void fetchPeriodos(selectedAnio);
    void fetchPreview(selectedAnio, selectedMes);
    void fetchHistorial(historyAnioFilter);
  };

  const handleDownloadPdf = async (cierreId: number, numeroInforme?: string | null) => {
    if (pdfLockRef.current || downloadingPdfId !== null) return;
    pdfLockRef.current = true;
    setDownloadingPdfId(cierreId);
    setPdfDownloadError(null);
    setPdfDownloadSuccess(null);

    try {
      const result = await descargarInformePdfCierre(cierreId, numeroInforme);
      triggerBrowserPdfDownload(result);
      setPdfDownloadSuccess(`Informe descargado: ${result.filename}`);
    } catch (err) {
      if (handleUnauthorized(err)) return;
      setPdfDownloadError({
        cierreId,
        numeroInforme: numeroInforme ?? null,
        message: formatCierreMensualError(err),
      });
    } finally {
      pdfLockRef.current = false;
      setDownloadingPdfId(null);
    }
  };

  const handleOpenDetailModal = async (cierreId: number) => {
    setIsLoadingDetailModal(true);
    setDetailModalError(null);
    setDetailModalCierre(null);
    try {
      const data = await obtenerCierreMensualPorId(cierreId);
      setDetailModalCierre(data);
    } catch (err) {
      if (handleUnauthorized(err)) return;
      setDetailModalError(formatCierreMensualError(err));
    } finally {
      setIsLoadingDetailModal(false);
    }
  };

  const handleAdvanceToStep2 = () => {
    setConfirmError(null);
    setUncertainNotice(null);
    if (!canConfirmSelected) {
      setConfirmError('Este período no cumple las validaciones obligatorias para confirmarse.');
      return;
    }
    const obsCheck = validateObservacionCierre(observacionInput);
    if (obsCheck.error) {
      setConfirmError(obsCheck.error);
      return;
    }
    setConfirmCheckbox(false);
    setConfirmStep(2);
  };

  const handleConfirmarDefinitivo = async () => {
    if (confirmLockRef.current || isConfirming) return;
    if (!confirmCheckbox) return;

    const built = buildConfirmCierrePayload(
      syncedPreview,
      selectedAnio,
      selectedMes,
      observacionInput
    );
    if (built.error || !built.payload) {
      setConfirmError(built.error ?? 'No fue posible validar el período seleccionado.');
      return;
    }

    const payload = built.payload;
    confirmLockRef.current = true;
    setIsConfirming(true);
    setConfirmError(null);
    setUncertainNotice(null);
    setConfirmSuccessNotice(null);
    setPdfDownloadError(null);
    setPdfDownloadSuccess(null);

    try {
      const creado = await confirmarCierreMensual(payload);

      setConfirmedCierre(creado);
      setConfirmSuccessNotice(
        `Cierre mensual ${creado.numeroInforme ?? ''} confirmado correctamente. El snapshot histórico inmutable ya quedó guardado.`
      );
      setConfirmStep(1);
      setConfirmCheckbox(false);

      // Refrescar estado real de periodos, preview e historial sin volver a disparar POST
      void fetchPeriodos(payload.anio);
      void fetchPreview(payload.anio, payload.mes);
      void fetchHistorial(historyAnioFilter);
    } catch (err) {
      if (handleUnauthorized(err)) return;

      // Manejo seguro sin reintentos automaticos ni asumir 409 como exito sin GET real
      const recovery = await resolvePostConfirmFailure(
        err,
        () => obtenerCierreMensualPorPeriodo(payload.anio, payload.mes),
        formatCierreMensualError
      );

      if (recovery.outcome === 'VERIFIED_CLOSED') {
        setConfirmedCierre(recovery.cierre);
        setConfirmSuccessNotice(recovery.notice);
        setConfirmStep(1);
        setConfirmCheckbox(false);
        void fetchPeriodos(payload.anio);
        void fetchPreview(payload.anio, payload.mes);
        void fetchHistorial(historyAnioFilter);
      } else if (recovery.outcome === 'UNCERTAIN') {
        setUncertainNotice(recovery.message);
        setConfirmStep(1);
        setConfirmCheckbox(false);
      } else {
        setConfirmError(recovery.message);
        if (recovery.status === 409) {
          void fetchPeriodos(payload.anio);
          void fetchPreview(payload.anio, payload.mes);
        }
      }
    } finally {
      confirmLockRef.current = false;
      setIsConfirming(false);
    }
  };

  const handleCheckUncertainPeriod = async () => {
    setConfirmError(null);
    setUncertainNotice(null);
    try {
      const existing = await obtenerCierreMensualPorPeriodo(selectedAnio, selectedMes);
      setConfirmedCierre(existing);
      setConfirmSuccessNotice(
        `Estado verificado en servidor: el cierre ${existing.numeroInforme ?? ''} ya existe y es definitivo.`
      );
      void fetchPeriodos(selectedAnio);
      void fetchPreview(selectedAnio, selectedMes);
      void fetchHistorial(historyAnioFilter);
    } catch (err) {
      if (handleUnauthorized(err)) return;
      if (err instanceof ApiError && err.status === 404) {
        setConfirmError(
          'Se consultó el servidor y el período sigue sin cerrarse. Revisa la previsualización actualizada antes de decidir.'
        );
        void fetchPeriodos(selectedAnio);
        void fetchPreview(selectedAnio, selectedMes);
      } else {
        setUncertainNotice(
          `Aún no fue posible verificar el estado real del período: ${formatCierreMensualError(err)}`
        );
      }
    }
  };

  const activeConfirmedForDisplay: CierreMensual | null =
    (confirmedCierre &&
    confirmedCierre.anio === selectedAnio &&
    confirmedCierre.mes === selectedMes
      ? confirmedCierre
      : null) ?? (syncedPreview?.yaCerrado ? syncedPreview.resumenConsolidado : null);

  return (
    <div className="panel-page">
      {/* Cabecera principal */}
      <section className="panel-card">
        <div className="panel-header-row">
          <div>
            <h2>Cierre mensual e informes</h2>
            <p className="panel-description">
              Consolidación mensual definitiva del negocio en calendario{' '}
              <strong>America/Guayaquil</strong> y descarga de informes internos PDF desde snapshot
              inmutable.
            </p>
          </div>
          <div className="cierre-header-actions">
            <span className="pill pill-warning">INFORME INTERNO — SIN VALIDEZ TRIBUTARIA SRI</span>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={handleRefreshAll}
              disabled={isLoadingPreview || isLoadingPeriodos || isLoadingHistorial}
            >
              Actualizar datos
            </button>
          </div>
        </div>

        {/* Pestanas principales (3 secciones claras) */}
        <div className="tab-bar cierre-main-tabs" role="tablist" aria-label="Secciones de cierre mensual">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'previsualizar'}
            className={`tab-btn${activeTab === 'previsualizar' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('previsualizar')}
          >
            Previsualizar mes
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'confirmar'}
            className={`tab-btn${activeTab === 'confirmar' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('confirmar')}
          >
            Confirmar cierre
            {syncedPreview && (
              <span
                className={`cierre-tab-dot ${
                  syncedPreview.yaCerrado
                    ? 'is-closed'
                    : canConfirmSelected
                      ? 'is-ready'
                      : 'is-blocked'
                }`}
                aria-hidden="true"
              />
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'historial'}
            className={`tab-btn${activeTab === 'historial' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('historial')}
          >
            Historial e informes ({historial.length})
          </button>
        </div>
      </section>

      {/* Alertas globales de descarga PDF (permiten reintentar SOLO el GET sin tocar POST) */}
      {pdfDownloadSuccess && (
        <div className="alert alert-success" role="status">
          {pdfDownloadSuccess}
        </div>
      )}
      {pdfDownloadError && (
        <div className="alert alert-error cierre-pdf-retry-bar" role="alert">
          <div>
            <strong>No se pudo descargar el informe PDF:</strong> {pdfDownloadError.message}
            <div className="table-subtext">
              El cierre mensual sigue intacto en el servidor. Puedes reintentar únicamente la descarga del PDF.
            </div>
          </div>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            disabled={downloadingPdfId !== null}
            onClick={() =>
              void handleDownloadPdf(pdfDownloadError.cierreId, pdfDownloadError.numeroInforme)
            }
          >
            {downloadingPdfId === pdfDownloadError.cierreId
              ? 'Descargando...'
              : 'Reintentar descarga PDF'}
          </button>
        </div>
      )}

      {/* Selector de periodo compartido entre Previsualizar y Confirmar */}
      {(activeTab === 'previsualizar' || activeTab === 'confirmar') && (
        <section className="panel-card">
          <div className="cierre-selector-row">
            <div className="cierre-selector-controls">
              <div className="form-group cierre-compact-field">
                <label htmlFor="cierre-anio-select">Año (Ecuador)</label>
                <select
                  id="cierre-anio-select"
                  className="form-input"
                  autoComplete="off"
                  disabled={isConfirming}
                  value={selectedAnio}
                  onChange={(e) => handleSelectAnio(Number(e.target.value))}
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group cierre-compact-field">
                <label htmlFor="cierre-mes-select">Mes calendario</label>
                <select
                  id="cierre-mes-select"
                  className="form-input"
                  autoComplete="off"
                  disabled={isConfirming}
                  value={selectedMes}
                  onChange={(e) => handleSelectMes(Number(e.target.value))}
                >
                  {monthOptions.map((m) => {
                    const info = periodosDelAnioSeleccionado.find((p) => p.mes === m.value);
                    const stateSuffix = info ? ` — ${getEstadoPeriodoMeta(info.estadoCierre).label}` : '';
                    return (
                      <option key={m.value} value={m.value}>
                        {m.label} {selectedAnio}
                        {stateSuffix}
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            {selectedPeriodoInfo && (
              <div className="cierre-selected-status">
                <span className={getEstadoPeriodoMeta(selectedPeriodoInfo.estadoCierre).pillClass}>
                  {getEstadoPeriodoMeta(selectedPeriodoInfo.estadoCierre).label}
                </span>
                <span className="table-subtext">
                  {getEstadoPeriodoMeta(selectedPeriodoInfo.estadoCierre).description}
                </span>
              </div>
            )}
          </div>

          {periodosError && (
            <div className="alert alert-error" role="alert">
              {periodosError}
            </div>
          )}

          {!isLoadingPeriodos && periodosDelAnioSeleccionado.length > 0 && (
            <div className="cierre-period-chips" aria-label="Períodos del año seleccionado">
              {periodosDelAnioSeleccionado.map((p) => {
                const meta = getEstadoPeriodoMeta(p.estadoCierre);
                const isSelected = p.anio === selectedAnio && p.mes === selectedMes;
                return (
                  <button
                    key={`${p.anio}-${p.mes}`}
                    type="button"
                    disabled={isConfirming}
                    className={`cierre-period-chip${isSelected ? ' is-selected' : ''}`}
                    onClick={() => {
                      if (isConfirming) return;
                      setSelectedAnio(p.anio);
                      setSelectedMes(p.mes);
                    }}
                  >
                    <span className="cierre-period-chip-label">{p.etiqueta}</span>
                    <span className={meta.pillClass}>{meta.label}</span>
                    {p.numeroInforme && (
                      <span className="table-subtext">{p.numeroInforme}</span>
                    )}
                    {p.estadoCierre === 'BLOQUEADO' && p.sesionesAbiertasPendientes > 0 && (
                      <span className="table-subtext text-danger">
                        {p.sesionesAbiertasPendientes} caja(s) abierta(s)
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ================================================================= */}
      {/* PESTANA 1: PREVISUALIZAR MES                                      */}
      {/* ================================================================= */}
      {activeTab === 'previsualizar' && (
        <div className="cierre-tab-content">
          {isLoadingPreview && (
            <section className="panel-card">
              <p className="panel-description">Calculando vista previa consolidada del período...</p>
            </section>
          )}

          {previewError && (
            <div className="alert alert-error" role="alert">
              {previewError}
            </div>
          )}

          {!isLoadingPreview && syncedPreview && (
            <>
              {/* Estado general y accion contextual */}
              <section className="panel-card">
                <div className="panel-header-row">
                  <div>
                    <h3>
                      {syncedPreview.periodoEtiqueta} ({syncedPreview.zonaHoraria})
                    </h3>
                    <p className="panel-description">
                      {syncedPreview.yaCerrado
                        ? `Período cerrado definitivamente con el comprobante ${syncedPreview.numeroInformeExistente ?? ''}. Las cifras mostradas provienen del snapshot histórico inmutable.`
                        : canConfirmSelected
                          ? 'El período finalizó y aprobó todas las validaciones bloqueantes. Revisa las cifras antes de pasar a confirmación.'
                          : 'Este período presenta bloqueos activos y no puede cerrarse todavía.'}
                    </p>
                  </div>

                  <div className="cierre-action-group">
                    {syncedPreview.yaCerrado && syncedPreview.cierreExistenteId !== null ? (
                      <>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={downloadingPdfId !== null}
                          onClick={() =>
                            void handleDownloadPdf(
                              syncedPreview.cierreExistenteId!,
                              syncedPreview.numeroInformeExistente
                            )
                          }
                        >
                          {downloadingPdfId === syncedPreview.cierreExistenteId
                            ? 'Descargando PDF...'
                            : 'Descargar informe PDF'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => setActiveTab('historial')}
                        >
                          Ver historial
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={!canConfirmSelected}
                        onClick={() => setActiveTab('confirmar')}
                      >
                        Ir a confirmar cierre
                      </button>
                    )}
                  </div>
                </div>

                {/* Validaciones de negocio del periodo (V-01..V-04 y V-06) */}
                <div className="cierre-val-list">
                  {syncedPreview.validaciones.map((v) => {
                    const meta = getValidacionBadgeMeta(v.estado);
                    return (
                      <div key={v.codigo} className={meta.rowClass}>
                        <div className="cierre-val-head">
                          <span className="cierre-val-code">{v.codigo}</span>
                          <strong>{v.titulo}</strong>
                          <span className={meta.pillClass}>{meta.label}</span>
                          {v.bloqueante && v.estado === 'BLOQUEADO' && (
                            <span className="table-subtext text-danger">Bloqueante</span>
                          )}
                        </div>
                        <p className="cierre-val-msg">{v.mensaje}</p>
                      </div>
                    );
                  })}
                </div>
                <p className="cierre-method-note">
                  Nota: la validación <strong>V-05</strong> (autorización exclusiva{' '}
                  <code>ADMINISTRADOR</code> y usuario activo en PostgreSQL) se aplica
                  automáticamente en la capa de seguridad en cada petición.
                </p>

                {/* Sesiones abiertas bloqueantes */}
                {syncedPreview.sesionesAbiertasBloqueantes.length > 0 && (
                  <div className="cierre-blocking-sessions">
                    <div className="panel-header-row">
                      <div>
                        <h4>Sesiones de caja abiertas que bloquean el cierre</h4>
                        <p className="panel-description">
                          Todos los turnos de caja del período deben cerrarse y arquearse antes de
                          consolidar el mes.
                        </p>
                      </div>
                      <Link to="/admin/ventas-caja" className="btn btn-outline btn-sm">
                        Supervisar cajas
                      </Link>
                    </div>
                    <div className="table-responsive">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Sesión</th>
                            <th>Cajero</th>
                            <th>Fecha apertura (ECT)</th>
                            <th className="text-right">Fondo inicial</th>
                          </tr>
                        </thead>
                        <tbody>
                          {syncedPreview.sesionesAbiertasBloqueantes.map((s) => (
                            <tr key={s.sesionId}>
                              <td>
                                <strong>#{s.sesionId}</strong>
                              </td>
                              <td>
                                {s.usuarioNombre} (@{s.usuarioUsername})
                              </td>
                              <td>{formatEcuadorDateTime(s.fechaApertura)}</td>
                              <td className="text-right">{formatUsd(s.montoInicial)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </section>

              {/* Resumen consolidado completo */}
              <CierreMensualSnapshotDetail
                cierre={syncedPreview.resumenConsolidado}
                isFrozen={syncedPreview.yaCerrado}
              />
            </>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* PESTANA 2: CONFIRMAR CIERRE DEFINITIVO                            */}
      {/* ================================================================= */}
      {activeTab === 'confirmar' && (
        <div className="cierre-tab-content">
          {isLoadingPreview && (
            <section className="panel-card">
              <p className="panel-description">Verificando elegibilidad del período...</p>
            </section>
          )}

          {previewError && (
            <div className="alert alert-error" role="alert">
              {previewError}
            </div>
          )}

          {confirmSuccessNotice && (
            <div className="alert alert-success" role="status">
              {confirmSuccessNotice}
            </div>
          )}

          {confirmError && (
            <div className="alert alert-error" role="alert">
              {confirmError}
            </div>
          )}

          {uncertainNotice && (
            <div className="alert alert-warning cierre-pdf-retry-bar" role="alert">
              <div>
                <strong>Resultado pendiente de verificación:</strong> {uncertainNotice}
              </div>
              <div className="cierre-action-group">
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => void handleCheckUncertainPeriod()}
                >
                  Consultar estado del período
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setActiveTab('historial')}
                >
                  Ir al historial
                </button>
              </div>
            </div>
          )}

          {/* Caso A: El cierre ya esta confirmado (recien creado o existente) */}
          {!isLoadingPreview && activeConfirmedForDisplay && activeConfirmedForDisplay.id !== null && (
            <section className="panel-card cierre-confirmed-card">
              <div className="panel-header-row">
                <div>
                  <div className="cierre-confirmed-badges">
                    <span className="pill pill-success">CERRADO</span>
                    <span className="pill pill-info">
                      {activeConfirmedForDisplay.numeroInforme ?? `Cierre #${activeConfirmedForDisplay.id}`}
                    </span>
                  </div>
                  <h3>Cierre mensual confirmado — {activeConfirmedForDisplay.periodoEtiqueta}</h3>
                  <p className="panel-description">
                    Confirmado por{' '}
                    <strong>{activeConfirmedForDisplay.usuarioCierreNombre ?? 'Gerente'}</strong> el{' '}
                    <strong>{formatEcuadorDateTime(activeConfirmedForDisplay.fechaCierre)}</strong> (
                    {activeConfirmedForDisplay.zonaHoraria}). Snapshot histórico inmutable.
                  </p>
                </div>

                <div className="cierre-action-group">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={downloadingPdfId !== null}
                    onClick={() =>
                      void handleDownloadPdf(
                        activeConfirmedForDisplay.id!,
                        activeConfirmedForDisplay.numeroInforme
                      )
                    }
                  >
                    {downloadingPdfId === activeConfirmedForDisplay.id
                      ? 'Descargando PDF...'
                      : 'Descargar informe PDF'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setActiveTab('historial')}
                  >
                    Ir al historial
                  </button>
                </div>
              </div>

              <div className="kpi-grid">
                <div className="kpi-card kpi-card-accent-indigo">
                  <span className="kpi-label">Actividad comercial</span>
                  <strong className="kpi-value">
                    {formatUsd(activeConfirmedForDisplay.actividadComercialCompletada)}
                  </strong>
                  <span className="kpi-footnote">
                    Ventas {formatUsd(activeConfirmedForDisplay.totalVentas)} + Separe entr.{' '}
                    {formatUsd(activeConfirmedForDisplay.totalPlanesEntregados)}
                  </span>
                </div>
                <div className="kpi-card kpi-card-accent-teal">
                  <span className="kpi-label">Recaudación real</span>
                  <strong className="kpi-value">
                    {formatUsd(activeConfirmedForDisplay.totalRecaudado)}
                  </strong>
                  <span className="kpi-footnote">
                    Ef. {formatUsd(activeConfirmedForDisplay.totalRecaudadoEfectivo)} · Trf.{' '}
                    {formatUsd(activeConfirmedForDisplay.totalRecaudadoTransferencia)} · Tarj.{' '}
                    {formatUsd(activeConfirmedForDisplay.totalRecaudadoTarjeta)}
                  </span>
                </div>
                <div className="kpi-card kpi-card-accent-blue">
                  <span className="kpi-label">Cajas y arqueos</span>
                  <strong className="kpi-value">
                    {activeConfirmedForDisplay.sesionesCajaCerradas} cerradas
                  </strong>
                  <span className="kpi-footnote">
                    Diferencia acumulada:{' '}
                    {formatSignedUsd(activeConfirmedForDisplay.diferenciaArqueosAcumulada)}
                  </span>
                </div>
                <div className="kpi-card kpi-card-accent-emerald">
                  <span className="kpi-label">Meta mensual</span>
                  <strong className="kpi-value">
                    {activeConfirmedForDisplay.metaConfigurada &&
                    activeConfirmedForDisplay.porcentajeCumplimientoMeta !== null
                      ? `${activeConfirmedForDisplay.porcentajeCumplimientoMeta.toFixed(2)}%`
                      : 'Sin meta'}
                  </strong>
                  <span className="kpi-footnote">
                    {activeConfirmedForDisplay.metaConfigurada &&
                    activeConfirmedForDisplay.metaMensualObjetivo !== null
                      ? `Objetivo: ${formatUsd(activeConfirmedForDisplay.metaMensualObjetivo)}`
                      : 'Cumplimiento: N/A'}
                  </span>
                </div>
              </div>

              {activeConfirmedForDisplay.observacion && (
                <div className="cierre-obs-readonly">
                  <strong>Observación registrada:</strong> {activeConfirmedForDisplay.observacion}
                </div>
              )}
            </section>
          )}

          {/* Caso B: Periodo NO cerrable */}
          {!isLoadingPreview && syncedPreview && !activeConfirmedForDisplay && !canConfirmSelected && (
            <section className="panel-card">
              <div className="panel-header-row">
                <div>
                  <h3>Confirmación no disponible para {syncedPreview.periodoEtiqueta}</h3>
                  <p className="panel-description">
                    El servidor bloqueó el cierre de este período por las siguientes validaciones:
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setActiveTab('previsualizar')}
                >
                  Volver a previsualización
                </button>
              </div>

              <div className="cierre-val-list">
                {syncedPreview.validaciones
                  .filter((v) => v.estado !== 'APROBADO')
                  .map((v) => {
                    const meta = getValidacionBadgeMeta(v.estado);
                    return (
                      <div key={v.codigo} className={meta.rowClass}>
                        <div className="cierre-val-head">
                          <span className="cierre-val-code">{v.codigo}</span>
                          <strong>{v.titulo}</strong>
                          <span className={meta.pillClass}>{meta.label}</span>
                        </div>
                        <p className="cierre-val-msg">{v.mensaje}</p>
                      </div>
                    );
                  })}
              </div>
            </section>
          )}

          {/* Caso C: Periodo elegible -> Confirmacion explicita en DOS PASOS */}
          {!isLoadingPreview && syncedPreview && !activeConfirmedForDisplay && canConfirmSelected && (
            <section className="panel-card">
              <div className="panel-header-row">
                <div>
                  <h3>Confirmar cierre mensual — {syncedPreview.periodoEtiqueta}</h3>
                  <p className="panel-description">
                    Proceso de confirmación en 2 pasos. Los totales se congelarán en un snapshot
                    histórico inmutable.
                  </p>
                </div>
                <span className="pill pill-info">Paso {confirmStep} de 2</span>
              </div>

              <div className="alert alert-warning" role="note">
                <strong>Operación definitiva e irreversible:</strong> al confirmar el cierre mensual
                de <strong>{syncedPreview.periodoEtiqueta}</strong>, el sistema creará un snapshot histórico
                inmutable con comprobante único <code>CM-YYYYMM-NNNN</code> y bloqueará cualquier
                registro o modificación retroactiva sobre ese período.
              </div>

              {/* Resumen compacto de cifras a congelar */}
              <div className="cierre-confirm-summary">
                <div>
                  <span className="table-subtext">Actividad comercial completada</span>
                  <strong>{formatUsd(syncedPreview.resumenConsolidado.actividadComercialCompletada)}</strong>
                </div>
                <div>
                  <span className="table-subtext">Recaudación financiera real</span>
                  <strong>{formatUsd(syncedPreview.resumenConsolidado.totalRecaudado)}</strong>
                </div>
                <div>
                  <span className="table-subtext">Cajas cerradas / Arqueos</span>
                  <strong>
                    {syncedPreview.resumenConsolidado.sesionesCajaCerradas} (
                    {formatSignedUsd(syncedPreview.resumenConsolidado.diferenciaArqueosAcumulada)})
                  </strong>
                </div>
                <div>
                  <span className="table-subtext">Bajas por daños</span>
                  <strong>{syncedPreview.resumenConsolidado.unidadesBajasDano} u.</strong>
                </div>
                <div>
                  <span className="table-subtext">Meta mensual</span>
                  <strong>
                    {syncedPreview.resumenConsolidado.metaConfigurada &&
                    syncedPreview.resumenConsolidado.porcentajeCumplimientoMeta !== null
                      ? `${syncedPreview.resumenConsolidado.porcentajeCumplimientoMeta.toFixed(2)}%`
                      : 'Sin meta configurada (N/A)'}
                  </strong>
                </div>
              </div>

              {confirmStep === 1 ? (
                <div className="cierre-confirm-step-box">
                  <div className="form-group">
                    <label htmlFor="cierre-observacion-input">
                      Observación gerencial (opcional, máx. {MAX_OBSERVACION_CIERRE_LENGTH} caracteres)
                    </label>
                    <textarea
                      id="cierre-observacion-input"
                      className="form-input cierre-textarea"
                      rows={3}
                      maxLength={MAX_OBSERVACION_CIERRE_LENGTH}
                      placeholder="Ej. Cierre mensual revisado con arqueos y bajas de inventario conformes."
                      value={observacionInput}
                      onChange={(e) => setObservacionInput(e.target.value)}
                    />
                    <span className="table-subtext">
                      {observacionInput.trim().length} / {MAX_OBSERVACION_CIERRE_LENGTH} caracteres
                    </span>
                  </div>

                  <div className="cierre-step-actions">
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => setActiveTab('previsualizar')}
                    >
                      Volver a revisar cifras
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={handleAdvanceToStep2}
                    >
                      Continuar a confirmación final (Paso 2)
                    </button>
                  </div>
                </div>
              ) : (
                <div className="cierre-confirm-step-box is-final-step">
                  <h4>Paso 2: Confirmación definitiva del período {syncedPreview.periodoEtiqueta}</h4>
                  <p className="panel-description">
                    Al pulsar el botón de confirmación se enviará una única solicitud definitiva al
                    servidor. No cierres la pestaña mientras finaliza la consolidación.
                  </p>

                  {observacionInput.trim() && (
                    <div className="cierre-obs-readonly">
                      <strong>Observación a guardar:</strong> {observacionInput.trim()}
                    </div>
                  )}

                  <label className="cierre-checkbox-row">
                    <input
                      type="checkbox"
                      checked={confirmCheckbox}
                      disabled={isConfirming}
                      onChange={(e) => setConfirmCheckbox(e.target.checked)}
                    />
                    <span>
                      Confirmo explícitamente que revisé la previsualización de{' '}
                      <strong>{syncedPreview.periodoEtiqueta}</strong> y autorizo generar el cierre
                      mensual definitivo e inmutable.
                    </span>
                  </label>

                  <div className="cierre-step-actions">
                    <button
                      type="button"
                      className="btn btn-outline"
                      disabled={isConfirming}
                      onClick={() => {
                        setConfirmStep(1);
                        setConfirmCheckbox(false);
                      }}
                    >
                      Volver al Paso 1
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      disabled={!confirmCheckbox || isConfirming}
                      onClick={() => void handleConfirmarDefinitivo()}
                    >
                      {isConfirming
                        ? 'Confirmando cierre mensual...'
                        : 'Confirmar cierre definitivo'}
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* PESTANA 3: HISTORIAL E INFORMES PDF                               */}
      {/* ================================================================= */}
      {activeTab === 'historial' && (
        <section className="panel-card">
          <div className="panel-header-row">
            <div>
              <h3>Historial de cierres mensuales confirmados</h3>
              <p className="panel-description">
                Consulta cualquier cierre histórico o descarga su informe interno PDF sin alterar el
                snapshot congelado.
              </p>
            </div>
            <div className="cierre-history-filters">
              <select
                aria-label="Filtrar historial por año"
                className="form-input cierre-compact-select"
                value={historyAnioFilter}
                onChange={(e) => setHistoryAnioFilter(e.target.value)}
              >
                <option value="">Todos los años</option>
                {yearOptions.map((y) => (
                  <option key={y} value={String(y)}>
                    {y}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={isLoadingHistorial}
                onClick={() => void fetchHistorial(historyAnioFilter)}
              >
                Actualizar
              </button>
            </div>
          </div>

          {historialError && (
            <div className="alert alert-error" role="alert">
              {historialError}
            </div>
          )}

          {isLoadingHistorial ? (
            <p className="panel-description">Cargando historial de cierres...</p>
          ) : historial.length === 0 ? (
            <div className="chart-empty-state">
              <p>
                <strong>Todavía no existen cierres mensuales confirmados</strong>
                {historyAnioFilter ? ` para el año ${historyAnioFilter}` : ''}.
              </p>
              <p className="table-subtext">
                Cuando finalice un mes y confirmes su cierre desde la pestaña correspondiente,
                aparecerá aquí con descarga permanente de su informe PDF interno.
              </p>
            </div>
          ) : (
            <div className="table-responsive">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Comprobante</th>
                    <th>Período</th>
                    <th>Fecha cierre (ECT)</th>
                    <th>Gerente</th>
                    <th className="text-right">Actividad comercial</th>
                    <th className="text-right">Recaudación real</th>
                    <th>Meta</th>
                    <th className="text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {historial.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <code>{item.numeroInforme}</code>
                      </td>
                      <td>
                        <strong>{item.periodoEtiqueta}</strong>
                        <div className="table-subtext">
                          {item.anio}-{String(item.mes).padStart(2, '0')}
                        </div>
                      </td>
                      <td>{formatEcuadorDateTime(item.fechaCierre)}</td>
                      <td>{item.usuarioCierreNombre}</td>
                      <td className="text-right">
                        <strong>{formatUsd(item.actividadComercialCompletada)}</strong>
                        <div className="table-subtext">
                          {item.cantidadVentas} v. / {item.cantidadPlanesEntregados} entr.
                        </div>
                      </td>
                      <td className="text-right">
                        <strong>{formatUsd(item.totalRecaudado)}</strong>
                        <div className="table-subtext">
                          Abonos: {formatUsd(item.totalAbonos)}
                        </div>
                      </td>
                      <td>
                        {item.metaConfigurada && item.porcentajeCumplimientoMeta !== null ? (
                          <span
                            className={
                              item.porcentajeCumplimientoMeta >= 100
                                ? 'pill pill-success'
                                : 'pill pill-info'
                            }
                          >
                            {item.porcentajeCumplimientoMeta.toFixed(1)}%
                          </span>
                        ) : (
                          <span className="pill pill-muted">Sin meta</span>
                        )}
                      </td>
                      <td className="text-right">
                        <div className="table-actions-group cierre-row-actions">
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => void handleOpenDetailModal(item.id)}
                          >
                            Ver detalle
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={downloadingPdfId !== null}
                            onClick={() => void handleDownloadPdf(item.id, item.numeroInforme)}
                          >
                            {downloadingPdfId === item.id ? 'Descargando...' : 'Descargar PDF'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Modal de detalle inmutable de un cierre historico */}
      {(isLoadingDetailModal || detailModalCierre || detailModalError) && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Detalle del cierre mensual histórico"
          onClick={() => {
            setDetailModalCierre(null);
            setDetailModalError(null);
          }}
        >
          <div
            className="modal-dialog cierre-detail-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div className="modal-title-group">
                <div className="modal-meta-row">
                  <span className="pill pill-success">CERRADO · INMUTABLE</span>
                  {detailModalCierre?.numeroInforme && (
                    <span className="pill pill-info">{detailModalCierre.numeroInforme}</span>
                  )}
                </div>
                <h2>
                  {detailModalCierre
                    ? `Cierre mensual — ${detailModalCierre.periodoEtiqueta}`
                    : 'Detalle de cierre mensual'}
                </h2>
                {detailModalCierre && (
                  <p className="modal-subtitle">
                    Confirmado por {detailModalCierre.usuarioCierreNombre} el{' '}
                    {formatEcuadorDateTime(detailModalCierre.fechaCierre)} (
                    {detailModalCierre.zonaHoraria})
                  </p>
                )}
              </div>
              <div className="modal-header-actions">
                {detailModalCierre?.id !== null && detailModalCierre?.id !== undefined && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={downloadingPdfId !== null}
                    onClick={() =>
                      void handleDownloadPdf(
                        detailModalCierre.id!,
                        detailModalCierre.numeroInforme
                      )
                    }
                  >
                    {downloadingPdfId === detailModalCierre.id
                      ? 'Descargando PDF...'
                      : 'Descargar PDF'}
                  </button>
                )}
                <button
                  type="button"
                  className="modal-close-btn"
                  aria-label="Cerrar detalle"
                  onClick={() => {
                    setDetailModalCierre(null);
                    setDetailModalError(null);
                  }}
                >
                  ×
                </button>
              </div>
            </div>

            <div className="modal-body">
              {isLoadingDetailModal && (
                <p className="panel-description">Cargando snapshot histórico del cierre...</p>
              )}
              {detailModalError && (
                <div className="alert alert-error" role="alert">
                  {detailModalError}
                </div>
              )}
              {detailModalCierre && (
                <>
                  {detailModalCierre.observacion && (
                    <div className="cierre-obs-readonly">
                      <strong>Observación gerencial:</strong> {detailModalCierre.observacion}
                    </div>
                  )}
                  <CierreMensualSnapshotDetail cierre={detailModalCierre} isFrozen />
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

