import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useProductosLive } from '../hooks/useProductosLive';
import { listarCategorias } from '../services/catalogoService';
import type { CategoriaItem } from '../types/catalogo';
import {
  classifyProduct,
  formatPriceRange,
  formatUsd,
} from '../utils/productPresentation';

export type ConsultaProductosMode = 'cajero' | 'inventario';

interface ConsultaProductosPageProps {
  mode: ConsultaProductosMode;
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
  ConsultaProductosMode,
  {
    badge: string;
    badgeClass: string;
    title: string;
    subtitle: string;
    sectionTitle: string;
    defaultSoloActivos: boolean;
  }
> = {
  cajero: {
    badge: 'Cajero · Solo consulta',
    badgeClass: 'pill pill-cashier',
    title: 'Productos y existencias',
    subtitle:
      'Consulta precios vigentes y stock disponible actualizado automáticamente. Los productos simples muestran su precio directo; en artículos con varias opciones selecciona la variante antes de vender.',
    sectionTitle: 'Catálogo disponible para consulta',
    defaultSoloActivos: true,
  },
  inventario: {
    badge: 'Encargado de inventario · Solo consulta',
    badgeClass: 'pill pill-inventory',
    title: 'Catálogo de productos',
    subtitle:
      'Consulta en vivo productos, categorías, SKU, presentaciones, precios establecidos por el gerente y existencias (físico, reservado y disponible). Las altas y ediciones de precios corresponden exclusivamente al Gerente.',
    sectionTitle: 'Catálogo completo (solo lectura)',
    defaultSoloActivos: false,
  },
};

export function ConsultaProductosPage({ mode }: ConsultaProductosPageProps) {
  const copy = MODE_COPY[mode];

  const [categorias, setCategorias] = useState<CategoriaItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategoriaId, setFilterCategoriaId] = useState('');
  const [soloActivos, setSoloActivos] = useState(copy.defaultSoloActivos);
  const [soloConStock, setSoloConStock] = useState(false);

  // Seleccion por producto para articulos con multiples opciones (preservada entre refrescos en vivo)
  const [selectedVarianteByProduct, setSelectedVarianteByProduct] = useState<
    Record<number, number | ''>
  >({});

  useEffect(() => {
    setSoloActivos(MODE_COPY[mode].defaultSoloActivos);
  }, [mode]);

  useEffect(() => {
    let active = true;
    const loadCategorias = async () => {
      try {
        const cats = await listarCategorias(false);
        if (active) setCategorias(cats);
      } catch {
        // La consulta de productos sigue operativa incluso si falla el listado de categorias
      }
    };
    void loadCategorias();
    return () => {
      active = false;
    };
  }, []);

  const {
    productos,
    isInitialLoading,
    isRefreshing,
    error,
    lastUpdatedAt,
    refreshNow,
  } = useProductosLive({
    categoriaId: filterCategoriaId ? Number(filterCategoriaId) : undefined,
    soloActivos,
  });

