import { useEffect, useState } from 'react';
import { useMovimientosLive } from '../hooks/useMovimientosLive';
import type { ExistenciaVarianteItem, TipoAjusteInventario } from '../types/inventario';
import { isAtributoEstandar } from '../utils/productPresentation';

interface HistorialMovimientosPanelProps {
  variantes: ExistenciaVarianteItem[];
  defaultTipo?: TipoAjusteInventario | '';
  refreshTrigger?: number;
  title?: string;
  description?: string;
  compact?: boolean;
}

const TIPO_BADGE: Record<TipoAjusteInventario, { label: string; className: string }> = {
  ENTRADA: { label: 'Entrada', className: 'pill pill-success' },
  AJUSTE_CORRECCION: { label: 'Corrección', className: 'pill pill-info' },
  BAJA_DANO: { label: 'Baja por daños', className: 'pill pill-danger' },
};

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('es-EC', {
      dateStyle: 'short',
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

export function HistorialMovimientosPanel({
  variantes,
  defaultTipo = '',
  refreshTrigger = 0,
  title = 'Historial de movimientos',
  description,
  compact = false,
}: HistorialMovimientosPanelProps) {
  const [tipoFiltro, setTipoFiltro] = useState<TipoAjusteInventario | ''>(defaultTipo);
  const [varianteFiltro, setVarianteFiltro] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [limite, setLimite] = useState<number>(25);

  const {
    movimientos,
    isInitialLoading,
    isRefreshing,
    error,
    lastUpdatedAt,
    refreshNow,
  } = useMovimientosLive({
    varianteId: varianteFiltro ? Number(varianteFiltro) : undefined,
    tipoAjuste: tipoFiltro || undefined,
    q: searchQuery,
    limite,
  });

  useEffect(() => {
    if (refreshTrigger > 0) {
      void refreshNow();
    }
  }, [refreshTrigger, refreshNow]);

  return (
    <section
      className={compact ? 'panel-card avc-panel' : 'panel-card'}
      aria-labelledby="historial-movimientos-titulo"
    >
      <div className={compact ? 'avc-panel-head' : 'panel-header-row'}>
        <div>
          {compact ? (
            <h3 id="historial-movimientos-titulo">
              {title} ({movimientos.length})
            </h3>
          ) : (
            <h2 id="historial-movimientos-titulo">
              {title} ({movimientos.length})
            </h2>
          )}
          {description && <p className="panel-description">{description}</p>}
        </div>

        <div className="live-status-bar">
          <span
            className="live-indicator"
            title="El historial se actualiza automáticamente cada 5 segundos cuando esta pestaña está visible"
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
        </div>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      <div className={compact ? 'emp-filter-bar' : 'filter-bar'}>
        {compact ? (
          <div className="emp-search-wrap">
            <svg
              className="ps-search-icon"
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
              type="search"
              className="search-input emp-search-input"
              placeholder="Buscar por producto, SKU, motivo o responsable..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Buscar en historial de movimientos"
            />
          </div>
        ) : (
          <input
            type="search"
            className="filter-input"
            placeholder="Buscar por producto, SKU, motivo o responsable..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Buscar en historial de movimientos"
          />
        )}

        <select
          className={compact ? 'select-input emp-filter-select' : 'select-input filter-select'}
          value={tipoFiltro}
          onChange={(e) => setTipoFiltro(e.target.value as TipoAjusteInventario | '')}
          aria-label="Filtrar por tipo de movimiento"
        >
          <option value="">Todos los tipos</option>
          <option value="ENTRADA">Entrada</option>
          <option value="AJUSTE_CORRECCION">Corrección</option>
          <option value="BAJA_DANO">Baja por daños</option>
        </select>

        <select
          className={compact ? 'select-input emp-filter-select' : 'select-input filter-select'}
          value={varianteFiltro}
          onChange={(e) => setVarianteFiltro(e.target.value)}
          aria-label="Filtrar por variante"
        >
          <option value="">Todas las variantes</option>
          {variantes.map((v) => (
            <option key={v.varianteId} value={v.varianteId}>
              {v.sku} — {v.productoNombre} ({v.atributo})
            </option>
          ))}
        </select>

        <select
          className={
            compact ? 'select-input emp-filter-select' : 'select-input filter-select-compact'
          }
          value={limite}
          onChange={(e) => setLimite(Number(e.target.value))}
          aria-label="Cantidad de movimientos a mostrar"
        >
          <option value={25}>Últimos 25</option>
          <option value={50}>Últimos 50</option>
          <option value={100}>Últimos 100</option>
        </select>
      </div>

      {isInitialLoading ? (
        <p className="empty-state">Cargando historial de movimientos...</p>
      ) : movimientos.length === 0 ? (
        <p className="empty-state">
          No existen movimientos registrados que coincidan con los filtros actuales.
        </p>
      ) : (
        <div className="table-responsive">
          <table className="data-table">
            <thead>
              <tr>
                <th>Fecha y hora</th>
                <th>Producto / SKU</th>
                <th>Tipo</th>
                <th>Cantidad</th>
                <th>Stock (Ant. → Nuevo)</th>
                <th>Motivo</th>
                <th>Responsable</th>
              </tr>
            </thead>
            <tbody>
              {movimientos.map((m) => {
                const badge = TIPO_BADGE[m.tipoAjuste];
                return (
                  <tr key={m.movimientoId}>
                    <td className="nowrap-cell">{formatDateTime(m.fecha)}</td>
                    <td>
                      <strong>{m.productoNombre}</strong>
                      <div className="cell-subtext">
                        <code>{m.sku}</code> ·{' '}
                        {isAtributoEstandar(m.atributo) ? 'Estándar' : m.atributo}
                      </div>
                    </td>
                    <td>
                      <span className={badge.className}>{badge.label}</span>
                    </td>
                    <td>
                      <strong
                        className={m.cantidadAjuste > 0 ? 'metric-added' : 'metric-deducted'}
                      >
                        {m.cantidadAjuste > 0 ? `+${m.cantidadAjuste}` : m.cantidadAjuste}
                      </strong>
                    </td>
                    <td className="nowrap-cell">
                      <span className="stock-readonly">{m.stockAnterior}</span>
                      <span className="stock-arrow" aria-hidden="true">
                        →
                      </span>
                      <span className="stock-readonly">{m.stockNuevo}</span>
                    </td>
                    <td>
                      <span className="motivo-cell">{m.motivo}</span>
                    </td>
                    <td>
                      <strong>{m.usuarioNombre}</strong>
                      <div className="cell-subtext">@{m.usuarioUsername}</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

