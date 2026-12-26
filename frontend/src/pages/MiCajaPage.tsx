import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { DetalleSesionCajaCard } from '../components/DetalleSesionCajaCard';
import { useAuth } from '../context/AuthContext';
import { formatCajaError, useMiCajaLive } from '../hooks/useMiCajaLive';
import { ApiError } from '../services/apiClient';
import {
  abrirCaja,
  cerrarCaja,
  listarMisSesionesCaja,
  obtenerCajaActual,
  obtenerDetalleMiSesionCaja,
  obtenerResumenCajaActual,
} from '../services/cajaService';
import type {
  DenominacionArqueoPayload,
  DetalleSesionCaja,
  SesionCajaItem,
} from '../types/caja';
import { formatUsd } from '../utils/productPresentation';
import {
  USD_BILLETES,
  USD_DENOMINATIONS,
  USD_MONEDAS,
  createEmptyDenominationInputs,
  estadoCuadreFromCents,
  formatCentsUsd,
  formatSignedUsd,
  getCuadreLabel,
  getCuadrePillClass,
  parseNonNegativeInteger,
  usdToCents,
  type UsdDenominationDef,
} from '../utils/usdDenominations';

const MONTO_USD_PATTERN = /^\d{1,10}(\.\d{1,2})?$/;

interface ReviewSnapshot {
  sesionId: number;
  expectedCents: number;
  cantidadMovimientos: number;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('es-EC', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'America/Guayaquil',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatTime(date: Date | null): string {
  if (!date) return '—';
  return new Intl.DateTimeFormat('es-EC', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'America/Guayaquil',
  }).format(date);
}

export function MiCajaPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const {
    estadoActual,
    resumenActual,
    misSesiones,
    isInitialLoading,
    isRefreshing,
    error: loadError,
    lastUpdatedAt,
    refreshNow,
  } = useMiCajaLive(20);

