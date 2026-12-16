import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BajaDanoInventarioForm } from '../components/BajaDanoInventarioForm';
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

export function BajasDanosInventarioPage() {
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
          <h2>Bajas por daños</h2>
          <p className="welcome-subtitle">
            Registra salidas de mercancía dañada o defectuosa descontando únicamente unidades
            disponibles, sin contabilizarlas como ventas.
          </p>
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
        <BajaDanoInventarioForm
          variantes={existencias}
          selectedVarianteId={selectedVarianteId}
          onSelectVariante={setSelectedVarianteId}
          onBajaRegistered={async () => {
            await refreshNow();
            setHistoryRefreshKey((prev) => prev + 1);
          }}
        />

        <section className="panel-card" aria-labelledby="bajas-variantes-titulo">
          <div className="panel-header-row">
            <div>
              <h2 id="bajas-variantes-titulo">Unidades disponibles por variante</h2>
              <p className="panel-description">
                Solo pueden darse de baja unidades disponibles. Las unidades reservadas permanecen
                protegidas.
              </p>
            </div>
          </div>

          <div className="filter-bar">
            <input
              type="search"
              className="filter-input"
              placeholder="Buscar producto, SKU, presentación o categoría..."
              value={tableSearch}
              onChange={(e) => setTableSearch(e.target.value)}
              aria-label="Buscar variantes para baja por daño"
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
                    <th>Disponible</th>
                    <th>Físico</th>
                    <th>Reservado</th>
                    <th>Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTable.map((item) => {
                    const isSelected = item.varianteId === selectedVarianteId;
                    const sinDisponible = item.stockDisponible <= 0;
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
                          <span
                            className={`stock-readonly ${
                              item.stockDisponible > 0 ? 'stock-available' : 'stock-empty'
                            }`}
                          >
                            {item.stockDisponible}
                          </span>
                        </td>
                        <td>
                          <span className="stock-readonly">{item.stockFisico}</span>
                        </td>
                        <td>
                          <span className="stock-readonly">{item.stockReservado}</span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className={`btn btn-sm ${isSelected ? 'btn-primary' : 'btn-outline'}`}
                            disabled={sinDisponible}
                            title={
                              sinDisponible
                                ? 'Sin unidades disponibles para dar de baja'
                                : 'Seleccionar para registrar baja por daño'
                            }
                            onClick={() => setSelectedVarianteId(item.varianteId)}
                          >
                            {sinDisponible
                              ? 'Sin disp.'
                              : isSelected
                                ? 'Seleccionada'
                                : 'Seleccionar'}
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
        defaultTipo="BAJA_DANO"
        refreshTrigger={historyRefreshKey}
        title="Historial de bajas por daños"
        description="Consulta las bajas por producto dañado registradas o cambia el filtro para revisar todo el inventario."
      />
    </div>
  );
}

