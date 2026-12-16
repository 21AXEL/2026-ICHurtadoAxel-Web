import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { VentaDetalleCard } from '../components/VentaDetalleCard';
import { formatCajaError } from '../hooks/useMiCajaLive';
import { useSesionesCajaLive } from '../hooks/useSesionesCajaLive';
import { formatVentaError, useVentasLive } from '../hooks/useVentasLive';
import { ApiError } from '../services/apiClient';
import { obtenerSesionCajaDetalle } from '../services/cajaService';
import { listarUsuarios } from '../services/usuarioService';
import { obtenerVentaPorId } from '../services/ventaService';
import type { EstadoSesionCaja, SesionCajaItem } from '../types/caja';
import type { UsuarioItem } from '../types/usuario';
import type { VentaItem } from '../types/venta';
import { formatUsd } from '../utils/productPresentation';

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

  // Detalle consultado bajo demanda mediante GET /api/caja/sesiones/{id}
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [sessionDetail, setSessionDetail] = useState<SesionCajaItem | null>(null);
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
      const detail = await obtenerSesionCajaDetalle(id, controller.signal);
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
        <strong>Alcance actual:</strong> Supervisión en modo solo lectura de sesiones de caja y
        ventas presenciales en efectivo registradas por cada cajero. El arqueo por denominaciones,
        cierre de caja y estadísticas consolidadas siguen pendientes de implementación.
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {selectedSessionId !== null && (
        <section className="panel-card" aria-labelledby="detalle-sesion-titulo">
          <div className="panel-header-row">
            <div>
              <h2 id="detalle-sesion-titulo">Detalle de sesión de caja #{selectedSessionId}</h2>
              <p className="panel-description">
                Consulta en modo solo lectura desde PostgreSQL.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={closeDetail}
            >
              Cerrar detalle
            </button>
          </div>

          {isLoadingDetail ? (
            <p className="empty-state">Cargando detalle de la sesión...</p>
          ) : detailError ? (
            <div className="alert alert-error" role="alert">
              {detailError}
            </div>
          ) : sessionDetail ? (
            <>
              <dl className="caja-detail-grid">
                <div className="caja-detail-item">
                  <dt>Número de sesión</dt>
                  <dd>#{sessionDetail.id}</dd>
                </div>
                <div className="caja-detail-item">
                  <dt>Estado</dt>
                  <dd>
                    <span
                      className={`pill ${
                        sessionDetail.estado === 'ABIERTA' ? 'pill-success' : 'pill-muted'
                      }`}
                    >
                      {sessionDetail.estado}
                    </span>
                  </dd>
                </div>
                <div className="caja-detail-item">
                  <dt>Responsable del turno</dt>
                  <dd>
                    {sessionDetail.usuarioNombre}{' '}
                    <span className="cell-subtext-inline">(@{sessionDetail.usuarioUsername})</span>
                  </dd>
                </div>
                <div className="caja-detail-item">
                  <dt>Fondo inicial (USD)</dt>
                  <dd className="caja-amount-highlight">
                    {formatUsd(sessionDetail.montoInicial)}
                  </dd>
                </div>
                <div className="caja-detail-item">
                  <dt>Fecha y hora de apertura</dt>
                  <dd>{formatDateTime(sessionDetail.fechaApertura)}</dd>
                </div>
                <div className="caja-detail-item">
                  <dt>Fecha y hora de cierre</dt>
                  <dd>
                    {sessionDetail.fechaCierre
                      ? formatDateTime(sessionDetail.fechaCierre)
                      : 'En curso (cierre pendiente de implementación)'}
                  </dd>
                </div>
              </dl>

              {sessionDetail.estado === 'CERRADA' && (
                <dl className="caja-detail-grid">
                  {sessionDetail.totalEfectivoEsperado !== null && (
                    <div className="caja-detail-item">
                      <dt>Efectivo esperado</dt>
                      <dd>{formatUsd(sessionDetail.totalEfectivoEsperado)}</dd>
                    </div>
                  )}
                  {sessionDetail.totalContadoEfectivo !== null && (
                    <div className="caja-detail-item">
                      <dt>Efectivo contado</dt>
                      <dd>{formatUsd(sessionDetail.totalContadoEfectivo)}</dd>
                    </div>
                  )}
                  {sessionDetail.diferenciaEfectivo !== null && (
                    <div className="caja-detail-item">
                      <dt>Diferencia efectivo</dt>
                      <dd>{formatUsd(sessionDetail.diferenciaEfectivo)}</dd>
                    </div>
                  )}
                  {sessionDetail.totalTransferencias !== null && (
                    <div className="caja-detail-item">
                      <dt>Total transferencias</dt>
                      <dd>{formatUsd(sessionDetail.totalTransferencias)}</dd>
                    </div>
                  )}
                  {sessionDetail.observacionCierre && (
                    <div className="caja-detail-item">
                      <dt>Observación de cierre</dt>
                      <dd>{sessionDetail.observacionCierre}</dd>
                    </div>
                  )}
                </dl>
              )}
            </>
          ) : null}
        </section>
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
                  <th>Cajero responsable</th>
                  <th>Sesión</th>
                  <th>Artículos</th>
                  <th>Total</th>
                  <th>Detalle</th>
                </tr>
              </thead>
              <tbody>
                {ventas.map((v) => (
                  <tr key={v.id} className={selectedVentaId === v.id ? 'row-selected' : ''}>
                    <td>
                      <strong>{v.numeroComprobante}</strong>
                    </td>
                    <td className="nowrap-cell">{formatDateTime(v.fecha)}</td>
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
                      <strong>{formatUsd(v.total)}</strong>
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
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

