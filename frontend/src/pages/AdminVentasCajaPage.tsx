import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DetalleSesionCajaCard } from '../components/DetalleSesionCajaCard';
import { VentaDetalleCard } from '../components/VentaDetalleCard';
import { formatCajaError } from '../hooks/useMiCajaLive';
import { useSesionesCajaLive } from '../hooks/useSesionesCajaLive';
import { formatVentaError, useVentasLive } from '../hooks/useVentasLive';
import { ApiError } from '../services/apiClient';
import { obtenerDetalleSesionSupervision } from '../services/cajaService';
import { CONSUMIDOR_FINAL_IDENTIFICACION } from '../services/clienteService';
import { listarUsuarios } from '../services/usuarioService';
import { obtenerVentaPorId } from '../services/ventaService';
import type { DetalleSesionCaja, EstadoSesionCaja } from '../types/caja';
import type { UsuarioItem } from '../types/usuario';
import type { VentaItem } from '../types/venta';
import { getPaymentMethodLabel, getPaymentMethodPillClass } from '../utils/paymentMethods';
import { formatUsd } from '../utils/productPresentation';
import { formatSignedUsd, getCuadreLabel, getCuadrePillClass } from '../utils/usdDenominations';

type AdminVentasCajaTab = 'ventas' | 'sesiones';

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

