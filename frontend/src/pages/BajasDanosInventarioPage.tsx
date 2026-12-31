import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { HistorialMovimientosPanel } from '../components/HistorialMovimientosPanel';
import { RegistrarBajaDanoModal } from '../components/RegistrarBajaDanoModal';
import { useAuth } from '../context/AuthContext';
import { useExistenciasLive } from '../hooks/useExistenciasLive';
import type { MovimientoInventarioItem } from '../types/inventario';
import { isAtributoEstandar } from '../utils/productPresentation';

type BajasTab = 'productos' | 'historial';

function formatTime(date: Date | null): string {
  if (!date) return '—';
  return new Intl.DateTimeFormat('es-EC', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'America/Guayaquil',
  }).format(date);
}

export function BajasDanosInventarioPage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<BajasTab>('productos');
  const [tableSearch, setTableSearch] = useState('');
  const [categoriaFilter, setCategoriaFilter] = useState('');
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);

  // Modal de baja por daños (sin formulario lateral permanente)
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalInitialVarianteId, setModalInitialVarianteId] = useState<number | null>(null);
  const [lastResult, setLastResult] = useState<MovimientoInventarioItem | null>(null);

  const {
    existencias,
    isInitialLoading,
    isRefreshing,
    error,
    lastUpdatedAt,
    refreshNow,
  } = useExistenciasLive({ soloActivas: true });

  const responsableLabel = user
    ? `${user.nombreCompleto} (@${user.username})`
    : 'Usuario autenticado';

  const categoriasDisponibles = useMemo(() => {
    const map = new Map<number, string>();
    for (const item of existencias) {
      if (!map.has(item.categoriaId)) {
        map.set(item.categoriaId, item.categoriaNombre);
      }
    }
    return Array.from(map.entries())
      .map(([id, nombre]) => ({ id, nombre }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }, [existencias]);

  const hasActiveFilters = tableSearch.trim().length > 0 || categoriaFilter !== '';

  const filteredTable = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    return existencias.filter((item) => {
      if (categoriaFilter && String(item.categoriaId) !== categoriaFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.sku.toLowerCase().includes(q) ||
        item.productoNombre.toLowerCase().includes(q) ||
        item.atributo.toLowerCase().includes(q) ||
        item.categoriaNombre.toLowerCase().includes(q)
      );
    });
  }, [categoriaFilter, existencias, tableSearch]);

  const openModalGeneral = () => {
    setModalInitialVarianteId(null);
    setIsModalOpen(true);
  };

  const openModalForVariant = (varianteId: number) => {
    setModalInitialVarianteId(varianteId);
    setIsModalOpen(true);
  };

  const handleBajaRegistered = async (result: MovimientoInventarioItem) => {
    setIsModalOpen(false);
    setModalInitialVarianteId(null);
    setLastResult(result);
    await refreshNow();
    setHistoryRefreshKey((prev) => prev + 1);
  };

  const handleManualRefresh = () => {
    void refreshNow();
    if (activeTab === 'historial') {
      setHistoryRefreshKey((prev) => prev + 1);
    }
  };

  return (
    <div className="panel-page mc-page">
      <div className="page-header-row mc-top-bar">
        <div className="mc-header-left">
          <div className="page-header">
            <h2>Bajas por daños</h2>
          </div>

          <div className="tab-bar pos-view-tabs" role="tablist" aria-label="Vistas de bajas">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'productos'}
              className={`tab-btn ${activeTab === 'productos' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('productos')}
            >
              Productos
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'historial'}
              className={`tab-btn ${activeTab === 'historial' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('historial')}
            >
              Historial de bajas
            </button>
          </div>
        </div>

        <div className="live-status-bar">
          <span
            className="live-indicator"
            title="Consulta automática cada 5 segundos cuando esta pestaña está visible"
          >
            <span className={`live-dot ${isRefreshing ? 'is-syncing' : ''}`} aria-hidden="true" />
            <span>En vivo · {formatTime(lastUpdatedAt)}</span>
          </span>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={handleManualRefresh}
            disabled={isRefreshing}
          >
            {isRefreshing ? 'Actualizando...' : 'Actualizar'}
          </button>
          <Link to="/inventario/existencias" className="btn btn-outline btn-sm">
            Existencias
          </Link>
          <button type="button" className="btn btn-primary btn-sm" onClick={openModalGeneral}>
            + Registrar baja
          </button>
        </div>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {lastResult && (
        <div className="alert alert-success mc-closed-banner" role="status">
          <div className="inv-success-summary">
            <strong>Baja registrada (#{lastResult.movimientoId}):</strong>{' '}
            <span>
              {lastResult.productoNombre} (<code>{lastResult.sku}</code>)
            </span>{' '}
            ·{' '}
            <span className="mc-num">
              Stock {lastResult.stockAnterior} → <strong>{lastResult.stockNuevo}</strong> (
              <strong className="metric-deducted">{lastResult.cantidadAjuste}</strong>)
            </span>{' '}
            · Disponible: <strong className="mc-num">{lastResult.stockDisponible}</strong> ·{' '}
            <span>{lastResult.usuarioNombre}</span>
          </div>
          <div className="mc-closed-banner-actions">
            {activeTab !== 'historial' && (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setActiveTab('historial')}
              >
                Ver historial
              </button>
            )}
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => setLastResult(null)}
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {activeTab === 'productos' ? (
        <section className="panel-card avc-panel" aria-labelledby="bajas-variantes-titulo">
          <div className="avc-panel-head">
            <h3 id="bajas-variantes-titulo">Variantes activas ({existencias.length})</h3>
            {hasActiveFilters && (
              <div className="avc-summary-pills">
                <span className="avc-summary-chip">
                  Mostrando: <strong>{filteredTable.length}</strong>
                </span>
              </div>
            )}
          </div>

          <div className="emp-filter-bar">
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
                placeholder="Buscar producto, SKU, presentación o categoría..."
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                aria-label="Buscar variantes para baja por daño"
              />
            </div>

            {categoriasDisponibles.length > 0 && (
              <select
                className="select-input emp-filter-select"
                value={categoriaFilter}
                onChange={(e) => setCategoriaFilter(e.target.value)}
                aria-label="Filtrar por categoría"
              >
                <option value="">Todas las categorías</option>
                {categoriasDisponibles.map((cat) => (
                  <option key={cat.id} value={String(cat.id)}>
                    {cat.nombre}
                  </option>
                ))}
              </select>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  setTableSearch('');
                  setCategoriaFilter('');
                }}
              >
                Limpiar
              </button>
            )}
          </div>

          {isInitialLoading && existencias.length === 0 ? (
            <p className="empty-state">Cargando existencias actuales...</p>
          ) : existencias.length === 0 ? (
            <p className="empty-state">No existen variantes activas registradas todavía.</p>
          ) : filteredTable.length === 0 ? (
            <p className="empty-state">
              No se encontraron variantes activas que coincidan con la búsqueda.
            </p>
          ) : (
            <div className="table-responsive">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Producto / presentación</th>
                    <th>SKU</th>
                    <th>Stock físico</th>
                    <th>Reservado</th>
                    <th>Disponible</th>
                    <th>Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTable.map((item) => {
                    const sinDisponible = item.stockDisponible <= 0;
                    return (
                      <tr key={item.varianteId}>
                        <td>
                          <strong>{item.productoNombre}</strong>
                          <div className="cell-subtext">
                            {item.categoriaNombre} ·{' '}
                            {isAtributoEstandar(item.atributo) ? 'Estándar' : item.atributo}
                          </div>
                        </td>
                        <td>
                          <code>{item.sku}</code>
                        </td>
                        <td>
                          <span className="stock-readonly mc-num">{item.stockFisico}</span>
                        </td>
                        <td>
                          <span className="stock-readonly mc-num">{item.stockReservado}</span>
                        </td>
                        <td>
                          <span
                            className={`stock-readonly mc-num ${
                              item.stockDisponible > 0 ? 'stock-available' : 'stock-empty'
                            }`}
                          >
                            {item.stockDisponible}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className={`btn btn-sm ${
                              sinDisponible ? 'btn-outline' : 'btn-danger-outline'
                            }`}
                            disabled={sinDisponible}
                            title={
                              sinDisponible
                                ? 'Sin unidades disponibles para dar de baja'
                                : 'Registrar baja por daño'
                            }
                            onClick={() => openModalForVariant(item.varianteId)}
                          >
                            {sinDisponible ? 'Sin disponible' : 'Registrar baja'}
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
        <HistorialMovimientosPanel
          variantes={existencias}
          defaultTipo="BAJA_DANO"
          refreshTrigger={historyRefreshKey}
          title="Historial de bajas por daños"
          compact
        />
      )}

      <RegistrarBajaDanoModal
        isOpen={isModalOpen}
        variantes={existencias}
        initialVarianteId={modalInitialVarianteId}
        responsableLabel={responsableLabel}
        onClose={() => {
          setIsModalOpen(false);
          setModalInitialVarianteId(null);
        }}
        onBajaRegistered={handleBajaRegistered}
        onStockRefreshed={refreshNow}
        onGoToHistory={() => {
          setActiveTab('historial');
          setHistoryRefreshKey((prev) => prev + 1);
        }}
      />
    </div>
  );
}
