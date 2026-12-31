import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BajaDanoInventarioForm } from '../components/BajaDanoInventarioForm';
import { CorreccionInventarioForm } from '../components/CorreccionInventarioForm';
import { EntradaInventarioForm } from '../components/EntradaInventarioForm';
import { HistorialMovimientosPanel } from '../components/HistorialMovimientosPanel';
import { useExistenciasLive } from '../hooks/useExistenciasLive';
import { listarCategorias } from '../services/catalogoService';
import type { CategoriaItem } from '../types/catalogo';
import { formatUsd, isAtributoEstandar } from '../utils/productPresentation';

export type ExistenciasMode = 'inventario' | 'gerente' | 'cajero';
type GerenteInventoryOperation = 'entrada' | 'correccion' | 'baja' | null;
type ExistenciasTab = 'existencias' | 'historial';

interface ExistenciasPageProps {
  mode: ExistenciasMode;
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

const MODE_COPY: Record<
  ExistenciasMode,
  { title: string; showPrices: boolean }
> = {
  inventario: {
    title: 'Existencias',
    showPrices: false,
  },
  gerente: {
    title: 'Inventario',
    showPrices: true,
  },
  cajero: {
    title: 'Productos y existencias',
    showPrices: true,
  },
};

export function ExistenciasPage({ mode }: ExistenciasPageProps) {
  const copy = MODE_COPY[mode];
  const canOperateInline = mode === 'gerente';
  const showMovimientosHistory = mode === 'gerente' || mode === 'inventario';

  const [activeTab, setActiveTab] = useState<ExistenciasTab>('existencias');
  const [categorias, setCategorias] = useState<CategoriaItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategoriaId, setFilterCategoriaId] = useState('');
  const [soloActivas, setSoloActivas] = useState(mode === 'cajero');
  const [soloConStock, setSoloConStock] = useState(false);