  const productosFiltrados = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return productos.filter((prod) => {
      const variantesVisibles = soloActivos
        ? prod.variantes.filter((v) => v.activo)
        : prod.variantes;

      if (soloConStock) {
        const hasStock = variantesVisibles.some((v) => v.stockDisponible > 0);
        if (!hasStock) return false;
      }

      if (!q) return true;

      const matchProduct =
        prod.nombre.toLowerCase().includes(q) ||
        (prod.descripcion ?? '').toLowerCase().includes(q) ||
        prod.categoriaNombre.toLowerCase().includes(q);

      if (matchProduct) return true;

      return prod.variantes.some(
        (v) =>
          v.sku.toLowerCase().includes(q) || v.atributo.toLowerCase().includes(q)
      );
    });
  }, [productos, searchQuery, soloActivos, soloConStock]);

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
              <Link to="/inventario/existencias" className="btn btn-outline btn-sm">
                Existencias
              </Link>
              <Link to="/inventario/entradas" className="btn btn-primary btn-sm">
                Entradas
              </Link>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      <section className="panel-card" aria-labelledby="consulta-productos-titulo">
        <div className="panel-header-row">
          <div>
            <h2 id="consulta-productos-titulo">{copy.sectionTitle}</h2>
            <p className="panel-description">
              {productosFiltrados.length}{' '}
              {productosFiltrados.length === 1 ? 'producto encontrado' : 'productos encontrados'} ·
              Disponible = Físico − Reservado
              {mode === 'inventario'
                ? ' · Para registrar ingresos, correcciones o bajas utiliza los módulos específicos de inventario.'
                : ''}
            </p>
          </div>
        </div>

        <div className="filter-bar">
          <input
            type="search"
            className="filter-input"
            placeholder="Buscar por producto, SKU, presentación o categoría..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Buscar productos"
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
              checked={soloActivos}
              onChange={(e) => setSoloActivos(e.target.checked)}
            />
            <span>Solo activos</span>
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
          <p className="empty-state">Cargando productos desde el servidor...</p>
        ) : productosFiltrados.length === 0 ? (
          <p className="empty-state">
            No hay productos que coincidan con los filtros seleccionados.
          </p>
        ) : (
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Producto</th>
                  <th>Categoría</th>
                  <th>Opción / presentación</th>
                  <th>Minorista</th>
                  <th>Mayorista</th>
                  <th>Existencias (Fís / Res / Disp)</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {productosFiltrados.map((prod) => {
                  const variantesVisibles = soloActivos
                    ? prod.variantes.filter((v) => v.activo)
                    : prod.variantes;

                  // Caso 4: Producto sin variantes (o sin opciones activas visibles)
                  if (prod.variantes.length === 0 || variantesVisibles.length === 0) {
                    const sinConfigurar = prod.variantes.length === 0;
                    return (
                      <tr key={prod.id}>
                        <td>
                          <strong>{prod.nombre}</strong>
                          {prod.descripcion && (
                            <div className="cell-subtext">{prod.descripcion}</div>
                          )}
                        </td>
                        <td>
                          <span className="pill pill-muted">{prod.categoriaNombre}</span>
                        </td>
                        <td>
                          <span className="pill pill-warning">
                            {sinConfigurar ? 'Sin variantes' : 'Sin opciones activas'}
                          </span>
                        </td>
                        <td colSpan={2}>
                          <span className="cell-subtext">
                            <strong>Sin precio configurado</strong>
                          </span>
                        </td>
                        <td>
                          <span className="stock-readonly stock-empty">—</span>
                        </td>
                        <td>
                          <span className={`pill ${prod.activo ? 'pill-muted' : 'pill-danger'}`}>
                            {!prod.activo
                              ? 'Inactivo'
                              : mode === 'inventario'
                                ? 'Activo · Sin variantes'
                                : 'No listo para vender'}
                          </span>
                        </td>
                      </tr>
                    );
                  }

                  const kind = classifyProduct(variantesVisibles);

                  // Caso 1 (Producto simple) y Caso 3 (Una sola variante no estandar)
                  if (kind === 'simple' || kind === 'unica_opcion') {
                    const soleVar = variantesVisibles[0];
                    const ready = prod.activo && soleVar.activo && soleVar.stockDisponible > 0;
                    const inactive = !prod.activo || !soleVar.activo;

                    return (
                      <tr key={prod.id}>
                        <td>
                          <strong>{prod.nombre}</strong>
                          <div className="cell-subtext">
                            <code>{soleVar.sku}</code>
                            {prod.descripcion ? ` · ${prod.descripcion}` : ''}
                          </div>
                        </td>
                        <td>
                          <span className="pill pill-muted">{prod.categoriaNombre}</span>
                        </td>
                        <td>
                          {kind === 'simple' ? (
                            <span className="pill pill-simple">Producto simple</span>
                          ) : (
                            <div className="price-cell-stack">
                              <strong>{soleVar.atributo}</strong>
                              <span className="cell-subtext">Opción única</span>
                            </div>
                          )}
                        </td>
                        <td>
                          <strong>{formatUsd(soleVar.precioMinorista)}</strong>
                        </td>
                        <td>
                          <div className="price-cell-stack">
                            <span>{formatUsd(soleVar.precioMayorista)}</span>
                            {prod.cantidadMinimaMayorista !== null ? (
                              <span className="pill pill-info">
                                Mayorista desde {prod.cantidadMinimaMayorista} unidades
                              </span>
                            ) : (
                              <span className="cell-subtext">Solo precio minorista</span>
                            )}
                          </div>
                        </td>
                        <td>
                          <div className="price-cell-stack">
                            <span
                              className={`stock-readonly ${
                                soleVar.stockDisponible > 0 ? 'stock-available' : 'stock-empty'
                              }`}
                            >
                              Disp: {soleVar.stockDisponible}
                            </span>
                            <span className="cell-subtext">
                              Fís: {soleVar.stockFisico} · Res: {soleVar.stockReservado}
                            </span>
                          </div>
                        </td>
                        <td>
                          {mode === 'inventario' ? (
                            <div className="price-cell-stack">
                              <span
                                className={`pill ${inactive ? 'pill-muted' : 'pill-success'}`}
                              >
                                {inactive ? 'Inactivo' : 'Activo'}
                              </span>
                              {!inactive && soleVar.stockDisponible === 0 && (
                                <span className="cell-subtext">Sin stock disp.</span>
                              )}
                            </div>
                          ) : (
                            <span
                              className={`pill ${
                                inactive
                                  ? 'pill-muted'
                                  : ready
                                    ? 'pill-success'
                                    : 'pill-warning'
                              }`}
                            >
                              {inactive
                                ? 'Inactivo'
                                : ready
                                  ? 'Listo para venta'
                                  : 'Sin stock'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  }

                  // Caso 2: Producto con multiples opciones comerciales
                  const selectedId = selectedVarianteByProduct[prod.id];
                  const selectedVar =
                    variantesVisibles.find((v) => v.id === selectedId) ?? null;
                  const totalFisico = variantesVisibles.reduce(
                    (sum, v) => sum + v.stockFisico,
                    0
                  );
                  const totalReservado = variantesVisibles.reduce(
                    (sum, v) => sum + v.stockReservado,
                    0
                  );
                  const totalDisponible = variantesVisibles.reduce(
                    (sum, v) => sum + v.stockDisponible,
                    0
                  );

                  return (
                    <tr key={prod.id}>
                      <td>
                        <strong>{prod.nombre}</strong>
                        <div className="cell-subtext">
                          {selectedVar ? (
                            <code>{selectedVar.sku}</code>
                          ) : (
                            <span>{variantesVisibles.length} opciones disponibles</span>
                          )}
                          {prod.descripcion ? ` · ${prod.descripcion}` : ''}
                        </div>
                      </td>
                      <td>
                        <span className="pill pill-muted">{prod.categoriaNombre}</span>
                      </td>
                      <td>
                        <select
                          className="select-input variant-inline-select"
                          value={selectedVar ? selectedVar.id : ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSelectedVarianteByProduct((prev) => ({
                              ...prev,
                              [prod.id]: val ? Number(val) : '',
                            }));
                          }}
                          aria-label={`Seleccionar opción para ${prod.nombre}`}
                        >
                          <option value="">
                            Seleccionar opción ({variantesVisibles.length})...
                          </option>
                          {variantesVisibles.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.atributo} — {formatUsd(v.precioMinorista)} (Disp:{' '}
                              {v.stockDisponible})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        {selectedVar ? (
                          <strong>{formatUsd(selectedVar.precioMinorista)}</strong>
                        ) : (
                          <div className="price-cell-stack">
                            <span>
                              {formatPriceRange(
                                variantesVisibles.map((v) => v.precioMinorista)
                              )}
                            </span>
                            <span className="cell-subtext">Elige una opción</span>
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="price-cell-stack">
                          {selectedVar ? (
                            <span>{formatUsd(selectedVar.precioMayorista)}</span>
                          ) : (
                            <span>
                              {formatPriceRange(
                                variantesVisibles.map((v) => v.precioMayorista)
                              )}
                            </span>
                          )}
                          {prod.cantidadMinimaMayorista !== null ? (
                            <span className="pill pill-info">
                              Mayorista desde {prod.cantidadMinimaMayorista} unidades
                            </span>
                          ) : (
                            <span className="cell-subtext">Solo precio minorista</span>
                          )}
                        </div>
                      </td>
                      <td>
                        {selectedVar ? (
                          <div className="price-cell-stack">
                            <span
                              className={`stock-readonly ${
                                selectedVar.stockDisponible > 0
                                  ? 'stock-available'
                                  : 'stock-empty'
                              }`}
                            >
                              Disp: {selectedVar.stockDisponible}
                            </span>
                            <span className="cell-subtext">
                              Fís: {selectedVar.stockFisico} · Res: {selectedVar.stockReservado}
                            </span>
                          </div>
                        ) : (
                          <div className="price-cell-stack">
                            <span
                              className={`stock-readonly ${
                                totalDisponible > 0 ? 'stock-available' : 'stock-empty'
                              }`}
                            >
                              Disp: {totalDisponible}
                            </span>
                            <span className="cell-subtext">
                              Fís: {totalFisico} · Res: {totalReservado} (total opciones)
                            </span>
                          </div>
                        )}
                      </td>
                      <td>
                        {mode === 'inventario' ? (
                          !selectedVar ? (
                            <span className={`pill ${prod.activo ? 'pill-success' : 'pill-muted'}`}>
                              {prod.activo ? 'Activo' : 'Inactivo'}
                            </span>
                          ) : !prod.activo || !selectedVar.activo ? (
                            <span className="pill pill-muted">Inactivo</span>
                          ) : (
                            <span className="pill pill-success">Activo</span>
                          )
                        ) : !selectedVar ? (
                          <span className="pill pill-info">Seleccionar opción</span>
                        ) : !prod.activo || !selectedVar.activo ? (
                          <span className="pill pill-muted">Inactiva</span>
                        ) : selectedVar.stockDisponible > 0 ? (
                          <span className="pill pill-success">Opción lista</span>
                        ) : (
                          <span className="pill pill-warning">Sin stock</span>
                        )}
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