export function AdminVentasCajaPage() {
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<AdminVentasCajaTab>('ventas');
  const [responsables, setResponsables] = useState<UsuarioItem[]>([]);

  // Filtros y modal de detalle de sesiones de caja (GET /api/caja/sesiones y /detalle)
  const [estadoFiltro, setEstadoFiltro] = useState<EstadoSesionCaja | ''>('');
  const [usuarioFiltro, setUsuarioFiltro] = useState<string>('');
  const [limite, setLimite] = useState<number>(50);
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [sessionDetail, setSessionDetail] = useState<DetalleSesionCaja | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const detailAbortRef = useRef<AbortController | null>(null);

  // Filtros y modal de comprobante de ventas (GET /api/ventas y GET /api/ventas/{id})
  const [ventaUsuarioFiltro, setVentaUsuarioFiltro] = useState<string>('');
  const [ventaSesionFiltro, setVentaSesionFiltro] = useState<string>('');
  const [ventaLimite, setVentaLimite] = useState<number>(50);
  const [selectedVentaId, setSelectedVentaId] = useState<number | null>(null);
  const [ventaDetalle, setVentaDetalle] = useState<VentaItem | null>(null);
  const [isLoadingVentaDetail, setIsLoadingVentaDetail] = useState(false);
  const [ventaDetailError, setVentaDetailError] = useState<string | null>(null);
  const ventaDetailAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let active = true;
    const loadResponsables = async () => {
      try {
        const usuarios = await listarUsuarios();
        if (active) {
          setResponsables(
            usuarios.filter((u) => u.rol === 'CAJERO' || u.rol === 'ADMINISTRADOR')
          );
        }
      } catch {
        // Las tablas de supervisión funcionan normalmente aunque no se cargue el filtro de usuarios
      }
    };
    void loadResponsables();
    return () => {
      active = false;
    };
  }, []);

  const {
    sesiones,
    isInitialLoading,
    isRefreshing,
    error,
    lastUpdatedAt,
    refreshNow,
  } = useSesionesCajaLive({
    estado: estadoFiltro || undefined,
    usuarioId: usuarioFiltro ? Number(usuarioFiltro) : undefined,
    limite,
  });

  const {
    ventas,
    isInitialLoading: isLoadingVentas,
    isRefreshing: isRefreshingVentas,
    error: ventasError,
    lastUpdatedAt: ventasLastUpdatedAt,
    refreshNow: refreshVentas,
  } = useVentasLive({
    mode: 'supervision',
    usuarioId: ventaUsuarioFiltro ? Number(ventaUsuarioFiltro) : undefined,
    sesionCajaId: ventaSesionFiltro ? Number(ventaSesionFiltro) : undefined,
    limite: ventaLimite,
  });

  const closeVentaDetail = useCallback(() => {
    ventaDetailAbortRef.current?.abort();
    setSelectedVentaId(null);
    setVentaDetalle(null);
    setVentaDetailError(null);
  }, []);

  const closeDetail = useCallback(() => {
    detailAbortRef.current?.abort();
    setSelectedSessionId(null);
    setSessionDetail(null);
    setDetailError(null);
  }, []);

  useEffect(() => {
    return () => {
      detailAbortRef.current?.abort();
      ventaDetailAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (selectedVentaId === null && selectedSessionId === null) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (selectedVentaId !== null) {
        event.preventDefault();
        closeVentaDetail();
        return;
      }
      if (selectedSessionId !== null) {
        event.preventDefault();
        closeDetail();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [selectedVentaId, selectedSessionId, closeVentaDetail, closeDetail]);

  const ventasResumen = useMemo(() => {
    let totalEfectivo = 0;
    let totalElectronico = 0;
    for (const v of ventas) {
      if (v.medioPago === 'EFECTIVO') {
        totalEfectivo += v.total;
      } else {
        totalElectronico += v.total;
      }
    }
    return {
      totalGeneral: totalEfectivo + totalElectronico,
      totalEfectivo,
      totalElectronico,
    };
  }, [ventas]);

  const sesionesResumen = useMemo(() => {
    let abiertas = 0;
    let cerradas = 0;
    for (const s of sesiones) {
      if (s.estado === 'ABIERTA') abiertas += 1;
      else cerradas += 1;
    }
    return { abiertas, cerradas };
  }, [sesiones]);

  const handleSelectDetail = async (id: number) => {
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;

    setSelectedSessionId(id);
    setSessionDetail(null);
    setIsLoadingDetail(true);
    setDetailError(null);

    try {
      const detail = await obtenerDetalleSesionSupervision(id, controller.signal);
      setSessionDetail(detail);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (err instanceof ApiError && err.status === 401) {
        navigate('/login', { replace: true });
        return;
      }
      setDetailError(formatCajaError(err));
      setSessionDetail(null);
    } finally {
      setIsLoadingDetail(false);
    }
  };

  const handleSelectVentaDetail = async (id: number) => {
    ventaDetailAbortRef.current?.abort();
    const controller = new AbortController();
    ventaDetailAbortRef.current = controller;

    setSelectedVentaId(id);
    setVentaDetalle(null);
    setIsLoadingVentaDetail(true);
    setVentaDetailError(null);

    try {
      const detail = await obtenerVentaPorId(id, controller.signal);
      setVentaDetalle(detail);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (err instanceof ApiError && err.status === 401) {
        navigate('/login', { replace: true });
        return;
      }
      setVentaDetailError(formatVentaError(err));
      setVentaDetalle(null);
    } finally {
      setIsLoadingVentaDetail(false);
    }
  };

  const syncDate = activeTab === 'ventas' ? (ventasLastUpdatedAt ?? lastUpdatedAt) : lastUpdatedAt;
  const isBusySync = isRefreshing || isRefreshingVentas;

  return (
    <div className="panel-page mc-page">
      {/* Encabezado compacto + 2 pestañas principales */}
      <div className="page-header-row mc-top-bar">
        <div className="mc-header-left">
          <div className="page-header">
            <h2>Ventas y caja</h2>
          </div>

          <div className="tab-bar" role="tablist" aria-label="Secciones de supervisión">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'ventas'}
              className={`tab-btn ${activeTab === 'ventas' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('ventas')}
            >
              Ventas ({ventas.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'sesiones'}
              className={`tab-btn ${activeTab === 'sesiones' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('sesiones')}
            >
              Sesiones de caja ({sesiones.length})
            </button>
          </div>
        </div>

        <div className="live-status-bar">
          <span
            className="live-indicator"
            title="Actualización automática cada 5 segundos cuando la pestaña está visible"
          >
            <span className={`live-dot ${isBusySync ? 'is-syncing' : ''}`} aria-hidden="true" />
            <span>En vivo · {formatTime(syncDate)}</span>
          </span>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => void Promise.all([refreshNow(), refreshVentas()])}
            disabled={isBusySync}
          >
            {isBusySync ? 'Actualizando...' : 'Actualizar'}
          </button>
        </div>
      </div>

      {activeTab === 'ventas' ? (
        <section className="panel-card avc-panel" aria-labelledby="supervision-ventas-titulo">
          <div className="avc-panel-head">
            <h3 id="supervision-ventas-titulo">Ventas ({ventas.length})</h3>
            {!isLoadingVentas && ventas.length > 0 && (
              <div className="avc-summary-pills" aria-label="Resumen de ventas listadas">
                <span className="avc-summary-chip">
                  Total listado: <strong className="mc-num">{formatUsd(ventasResumen.totalGeneral)}</strong>
                </span>
                <span className="avc-summary-chip">
                  Efectivo: <strong className="mc-num">{formatUsd(ventasResumen.totalEfectivo)}</strong>
                </span>
                <span className="avc-summary-chip">
                  Transf. / Tarjeta:{' '}
                  <strong className="mc-num">{formatUsd(ventasResumen.totalElectronico)}</strong>
                </span>
              </div>
            )}
          </div>

          {ventasError && (
            <div className="alert alert-error" role="alert">
              {ventasError}
            </div>
          )}

          <div className="filter-bar">
            <select
              className="select-input filter-select"
              value={ventaUsuarioFiltro}
              onChange={(e) => setVentaUsuarioFiltro(e.target.value)}
              aria-label="Filtrar ventas por cajero"
            >
              <option value="">Todos los cajeros</option>
              {responsables.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nombreCompleto} (@{u.username})
                </option>
              ))}
            </select>

            <select
              className="select-input filter-select"
              value={ventaSesionFiltro}
              onChange={(e) => setVentaSesionFiltro(e.target.value)}
              aria-label="Filtrar ventas por sesión de caja"
            >
              <option value="">Todas las sesiones</option>
              {sesiones.map((s) => (
                <option key={s.id} value={s.id}>
                  Sesión #{s.id} — {s.usuarioNombre} ({s.estado})
                </option>
              ))}
            </select>

            <select
              className="select-input filter-select-compact"
              value={ventaLimite}
              onChange={(e) => setVentaLimite(Number(e.target.value))}
              aria-label="Cantidad de ventas a mostrar"
            >
              <option value={25}>Últimas 25</option>
              <option value={50}>Últimas 50</option>
              <option value={100}>Últimas 100</option>
            </select>
          </div>

          {isLoadingVentas ? (
            <p className="empty-state">Cargando ventas registradas...</p>
          ) : ventas.length === 0 ? (
            <p className="empty-state">
              No existen ventas registradas con los filtros seleccionados.
            </p>
          ) : (
            <div className="table-responsive">
              <table className="data-table avc-table">
                <thead>
                  <tr>
                    <th>Comprobante</th>
                    <th>Fecha</th>
                    <th>Cajero</th>
                    <th>Cliente</th>
                    <th>Medio de pago</th>
                    <th className="mc-align-right">Total</th>
                    <th>Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {ventas.map((v) => {
                    const esCF =
                      v.clienteEsConsumidorFinal ||
                      v.clienteIdentificacion === CONSUMIDOR_FINAL_IDENTIFICACION;
                    const incluyeMayorista = v.detalles.some(
                      (d) => d.tarifaAplicada === 'MAYORISTA'
                    );
                    return (
                      <tr key={v.id} className={selectedVentaId === v.id ? 'row-selected' : ''}>
                        <td className="nowrap-cell">
                          <strong>{v.numeroComprobante}</strong>
                          <span className="avc-inline-meta"> · Caja #{v.sesionCajaId}</span>
                        </td>
                        <td className="nowrap-cell">{formatDateTime(v.fecha)}</td>
                        <td>
                          <span>{v.usuarioNombre}</span>
                        </td>
                        <td>
                          <strong>{v.clienteNombre}</strong>
                          {!esCF && (
                            <span className="avc-inline-meta">
                              {' '}
                              · <code>{v.clienteIdentificacion}</code>
                            </span>
                          )}
                        </td>
                        <td className="nowrap-cell">
                          <span className={getPaymentMethodPillClass(v.medioPago)}>
                            {getPaymentMethodLabel(v.medioPago)}
                          </span>
                          {v.referenciaPago && (
                            <code className="avc-ref-inline" title={v.referenciaPago}>
                              {v.referenciaPago}
                            </code>
                          )}
                        </td>
                        <td className="nowrap-cell mc-align-right">
                          <strong className="mc-num">{formatUsd(v.total)}</strong>
                          {incluyeMayorista && (
                            <span className="pill pill-info avc-mini-pill">Mayorista</span>
                          )}
                        </td>
                        <td className="nowrap-cell">
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => void handleSelectVentaDetail(v.id)}
                          >
                            Ver comprobante
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <section className="panel-card avc-panel" aria-labelledby="supervision-sesiones-titulo">
          <div className="avc-panel-head">
            <h3 id="supervision-sesiones-titulo">Sesiones de caja ({sesiones.length})</h3>
            {!isInitialLoading && sesiones.length > 0 && (
              <div className="avc-summary-pills" aria-label="Resumen de sesiones listadas">
                <span className="avc-summary-chip">
                  Abiertas: <strong className="mc-num">{sesionesResumen.abiertas}</strong>
                </span>
                <span className="avc-summary-chip">
                  Cerradas: <strong className="mc-num">{sesionesResumen.cerradas}</strong>
                </span>
              </div>
            )}
          </div>

          {error && (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          )}

          <div className="filter-bar">
            <select
              className="select-input filter-select"
              value={estadoFiltro}
              onChange={(e) => setEstadoFiltro(e.target.value as EstadoSesionCaja | '')}
              aria-label="Filtrar por estado de sesión"
            >
              <option value="">Todos los estados</option>
              <option value="ABIERTA">Abiertas</option>
              <option value="CERRADA">Cerradas</option>
            </select>

            <select
              className="select-input filter-select"
              value={usuarioFiltro}
              onChange={(e) => setUsuarioFiltro(e.target.value)}
              aria-label="Filtrar por responsable"
            >
              <option value="">Todos los responsables</option>
              {responsables.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nombreCompleto} (@{u.username})
                </option>
              ))}
            </select>

            <select
              className="select-input filter-select-compact"
              value={limite}
              onChange={(e) => setLimite(Number(e.target.value))}
              aria-label="Cantidad de sesiones a mostrar"
            >
              <option value={25}>Últimas 25</option>
              <option value={50}>Últimas 50</option>
              <option value={100}>Últimas 100</option>
            </select>
          </div>

          {isInitialLoading ? (
            <p className="empty-state">Cargando sesiones de caja...</p>
          ) : sesiones.length === 0 ? (
            <p className="empty-state">
              No existen sesiones de caja con los filtros seleccionados.
            </p>
          ) : (
            <div className="table-responsive">
              <table className="data-table avc-table">
                <thead>
                  <tr>
                    <th>Sesión</th>
                    <th>Cajero</th>
                    <th>Apertura</th>
                    <th>Cierre</th>
                    <th>Estado</th>
                    <th className="mc-align-right">Efectivo / Diferencia</th>
                    <th>Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {sesiones.map((sesion) => (
                    <tr
                      key={sesion.id}
                      className={selectedSessionId === sesion.id ? 'row-selected' : ''}
                    >
                      <td className="nowrap-cell">
                        <strong>#{sesion.id}</strong>
                      </td>
                      <td>
                        <strong>{sesion.usuarioNombre}</strong>
                        <span className="avc-inline-meta"> · @{sesion.usuarioUsername}</span>
                      </td>
                      <td className="nowrap-cell">{formatDateTime(sesion.fechaApertura)}</td>
                      <td className="nowrap-cell">
                        {sesion.fechaCierre ? (
                          formatDateTime(sesion.fechaCierre)
                        ) : (
                          <span className="cell-subtext-inline">En curso</span>
                        )}
                      </td>
                      <td className="nowrap-cell">
                        <span
                          className={`pill ${
                            sesion.estado === 'ABIERTA' ? 'pill-success' : 'pill-muted'
                          }`}
                        >
                          {sesion.estado}
                        </span>
                      </td>
                      <td className="nowrap-cell mc-align-right">
                        {sesion.estado === 'CERRADA' &&
                        sesion.totalEfectivoEsperado !== null &&
                        sesion.diferenciaEfectivo !== null ? (
                          <span className="mc-diff-cell">
                            <span className="avc-inline-meta mc-num">
                              Esp. {formatUsd(sesion.totalEfectivoEsperado)} ·
                            </span>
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
                          <span className="avc-inline-meta mc-num">
                            Fondo {formatUsd(sesion.montoInicial)}
                          </span>
                        )}
                      </td>
                      <td className="nowrap-cell">
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => void handleSelectDetail(sesion.id)}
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

      {/* MODAL COMPACTO DE COMPROBANTE DE VENTA */}
      {selectedVentaId !== null && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              closeVentaDetail();
            }
          }}
        >
          <div
            className="modal-dialog mc-history-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-comprobante-venta-titulo"
          >
            <header className="modal-header mc-modal-header-compact">
              <div className="modal-title-group">
                {ventaDetalle && (
                  <div className="modal-meta-row">
                    <span className="pill pill-success">{ventaDetalle.numeroComprobante}</span>
                    <span className="pill pill-muted">
                      Comprobante interno · Sin validez tributaria SRI
                    </span>
                  </div>
                )}
                <h2 id="modal-comprobante-venta-titulo">
                  {ventaDetalle
                    ? `Comprobante ${ventaDetalle.numeroComprobante}`
                    : `Comprobante de venta #${selectedVentaId}`}
                </h2>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={closeVentaDetail}
                aria-label="Cerrar comprobante de venta"
              >
                ✕
              </button>
            </header>

            <div className="modal-body mc-modal-body-compact">
              {isLoadingVentaDetail ? (
                <p className="empty-state">Cargando comprobante de la venta...</p>
              ) : ventaDetailError ? (
                <div className="alert alert-error" role="alert">
                  {ventaDetailError}
                </div>
              ) : ventaDetalle ? (
                <VentaDetalleCard venta={ventaDetalle} embedded />
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* MODAL COMPACTO DE DETALLE DE SESIÓN DE CAJA */}
      {selectedSessionId !== null && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              closeDetail();
            }
          }}
        >
          <div
            className="modal-dialog mc-history-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-supervision-sesion-titulo"
          >
            <header className="modal-header mc-modal-header-compact">
              <div className="modal-title-group">
                {sessionDetail && (
                  <div className="modal-meta-row">
                    <span
                      className={`pill ${
                        sessionDetail.sesion.estado === 'CERRADA' ? 'pill-muted' : 'pill-success'
                      }`}
                    >
                      {sessionDetail.sesion.estado}
                    </span>
                    {sessionDetail.sesion.estado === 'CERRADA' &&
                      (sessionDetail.resultadoCuadre ?? sessionDetail.sesion.resultadoCuadre) && (
                        <span
                          className={getCuadrePillClass(
                            sessionDetail.resultadoCuadre ?? sessionDetail.sesion.resultadoCuadre
                          )}
                        >
                          {getCuadreLabel(
                            sessionDetail.resultadoCuadre ?? sessionDetail.sesion.resultadoCuadre
                          )}
                        </span>
                      )}
                  </div>
                )}
                <h2 id="modal-supervision-sesion-titulo">
                  Detalle de sesión #{selectedSessionId}
                </h2>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={closeDetail}
                aria-label="Cerrar detalle de sesión"
              >
                ✕
              </button>
            </header>

            <div className="modal-body mc-modal-body-compact">
              {isLoadingDetail ? (
                <p className="empty-state">Cargando detalle financiero y arqueo de la sesión...</p>
              ) : detailError ? (
                <div className="alert alert-error" role="alert">
                  {detailError}
                </div>
              ) : sessionDetail ? (
                <DetalleSesionCajaCard detail={sessionDetail} embedded />
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
