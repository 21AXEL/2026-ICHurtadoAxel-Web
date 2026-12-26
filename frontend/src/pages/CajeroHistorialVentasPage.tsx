import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { VentaDetalleCard } from '../components/VentaDetalleCard';
import { formatVentaError, useVentasLive } from '../hooks/useVentasLive';
import { ApiError } from '../services/apiClient';
import { CONSUMIDOR_FINAL_IDENTIFICACION } from '../services/clienteService';
import { obtenerVentaPorId } from '../services/ventaService';
import type { VentaItem } from '../types/venta';
import { getPaymentMethodLabel, getPaymentMethodPillClass } from '../utils/paymentMethods';
import { formatUsd } from '../utils/productPresentation';

type HistorialScope = 'mias' | 'mi-caja-actual';

function formatDateTime(iso: string): string {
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

export function CajeroHistorialVentasPage() {
  const navigate = useNavigate();

  const [scope, setScope] = useState<HistorialScope>('mias');
  const [limite, setLimite] = useState<number>(50);

  const [selectedVentaId, setSelectedVentaId] = useState<number | null>(null);
  const [ventaDetalle, setVentaDetalle] = useState<VentaItem | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const detailAbortRef = useRef<AbortController | null>(null);

  const {
    ventas,
    isInitialLoading,
    isRefreshing,
    error,
    lastUpdatedAt,
    refreshNow,
  } = useVentasLive({
    mode: scope,
    limite,
  });

  const handleViewDetail = async (id: number) => {
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;

    setSelectedVentaId(id);
    setIsLoadingDetail(true);
    setDetailError(null);

    try {
      const detail = await obtenerVentaPorId(id, controller.signal);
      setVentaDetalle(detail);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (err instanceof ApiError && err.status === 401) {
        navigate('/login', { replace: true });
        return;
      }
      setDetailError(formatVentaError(err));
      setVentaDetalle(null);
    } finally {
      setIsLoadingDetail(false);
    }
  };

  useEffect(() => {
    return () => {
      detailAbortRef.current?.abort();
    };
  }, []);

  const closeDetail = () => {
    detailAbortRef.current?.abort();
    setSelectedVentaId(null);
    setVentaDetalle(null);
    setDetailError(null);
  };

  return (
    <div className="panel-page">
      <div className="page-header-row">
        <div className="page-header">
          <span className="pill pill-cashier">Cajero · Mis operaciones</span>
          <h2>Historial de ventas</h2>
          <p className="welcome-subtitle">
            Consulta tus ventas registradas, artículos vendidos y comprobantes internos. Solo ves
            las operaciones asociadas a tu cuenta.
          </p>
        </div>

        <div className="live-status-bar">
          <span
            className="live-indicator"
            title="Se actualiza automáticamente cada 5 segundos cuando esta pestaña está visible"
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
          <Link to="/cajero/nueva-venta" className="btn btn-primary btn-sm">
            Nueva venta
          </Link>
        </div>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {selectedVentaId !== null && (
        isLoadingDetail ? (
          <section className="panel-card">
            <p className="empty-state">Cargando detalle de la venta...</p>
          </section>
        ) : detailError ? (
          <div className="alert alert-error" role="alert">
            {detailError}
          </div>
        ) : ventaDetalle ? (
          <VentaDetalleCard venta={ventaDetalle} onClose={closeDetail} />
        ) : null
      )}

      <section className="panel-card" aria-labelledby="cajero-historial-titulo">
        <div className="panel-header-row">
          <div>
            <h2 id="cajero-historial-titulo">
              {scope === 'mi-caja-actual'
                ? 'Ventas de mi caja actual'
                : 'Todas mis ventas registradas'}
            </h2>
            <p className="panel-description">
              {ventas.length}{' '}
              {ventas.length === 1 ? 'venta encontrada' : 'ventas encontradas'}
            </p>
          </div>

          <div className="tab-bar" role="tablist" aria-label="Filtro de ventas del cajero">
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'mias'}
              className={`tab-btn ${scope === 'mias' ? 'is-active' : ''}`}
              onClick={() => setScope('mias')}
            >
              Todas mis ventas
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scope === 'mi-caja-actual'}
              className={`tab-btn ${scope === 'mi-caja-actual' ? 'is-active' : ''}`}
              onClick={() => setScope('mi-caja-actual')}
            >
              Mi caja actual
            </button>
          </div>
        </div>

        <div className="filter-bar">
          <select
            className="select-input filter-select-compact"
            value={limite}
            onChange={(e) => setLimite(Number(e.target.value))}
            aria-label="Cantidad de ventas a mostrar"
          >
            <option value={25}>Últimas 25</option>
            <option value={50}>Últimas 50</option>
            <option value={100}>Últimas 100</option>
          </select>
        </div>

        {isInitialLoading ? (
          <p className="empty-state">Cargando tu historial de ventas...</p>
        ) : ventas.length === 0 ? (
          <p className="empty-state">
            {scope === 'mi-caja-actual'
              ? 'No hay ventas registradas en tu caja abierta actual.'
              : 'Todavía no tienes ventas registradas bajo tu cuenta.'}
          </p>
        ) : (
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Comprobante</th>
                  <th>Fecha y hora</th>
                  <th>Cliente</th>
                  <th>Caja</th>
                  <th>Artículos y cantidades</th>
                  <th>Medio de pago</th>
                  <th>Total</th>
                  <th>Cobro / Referencia</th>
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
                      <span className="pill pill-muted">#{v.sesionCajaId}</span>
                    </td>
                    <td>
                      {v.detalles
                        .map((d) => `${d.cantidad}× ${d.productoNombre} (${d.sku})`)
                        .join(', ')}
                    </td>
                    <td>
                      <span className={getPaymentMethodPillClass(v.medioPago)}>
                        {getPaymentMethodLabel(v.medioPago)}
                      </span>
                    </td>
                    <td>
                      <strong>{formatUsd(v.total)}</strong>
                      {v.detalles.some((d) => d.tarifaAplicada === 'MAYORISTA') && (
                        <div className="cell-subtext">
                          <span className="pill pill-info">Incluye mayorista</span>
                        </div>
                      )}
                    </td>
                    <td className="nowrap-cell">
                      {v.medioPago === 'EFECTIVO' ? (
                        <>
                          {v.montoRecibido !== null ? formatUsd(v.montoRecibido) : '—'} /{' '}
                          {v.vuelto !== null ? formatUsd(v.vuelto) : '—'}
                        </>
                      ) : v.referenciaPago ? (
                        <code className="ref-code-cell" title={v.referenciaPago}>
                          {v.referenciaPago}
                        </code>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className={`btn btn-sm ${
                          selectedVentaId === v.id ? 'btn-primary' : 'btn-outline'
                        }`}
                        onClick={() => void handleViewDetail(v.id)}
                      >
                        {selectedVentaId === v.id ? 'Viendo' : 'Ver detalle'}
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