  // Estado para abrir nueva caja (cuando no hay turno abierto)
  const [montoInicialInput, setMontoInicialInput] = useState('');
  const [awaitingOpenConfirm, setAwaitingOpenConfirm] = useState(false);
  const [isOpening, setIsOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  const [openedSession, setOpenedSession] = useState<SesionCajaItem | null>(null);

  // Estado para arqueo USD y cierre en 2 pasos (se preserva durante polling en vivo)
  const [denominationInputs, setDenominationInputs] = useState<Record<string, string>>(
    createEmptyDenominationInputs
  );
  const [observacionCierre, setObservacionCierre] = useState('');
  const [closeStep, setCloseStep] = useState<'edit' | 'review'>('edit');
  const [reviewSnapshot, setReviewSnapshot] = useState<ReviewSnapshot | null>(null);
  const [closeError, setCloseError] = useState<string | null>(null);
  const [staleWarning, setStaleWarning] = useState<string | null>(null);
  const [isClosing, setIsClosing] = useState(false);
  const [uncertainClose, setUncertainClose] = useState(false);
  const [isCheckingUncertain, setIsCheckingUncertain] = useState(false);
  const [lastClosedDetail, setLastClosedDetail] = useState<DetalleSesionCaja | null>(null);

  // Estado para consultar el detalle de cualquier sesion propia en el historial
  const [selectedHistoryId, setSelectedHistoryId] = useState<number | null>(null);
  const [historyDetail, setHistoryDetail] = useState<DetalleSesionCaja | null>(null);
  const [isLoadingHistoryDetail, setIsLoadingHistoryDetail] = useState(false);
  const [historyDetailError, setHistoryDetailError] = useState<string | null>(null);
  const historyDetailAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      historyDetailAbortRef.current?.abort();
    };
  }, []);

  const sesionAbierta = estadoActual?.tieneCajaAbierta ? estadoActual.sesion : null;
  const resumenFinanciero = resumenActual?.resumenFinanciero ?? null;
  const liveExpectedCents =
    resumenFinanciero !== null ? usdToCents(resumenFinanciero.totalEfectivoEsperado) : null;

  // Detectar cambios en la caja mientras el cajero revisa su arqueo
  const isReviewStale = useMemo(() => {
    if (closeStep !== 'review' || !reviewSnapshot || !resumenFinanciero || !sesionAbierta) {
      return false;
    }
    return (
      sesionAbierta.id !== reviewSnapshot.sesionId ||
      usdToCents(resumenFinanciero.totalEfectivoEsperado) !== reviewSnapshot.expectedCents ||
      resumenFinanciero.cantidadMovimientos !== reviewSnapshot.cantidadMovimientos
    );
  }, [closeStep, reviewSnapshot, resumenFinanciero, sesionAbierta]);

  // Calculo exacto en centavos del conteo fisico USD
  const arqueoCalc = useMemo(() => {
    let totalContadoCentavos = 0;
    let hasInvalidQuantity = false;
    let invalidLabel: string | null = null;
    const rows: Array<{
      def: UsdDenominationDef;
      cantidad: number | null;
      subtotalCentavos: number;
    }> = [];

    for (const def of USD_DENOMINATIONS) {
      const raw = denominationInputs[def.key] ?? '0';
      const parsed = parseNonNegativeInteger(raw);
      if (parsed === null) {
        hasInvalidQuantity = true;
        if (!invalidLabel) invalidLabel = def.label;
        rows.push({ def, cantidad: null, subtotalCentavos: 0 });
      } else {
        const sub = def.valorCentavos * parsed;
        totalContadoCentavos += sub;
        rows.push({ def, cantidad: parsed, subtotalCentavos: sub });
      }
    }

    const diferenciaCentavos =
      liveExpectedCents !== null ? totalContadoCentavos - liveExpectedCents : null;
    const estadoCuadre =
      diferenciaCentavos !== null ? estadoCuadreFromCents(diferenciaCentavos) : null;

    return {
      rows,
      totalContadoCentavos,
      diferenciaCentavos,
      estadoCuadre,
      hasInvalidQuantity,
      invalidLabel,
    };
  }, [denominationInputs, liveExpectedCents]);

  const rowByKey = useMemo(() => {
    const map = new Map<string, { cantidad: number | null; subtotalCentavos: number }>();
    for (const row of arqueoCalc.rows) {
      map.set(row.def.key, {
        cantidad: row.cantidad,
        subtotalCentavos: row.subtotalCentavos,
      });
    }
    return map;
  }, [arqueoCalc.rows]);

  // ======================== APERTURA DE CAJA ========================

  const parseAndValidateMonto = (): number | null => {
    const normalized = montoInicialInput.trim().replace(',', '.');
    if (!normalized) {
      setOpenError('Ingresa el fondo inicial en USD (puede ser 0.00).');
      return null;
    }
    if (normalized.startsWith('-')) {
      setOpenError('El fondo inicial no puede ser negativo.');
      return null;
    }
    if (!MONTO_USD_PATTERN.test(normalized)) {
      setOpenError(
        'Formato inválido. Ingresa un monto numérico no negativo con máximo 2 decimales (ej. 0.00 o 50.00).'
      );
      return null;
    }
    const parsed = Number(normalized);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setOpenError('El fondo inicial debe ser un número válido mayor o igual a 0.');
      return null;
    }
    return Number(parsed.toFixed(2));
  };

  const handleRequestOpenConfirm = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isOpening) return;
    setOpenError(null);
    setOpenedSession(null);

    if (parseAndValidateMonto() === null) return;
    setAwaitingOpenConfirm(true);
  };

  const handleConfirmOpen = async () => {
    if (isOpening) return;
    setOpenError(null);

    const monto = parseAndValidateMonto();
    if (monto === null) {
      setAwaitingOpenConfirm(false);
      return;
    }

    setIsOpening(true);
    try {
      const created = await abrirCaja({ montoInicial: monto });
      setOpenedSession(created);
      setLastClosedDetail(null);
      setMontoInicialInput('');
      setAwaitingOpenConfirm(false);
      setDenominationInputs(createEmptyDenominationInputs());
      setObservacionCierre('');
      setCloseStep('edit');
      setReviewSnapshot(null);
      setCloseError(null);
      setStaleWarning(null);
      setUncertainClose(false);
      await refreshNow();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/login', { replace: true });
        return;
      }
      setAwaitingOpenConfirm(false);
      setOpenError(formatCajaError(err));
      if (err instanceof ApiError && err.status === 409) {
        await refreshNow();
      }
    } finally {
      setIsOpening(false);
    }
  };

  // ======================== ARQUEO Y CIERRE EN 2 PASOS ========================

  const handleDenominationChange = (key: string, value: string) => {
    if (isClosing || uncertainClose) return;
    // Permitir vacio temporal o digitos enteros (sin decimales ni signo negativo)
    if (value !== '' && !/^\d{0,6}$/.test(value)) {
      return;
    }
    setCloseError(null);
    setDenominationInputs((prev) => ({ ...prev, [key]: value }));
  };

  const handleResetCounts = () => {
    if (isClosing || uncertainClose) return;
    setCloseError(null);
    setDenominationInputs(createEmptyDenominationInputs());
  };

  const buildDenominacionesPayload = (): DenominacionArqueoPayload[] => {
    const nonZero = arqueoCalc.rows
      .filter((r) => (r.cantidad ?? 0) > 0)
      .map((r) => ({
        tipoMoneda: r.def.tipoMoneda,
        valorDenominacion: r.def.valorDenominacion,
        cantidad: r.cantidad ?? 0,
      }));
    if (nonZero.length > 0) {
      return nonZero;
    }
    // Si el conteo fisico total es $0.00, enviar una denominacion USD valida con cantidad 0
    return [
      {
        tipoMoneda: 'BILLETE',
        valorDenominacion: 1.0,
        cantidad: 0,
      },
    ];
  };

  const handleProceedToReview = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isClosing || uncertainClose || !sesionAbierta || !resumenFinanciero) return;

    setCloseError(null);
    setStaleWarning(null);

    if (arqueoCalc.hasInvalidQuantity) {
      setCloseError(
        `Cantidad inválida en ${arqueoCalc.invalidLabel ?? 'una denominación'}. Usa únicamente números enteros no negativos (0 a 100000).`
      );
      return;
    }
    if (observacionCierre.trim().length > 1000) {
      setCloseError('La observación de cierre no puede superar 1000 caracteres.');
      return;
    }

    setReviewSnapshot({
      sesionId: sesionAbierta.id,
      expectedCents: usdToCents(resumenFinanciero.totalEfectivoEsperado),
      cantidadMovimientos: resumenFinanciero.cantidadMovimientos,
    });
    setCloseStep('review');
  };

  const handleAcceptUpdatedSummaryInReview = () => {
    if (!sesionAbierta || !resumenFinanciero) return;
    setReviewSnapshot({
      sesionId: sesionAbierta.id,
      expectedCents: usdToCents(resumenFinanciero.totalEfectivoEsperado),
      cantidadMovimientos: resumenFinanciero.cantidadMovimientos,
    });
    setStaleWarning(null);
    setCloseError(null);
  };

  const verifyRealStateAfterUncertainClose = async (targetSessionId: number) => {
    setIsCheckingUncertain(true);
    try {
      const [actual, sesiones] = await Promise.all([
        obtenerCajaActual(),
        listarMisSesionesCaja(20),
      ]);

      const closedMatch = sesiones.find(
        (s) => s.id === targetSessionId && s.estado === 'CERRADA'
      );

      if (closedMatch) {
        const closedDetail = await obtenerDetalleMiSesionCaja(targetSessionId);
        setLastClosedDetail(closedDetail);
        setUncertainClose(false);
        setCloseStep('edit');
        setReviewSnapshot(null);
        setCloseError(null);
        setStaleWarning(null);
        setDenominationInputs(createEmptyDenominationInputs());
        setObservacionCierre('');
        await refreshNow();
        return;
      }

      if (actual.tieneCajaAbierta && actual.sesion?.id === targetSessionId) {
        setUncertainClose(false);
        setCloseStep('edit');
        setReviewSnapshot(null);
        setCloseError(
          `Verificación completada: la caja #${targetSessionId} sigue ABIERTA. Revisa el resumen actualizado antes de intentar cerrar nuevamente.`
        );
        await refreshNow();
        return;
      }

      setUncertainClose(false);
      await refreshNow();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/login', { replace: true });
        return;
      }
      setCloseError(
        'Aún no fue posible comprobar el estado real en el servidor. No reintentes el cierre hasta confirmar si la caja ya quedó cerrada.'
      );
    } finally {
      setIsCheckingUncertain(false);
    }
  };

  const handleConfirmClose = async () => {
    if (isClosing || uncertainClose || !sesionAbierta || !reviewSnapshot) return;
    if (isReviewStale) {
      setStaleWarning(
        'El saldo esperado de la caja cambió mientras revisabas el arqueo. Actualiza la revisión o vuelve a editar antes de confirmar.'
      );
      return;
    }

    setCloseError(null);
    setStaleWarning(null);
    setIsClosing(true);

    const targetSessionId = sesionAbierta.id;

    try {
      // 1. Revalidar el resumen financiero en el servidor justo antes de enviar el cierre definitivo
      const freshResumen = await obtenerResumenCajaActual();
      const freshExpectedCents = usdToCents(freshResumen.resumenFinanciero.totalEfectivoEsperado);
      const freshMovs = freshResumen.resumenFinanciero.cantidadMovimientos;

      if (
        freshResumen.sesion.id !== reviewSnapshot.sesionId ||
        freshExpectedCents !== reviewSnapshot.expectedCents ||
        freshMovs !== reviewSnapshot.cantidadMovimientos
      ) {
        setStaleWarning(
          `Se registró una nueva operación en la caja #${targetSessionId} durante la revisión (nuevo efectivo esperado: ${formatUsd(freshResumen.resumenFinanciero.totalEfectivoEsperado)}). Revisa las diferencias actualizadas antes de confirmar.`
        );
        await refreshNow();
        return;
      }

      // 2. Enviar cierre definitivo con denominaciones USD validadas
      const closed = await cerrarCaja({
        denominaciones: buildDenominacionesPayload(),
        observacionCierre: observacionCierre.trim() || null,
      });

      setLastClosedDetail(closed);
      setOpenedSession(null);
      setDenominationInputs(createEmptyDenominationInputs());
      setObservacionCierre('');
      setCloseStep('edit');
      setReviewSnapshot(null);
      setCloseError(null);
      setStaleWarning(null);
      setUncertainClose(false);

      await refreshNow();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/login', { replace: true });
        return;
      }

      // Error ambiguo de red o 5xx: NO reintentar automaticamente; consultar estado real primero
      if (err instanceof ApiError && (err.status === 0 || err.status >= 500)) {
        setUncertainClose(true);
        setCloseError(formatCajaError(err));
        await verifyRealStateAfterUncertainClose(targetSessionId);
        return;
      }

      if (err instanceof ApiError && (err.status === 404 || err.status === 409)) {
        setCloseError(formatCajaError(err));
        setCloseStep('edit');
        setReviewSnapshot(null);
        await refreshNow();
        return;
      }

      setCloseError(formatCajaError(err));
    } finally {
      setIsClosing(false);
    }
  };

  // ======================== DETALLE DE HISTORIAL PROPIO ========================

  const handleViewHistoryDetail = async (id: number) => {
    historyDetailAbortRef.current?.abort();
    const controller = new AbortController();
    historyDetailAbortRef.current = controller;

    setSelectedHistoryId(id);
    setIsLoadingHistoryDetail(true);
    setHistoryDetailError(null);

    try {
      const detail = await obtenerDetalleMiSesionCaja(id, controller.signal);
      setHistoryDetail(detail);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (err instanceof ApiError && err.status === 401) {
        navigate('/login', { replace: true });
        return;
      }
      setHistoryDetailError(formatCajaError(err));
      setHistoryDetail(null);
    } finally {
      setIsLoadingHistoryDetail(false);
    }
  };

  const closeHistoryDetail = () => {
    historyDetailAbortRef.current?.abort();
    setSelectedHistoryId(null);
    setHistoryDetail(null);
    setHistoryDetailError(null);
  };

  const parsedPreviewMonto = MONTO_USD_PATTERN.test(montoInicialInput.trim().replace(',', '.'))
    ? Number(montoInicialInput.trim().replace(',', '.'))
    : null;

  const countedNonZeroRows = arqueoCalc.rows.filter((r) => (r.cantidad ?? 0) > 0);

  return (
    <div className="panel-page">
      <div className="page-header-row">
        <div className="page-header">
          <span className="pill pill-cashier">Cajero · Turno y arqueo de caja</span>
          <h2>Mi caja</h2>
          <p className="welcome-subtitle">
            Controla tu turno de caja en vivo, realiza el arqueo físico por denominaciones USD y
            confirma el cierre definitivo de tu sesión.
          </p>
        </div>

        <div className="live-status-bar">
          <span
            className="live-indicator"
            title="Se actualiza automáticamente cada 5 segundos cuando la pestaña está visible y al volver a ella"
          >
            <span className={`live-dot ${isRefreshing ? 'is-syncing' : ''}`} aria-hidden="true" />
            <span>En vivo · {formatTime(lastUpdatedAt)}</span>
          </span>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => void refreshNow()}
            disabled={isRefreshing}
          >
            {isRefreshing ? 'Actualizando...' : 'Actualizar'}
          </button>
          {sesionAbierta && (
            <Link to="/cajero/nueva-venta" className="btn btn-primary btn-sm">
              Nueva venta
            </Link>
          )}
          <Link to="/cajero" className="btn btn-outline btn-sm">
            ← Inicio
          </Link>
        </div>
      </div>

      {loadError && (
        <div className="alert alert-error" role="alert">
          {loadError}
        </div>
      )}

      {openedSession && (
        <div className="alert alert-success" role="status">
          <strong>Turno de caja #{openedSession.id} abierto correctamente</strong> con fondo inicial{' '}
          <strong>{formatUsd(openedSession.montoInicial)}</strong>.
        </div>
      )}

      {lastClosedDetail && (
        <DetalleSesionCajaCard
          detail={lastClosedDetail}
          title={`Cierre de caja confirmado — Sesión #${lastClosedDetail.sesion.id}`}
          isCloseConfirmation
          onClose={() => setLastClosedDetail(null)}
          closeLabel="Ocultar resumen de cierre"
        />
      )}

      {isInitialLoading ? (
        <section className="panel-card">
          <p className="empty-state">Consultando el estado real y resumen financiero de tu caja...</p>
        </section>
      ) : sesionAbierta ? (
        <>
          {/* 1. RESUMEN FINANCIERO REAL DE LA CAJA ABIERTA */}
          <section className="panel-card" aria-labelledby="caja-abierta-titulo">
            <div className="panel-header-row">
              <div>
                <div className="modal-meta-row" style={{ marginBottom: '0.35rem' }}>
                  <span className="pill pill-success">ABIERTA</span>
                  <span className="pill pill-muted">Sesión #{sesionAbierta.id}</span>
                </div>
                <h2 id="caja-abierta-titulo">Resumen financiero de tu caja actual</h2>
                <p className="panel-description">
                  Responsable: <strong>{sesionAbierta.usuarioNombre}</strong> (@
                  {sesionAbierta.usuarioUsername}) · Apertura:{' '}
                  <strong>{formatDateTime(sesionAbierta.fechaApertura)}</strong>.
                </p>
              </div>
              <Link to="/cajero/historial" className="btn btn-outline btn-sm">
                Ver ventas del turno
              </Link>
            </div>

            {resumenFinanciero ? (
              <dl className="caja-detail-grid">
                <div className="caja-detail-item">
                  <dt>Fondo inicial (USD)</dt>
                  <dd>{formatUsd(resumenFinanciero.montoInicial)}</dd>
                </div>
                <div className="caja-detail-item">
                  <dt>Ventas en efectivo</dt>
                  <dd>
                    {formatUsd(resumenFinanciero.totalVentasEfectivo)}{' '}
                    <span className="cell-subtext-inline">
                      ({resumenFinanciero.cantidadVentasEfectivo}{' '}
                      {resumenFinanciero.cantidadVentasEfectivo === 1 ? 'venta' : 'ventas'})
                    </span>
                  </dd>
                </div>
                <div className="caja-detail-item">
                  <dt>Transferencias (fuera de gaveta)</dt>
                  <dd>
                    {formatUsd(resumenFinanciero.totalTransferencias)}{' '}
                    <span className="cell-subtext-inline">
                      ({resumenFinanciero.cantidadVentasTransferencia}{' '}
                      {resumenFinanciero.cantidadVentasTransferencia === 1 ? 'venta' : 'ventas'})
                    </span>
                  </dd>
                </div>
                <div className="caja-detail-item">
                  <dt>Tarjetas (fuera de gaveta)</dt>
                  <dd>
                    {formatUsd(resumenFinanciero.totalTarjetas)}{' '}
                    <span className="cell-subtext-inline">
                      ({resumenFinanciero.cantidadVentasTarjeta}{' '}
                      {resumenFinanciero.cantidadVentasTarjeta === 1 ? 'venta' : 'ventas'})
                    </span>
                  </dd>
                </div>
                {(resumenFinanciero.totalAbonosEfectivo > 0 ||
                  resumenFinanciero.cantidadAbonosEfectivo > 0) && (
                  <div className="caja-detail-item">
                    <dt>Abonos Plan Separe (efectivo)</dt>
                    <dd>
                      {formatUsd(resumenFinanciero.totalAbonosEfectivo)}{' '}
                      <span className="cell-subtext-inline">
                        ({resumenFinanciero.cantidadAbonosEfectivo})
                      </span>
                    </dd>
                  </div>
                )}
                {(resumenFinanciero.totalAbonosTransferencia > 0 ||
                  resumenFinanciero.cantidadAbonosTransferencia > 0) && (
                  <div className="caja-detail-item">
                    <dt>Abonos Plan Separe (transf.)</dt>
                    <dd>
                      {formatUsd(resumenFinanciero.totalAbonosTransferencia)}{' '}
                      <span className="cell-subtext-inline">
                        ({resumenFinanciero.cantidadAbonosTransferencia})
                      </span>
                    </dd>
                  </div>
                )}
                {(resumenFinanciero.totalAbonosTarjeta > 0 ||
                  resumenFinanciero.cantidadAbonosTarjeta > 0) && (
                  <div className="caja-detail-item">
                    <dt>Abonos Plan Separe (tarjeta)</dt>
                    <dd>
                      {formatUsd(resumenFinanciero.totalAbonosTarjeta)}{' '}
                      <span className="cell-subtext-inline">
                        ({resumenFinanciero.cantidadAbonosTarjeta})
                      </span>
                    </dd>
                  </div>
                )}
                {(resumenFinanciero.totalEgresosEfectivo > 0 ||
                  resumenFinanciero.cantidadEgresosEfectivo > 0) && (
                  <div className="caja-detail-item">
                    <dt>Egresos manuales (efectivo)</dt>
                    <dd className="metric-deducted">
                      −{formatUsd(resumenFinanciero.totalEgresosEfectivo)}{' '}
                      <span className="cell-subtext-inline">
                        ({resumenFinanciero.cantidadEgresosEfectivo})
                      </span>
                    </dd>
                  </div>
                )}
                <div className="caja-detail-item">
                  <dt>Efectivo físico esperado en caja</dt>
                  <dd className="caja-amount-highlight">
                    {formatUsd(resumenFinanciero.totalEfectivoEsperado)}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="empty-state">Calculando resumen financiero desde el servidor...</p>
            )}
          </section>

          {/* 2. CONTAR DINERO DE CAJA Y CIERRE EN DOS PASOS */}
          <section className="panel-card" aria-labelledby="arqueo-caja-titulo">
            <div className="panel-header-row">
              <div>
                <h2 id="arqueo-caja-titulo">Contar dinero de caja</h2>
                <p className="panel-description">
                  Ingresa únicamente los billetes y monedas USD físicos que hay en tu gaveta. Los
                  cobros por transferencia y tarjeta no se suman al efectivo esperado ni al arqueo
                  físico.
                </p>
              </div>
              {closeStep === 'edit' && (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={handleResetCounts}
                  disabled={isClosing || uncertainClose}
                >
                  Limpiar conteo
                </button>
              )}
            </div>

            {uncertainClose && (
              <div className="alert alert-warning" role="alert">
                <strong>Resultado incierto del cierre:</strong> No se recibió confirmación del
                servidor y no se realizó ningún reintento automático. Comprueba el estado real de tu
                caja antes de continuar.
                <div className="partial-actions">
                  <button
                    type="button"
                    className="inline-link-btn"
                    disabled={isCheckingUncertain}
                    onClick={() => void verifyRealStateAfterUncertainClose(sesionAbierta.id)}
                  >
                    {isCheckingUncertain
                      ? 'Comprobando estado real...'
                      : 'Comprobar estado real de la caja'}
                  </button>
                </div>
              </div>
            )}

            {(staleWarning || isReviewStale) && (
              <div className="alert alert-warning" role="alert">
                <strong>El resumen de la caja cambió durante la revisión:</strong>{' '}
                {staleWarning ??
                  `El efectivo esperado actualizado por el servidor ahora es ${
                    resumenFinanciero
                      ? formatUsd(resumenFinanciero.totalEfectivoEsperado)
                      : '—'
                  }. Revisa los nuevos valores antes de confirmar el cierre.`}
                <div className="partial-actions">
                  <button
                    type="button"
                    className="inline-link-btn"
                    onClick={handleAcceptUpdatedSummaryInReview}
                    disabled={isClosing}
                  >
                    Actualizar revisión con el nuevo saldo
                  </button>
                  <span>·</span>
                  <button
                    type="button"
                    className="inline-link-btn"
                    onClick={() => {
                      setCloseStep('edit');
                      setStaleWarning(null);
                    }}
                    disabled={isClosing}
                  >
                    Volver a editar conteo
                  </button>
                </div>
              </div>
            )}

            {closeError && (
              <div className="alert alert-error" role="alert">
                {closeError}
              </div>
            )}

            {/* Barra de totales en vivo (exacta en centavos) */}
            {resumenFinanciero && (
              <div className="venta-totals-summary" aria-live="polite">
                <div className="venta-total-box">
                  <small>Efectivo esperado (servidor)</small>
                  <strong>{formatUsd(resumenFinanciero.totalEfectivoEsperado)}</strong>
                </div>
                <div className="venta-total-box">
                  <small>Total contado físico</small>
                  <strong>{formatCentsUsd(arqueoCalc.totalContadoCentavos)}</strong>
                </div>
                <div className="venta-total-box">
                  <small>Diferencia estimada</small>
                  <strong
                    className={
                      arqueoCalc.estadoCuadre === 'FALTANTE'
                        ? 'metric-deducted'
                        : arqueoCalc.estadoCuadre === 'CUADRADA'
                          ? 'caja-amount-highlight'
                          : ''
                    }
                  >
                    {arqueoCalc.diferenciaCentavos !== null
                      ? formatSignedUsd(arqueoCalc.diferenciaCentavos / 100)
                      : '—'}
                  </strong>
                </div>
                <div className="venta-total-box">
                  <small>Resultado preliminar</small>
                  <div>
                    <span className={getCuadrePillClass(arqueoCalc.estadoCuadre)}>
                      {getCuadreLabel(arqueoCalc.estadoCuadre)}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {closeStep === 'edit' ? (
              <form onSubmit={handleProceedToReview} className="login-form" noValidate>
                <div className="arqueo-columns">
                  {/* Billetes USD */}
                  <div className="arqueo-group-card">
                    <h3 className="subpanel-title">Billetes USD</h3>
                    <div className="arqueo-list">
                      {USD_BILLETES.map((def) => {
                        const row = rowByKey.get(def.key);
                        const isInvalid = row?.cantidad === null;
                        return (
                          <div
                            key={def.key}
                            className={`arqueo-row ${isInvalid ? 'arqueo-row-invalid' : ''}`}
                          >
                            <label htmlFor={`denom-${def.key}`} className="arqueo-label">
                              <strong>{formatUsd(def.valorDenominacion)}</strong>
                              <span className="cell-subtext-inline">Billete</span>
                            </label>
                            <input
                              id={`denom-${def.key}`}
                              type="text"
                              inputMode="numeric"
                              className="arqueo-qty-input"
                              value={denominationInputs[def.key] ?? '0'}
                              onChange={(e) => handleDenominationChange(def.key, e.target.value)}
                              onFocus={(e) => e.currentTarget.select()}
                              disabled={isClosing || uncertainClose}
                              aria-label={`Cantidad de ${def.label}`}
                            />
                            <span className="arqueo-subtotal">
                              {isInvalid
                                ? 'Inválido'
                                : formatCentsUsd(row?.subtotalCentavos ?? 0)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Monedas USD */}
                  <div className="arqueo-group-card">
                    <h3 className="subpanel-title">Monedas USD</h3>
                    <div className="arqueo-list">
                      {USD_MONEDAS.map((def) => {
                        const row = rowByKey.get(def.key);
                        const isInvalid = row?.cantidad === null;
                        return (
                          <div
                            key={def.key}
                            className={`arqueo-row ${isInvalid ? 'arqueo-row-invalid' : ''}`}
                          >
                            <label htmlFor={`denom-${def.key}`} className="arqueo-label">
                              <strong>{formatUsd(def.valorDenominacion)}</strong>
                              <span className="cell-subtext-inline">Moneda</span>
                            </label>
                            <input
                              id={`denom-${def.key}`}
                              type="text"
                              inputMode="numeric"
                              className="arqueo-qty-input"
                              value={denominationInputs[def.key] ?? '0'}
                              onChange={(e) => handleDenominationChange(def.key, e.target.value)}
                              onFocus={(e) => e.currentTarget.select()}
                              disabled={isClosing || uncertainClose}
                              aria-label={`Cantidad de ${def.label}`}
                            />
                            <span className="arqueo-subtotal">
                              {isInvalid
                                ? 'Inválido'
                                : formatCentsUsd(row?.subtotalCentavos ?? 0)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="field-group">
                  <label htmlFor="caja-obs-cierre">Observación de cierre (opcional)</label>
                  <textarea
                    id="caja-obs-cierre"
                    className="textarea-input"
                    rows={3}
                    maxLength={1000}
                    placeholder="Ej. Novedades del turno, justificación de faltante/sobrante o nota de entrega..."
                    value={observacionCierre}
                    onChange={(e) => setObservacionCierre(e.target.value)}
                    disabled={isClosing || uncertainClose}
                  />
                  <span className="field-hint">
                    Máximo 1000 caracteres. Recomendado detallar el motivo si existe faltante o
                    sobrante.
                  </span>
                </div>

                <button
                  type="submit"
                  className="btn btn-primary btn-full"
                  disabled={
                    isClosing ||
                    uncertainClose ||
                    !resumenFinanciero ||
                    arqueoCalc.hasInvalidQuantity
                  }
                >
                  Revisar arqueo y preparar cierre
                </button>
              </form>
            ) : (
              /* PASO B: REVISION Y CONFIRMACION DEFINITIVA */
              <div
                className="confirm-action-box arqueo-review-box"
                role="region"
                aria-label="Revisión final antes de cerrar la caja"
              >
                <div className="panel-header-row">
                  <div>
                    <strong>Paso 2 de 2 · Revisar arqueo y confirmar cierre definitivo</strong>
                    <p style={{ marginTop: '0.25rem' }}>
                      Advertencia: el cierre de la sesión <strong>#{sesionAbierta.id}</strong> es
                      una operación <strong>definitiva</strong>. Al confirmarlo, tu caja quedará{' '}
                      <strong>CERRADA</strong> y no podrás registrar nuevas ventas hasta abrir un
                      nuevo turno.
                    </p>
                  </div>
                </div>

                {countedNonZeroRows.length === 0 ? (
                  <p className="buyer-empty-hint">
                    No se registraron billetes ni monedas mayores a 0 (total contado:{' '}
                    <strong>$0.00</strong>).
                  </p>
                ) : (
                  <div className="table-responsive">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Tipo</th>
                          <th>Denominación</th>
                          <th>Cantidad</th>
                          <th>Subtotal</th>
                        </tr>
                      </thead>
                      <tbody>
                        {countedNonZeroRows.map((row) => (
                          <tr key={row.def.key}>
                            <td>
                              <span
                                className={`pill ${
                                  row.def.tipoMoneda === 'BILLETE' ? 'pill-info' : 'pill-simple'
                                }`}
                              >
                                {row.def.tipoMoneda}
                              </span>
                            </td>
                            <td>
                              <strong>{formatUsd(row.def.valorDenominacion)}</strong>
                            </td>
                            <td>{row.cantidad}</td>
                            <td>
                              <strong>{formatCentsUsd(row.subtotalCentavos)}</strong>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {observacionCierre.trim() && (
                  <div className="caja-obs-box">
                    <strong>Observación registrada:</strong> {observacionCierre.trim()}
                  </div>
                )}

                <div className="action-row">
                  <button
                    type="button"
                    className="btn btn-danger"
                    onClick={() => void handleConfirmClose()}
                    disabled={isClosing || uncertainClose || isReviewStale}
                  >
                    {isClosing ? (
                      <>
                        <span className="spinner" aria-hidden="true" />
                        <span>Cerrando caja...</span>
                      </>
                    ) : (
                      'Confirmar cierre definitivo'
                    )}
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => {
                      setCloseStep('edit');
                      setStaleWarning(null);
                      setCloseError(null);
                    }}
                    disabled={isClosing}
                  >
                    Volver a editar sin perder cantidades
                  </button>
                </div>
              </div>
            )}
          </section>
        </>
      ) : (
        /* SIN CAJA ABIERTA: FORMULARIO PARA ABRIR UN NUEVO TURNO */
        <section className="panel-card caja-open-card" aria-labelledby="abrir-caja-titulo">
          <span className="pill pill-muted">Sin caja abierta</span>
          <h2 id="abrir-caja-titulo">Abrir caja</h2>
          <p className="panel-description">
            Actualmente no tienes una sesión de caja abierta. Registra el fondo inicial en USD para
            iniciar tu turno como <strong>{user?.nombreCompleto}</strong>. Mientras tu caja esté
            cerrada no podrás registrar nuevas ventas.
          </p>

          {openError && (
            <div className="alert alert-error" role="alert">
              {openError}
            </div>
          )}

          <form onSubmit={handleRequestOpenConfirm} className="login-form" noValidate>
            <div className="field-group">
              <label htmlFor="caja-monto-inicial">Fondo inicial (USD)</label>
              <input
                id="caja-monto-inicial"
                type="text"
                inputMode="decimal"
                placeholder="Ej. 50.00"
                value={montoInicialInput}
                onChange={(e) => {
                  setMontoInicialInput(e.target.value);
                  setAwaitingOpenConfirm(false);
                }}
                disabled={isOpening}
                required
              />
              <span className="field-hint">
                Ingresa un monto mayor o igual a 0.00 con máximo dos decimales (usa punto decimal).
              </span>
            </div>

            {awaitingOpenConfirm && parsedPreviewMonto !== null ? (
              <div
                className="confirm-action-box"
                role="region"
                aria-label="Confirmar apertura de caja"
              >
                <strong>Confirmar apertura de caja</strong>
                <p>
                  Se abrirá un turno de caja a nombre de <strong>{user?.nombreCompleto}</strong> con
                  un fondo inicial de <strong>{formatUsd(parsedPreviewMonto)}</strong>.
                </p>
                <div className="action-row">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void handleConfirmOpen()}
                    disabled={isOpening}
                  >
                    {isOpening ? (
                      <>
                        <span className="spinner" aria-hidden="true" />
                        <span>Abriendo caja...</span>
                      </>
                    ) : (
                      'Confirmar y abrir turno'
                    )}
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setAwaitingOpenConfirm(false)}
                    disabled={isOpening}
                  >
                    Volver a editar
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="submit"
                className="btn btn-primary btn-full"
                disabled={isOpening}
              >
                Abrir caja
              </button>
            )}
          </form>
        </section>
      )}

      {/* DETALLE DE SESION HISTORICA SELECCIONADA */}
      {selectedHistoryId !== null && (
        isLoadingHistoryDetail ? (
          <section className="panel-card">
            <p className="empty-state">Cargando detalle de la sesión #{selectedHistoryId}...</p>
          </section>
        ) : historyDetailError ? (
          <div className="alert alert-error" role="alert">
            {historyDetailError}
          </div>
        ) : historyDetail ? (
          <DetalleSesionCajaCard detail={historyDetail} onClose={closeHistoryDetail} />
        ) : null
      )}

      {/* HISTORIAL DE SESIONES PROPIAS */}
      <section className="panel-card" aria-labelledby="mis-sesiones-titulo">
        <div className="panel-header-row">
          <div>
            <h2 id="mis-sesiones-titulo">Historial de mis sesiones de caja</h2>
            <p className="panel-description">
              {misSesiones.length}{' '}
              {misSesiones.length === 1 ? 'sesión registrada' : 'sesiones registradas'} bajo tu
              usuario.
            </p>
          </div>
        </div>

        {isInitialLoading ? (
          <p className="empty-state">Cargando historial de tus sesiones...</p>
        ) : misSesiones.length === 0 ? (
          <p className="empty-state">
            Todavía no tienes sesiones de caja registradas en tu historial.
          </p>
        ) : (
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Sesión</th>
                  <th>Estado</th>
                  <th>Fondo inicial</th>
                  <th>Esperado / Contado</th>
                  <th>Transf. / Tarjetas</th>
                  <th>Cuadre</th>
                  <th>Apertura</th>
                  <th>Cierre</th>
                  <th>Detalle</th>
                </tr>
              </thead>
              <tbody>
                {misSesiones.map((sesion) => (
                  <tr
                    key={sesion.id}
                    className={selectedHistoryId === sesion.id ? 'row-selected' : ''}
                  >
                    <td>
                      <strong>#{sesion.id}</strong>
                    </td>
                    <td>
                      <span
                        className={`pill ${
                          sesion.estado === 'ABIERTA' ? 'pill-success' : 'pill-muted'
                        }`}
                      >
                        {sesion.estado}
                      </span>
                    </td>
                    <td>
                      <strong>{formatUsd(sesion.montoInicial)}</strong>
                    </td>
                    <td className="nowrap-cell">
                      {sesion.estado === 'CERRADA' &&
                      sesion.totalEfectivoEsperado !== null &&
                      sesion.totalContadoEfectivo !== null ? (
                        <>
                          {formatUsd(sesion.totalEfectivoEsperado)} /{' '}
                          <strong>{formatUsd(sesion.totalContadoEfectivo)}</strong>
                        </>
                      ) : (
                        <span className="cell-subtext-inline">En curso</span>
                      )}
                    </td>
                    <td className="nowrap-cell">
                      {sesion.estado === 'CERRADA' ? (
                        <>
                          {sesion.totalTransferencias !== null
                            ? formatUsd(sesion.totalTransferencias)
                            : '—'}{' '}
                          /{' '}
                          {sesion.totalTarjetas !== null
                            ? formatUsd(sesion.totalTarjetas)
                            : '—'}
                        </>
                      ) : (
                        <span className="cell-subtext-inline">Ver detalle</span>
                      )}
                    </td>
                    <td>
                      {sesion.estado === 'CERRADA' && sesion.resultadoCuadre ? (
                        <span className={getCuadrePillClass(sesion.resultadoCuadre)}>
                          {getCuadreLabel(sesion.resultadoCuadre)}
                        </span>
                      ) : (
                        <span className="cell-subtext-inline">—</span>
                      )}
                    </td>
                    <td className="nowrap-cell">{formatDateTime(sesion.fechaApertura)}</td>
                    <td className="nowrap-cell">
                      {sesion.fechaCierre ? (
                        formatDateTime(sesion.fechaCierre)
                      ) : (
                        <span className="cell-subtext-inline">En curso</span>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className={`btn btn-sm ${
                          selectedHistoryId === sesion.id ? 'btn-primary' : 'btn-outline'
                        }`}
                        onClick={() => void handleViewHistoryDetail(sesion.id)}
                      >
                        {selectedHistoryId === sesion.id ? 'Viendo' : 'Ver detalle'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
