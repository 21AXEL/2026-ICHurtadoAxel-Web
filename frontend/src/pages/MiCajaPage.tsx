import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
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
  EstadoSesionCaja,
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

type MiCajaTab = 'turno' | 'historial';
type HistorialEstadoFiltro = 'TODAS' | EstadoSesionCaja;
type ArqueoEstadoFase = 'PENDIENTE' | 'EN_PROCESO' | 'REVISADO';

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

  // Navegación principal en dos pestañas
  const [activeTab, setActiveTab] = useState<MiCajaTab>('turno');
  const [historialFiltro, setHistorialFiltro] = useState<HistorialEstadoFiltro>('TODAS');

  // Estado para abrir nueva caja (cuando no hay turno abierto)
  const [montoInicialInput, setMontoInicialInput] = useState('');
  const [awaitingOpenConfirm, setAwaitingOpenConfirm] = useState(false);
  const [isOpening, setIsOpening] = useState(false);
  const [openError, setOpenError] = useState<string | null>(null);
  const [openedSession, setOpenedSession] = useState<SesionCajaItem | null>(null);

  // Estado para arqueo desplegable y cierre en 2 pasos (se preserva durante polling en vivo)
  const [isArqueoOpen, setIsArqueoOpen] = useState(false);
  const [denominationInputs, setDenominationInputs] = useState<Record<string, string>>(
    createEmptyDenominationInputs
  );
  const [hasTouchedDenomination, setHasTouchedDenomination] = useState(false);
  const [conteoConfirmado, setConteoConfirmado] = useState(false);
  const [confirmedExpectedSnapshot, setConfirmedExpectedSnapshot] =
    useState<ReviewSnapshot | null>(null);
  const [expectedChangedNotice, setExpectedChangedNotice] = useState<string | null>(null);
  const [observacionCierre, setObservacionCierre] = useState('');
  const [closeStep, setCloseStep] = useState<'edit' | 'review'>('edit');
  const [reviewSnapshot, setReviewSnapshot] = useState<ReviewSnapshot | null>(null);
  const [closeError, setCloseError] = useState<string | null>(null);
  const [staleWarning, setStaleWarning] = useState<string | null>(null);
  const [isClosing, setIsClosing] = useState(false);
  const [uncertainClose, setUncertainClose] = useState(false);
  const [isCheckingUncertain, setIsCheckingUncertain] = useState(false);
  const [lastClosedDetail, setLastClosedDetail] = useState<DetalleSesionCaja | null>(null);

  // Estado para consultar el detalle de cualquier sesión histórica en modal compacto
  const [selectedHistoryId, setSelectedHistoryId] = useState<number | null>(null);
  const [historyDetail, setHistoryDetail] = useState<DetalleSesionCaja | null>(null);
  const [isLoadingHistoryDetail, setIsLoadingHistoryDetail] = useState(false);
  const [historyDetailError, setHistoryDetailError] = useState<string | null>(null);

  const historyDetailAbortRef = useRef<AbortController | null>(null);
  const closeInFlightRef = useRef(false);
  const arqueoSectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    return () => {
      historyDetailAbortRef.current?.abort();
    };
  }, []);

  const closeHistoryDetail = useCallback(() => {
    historyDetailAbortRef.current?.abort();
    setSelectedHistoryId(null);
    setHistoryDetail(null);
    setHistoryDetailError(null);
  }, []);

  const cancelCloseReview = useCallback(() => {
    if (isClosing) return;
    setCloseStep('edit');
    setStaleWarning(null);
    setCloseError(null);
  }, [isClosing]);

  // Cierre con Escape de modales activos (revisión de cierre o detalle histórico)
  useEffect(() => {
    if (closeStep !== 'review' && selectedHistoryId === null) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (closeStep === 'review') {
        event.preventDefault();
        cancelCloseReview();
        return;
      }
      if (selectedHistoryId !== null) {
        event.preventDefault();
        closeHistoryDetail();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [closeStep, selectedHistoryId, cancelCloseReview, closeHistoryDetail]);

  const sesionAbierta = estadoActual?.tieneCajaAbierta ? estadoActual.sesion : null;
  const resumenFinanciero = resumenActual?.resumenFinanciero ?? null;
  const liveExpectedCents =
    resumenFinanciero !== null ? usdToCents(resumenFinanciero.totalEfectivoEsperado) : null;

  // Si cambia el efectivo esperado o se registran nuevos movimientos tras confirmar el conteo,
  // invalidar la confirmación del arqueo y exigir una nueva revisión antes del cierre.
  const isConteoConfirmadoVigente = useMemo(() => {
    if (!conteoConfirmado || !confirmedExpectedSnapshot || !resumenFinanciero || !sesionAbierta) {
      return false;
    }
    return (
      sesionAbierta.id === confirmedExpectedSnapshot.sesionId &&
      usdToCents(resumenFinanciero.totalEfectivoEsperado) ===
        confirmedExpectedSnapshot.expectedCents &&
      resumenFinanciero.cantidadMovimientos === confirmedExpectedSnapshot.cantidadMovimientos
    );
  }, [conteoConfirmado, confirmedExpectedSnapshot, resumenFinanciero, sesionAbierta]);

  useEffect(() => {
    if (
      conteoConfirmado &&
      confirmedExpectedSnapshot &&
      resumenFinanciero &&
      sesionAbierta &&
      !isConteoConfirmadoVigente
    ) {
      setConteoConfirmado(false);
      setConfirmedExpectedSnapshot(null);
      setExpectedChangedNotice(
        `El efectivo esperado se actualizó a ${formatUsd(resumenFinanciero.totalEfectivoEsperado)} por nuevas operaciones. Revisa tu conteo y vuelve a confirmarlo antes de cerrar.`
      );
    }
  }, [
    conteoConfirmado,
    confirmedExpectedSnapshot,
    resumenFinanciero,
    sesionAbierta,
    isConteoConfirmadoVigente,
  ]);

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

  // Cálculo exacto en centavos del conteo físico USD (solo billetes y monedas)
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

  const arqueoEstado: ArqueoEstadoFase = useMemo(() => {
    if (isConteoConfirmadoVigente && !arqueoCalc.hasInvalidQuantity) {
      return 'REVISADO';
    }
    if (hasTouchedDenomination || expectedChangedNotice !== null) {
      return 'EN_PROCESO';
    }
    return 'PENDIENTE';
  }, [
    isConteoConfirmadoVigente,
    arqueoCalc.hasInvalidQuantity,
    hasTouchedDenomination,
    expectedChangedNotice,
  ]);

  const sesionesFiltradas = useMemo(() => {
    if (historialFiltro === 'TODAS') return misSesiones;
    return misSesiones.filter((s) => s.estado === historialFiltro);
  }, [misSesiones, historialFiltro]);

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
      setIsArqueoOpen(false);
      setDenominationInputs(createEmptyDenominationInputs());
      setHasTouchedDenomination(false);
      setConteoConfirmado(false);
      setConfirmedExpectedSnapshot(null);
      setExpectedChangedNotice(null);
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

  const handleOpenArqueoPanel = () => {
    setIsArqueoOpen(true);
    window.setTimeout(() => {
      arqueoSectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    }, 30);
  };

  const handleDenominationChange = (key: string, value: string) => {
    if (isClosing || uncertainClose) return;
    if (value !== '' && !/^\d{0,6}$/.test(value)) {
      return;
    }
    setCloseError(null);
    setHasTouchedDenomination(true);
    setConteoConfirmado(false);
    setConfirmedExpectedSnapshot(null);
    setExpectedChangedNotice(null);
    setDenominationInputs((prev) => ({ ...prev, [key]: value }));
  };

  const handleToggleConteoConfirmado = (checked: boolean) => {
    if (isClosing || uncertainClose || !sesionAbierta || !resumenFinanciero) return;
    setCloseError(null);
    setExpectedChangedNotice(null);

    if (!checked) {
      setConteoConfirmado(false);
      setConfirmedExpectedSnapshot(null);
      return;
    }

    if (arqueoCalc.hasInvalidQuantity) {
      setCloseError(
        `Cantidad inválida en ${arqueoCalc.invalidLabel ?? 'una denominación'}. Usa únicamente números enteros no negativos (0 a 100000).`
      );
      setConteoConfirmado(false);
      setConfirmedExpectedSnapshot(null);
      return;
    }

    setConteoConfirmado(true);
    setConfirmedExpectedSnapshot({
      sesionId: sesionAbierta.id,
      expectedCents: usdToCents(resumenFinanciero.totalEfectivoEsperado),
      cantidadMovimientos: resumenFinanciero.cantidadMovimientos,
    });
  };

  const handleResetCounts = () => {
    if (isClosing || uncertainClose) return;
    setCloseError(null);
    setExpectedChangedNotice(null);
    setHasTouchedDenomination(false);
    setConteoConfirmado(false);
    setConfirmedExpectedSnapshot(null);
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
    if (arqueoEstado !== 'REVISADO') {
      setCloseError(
        'Completa y confirma el conteo físico de todas las denominaciones antes de revisar el cierre.'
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
    const updatedSnap: ReviewSnapshot = {
      sesionId: sesionAbierta.id,
      expectedCents: usdToCents(resumenFinanciero.totalEfectivoEsperado),
      cantidadMovimientos: resumenFinanciero.cantidadMovimientos,
    };
    setReviewSnapshot(updatedSnap);
    setConteoConfirmado(true);
    setConfirmedExpectedSnapshot(updatedSnap);
    setExpectedChangedNotice(null);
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
        setIsArqueoOpen(false);
        setCloseStep('edit');
        setReviewSnapshot(null);
        setCloseError(null);
        setStaleWarning(null);
        setDenominationInputs(createEmptyDenominationInputs());
        setHasTouchedDenomination(false);
        setConteoConfirmado(false);
        setConfirmedExpectedSnapshot(null);
        setExpectedChangedNotice(null);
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
    if (
      closeInFlightRef.current ||
      isClosing ||
      uncertainClose ||
      !sesionAbierta ||
      !reviewSnapshot
    ) {
      return;
    }
    if (isReviewStale) {
      setStaleWarning(
        'El saldo esperado de la caja cambió mientras revisabas el arqueo. Actualiza la revisión o vuelve a editar antes de confirmar.'
      );
      return;
    }

    closeInFlightRef.current = true;
    setCloseError(null);
    setStaleWarning(null);
    setIsClosing(true);

    const targetSessionId = sesionAbierta.id;

    try {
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

      const closed = await cerrarCaja({
        denominaciones: buildDenominacionesPayload(),
        observacionCierre: observacionCierre.trim() || null,
      });

      setLastClosedDetail(closed);
      setOpenedSession(null);
      setIsArqueoOpen(false);
      setDenominationInputs(createEmptyDenominationInputs());
      setHasTouchedDenomination(false);
      setConteoConfirmado(false);
      setConfirmedExpectedSnapshot(null);
      setExpectedChangedNotice(null);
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
      closeInFlightRef.current = false;
      setIsClosing(false);
    }
  };

  // ======================== DETALLE DE HISTORIAL PROPIO ========================

  const handleViewHistoryDetail = async (id: number) => {
    historyDetailAbortRef.current?.abort();
    const controller = new AbortController();
    historyDetailAbortRef.current = controller;

    setSelectedHistoryId(id);
    setHistoryDetail(null);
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

  const parsedPreviewMonto = MONTO_USD_PATTERN.test(montoInicialInput.trim().replace(',', '.'))
    ? Number(montoInicialInput.trim().replace(',', '.'))
    : null;

  const countedNonZeroRows = arqueoCalc.rows.filter((r) => (r.cantidad ?? 0) > 0);
  const transferCount =
    (resumenFinanciero?.cantidadVentasTransferencia ?? 0) +
    (resumenFinanciero?.cantidadAbonosTransferencia ?? 0);
  const cardCount =
    (resumenFinanciero?.cantidadVentasTarjeta ?? 0) +
    (resumenFinanciero?.cantidadAbonosTarjeta ?? 0);

  return (
    <div className="panel-page mc-page">
      {/* Encabezado compacto + 2 pestañas principales */}
      <div className="page-header-row mc-top-bar">
        <div className="mc-header-left">
          <div className="page-header">
            <h2>Mi caja</h2>
          </div>

          <div className="tab-bar" role="tablist" aria-label="Secciones de Mi caja">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'turno'}
              className={`tab-btn ${activeTab === 'turno' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('turno')}
            >
              Turno y arqueo
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'historial'}
              className={`tab-btn ${activeTab === 'historial' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('historial')}
            >
              Historial de cajas ({misSesiones.length})
            </button>
          </div>
        </div>

        <div className="live-status-bar">
          <span
            className="live-indicator"
            title="Actualización automática cada 5 segundos cuando la pestaña está visible"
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
        </div>
      </div>

      {loadError && (
        <div className="alert alert-error" role="alert">
          {loadError}
        </div>
      )}

      {activeTab === 'turno' ? (
        <>
          {openedSession && (
            <div className="alert alert-success" role="status">
              <strong>Caja #{openedSession.id} abierta</strong> con fondo inicial{' '}
              <strong>{formatUsd(openedSession.montoInicial)}</strong>.
            </div>
          )}

          {lastClosedDetail && (
            <div className="alert alert-success mc-closed-banner" role="status">
              <div>
                <strong>Cierre confirmado · Sesión #{lastClosedDetail.sesion.id}</strong> ·
                Esperado {formatUsd(lastClosedDetail.resumenFinanciero.totalEfectivoEsperado)} ·
                Contado{' '}
                {lastClosedDetail.sesion.totalContadoEfectivo !== null
                  ? formatUsd(lastClosedDetail.sesion.totalContadoEfectivo)
                  : '—'}{' '}
                · Diferencia{' '}
                {lastClosedDetail.sesion.diferenciaEfectivo !== null
                  ? formatSignedUsd(lastClosedDetail.sesion.diferenciaEfectivo)
                  : '—'}
              </div>
              <div className="mc-closed-banner-actions">
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => {
                    setSelectedHistoryId(lastClosedDetail.sesion.id);
                    setHistoryDetail(lastClosedDetail);
                    setHistoryDetailError(null);
                    setIsLoadingHistoryDetail(false);
                  }}
                >
                  Ver detalle
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setLastClosedDetail(null)}
                >
                  Ocultar
                </button>
              </div>
            </div>
          )}

          {isInitialLoading ? (
            <section className="panel-card">
              <p className="empty-state">Consultando estado y resumen de tu caja...</p>
            </section>
          ) : sesionAbierta ? (
            <div className="mc-turno-stack">
              {/* 1. RESUMEN FINANCIERO COMPACTO DEL TURNO ACTUAL */}
              <section className="panel-card mc-summary-card" aria-labelledby="caja-abierta-titulo">
                <div className="mc-shift-header">
                  <div className="mc-shift-identity">
                    <span className="pill pill-success">ABIERTA</span>
                    <h3 id="caja-abierta-titulo" className="mc-shift-title">
                      Sesión #{sesionAbierta.id}
                    </h3>
                    <span className="mc-shift-meta">
                      {sesionAbierta.usuarioNombre} (@{sesionAbierta.usuarioUsername}) · Apertura:{' '}
                      <strong>{formatDateTime(sesionAbierta.fechaApertura)}</strong>
                    </span>
                  </div>

                  <div className="mc-shift-actions">
                    <Link to="/cajero/historial" className="btn btn-outline btn-sm">
                      Ventas del turno
                    </Link>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() =>
                        isArqueoOpen ? setIsArqueoOpen(false) : handleOpenArqueoPanel()
                      }
                    >
                      {isArqueoOpen ? 'Ocultar arqueo' : 'Cerrar caja'}
                    </button>
                  </div>
                </div>

                {resumenFinanciero ? (
                  <div className="mc-finance-layout">
                    {/* Bloque A: Efectivo físico en gaveta */}
                    <div className="mc-finance-group mc-finance-cash">
                      <div className="mc-group-header">
                        <span className="mc-group-label">Efectivo en gaveta</span>
                        <span className="pill pill-success">Cuenta física</span>
                      </div>

                      <div className="mc-cash-grid">
                        <div className="mc-kpi-card mc-kpi-hero">
                          <span className="mc-kpi-label">Efectivo físico esperado</span>
                          <strong className="mc-kpi-value mc-num">
                            {formatUsd(resumenFinanciero.totalEfectivoEsperado)}
                          </strong>
                        </div>

                        <div className="mc-kpi-card">
                          <span className="mc-kpi-label">Fondo inicial</span>
                          <strong className="mc-kpi-value mc-num">
                            {formatUsd(resumenFinanciero.montoInicial)}
                          </strong>
                        </div>

                        <div className="mc-kpi-card">
                          <span className="mc-kpi-label">Ventas en efectivo</span>
                          <strong className="mc-kpi-value mc-num">
                            {formatUsd(resumenFinanciero.totalVentasEfectivo)}
                          </strong>
                          <span className="mc-kpi-sub">
                            {resumenFinanciero.cantidadVentasEfectivo}{' '}
                            {resumenFinanciero.cantidadVentasEfectivo === 1 ? 'venta' : 'ventas'}
                          </span>
                        </div>

                        <div className="mc-kpi-card">
                          <span className="mc-kpi-label">Abonos Plan Separe (efectivo)</span>
                          <strong className="mc-kpi-value mc-num">
                            {formatUsd(resumenFinanciero.totalAbonosEfectivo)}
                          </strong>
                          <span className="mc-kpi-sub">
                            {resumenFinanciero.cantidadAbonosEfectivo}{' '}
                            {resumenFinanciero.cantidadAbonosEfectivo === 1 ? 'abono' : 'abonos'}
                          </span>
                        </div>

                        {(resumenFinanciero.totalEgresosEfectivo > 0 ||
                          resumenFinanciero.cantidadEgresosEfectivo > 0) && (
                          <div className="mc-kpi-card">
                            <span className="mc-kpi-label">Egresos en efectivo</span>
                            <strong className="mc-kpi-value mc-num metric-deducted">
                              −{formatUsd(resumenFinanciero.totalEgresosEfectivo)}
                            </strong>
                            <span className="mc-kpi-sub">
                              {resumenFinanciero.cantidadEgresosEfectivo}{' '}
                              {resumenFinanciero.cantidadEgresosEfectivo === 1
                                ? 'egreso'
                                : 'egresos'}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Bloque B: Medios electrónicos fuera de gaveta */}
                    <div className="mc-finance-group mc-finance-electronic">
                      <div className="mc-group-header">
                        <span className="mc-group-label">Pagos electrónicos</span>
                        <span className="pill pill-muted">Fuera de gaveta</span>
                      </div>

                      <div className="mc-electronic-grid">
                        <div className="mc-kpi-card">
                          <span className="mc-kpi-label">Transferencias</span>
                          <strong className="mc-kpi-value mc-num">
                            {formatUsd(resumenFinanciero.totalTransferencias)}
                          </strong>
                          <span className="mc-kpi-sub">
                            {transferCount} {transferCount === 1 ? 'cobro' : 'cobros'}
                            {resumenFinanciero.cantidadAbonosTransferencia > 0
                              ? ` · incl. ${resumenFinanciero.cantidadAbonosTransferencia} abono(s)`
                              : ''}
                          </span>
                        </div>

                        <div className="mc-kpi-card">
                          <span className="mc-kpi-label">Tarjetas</span>
                          <strong className="mc-kpi-value mc-num">
                            {formatUsd(resumenFinanciero.totalTarjetas)}
                          </strong>
                          <span className="mc-kpi-sub">
                            {cardCount} {cardCount === 1 ? 'cobro' : 'cobros'}
                            {resumenFinanciero.cantidadAbonosTarjeta > 0
                              ? ` · incl. ${resumenFinanciero.cantidadAbonosTarjeta} abono(s)`
                              : ''}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="empty-state">Cargando resumen financiero...</p>
                )}
              </section>

              {/* 2. ARQUEO COMPACTO DESPLEGABLE Y ACCESO DIRECTO A CIERRE */}
              <section
                ref={arqueoSectionRef}
                className="panel-card mc-arqueo-card"
                aria-labelledby="arqueo-caja-titulo"
              >
                <div className="mc-arqueo-header">
                  <div className="mc-arqueo-title-group">
                    <h3 id="arqueo-caja-titulo">Arqueo físico USD</h3>
                    {resumenFinanciero && (
                      <div className="mc-arqueo-inline-metrics" aria-live="polite">
                        <span>
                          Esperado:{' '}
                          <strong className="mc-num">
                            {formatUsd(resumenFinanciero.totalEfectivoEsperado)}
                          </strong>
                        </span>

                        {arqueoEstado === 'PENDIENTE' ? (
                          <span className="pill pill-muted">Pendiente de conteo</span>
                        ) : arqueoEstado === 'EN_PROCESO' ? (
                          <>
                            <span>
                              Contado provisional:{' '}
                              <strong className="mc-num">
                                {formatCentsUsd(arqueoCalc.totalContadoCentavos)}
                              </strong>
                            </span>
                            <span>
                              Dif. provisional:{' '}
                              <strong className="mc-num">
                                {arqueoCalc.diferenciaCentavos !== null
                                  ? formatSignedUsd(arqueoCalc.diferenciaCentavos / 100)
                                  : '—'}
                              </strong>
                            </span>
                            <span className="pill pill-info">En proceso</span>
                          </>
                        ) : (
                          <>
                            <span>
                              Contado:{' '}
                              <strong className="mc-num">
                                {formatCentsUsd(arqueoCalc.totalContadoCentavos)}
                              </strong>
                            </span>
                            <span>
                              Diferencia:{' '}
                              <strong
                                className={`mc-num ${
                                  arqueoCalc.estadoCuadre === 'FALTANTE'
                                    ? 'metric-deducted'
                                    : arqueoCalc.estadoCuadre === 'CUADRADA'
                                      ? 'caja-amount-highlight'
                                      : ''
                                }`}
                              >
                                {arqueoCalc.diferenciaCentavos !== null
                                  ? formatSignedUsd(arqueoCalc.diferenciaCentavos / 100)
                                  : '—'}
                              </strong>
                            </span>
                            <span className={getCuadrePillClass(arqueoCalc.estadoCuadre)}>
                              {getCuadreLabel(arqueoCalc.estadoCuadre)}
                            </span>
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="mc-arqueo-header-actions">
                    {isArqueoOpen && (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={handleResetCounts}
                        disabled={isClosing || uncertainClose}
                      >
                        Limpiar
                      </button>
                    )}
                    <button
                      type="button"
                      className={`btn btn-sm ${isArqueoOpen ? 'btn-outline' : 'btn-primary'}`}
                      onClick={() => setIsArqueoOpen((prev) => !prev)}
                      aria-expanded={isArqueoOpen}
                      aria-controls="mc-arqueo-panel-body"
                    >
                      {isArqueoOpen ? 'Ocultar arqueo' : 'Realizar arqueo'}
                    </button>
                  </div>
                </div>

                {uncertainClose && (
                  <div className="alert alert-warning" role="alert">
                    <strong>Resultado incierto del cierre:</strong> No se recibió confirmación del
                    servidor. Comprueba el estado real antes de continuar.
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

                {expectedChangedNotice && closeStep !== 'review' && (
                  <div className="alert alert-warning" role="alert">
                    {expectedChangedNotice}
                  </div>
                )}

                {closeError && closeStep !== 'review' && (
                  <div className="alert alert-error" role="alert">
                    {closeError}
                  </div>
                )}

                {isArqueoOpen && (
                  <form
                    id="mc-arqueo-panel-body"
                    onSubmit={handleProceedToReview}
                    className="mc-arqueo-form"
                    noValidate
                  >
                    <div className="mc-arqueo-columns">
                      {/* Billetes USD */}
                      <div className="mc-denom-group">
                        <div className="mc-denom-group-head">
                          <span>Billetes USD</span>
                          <span>Cant.</span>
                          <span className="mc-align-right">Subtotal</span>
                        </div>
                        <div className="mc-denom-list">
                          {USD_BILLETES.map((def) => {
                            const row = rowByKey.get(def.key);
                            const isInvalid = row?.cantidad === null;
                            return (
                              <div
                                key={def.key}
                                className={`mc-denom-row ${isInvalid ? 'arqueo-row-invalid' : ''}`}
                              >
                                <label htmlFor={`denom-${def.key}`} className="mc-denom-label">
                                  <strong className="mc-num">
                                    {formatUsd(def.valorDenominacion)}
                                  </strong>
                                  <span>Billete</span>
                                </label>
                                <input
                                  id={`denom-${def.key}`}
                                  type="text"
                                  inputMode="numeric"
                                  className="mc-denom-input mc-num"
                                  value={denominationInputs[def.key] ?? '0'}
                                  onChange={(e) =>
                                    handleDenominationChange(def.key, e.target.value)
                                  }
                                  onFocus={(e) => e.currentTarget.select()}
                                  disabled={isClosing || uncertainClose}
                                  aria-label={`Cantidad de ${def.label}`}
                                />
                                <span className="mc-denom-subtotal mc-num">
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
                      <div className="mc-denom-group">
                        <div className="mc-denom-group-head">
                          <span>Monedas USD</span>
                          <span>Cant.</span>
                          <span className="mc-align-right">Subtotal</span>
                        </div>
                        <div className="mc-denom-list">
                          {USD_MONEDAS.map((def) => {
                            const row = rowByKey.get(def.key);
                            const isInvalid = row?.cantidad === null;
                            return (
                              <div
                                key={def.key}
                                className={`mc-denom-row ${isInvalid ? 'arqueo-row-invalid' : ''}`}
                              >
                                <label htmlFor={`denom-${def.key}`} className="mc-denom-label">
                                  <strong className="mc-num">
                                    {formatUsd(def.valorDenominacion)}
                                  </strong>
                                  <span>Moneda</span>
                                </label>
                                <input
                                  id={`denom-${def.key}`}
                                  type="text"
                                  inputMode="numeric"
                                  className="mc-denom-input mc-num"
                                  value={denominationInputs[def.key] ?? '0'}
                                  onChange={(e) =>
                                    handleDenominationChange(def.key, e.target.value)
                                  }
                                  onFocus={(e) => e.currentTarget.select()}
                                  disabled={isClosing || uncertainClose}
                                  aria-label={`Cantidad de ${def.label}`}
                                />
                                <span className="mc-denom-subtotal mc-num">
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

                    <label className="checkbox-row mc-confirm-count-row">
                      <input
                        id="arqueo-confirmar-conteo"
                        type="checkbox"
                        checked={conteoConfirmado && isConteoConfirmadoVigente}
                        onChange={(e) => handleToggleConteoConfirmado(e.target.checked)}
                        disabled={
                          isClosing ||
                          uncertainClose ||
                          !resumenFinanciero ||
                          arqueoCalc.hasInvalidQuantity
                        }
                      />
                      <span>
                        Confirmo que terminé de contar físicamente todas las denominaciones (total
                        contado:{' '}
                        <strong className="mc-num">
                          {formatCentsUsd(arqueoCalc.totalContadoCentavos)}
                        </strong>
                        ).
                      </span>
                    </label>

                    <div className="mc-arqueo-footer">
                      <div className="field-group mc-obs-field">
                        <label htmlFor="caja-obs-cierre">Observación de cierre (opcional)</label>
                        <input
                          id="caja-obs-cierre"
                          type="text"
                          maxLength={1000}
                          placeholder="Ej. Novedades del turno o motivo de diferencia..."
                          value={observacionCierre}
                          onChange={(e) => setObservacionCierre(e.target.value)}
                          disabled={isClosing || uncertainClose}
                        />
                      </div>

                      <div className="mc-arqueo-submit">
                        <button
                          type="submit"
                          className="btn btn-danger"
                          disabled={
                            isClosing ||
                            uncertainClose ||
                            !resumenFinanciero ||
                            arqueoCalc.hasInvalidQuantity ||
                            arqueoEstado !== 'REVISADO'
                          }
                        >
                          Revisar cierre
                        </button>
                      </div>
                    </div>
                  </form>
                )}
              </section>
            </div>
          ) : (
            /* SIN CAJA ABIERTA: FORMULARIO COMPACTO PARA ABRIR UN NUEVO TURNO */
            <section className="panel-card caja-open-card" aria-labelledby="abrir-caja-titulo">
              <div className="modal-meta-row">
                <span className="pill pill-muted">Sin caja abierta</span>
              </div>
              <h3 id="abrir-caja-titulo">Abrir caja</h3>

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
                </div>

                {awaitingOpenConfirm && parsedPreviewMonto !== null ? (
                  <div
                    className="confirm-action-box"
                    role="region"
                    aria-label="Confirmar apertura de caja"
                  >
                    <strong>Confirmar apertura de caja</strong>
                    <p>
                      Responsable: <strong>{user?.nombreCompleto}</strong> · Fondo inicial:{' '}
                      <strong className="mc-num">{formatUsd(parsedPreviewMonto)}</strong>.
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
                          'Confirmar apertura'
                        )}
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => setAwaitingOpenConfirm(false)}
                        disabled={isOpening}
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                ) : (
                  <button type="submit" className="btn btn-primary btn-full" disabled={isOpening}>
                    Abrir caja
                  </button>
                )}
              </form>
            </section>
          )}
        </>
      ) : (
        /* PESTAÑA B: HISTORIAL DE CAJAS COMPACTO */
        <section className="panel-card" aria-labelledby="mis-sesiones-titulo">
          <div className="panel-header-row">
            <h3 id="mis-sesiones-titulo">Historial de cajas ({sesionesFiltradas.length})</h3>
            <div className="mc-history-filters" role="group" aria-label="Filtrar sesiones por estado">
              {(['TODAS', 'ABIERTA', 'CERRADA'] as const).map((estado) => (
                <button
                  key={estado}
                  type="button"
                  className={`btn btn-sm ${
                    historialFiltro === estado ? 'btn-primary' : 'btn-outline'
                  }`}
                  onClick={() => setHistorialFiltro(estado)}
                >
                  {estado === 'TODAS' ? 'Todas' : estado === 'ABIERTA' ? 'Abiertas' : 'Cerradas'}
                </button>
              ))}
            </div>
          </div>

          {isInitialLoading ? (
            <p className="empty-state">Cargando historial de cajas...</p>
          ) : sesionesFiltradas.length === 0 ? (
            <p className="empty-state">No hay sesiones registradas con este filtro.</p>
          ) : (
            <div className="table-responsive">
              <table className="data-table mc-history-table">
                <thead>
                  <tr>
                    <th>Sesión</th>
                    <th>Cajero</th>
                    <th>Apertura</th>
                    <th>Cierre</th>
                    <th>Estado</th>
                    <th className="mc-align-right">Diferencia</th>
                    <th>Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {sesionesFiltradas.map((sesion) => (
                    <tr
                      key={sesion.id}
                      className={selectedHistoryId === sesion.id ? 'row-selected' : ''}
                    >
                      <td>
                        <strong>#{sesion.id}</strong>
                      </td>
                      <td>{sesion.usuarioNombre}</td>
                      <td className="nowrap-cell">{formatDateTime(sesion.fechaApertura)}</td>
                      <td className="nowrap-cell">
                        {sesion.fechaCierre ? (
                          formatDateTime(sesion.fechaCierre)
                        ) : (
                          <span className="cell-subtext-inline">En curso</span>
                        )}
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
                      <td className="nowrap-cell mc-align-right">
                        {sesion.estado === 'CERRADA' && sesion.diferenciaEfectivo !== null ? (
                          <span className="mc-diff-cell">
                            <strong
                              className={`mc-num ${
                                sesion.resultadoCuadre === 'FALTANTE'
                                  ? 'metric-deducted'
                                  : sesion.resultadoCuadre === 'CUADRADA'
                                    ? 'caja-amount-highlight'
                                    : ''
                              }`}
                            >
                              {formatSignedUsd(sesion.diferenciaEfectivo)}
                            </strong>
                            {sesion.resultadoCuadre && (
                              <span className={getCuadrePillClass(sesion.resultadoCuadre)}>
                                {getCuadreLabel(sesion.resultadoCuadre)}
                              </span>
                            )}
                          </span>
                        ) : (
                          <span className="cell-subtext-inline">—</span>
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => void handleViewHistoryDetail(sesion.id)}
                        >
                          Ver detalle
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

      {/* MODAL COMPACTO DE CONFIRMACIÓN DEFINITIVA DE CIERRE DE CAJA */}
      {closeStep === 'review' && sesionAbierta && resumenFinanciero && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              cancelCloseReview();
            }
          }}
        >
          <div
            className="modal-dialog mc-close-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-confirmar-cierre-titulo"
          >
            <header className="modal-header mc-modal-header-compact">
              <div className="modal-title-group">
                <div className="modal-meta-row">
                  <span className="pill pill-warning">Cierre definitivo</span>
                  <span className="pill pill-muted">Caja #{sesionAbierta.id}</span>
                </div>
                <h2 id="modal-confirmar-cierre-titulo">Confirmar cierre de caja</h2>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={cancelCloseReview}
                disabled={isClosing}
                aria-label="Cancelar cierre de caja"
              >
                ✕
              </button>
            </header>

            <div className="modal-body mc-modal-body-compact">
              {(staleWarning || isReviewStale) && (
                <div className="alert alert-warning" role="alert">
                  <strong>El saldo cambió durante la revisión:</strong>{' '}
                  {staleWarning ??
                    `Nuevo efectivo esperado: ${formatUsd(resumenFinanciero.totalEfectivoEsperado)}.`}
                  <div className="partial-actions">
                    <button
                      type="button"
                      className="inline-link-btn"
                      onClick={handleAcceptUpdatedSummaryInReview}
                      disabled={isClosing}
                    >
                      Actualizar revisión
                    </button>
                    <span>·</span>
                    <button
                      type="button"
                      className="inline-link-btn"
                      onClick={cancelCloseReview}
                      disabled={isClosing}
                    >
                      Volver a editar
                    </button>
                  </div>
                </div>
              )}

              {closeError && (
                <div className="alert alert-error" role="alert">
                  {closeError}
                </div>
              )}

              <dl className="mc-review-grid">
                <div>
                  <dt>Caja</dt>
                  <dd>#{sesionAbierta.id}</dd>
                </div>
                <div>
                  <dt>Responsable</dt>
                  <dd>{sesionAbierta.usuarioNombre}</dd>
                </div>
                <div>
                  <dt>Fondo inicial</dt>
                  <dd className="mc-num">{formatUsd(resumenFinanciero.montoInicial)}</dd>
                </div>
                <div>
                  <dt>Efectivo esperado</dt>
                  <dd className="mc-num">{formatUsd(resumenFinanciero.totalEfectivoEsperado)}</dd>
                </div>
                <div>
                  <dt>Efectivo contado</dt>
                  <dd className="mc-num">{formatCentsUsd(arqueoCalc.totalContadoCentavos)}</dd>
                </div>
                <div>
                  <dt>Diferencia del arqueo</dt>
                  <dd className="mc-diff-cell">
                    <strong
                      className={`mc-num ${
                        arqueoCalc.estadoCuadre === 'FALTANTE'
                          ? 'metric-deducted'
                          : arqueoCalc.estadoCuadre === 'CUADRADA'
                            ? 'caja-amount-highlight'
                            : ''
                      }`}
                    >
                      {arqueoCalc.diferenciaCentavos !== null
                        ? formatSignedUsd(arqueoCalc.diferenciaCentavos / 100)
                        : '—'}
                    </strong>
                    <span className={getCuadrePillClass(arqueoCalc.estadoCuadre)}>
                      {getCuadreLabel(arqueoCalc.estadoCuadre)}
                    </span>
                  </dd>
                </div>
              </dl>

              {countedNonZeroRows.length === 0 ? (
                <p className="mc-review-note">
                  Conteo físico en cero (<strong>$0.00</strong>).
                </p>
              ) : (
                <div className="table-responsive mc-review-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Denominación</th>
                        <th className="mc-align-right">Cant.</th>
                        <th className="mc-align-right">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody>
                      {countedNonZeroRows.map((row) => (
                        <tr key={row.def.key}>
                          <td>
                            {row.def.tipoMoneda === 'BILLETE' ? 'Billete' : 'Moneda'}{' '}
                            <strong className="mc-num">
                              {formatUsd(row.def.valorDenominacion)}
                            </strong>
                          </td>
                          <td className="mc-align-right mc-num">{row.cantidad}</td>
                          <td className="mc-align-right mc-num">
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
                  <strong>Observación:</strong> {observacionCierre.trim()}
                </div>
              )}

              <div className="mc-modal-footer">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={cancelCloseReview}
                  disabled={isClosing}
                >
                  Cancelar
                </button>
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
                    'Confirmar cierre'
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL COMPACTO DE DETALLE DE SESIÓN HISTÓRICA */}
      {selectedHistoryId !== null && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              closeHistoryDetail();
            }
          }}
        >
          <div
            className="modal-dialog mc-history-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-detalle-sesion-titulo"
          >
            <header className="modal-header mc-modal-header-compact">
              <div className="modal-title-group">
                {historyDetail && (
                  <div className="modal-meta-row">
                    <span
                      className={`pill ${
                        historyDetail.sesion.estado === 'CERRADA' ? 'pill-muted' : 'pill-success'
                      }`}
                    >
                      {historyDetail.sesion.estado}
                    </span>
                    {historyDetail.sesion.estado === 'CERRADA' &&
                      (historyDetail.resultadoCuadre ?? historyDetail.sesion.resultadoCuadre) && (
                        <span
                          className={getCuadrePillClass(
                            historyDetail.resultadoCuadre ?? historyDetail.sesion.resultadoCuadre
                          )}
                        >
                          {getCuadreLabel(
                            historyDetail.resultadoCuadre ?? historyDetail.sesion.resultadoCuadre
                          )}
                        </span>
                      )}
                  </div>
                )}
                <h2 id="modal-detalle-sesion-titulo">Detalle de sesión #{selectedHistoryId}</h2>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={closeHistoryDetail}
                aria-label="Cerrar detalle de sesión"
              >
                ✕
              </button>
            </header>

            <div className="modal-body mc-modal-body-compact">
              {isLoadingHistoryDetail ? (
                <p className="empty-state">Cargando detalle de la sesión #{selectedHistoryId}...</p>
              ) : historyDetailError ? (
                <div className="alert alert-error" role="alert">
                  {historyDetailError}
                </div>
              ) : historyDetail ? (
                <DetalleSesionCajaCard detail={historyDetail} embedded />
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
