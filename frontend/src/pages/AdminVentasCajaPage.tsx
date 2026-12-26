import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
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
import { getCuadreLabel, getCuadrePillClass } from '../utils/usdDenominations';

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

  const [estadoFiltro, setEstadoFiltro] = useState<EstadoSesionCaja | ''>('');
  const [usuarioFiltro, setUsuarioFiltro] = useState<string>('');
  const [limite, setLimite] = useState<number>(50);
  const [responsables, setResponsables] = useState<UsuarioItem[]>([]);

  // Detalle financiero y arqueo USD consultado mediante GET /api/caja/sesiones/{id}/detalle
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [sessionDetail, setSessionDetail] = useState<DetalleSesionCaja | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const detailAbortRef = useRef<AbortController | null>(null);

  // Filtros y detalle de supervision de ventas (GET /api/ventas y GET /api/ventas/{id})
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
        // La tabla de sesiones funciona normalmente aunque no se cargue el filtro de usuarios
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
    refreshNow: refreshVentas,
  } = useVentasLive({
    mode: 'supervision',
    usuarioId: ventaUsuarioFiltro ? Number(ventaUsuarioFiltro) : undefined,
    sesionCajaId: ventaSesionFiltro ? Number(ventaSesionFiltro) : undefined,
    limite: ventaLimite,
  });

  const handleSelectDetail = async (id: number) => {
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;

    setSelectedSessionId(id);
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

  useEffect(() => {
    return () => {
      detailAbortRef.current?.abort();
      ventaDetailAbortRef.current?.abort();
    };
  }, []);

  const handleSelectVentaDetail = async (id: number) => {
    ventaDetailAbortRef.current?.abort();
    const controller = new AbortController();
    ventaDetailAbortRef.current = controller;

    setSelectedVentaId(id);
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

  const closeVentaDetail = () => {
    ventaDetailAbortRef.current?.abort();
    setSelectedVentaId(null);
    setVentaDetalle(null);
    setVentaDetailError(null);
  };

  const closeDetail = () => {
    detailAbortRef.current?.abort();
    setSelectedSessionId(null);
    setSessionDetail(null);
    setDetailError(null);
  };

  return (
    <div className="panel-page">
      <div className="page-header-row">
        <div className="page-header">
          <span className="pill pill-admin">Gerente / Dueño · Supervisión</span>
          <h2>Ventas y caja</h2>
          <p className="welcome-subtitle">
            Supervisa en vivo las sesiones de caja abiertas y cerradas de tus empleados. Consulta en
            modo solo lectura sin alterar los responsables del turno.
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
            onClick={() => void Promise.all([refreshNow(), refreshVentas()])}
            disabled={isRefreshing || isRefreshingVentas}
          >
            {isRefreshing || isRefreshingVentas ? 'Actualizando...' : 'Actualizar'}
          </button>
          <Link to="/admin" className="btn btn-outline btn-sm">
            ← Volver a inicio
          </Link>
        </div>
      </div>

      <div className="alert alert-warning" role="status">
        <strong>Supervisión de solo lectura:</strong> Consulta en vivo el estado de cada turno de
        caja, resumen financiero, arqueos USD y ventas registradas. El gerente supervisa las cifras
        sin cerrar ni modificar directamente la caja de un cajero. El cierre mensual del negocio y
        los informes PDF siguen pendientes de implementación.
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {selectedSessionId !== null && (
        isLoadingDetail ? (
          <section className="panel-card">
            <p className="empty-state">Cargando detalle financiero y arqueo de la sesión...</p>
          </section>
        ) : detailError ? (
          <div className="alert alert-error" role="alert">
            {detailError}
          </div>
        ) : sessionDetail ? (
          <DetalleSesionCajaCard detail={sessionDetail} onClose={closeDetail} />
        ) : null
      )}

      <section className="panel-card" aria-labelledby="supervision-sesiones-titulo">
        <div className="panel-header-row">
          <div>
            <h2 id="supervision-sesiones-titulo">Sesiones de caja registradas</h2>
            <p className="panel-description">
              {sesiones.length}{' '}
              {sesiones.length === 1 ? 'sesión encontrada' : 'sesiones encontradas'}
            </p>
          </div>
        </div>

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
          <p className="empty-state">Cargando sesiones de caja desde el servidor...</p>
        ) : sesiones.length === 0 ? (
          <p className="empty-state">
            No existen sesiones de caja que coincidan con los filtros seleccionados.
          </p>
        ) : (
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Sesión</th>
                  <th>Responsable</th>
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
                {sesiones.map((sesion) => (
                  <tr
                    key={sesion.id}
                    className={selectedSessionId === sesion.id ? 'row-selected' : ''}
                  >
                    <td>
                      <strong>#{sesion.id}</strong>
                    </td>
                    <td>
                      <strong>{sesion.usuarioNombre}</strong>
                      <div className="cell-subtext">@{sesion.usuarioUsername}</div>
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
                          selectedSessionId === sesion.id ? 'btn-primary' : 'btn-outline'
                        }`}
                        onClick={() => void handleSelectDetail(sesion.id)}
                      >
                        {selectedSessionId === sesion.id ? 'Viendo detalle' : 'Ver detalle'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selectedVentaId !== null && (
        isLoadingVentaDetail ? (
          <section className="panel-card">
            <p className="empty-state">Cargando detalle de la venta...</p>
          </section>
        ) : ventaDetailError ? (
          <div className="alert alert-error" role="alert">
            {ventaDetailError}
          </div>
        ) : ventaDetalle ? (
          <VentaDetalleCard venta={ventaDetalle} onClose={closeVentaDetail} />
        ) : null
      )}

      <section className="panel-card" aria-labelledby="supervision-ventas-titulo">
        <div className="panel-header-row">
          <div>
            <h2 id="supervision-ventas-titulo">Supervisión de ventas registradas</h2>
            <p className="panel-description">
              {ventas.length} {ventas.length === 1 ? 'venta encontrada' : 'ventas encontradas'} ·
              Registros históricos de solo lectura.
            </p>
          </div>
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
            No existen ventas registradas que coincidan con los filtros seleccionados.
          </p>
        ) : (
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Comprobante</th>
                  <th>Fecha y hora</th>
                  <th>Cliente</th>
                  <th>Cajero responsable</th>
                  <th>Sesión</th>
                  <th>Artículos</th>
                  <th>Medio de pago / Ref.</th>
                  <th>Total</th>
                  <th>Detalle</th>
                </tr>
              </thead>
              <tbody>
                {ventas.map((v) => {
                  const esCF =
                    v.clienteEsConsumidorFinal ||
                    v.clienteIdentificacion === CONSUMIDOR_FINAL_IDENTIFICACION;
                  return (
                  <tr key={v.id} className={selectedVentaId === v.id ? 'row-selected' : ''}>
                    <td>
                      <strong>{v.numeroComprobante}</strong>
                    </td>
                    <td className="nowrap-cell">{formatDateTime(v.fecha)}</td>
                    <td>
                      <strong>{v.clienteNombre}</strong>
                      {!esCF && (
                        <div className="cell-subtext">
                          <code>{v.clienteIdentificacion}</code>
                        </div>
                      )}
                    </td>
                    <td>
                      <strong>{v.usuarioNombre}</strong>
                      <div className="cell-subtext">@{v.usuarioUsername}</div>
                    </td>
                    <td>
                      <span className="pill pill-muted">#{v.sesionCajaId}</span>
                    </td>
                    <td>
                      {v.detalles
                        .map((d) => `${d.cantidad}× ${d.productoNombre}`)
                        .join(', ')}
                    </td>
                    <td>
                      <span className={getPaymentMethodPillClass(v.medioPago)}>
                        {getPaymentMethodLabel(v.medioPago)}
                      </span>
                      {v.referenciaPago && (
                        <div className="cell-subtext">
                          <code className="ref-code-cell" title={v.referenciaPago}>
                            {v.referenciaPago}
                          </code>
                        </div>
                      )}
                    </td>
                    <td>
                      <strong>{formatUsd(v.total)}</strong>
                      {v.detalles.some((d) => d.tarifaAplicada === 'MAYORISTA') && (
                        <div className="cell-subtext">
                          <span className="pill pill-info">Incluye mayorista</span>
                        </div>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className={`btn btn-sm ${
                          selectedVentaId === v.id ? 'btn-primary' : 'btn-outline'
                        }`}
                        onClick={() => void handleSelectVentaDetail(v.id)}
                      >
                        {selectedVentaId === v.id ? 'Viendo detalle' : 'Ver detalle'}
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
    </div>
  );
}

