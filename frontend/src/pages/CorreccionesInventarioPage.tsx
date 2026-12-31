import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CorreccionInventarioForm } from '../components/CorreccionInventarioForm';
import { HistorialMovimientosPanel } from '../components/HistorialMovimientosPanel';
import { useExistenciasLive } from '../hooks/useExistenciasLive';
import { isAtributoEstandar } from '../utils/productPresentation';

function formatTime(date: Date | null): string {
  if (!date) return '—';
  return new Intl.DateTimeFormat('es-EC', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'America/Guayaquil',
  }).format(date);
}

export function CorreccionesInventarioPage() {
  const [selectedVarianteId, setSelectedVarianteId] = useState<number | null>(null);
  const [tableSearch, setTableSearch] = useState('');
  const [historyRefreshKey, setHistoryRefreshKey] = useState(0);

  const {
    existencias,
    isInitialLoading,
    isRefreshing,
    error,
    lastUpdatedAt,
    refreshNow,
  } = useExistenciasLive({ soloActivas: true });

  const filteredTable = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    if (!q) return existencias;
    return existencias.filter(
      (item) =>
        item.sku.toLowerCase().includes(q) ||
        item.productoNombre.toLowerCase().includes(q) ||
        item.atributo.toLowerCase().includes(q) ||
        item.categoriaNombre.toLowerCase().includes(q)
    );
  }, [existencias, tableSearch]);

  return (
    <div className="panel-page">
      <div className="page-header-row">
        <div className="page-header">
          <h2>Correcciones de inventario</h2>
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
            onClick={() => void refreshNow()}
            disabled={isRefreshing}
          >
            {isRefreshing ? 'Actualizando...' : 'Actualizar'}
          </button>
          <Link to="/inventario/existencias" className="btn btn-outline btn-sm">
            Existencias
          </Link>
        </div>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      <div className="empleados-grid">
        <CorreccionInventarioForm
          variantes={existencias}
          selectedVarianteId={selectedVarianteId}
          onSelectVariante={setSelectedVarianteId}
          onCorreccionRegistered={async () => {
            await refreshNow();
            setHistoryRefreshKey((prev) => prev + 1);
          }}
        />

        <section className="panel-card" aria-labelledby="correcciones-variantes-titulo">
          <div className="panel-header-row">
            <h2 id="correcciones-variantes-titulo">Variantes activas ({filteredTable.length})</h2>
          </div>

          <div className="filter-bar">
            <input
              type="search"
              className="filter-input"
              placeholder="Buscar producto, SKU, presentación o categoría..."
              value={tableSearch}
              onChange={(e) => setTableSearch(e.target.value)}
              aria-label="Buscar variantes para corrección"
            />
          </div>

          {isInitialLoading ? (
            <p className="empty-state">Cargando existencias actuales...</p>
          ) : filteredTable.length === 0 ? (
            <p className="empty-state">
              No se encontraron variantes activas que coincidan con la búsqueda.
            </p>
          ) : (
            <div className="table-responsive">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Producto / Presentación</th>
                    <th>SKU</th>
                    <th>Físico</th>
                    <th>Reservado</th>
                    <th>Disponible</th>
                    <th>Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTable.map((item) => {
                    const isSelected = item.varianteId === selectedVarianteId;
                    return (
                      <tr key={item.varianteId} className={isSelected ? 'row-selected' : ''}>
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
                          <span className="stock-readonly">{item.stockFisico}</span>
                        </td>
                        <td>
                          <span className="stock-readonly">{item.stockReservado}</span>
                        </td>
                        <td>
                          <span
                            className={`stock-readonly ${
                              item.stockDisponible > 0 ? 'stock-available' : 'stock-empty'
                            }`}
                          >
                            {item.stockDisponible}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className={`btn btn-sm ${isSelected ? 'btn-primary' : 'btn-outline'}`}
                            onClick={() => setSelectedVarianteId(item.varianteId)}
                          >
                            {isSelected ? 'Seleccionada' : 'Seleccionar'}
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

      <HistorialMovimientosPanel
        variantes={existencias}
        defaultTipo="AJUSTE_CORRECCION"
        refreshTrigger={historyRefreshKey}
        title="Historial de correcciones"
      />
    </div>
  );
}