  // Solo para Gerente (panel rapido de entrada, correccion o baja por danos)
  const [gerenteActiveOp, setGerenteActiveOp] = useState<GerenteInventoryOperation>(null);
  const [selectedVarianteId, setSelectedVarianteId] = useState<number | null>(null);
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);

  useEffect(() => {
    let active = true;
    const loadCategorias = async () => {
      try {
        const cats = await listarCategorias(false);
        if (active) setCategorias(cats);
      } catch {
        // Si falla la carga de categorias, la tabla de existencias sigue operando normalmente
      }
    };
    void loadCategorias();
    return () => {
      active = false;
    };
  }, []);

  const {
    existencias,
    isInitialLoading,
    isRefreshing,
    error,
    lastUpdatedAt,
    refreshNow,
  } = useExistenciasLive({
    categoriaId: filterCategoriaId ? Number(filterCategoriaId) : undefined,
    soloActivas,
    soloConStock,
    q: searchQuery,
  });

  const toggleGerenteOp = (op: Exclude<GerenteInventoryOperation, null>) => {
    setGerenteActiveOp((prev) => {
      const next = prev === op ? null : op;
      if (next !== null) {
        setActiveTab('existencias');
      }
      return next;
    });
  };

  const handleManualRefresh = () => {
    void refreshNow();
    if (activeTab === 'historial') {
      setHistoryRefreshKey((prev) => prev + 1);
    }
  };

  const hasCustomFilters =
    searchQuery.trim().length > 0 ||
    filterCategoriaId !== '' ||
    soloActivas !== (mode === 'cajero') ||
    soloConStock;

  return (
    <div className="panel-page mc-page">
      <div className="page-header-row mc-top-bar">
        <div className="mc-header-left">
          <div className="page-header">
            <h2>{copy.title}</h2>
          </div>

          {showMovimientosHistory && (
            <div
              className="tab-bar pos-view-tabs"
              role="tablist"
              aria-label="Vistas de inventario"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'existencias'}
                className={`tab-btn ${activeTab === 'existencias' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('existencias')}
              >
                Existencias
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'historial'}
                className={`tab-btn ${activeTab === 'historial' ? 'is-active' : ''}`}
                onClick={() => setActiveTab('historial')}
              >
                Historial de movimientos
              </button>
            </div>
          )}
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
            onClick={handleManualRefresh}
            disabled={isRefreshing}
          >
            {isRefreshing ? 'Actualizando...' : 'Actualizar'}
          </button>

          {mode === 'inventario' && (
            <>
              <Link to="/inventario/entradas" className="btn btn-primary btn-sm">
                Entradas
              </Link>
              <Link to="/inventario/correcciones" className="btn btn-outline btn-sm">
                Correcciones
              </Link>
              <Link
                to="/inventario/bajas"
                className="btn btn-outline btn-sm"
                title="Bajas por daños"
              >
                Bajas
              </Link>
            </>
          )}

          {canOperateInline && (
            <>
              <button
                type="button"
                className={`btn btn-sm ${gerenteActiveOp === 'entrada' ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => toggleGerenteOp('entrada')}
              >
                {gerenteActiveOp === 'entrada' ? 'Ocultar entrada' : 'Entrada'}
              </button>
              <button
                type="button"
                className={`btn btn-sm ${gerenteActiveOp === 'correccion' ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => toggleGerenteOp('correccion')}
              >
                {gerenteActiveOp === 'correccion' ? 'Ocultar corrección' : 'Corrección'}
              </button>
              <button
                type="button"
                className={`btn btn-sm ${gerenteActiveOp === 'baja' ? 'btn-primary' : 'btn-outline'}`}
                onClick={() => toggleGerenteOp('baja')}
              >
                {gerenteActiveOp === 'baja' ? 'Ocultar baja' : 'Baja por daños'}
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {activeTab === 'existencias' || !showMovimientosHistory ? (
        <>
          {canOperateInline && gerenteActiveOp === 'entrada' && (
            <EntradaInventarioForm
              variantes={existencias}
              selectedVarianteId={selectedVarianteId}
              onSelectVariante={setSelectedVarianteId}
              onEntryRegistered={async () => {
                await refreshNow();
                setHistoryRefreshKey((prev) => prev + 1);
              }}
            />
          )}

          {canOperateInline && gerenteActiveOp === 'correccion' && (
            <CorreccionInventarioForm
              variantes={existencias}
              selectedVarianteId={selectedVarianteId}
              onSelectVariante={setSelectedVarianteId}
              onCorreccionRegistered={async () => {
                await refreshNow();
                setHistoryRefreshKey((prev) => prev + 1);
              }}
            />
          )}

          {canOperateInline && gerenteActiveOp === 'baja' && (
            <BajaDanoInventarioForm
              variantes={existencias}
              selectedVarianteId={selectedVarianteId}
              onSelectVariante={setSelectedVarianteId}
              onBajaRegistered={async () => {
                await refreshNow();
                setHistoryRefreshKey((prev) => prev + 1);
              }}
            />
          )}

          <section className="panel-card avc-panel" aria-labelledby="tabla-existencias-titulo">
            <div className="avc-panel-head">
              <h3 id="tabla-existencias-titulo">Existencias ({existencias.length})</h3>
              <div className="avc-summary-pills">
                <span className="avc-summary-chip">Disponible = Físico − Reservado</span>
              </div>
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
                  placeholder="Buscar por producto, SKU, presentación o categoría..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Buscar existencias"
                />
              </div>

              <select
                className="select-input emp-filter-select"
                value={filterCategoriaId}
                onChange={(e) => setFilterCategoriaId(e.target.value)}
                aria-label="Filtrar por categoría"
              >
                <option value="">Todas las categorías</option>
                {categorias.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.nombre}
                  </option>
                ))}
              </select>

              <label className="checkbox-row filter-check">
                <input
                  type="checkbox"
                  checked={soloActivas}
                  onChange={(e) => setSoloActivas(e.target.checked)}
                />
                <span>Solo activas</span>
              </label>

              <label className="checkbox-row filter-check">
                <input
                  type="checkbox"
                  checked={soloConStock}
                  onChange={(e) => setSoloConStock(e.target.checked)}
                />
                <span>Con stock disponible</span>
              </label>

              {hasCustomFilters && (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => {
                    setSearchQuery('');
                    setFilterCategoriaId('');
                    setSoloActivas(mode === 'cajero');
                    setSoloConStock(false);
                  }}
                >
                  Limpiar
                </button>
              )}
            </div>

            {isInitialLoading && existencias.length === 0 ? (
              <p className="empty-state">Cargando existencias...</p>
            ) : existencias.length === 0 ? (
              <p className="empty-state">
                No hay variantes que coincidan con los filtros seleccionados.
              </p>
            ) : (
              <div className="table-responsive">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Producto / presentación</th>
                      <th>Categoría</th>
                      <th>SKU</th>
                      {copy.showPrices && (
                        <>
                          <th>Minorista</th>
                          <th>Mayorista</th>
                        </>
                      )}
                      <th>Stock físico</th>
                      <th>Reservado</th>
                      <th>Disponible</th>
                      <th>Estado</th>
                      {canOperateInline && gerenteActiveOp !== null && <th>Acción</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {existencias.map((item) => {
                      const activa = item.varianteActiva && item.productoActivo;
                      return (
                        <tr
                          key={item.varianteId}
                          className={
                            canOperateInline &&
                            gerenteActiveOp !== null &&
                            selectedVarianteId === item.varianteId
                              ? 'row-selected'
                              : ''
                          }
                        >
                          <td>
                            <strong>{item.productoNombre}</strong>
                            <div className="cell-subtext">
                              {isAtributoEstandar(item.atributo) ? 'Estándar' : item.atributo}
                            </div>
                          </td>
                          <td>
                            <span className="pill pill-muted">{item.categoriaNombre}</span>
                          </td>
                          <td>
                            <code>{item.sku}</code>
                          </td>
                          {copy.showPrices && (
                            <>
                              <td className="mc-num">{formatUsd(item.precioMinorista)}</td>
                              <td className="mc-num">{formatUsd(item.precioMayorista)}</td>
                            </>
                          )}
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
                            <span className={`pill ${activa ? 'pill-success' : 'pill-muted'}`}>
                              {activa ? 'Activa' : 'Inactiva'}
                            </span>
                          </td>
                          {canOperateInline && gerenteActiveOp !== null && (
                            <td>
                              <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                disabled={
                                  !activa ||
                                  (gerenteActiveOp === 'baja' && item.stockDisponible <= 0)
                                }
                                onClick={() => setSelectedVarianteId(item.varianteId)}
                              >
                                {selectedVarianteId === item.varianteId
                                  ? 'Seleccionada'
                                  : 'Seleccionar'}
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : (
        <HistorialMovimientosPanel
          variantes={existencias}
          refreshTrigger={historyRefreshKey}
          title={mode === 'gerente' ? 'Movimientos de inventario' : 'Historial de movimientos'}
          compact
        />
      )}
    </div>
  );
}
