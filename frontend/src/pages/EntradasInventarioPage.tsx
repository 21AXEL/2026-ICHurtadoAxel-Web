import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { EntradaInventarioForm } from '../components/EntradaInventarioForm';
import { HistorialMovimientosPanel } from '../components/HistorialMovimientosPanel';
import { useExistenciasLive } from '../hooks/useExistenciasLive';

function formatTime(date: Date | null): string {
  if (!date) return '—';
  return new Intl.DateTimeFormat('es-EC', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'America/Guayaquil',
  }).format(date);
}

export function EntradasInventarioPage() {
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
          <span className="pill pill-inventory">Operación de inventario</span>
          <h2>Entradas de mercancía</h2>
          <p className="welcome-subtitle">
            Registra ingresos de unidades al inventario físico. Las existencias se actualizan en
            vivo para todos los roles.
          </p>
        </div>

        <div className="live-status-bar">
          <span className="live-indicator" title="Consulta automática cada 5 segundos cuando esta pestaña está visible">
            <span className={`live-dot ${isRefreshing ? 'is-syncing' : ''}`} aria-hidden="true" />
            <span>Actualización en vivo · {formatTime(lastUpdatedAt)}</span>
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
            ← Volver a existencias
          </Link>
        </div>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      <div className="empleados-grid">
        <EntradaInventarioForm
          variantes={existencias}
          selectedVarianteId={selectedVarianteId}
          onSelectVariante={setSelectedVarianteId}
          onEntryRegistered={async () => {
            await refreshNow();
            setHistoryRefreshKey((prev) => prev + 1);
          }}
        />

        <section className="panel-card" aria-labelledby="variantes-stock-titulo">
          <div className="panel-header-row">
            <div>
              <h2 id="variantes-stock-titulo">Variantes activas y stock actual</h2>
              <p className="panel-description">
                Haz clic en una variante para cargarla en el formulario de entrada.
              </p>
            </div>
          </div>

          <div className="filter-bar">
            <input
              type="search"
              className="filter-input"
              placeholder="Buscar producto, SKU, variante o categoría..."
              value={tableSearch}
              onChange={(e) => setTableSearch(e.target.value)}
              aria-label="Buscar variantes activas"
            />
          </div>

          {isInitialLoading ? (
            <p className="empty-state">Cargando existencias actuales...</p>
          ) : filteredTable.length === 0 ? (
            <p className="empty-state">
              No se encontraron variantes activas. El Gerente debe registrar productos y variantes
              en Catálogo antes de ingresar mercancía.
            </p>
          ) : (
            <div className="table-responsive">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Producto / Variante</th>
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
                            {item.categoriaNombre} · {item.atributo}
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
                          <span className="stock-readonly stock-available">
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
        defaultTipo="ENTRADA"
        refreshTrigger={historyRefreshKey}
        title="Historial reciente de entradas"
        description="Revisa los ingresos registrados recientemente o cambia el filtro para ver todos los movimientos."
      />
    </div>
  );
}

