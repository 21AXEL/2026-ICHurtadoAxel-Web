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
  { badge: string; badgeClass: string; title: string; subtitle: string; showPrices: boolean }
> = {
  inventario: {
    badge: 'Encargado de inventario',
    badgeClass: 'pill pill-inventory',
    title: 'Existencias de inventario',
    subtitle:
      'Consulta en vivo el stock físico, reservado y disponible de todas las variantes registradas.',
    showPrices: false,
  },
  gerente: {
    badge: 'Gerente / Dueño',
    badgeClass: 'pill pill-admin',
    title: 'Inventario y existencias',
    subtitle:
      'Supervisa existencias y movimientos en tiempo real, y registra entradas, correcciones o bajas por daños cuando corresponda.',
    showPrices: true,
  },
  cajero: {
    badge: 'Cajero · Solo consulta',
    badgeClass: 'pill pill-cashier',
    title: 'Productos y existencias',
    subtitle:
      'Consulta precios vigentes y stock disponible actualizado automáticamente antes de atender a un cliente.',
    showPrices: true,
  },
};

export function ExistenciasPage({ mode }: ExistenciasPageProps) {
  const copy = MODE_COPY[mode];
  const canOperateInline = mode === 'gerente';
  const showMovimientosHistory = mode === 'gerente' || mode === 'inventario';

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

  return (
    <div className="panel-page">
      <div className="page-header-row">
        <div className="page-header">
          <span className={copy.badgeClass}>{copy.badge}</span>
          <h2>{copy.title}</h2>
          <p className="welcome-subtitle">{copy.subtitle}</p>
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
            onClick={() => void refreshNow()}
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
              <Link to="/inventario/bajas" className="btn btn-outline btn-sm">
                Bajas por daños
              </Link>
            </>
          )}

          {canOperateInline && (
            <>
              <button
                type="button"
                className={`btn btn-sm ${gerenteActiveOp === 'entrada' ? 'btn-primary' : 'btn-outline'}`}
                onClick={() =>
                  setGerenteActiveOp((prev) => (prev === 'entrada' ? null : 'entrada'))
                }
              >
                {gerenteActiveOp === 'entrada' ? 'Ocultar entrada' : 'Entrada'}
              </button>
              <button
                type="button"
                className={`btn btn-sm ${gerenteActiveOp === 'correccion' ? 'btn-primary' : 'btn-outline'}`}
                onClick={() =>
                  setGerenteActiveOp((prev) => (prev === 'correccion' ? null : 'correccion'))
                }
              >
                {gerenteActiveOp === 'correccion' ? 'Ocultar corrección' : 'Corrección'}
              </button>
              <button
                type="button"
                className={`btn btn-sm ${gerenteActiveOp === 'baja' ? 'btn-primary' : 'btn-outline'}`}
                onClick={() =>
                  setGerenteActiveOp((prev) => (prev === 'baja' ? null : 'baja'))
                }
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

      <section className="panel-card" aria-labelledby="tabla-existencias-titulo">
        <div className="panel-header-row">
          <div>
            <h2 id="tabla-existencias-titulo">Existencias registradas</h2>
            <p className="panel-description">
              {existencias.length}{' '}
              {existencias.length === 1 ? 'variante encontrada' : 'variantes encontradas'} ·
              Disponible = Físico − Reservado
            </p>
          </div>
        </div>

        <div className="filter-bar">
          <input
            type="search"
            className="filter-input"
            placeholder="Buscar por producto, SKU, atributo o categoría..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Buscar existencias"
          />

          <select
            className="select-input filter-select"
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
        </div>

        {isInitialLoading ? (
          <p className="empty-state">Cargando existencias desde el servidor...</p>
        ) : existencias.length === 0 ? (
          <p className="empty-state">
            No hay variantes que coincidan con los filtros seleccionados.
          </p>
        ) : (
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Producto</th>
                  <th>Categoría</th>
                  <th>Opción / presentación</th>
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
                      </td>
                      <td>
                        <span className="pill pill-muted">{item.categoriaNombre}</span>
                      </td>
                      <td>
                        {isAtributoEstandar(item.atributo) ? (
                          <span className="pill pill-simple">Estándar</span>
                        ) : (
                          item.atributo
                        )}
                      </td>
                      <td>
                        <code>{item.sku}</code>
                      </td>
                      {copy.showPrices && (
                        <>
                          <td>{formatUsd(item.precioMinorista)}</td>
                          <td>{formatUsd(item.precioMayorista)}</td>
                        </>
                      )}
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

      {showMovimientosHistory && (
        <HistorialMovimientosPanel
          variantes={existencias}
          refreshTrigger={historyRefreshKey}
          title={
            mode === 'gerente'
              ? 'Supervisión de movimientos de inventario'
              : 'Historial reciente de movimientos'
          }
          description="Consulta entradas, correcciones por conteo físico y bajas por daños con fecha, motivo y responsable."
        />
      )}
    </div>
  );
}

