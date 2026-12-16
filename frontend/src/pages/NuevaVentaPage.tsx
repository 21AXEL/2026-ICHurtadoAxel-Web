import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { VentaDetalleCard } from '../components/VentaDetalleCard';
import { useMiCajaLive } from '../hooks/useMiCajaLive';
import { useProductosLive } from '../hooks/useProductosLive';
import { formatVentaError, useVentasLive } from '../hooks/useVentasLive';
import { ApiError } from '../services/apiClient';
import { listarCategorias } from '../services/catalogoService';
import { registrarVenta } from '../services/ventaService';
import type { CategoriaItem, VarianteItem } from '../types/catalogo';
import type { VentaItem } from '../types/venta';
import {
  classifyProduct,
  formatPriceRange,
  formatUsd,
  isAtributoEstandar,
} from '../utils/productPresentation';

const MONTO_USD_PATTERN = /^\d{1,10}(\.\d{1,2})?$/;

interface CartEntry {
  varianteId: number;
  cantidad: number;
  // Snapshot de respaldo por si la variante desaparece momentaneamente en un filtro
  fallbackSku: string;
  fallbackProductoNombre: string;
  fallbackAtributo: string;
  fallbackPrecioMinorista: number;
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `vta-${crypto.randomUUID()}`;
  }
  const rand = Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  return `vta-${Date.now()}-${rand}`;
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

export function NuevaVentaPage() {
  const navigate = useNavigate();

  // 1. Verificar turno de caja abierto en vivo
  const {
    estadoActual,
    isInitialLoading: isLoadingCaja,
    isRefreshing: isRefreshingCaja,
    error: cajaError,
    refreshNow: refreshCaja,
  } = useMiCajaLive(5);

  // 2. Catalogo activo en vivo (polling ~5s + foco sin borrar carrito)
  const [categorias, setCategorias] = useState<CategoriaItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterCategoriaId, setFilterCategoriaId] = useState('');
  const [soloConStock, setSoloConStock] = useState(true);
  const [selectedVarianteByProduct, setSelectedVarianteByProduct] = useState<
    Record<number, number | ''>
  >({});

  const {
    productos,
    isInitialLoading: isLoadingProductos,
    isRefreshing: isRefreshingProductos,
    error: productosError,
    lastUpdatedAt,
    refreshNow: refreshProductos,
  } = useProductosLive({
    categoriaId: filterCategoriaId ? Number(filterCategoriaId) : undefined,
    soloActivos: true,
  });

  // 3. Ventas recientes de la caja abierta actual
  const {
    ventas: ventasCajaActual,
    refreshNow: refreshVentasCaja,
  } = useVentasLive({
    mode: 'mi-caja-actual',
    limite: 10,
  });

  // 4. Carrito y cobro en efectivo
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [montoRecibidoInput, setMontoRecibidoInput] = useState('');
  const [awaitingConfirm, setAwaitingConfirm] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [uncertainOutcome, setUncertainOutcome] = useState(false);
  const [lastConfirmedSale, setLastConfirmedSale] = useState<VentaItem | null>(null);

  // Clave de idempotencia vinculada exactamente al contenido actual del intento de venta
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateIdempotencyKey());
  const lastFingerprintRef = useRef<string>('');

  useEffect(() => {
    let active = true;
    const loadCategorias = async () => {
      try {
        const cats = await listarCategorias(true);
        if (active) setCategorias(cats);
      } catch {
        // El catalogo funciona normalmente aunque no cargue el selector de categorias
      }
    };
    void loadCategorias();
    return () => {
      active = false;
    };
  }, []);

  // Indice en vivo de todas las variantes activas cargadas
  const liveVariantById = useMemo(() => {
    const map = new Map<number, VarianteItem>();
    for (const prod of productos) {
      for (const v of prod.variantes) {
        map.set(v.id, v);
      }
    }
    return map;
  }, [productos]);

  const cartQuantityByVariant = useMemo(() => {
    const map = new Map<number, number>();
    for (const entry of cart) {
      map.set(entry.varianteId, entry.cantidad);
    }
    return map;
  }, [cart]);

  // Huella logica del intento de venta actual: si cambia carrito o monto recibido -> nueva Idempotency-Key
  const currentFingerprint = useMemo(() => {
    const sortedItems = [...cart]
      .sort((a, b) => a.varianteId - b.varianteId)
      .map((item) => `${item.varianteId}:${item.cantidad}`)
      .join(';');
    return `${sortedItems}|${montoRecibidoInput.trim().replace(',', '.')}`;
  }, [cart, montoRecibidoInput]);

  useEffect(() => {
    if (lastFingerprintRef.current && lastFingerprintRef.current !== currentFingerprint) {
      setIdempotencyKey(generateIdempotencyKey());
      setAwaitingConfirm(false);
      setUncertainOutcome(false);
    }
    lastFingerprintRef.current = currentFingerprint;
  }, [currentFingerprint]);

  const productosFiltrados = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return productos.filter((prod) => {
      const variantesActivas = prod.variantes.filter((v) => v.activo);
      if (soloConStock && !variantesActivas.some((v) => v.stockDisponible > 0)) {
        return false;
      }
      if (!q) return true;
      const matchProduct =
        prod.nombre.toLowerCase().includes(q) ||
        (prod.descripcion ?? '').toLowerCase().includes(q) ||
        prod.categoriaNombre.toLowerCase().includes(q);
      if (matchProduct) return true;
      return variantesActivas.some(
        (v) => v.sku.toLowerCase().includes(q) || v.atributo.toLowerCase().includes(q)
      );
    });
  }, [productos, searchQuery, soloConStock]);

  // Carrito enriquecido con existencias y precios minoristas en vivo
  const enrichedCart = useMemo(() => {
    return cart.map((entry) => {
      const live = liveVariantById.get(entry.varianteId);
      const precioMinorista = live ? live.precioMinorista : entry.fallbackPrecioMinorista;
      const stockDisponible = live ? live.stockDisponible : null;
      const isInactive = live ? !live.activo : false;
      const exceedsStock = stockDisponible !== null && entry.cantidad > stockDisponible;
      const subtotal = Number((precioMinorista * entry.cantidad).toFixed(2));
      return {
        ...entry,
        sku: live ? live.sku : entry.fallbackSku,
        productoNombre: live ? live.productoNombre : entry.fallbackProductoNombre,
        atributo: live ? live.atributo : entry.fallbackAtributo,
        precioMinorista,
        stockDisponible,
        isInactive,
        exceedsStock,
        subtotal,
      };
    });
  }, [cart, liveVariantById]);

  const totalEstimado = useMemo(
    () =>
      Number(
        enrichedCart.reduce((acc, item) => acc + item.subtotal, 0).toFixed(2)
      ),
    [enrichedCart]
  );

  const hasCartStockIssue = enrichedCart.some((item) => item.exceedsStock || item.isInactive);

  const normalizedMontoText = montoRecibidoInput.trim().replace(',', '.');
  const montoFormatValid = MONTO_USD_PATTERN.test(normalizedMontoText);
  const parsedMontoRecibido = montoFormatValid ? Number(normalizedMontoText) : null;
  const vueltoEstimado =
    parsedMontoRecibido !== null && totalEstimado > 0
      ? Number((parsedMontoRecibido - totalEstimado).toFixed(2))
      : null;
  const montoInsuficiente =
    parsedMontoRecibido !== null && totalEstimado > 0 && parsedMontoRecibido < totalEstimado;

  const handleAddVariantToCart = (variante: VarianteItem) => {
    setCheckoutError(null);
    setLastConfirmedSale(null);

    if (!variante.activo || variante.stockDisponible <= 0) {
      return;
    }

    setCart((prev) => {
      const existing = prev.find((e) => e.varianteId === variante.id);
      if (existing) {
        if (existing.cantidad >= variante.stockDisponible) {
          setCheckoutError(
            `No puedes añadir más unidades de ${variante.sku}; el disponible actual es ${variante.stockDisponible}.`
          );
          return prev;
        }
        return prev.map((e) =>
          e.varianteId === variante.id ? { ...e, cantidad: e.cantidad + 1 } : e
        );
      }
      return [
        ...prev,
        {
          varianteId: variante.id,
          cantidad: 1,
          fallbackSku: variante.sku,
          fallbackProductoNombre: variante.productoNombre,
          fallbackAtributo: variante.atributo,
          fallbackPrecioMinorista: variante.precioMinorista,
        },
      ];
    });
  };

  const handleUpdateCartQuantity = (varianteId: number, nextQty: number) => {
    setCheckoutError(null);
    if (!Number.isInteger(nextQty) || nextQty < 1) return;

    const live = liveVariantById.get(varianteId);
    if (live && nextQty > live.stockDisponible) {
      setCheckoutError(
        `La cantidad para ${live.sku} no puede superar el stock disponible actual (${live.stockDisponible}).`
      );
      return;
    }

    setCart((prev) =>
      prev.map((e) => (e.varianteId === varianteId ? { ...e, cantidad: nextQty } : e))
    );
  };

  const handleRemoveFromCart = (varianteId: number) => {
    setCheckoutError(null);
    setCart((prev) => prev.filter((e) => e.varianteId !== varianteId));
  };

  const validateCheckout = (): number | null => {
    if (enrichedCart.length === 0) {
      setCheckoutError('Agrega al menos un producto al carrito antes de cobrar.');
      return null;
    }
    if (hasCartStockIssue) {
      setCheckoutError(
        'Revisa el carrito: hay artículos cuya cantidad supera el stock disponible actual o están inactivos.'
      );
      return null;
    }
    if (!normalizedMontoText) {
      setCheckoutError('Ingresa el importe en efectivo entregado por el cliente.');
      return null;
    }
    if (normalizedMontoText.startsWith('-')) {
      setCheckoutError('El monto recibido no puede ser negativo.');
      return null;
    }
    if (!montoFormatValid || parsedMontoRecibido === null || !Number.isFinite(parsedMontoRecibido)) {
      setCheckoutError('Formato inválido. Usa un importe positivo con máximo 2 decimales (ej. 50.00).');
      return null;
    }
    if (parsedMontoRecibido < totalEstimado) {
      setCheckoutError(
        `El efectivo recibido (${formatUsd(parsedMontoRecibido)}) es inferior al total estimado (${formatUsd(totalEstimado)}).`
      );
      return null;
    }
    return Number(parsedMontoRecibido.toFixed(2));
  };

  const handleRequestConfirm = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;
    setCheckoutError(null);

    if (validateCheckout() === null) return;
    setAwaitingConfirm(true);
  };

  const handleConfirmSale = async () => {
    if (isSubmitting) return;
    setCheckoutError(null);

    const monto = validateCheckout();
    if (monto === null) {
      setAwaitingConfirm(false);
      return;
    }

    setIsSubmitting(true);
    try {
      const confirmed = await registrarVenta(
        {
          items: cart.map((entry) => ({
            varianteId: entry.varianteId,
            cantidad: entry.cantidad,
          })),
          montoRecibido: monto,
          medioPago: 'EFECTIVO',
          tarifa: 'MINORISTA',
        },
        idempotencyKey
      );

      // Confirmacion exitosa del backend: mostrar comprobante real, limpiar carrito y rotar clave
      setLastConfirmedSale(confirmed);
      setCart([]);
      setMontoRecibidoInput('');
      setAwaitingConfirm(false);
      setUncertainOutcome(false);
      setIdempotencyKey(generateIdempotencyKey());

      await Promise.all([refreshProductos(), refreshVentasCaja(), refreshCaja()]);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/login', { replace: true });
        return;
      }

      // Error ambiguo de red o 5xx: NO reintentar automaticamente, conservar clave y pedir verificar historial
      if (err instanceof ApiError && (err.status === 0 || err.status >= 500)) {
        setUncertainOutcome(true);
        setAwaitingConfirm(false);
        setCheckoutError(formatVentaError(err));
        return;
      }

      setAwaitingConfirm(false);
      setCheckoutError(formatVentaError(err));
      await refreshProductos();
    } finally {
      setIsSubmitting(false);
    }
  };

  const sesionAbierta = estadoActual?.tieneCajaAbierta ? estadoActual.sesion : null;
  const isSyncing = isRefreshingCaja || isRefreshingProductos;

  return (
    <div className="panel-page">
      <div className="page-header-row">
        <div className="page-header">
          <span className="pill pill-cashier">Cajero · Punto de venta</span>
          <h2>Nueva venta</h2>
          <p className="welcome-subtitle">
            Registra ventas presenciales en efectivo con tarifa minorista. El servidor calcula y
            valida precios, total, vuelto y descuento de stock de forma atómica.
          </p>
        </div>

        <div className="live-status-bar">
          {sesionAbierta && (
            <span className="pill pill-success">
              Caja #{sesionAbierta.id} ABIERTA
            </span>
          )}
          <span
            className="live-indicator"
            title="Actualización automática cada 5 segundos cuando esta pestaña está visible"
          >
            <span className={`live-dot ${isSyncing ? 'is-syncing' : ''}`} aria-hidden="true" />
            <span>En vivo · {formatTime(lastUpdatedAt)}</span>
          </span>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => void Promise.all([refreshCaja(), refreshProductos(), refreshVentasCaja()])}
            disabled={isSyncing}
          >
            {isSyncing ? 'Actualizando...' : 'Actualizar'}
          </button>
          <Link to="/cajero/historial" className="btn btn-outline btn-sm">
            Ver historial
          </Link>
        </div>
      </div>

      {(cajaError || productosError) && (
        <div className="alert alert-error" role="alert">
          {cajaError || productosError}
        </div>
      )}

      {isLoadingCaja ? (
        <section className="panel-card">
          <p className="empty-state">Verificando el estado de tu caja abierta...</p>
        </section>
      ) : !sesionAbierta ? (
        <section className="panel-card caja-open-card" aria-labelledby="caja-requerida-titulo">
          <span className="pill pill-warning">Caja cerrada</span>
          <h2 id="caja-requerida-titulo">Necesitas abrir tu caja antes de vender</h2>
          <p className="panel-description">
            Para registrar ventas presenciales y controlar el efectivo de tu turno, primero debes
            abrir tu caja indicando el fondo inicial en USD.
          </p>
          <div className="action-row">
            <Link to="/cajero/mi-caja" className="btn btn-primary">
              Ir a Mi caja
            </Link>
            <Link to="/cajero" className="btn btn-outline">
              Volver a inicio
            </Link>
          </div>
        </section>
      ) : (
        <>
          {lastConfirmedSale && (
            <VentaDetalleCard
              venta={lastConfirmedSale}
              title={`Venta registrada correctamente — ${lastConfirmedSale.numeroComprobante}`}
              isConfirmation
              onClose={() => setLastConfirmedSale(null)}
              closeLabel="Iniciar nueva venta"
            />
          )}

          <div className="pos-grid">
            {/* Columna izquierda: Catalogo de seleccion rapida */}
            <section className="panel-card" aria-labelledby="pos-catalogo-titulo">
              <div className="panel-header-row">
                <div>
                  <h2 id="pos-catalogo-titulo">Seleccionar productos</h2>
                  <p className="panel-description">
                    Tarifa minorista vigente · Stock disponible actualizado en vivo.
                  </p>
                </div>
              </div>

              <div className="filter-bar">
                <input
                  type="search"
                  className="filter-input"
                  placeholder="Buscar por nombre, categoría, SKU o presentación..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Buscar productos para vender"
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
                    checked={soloConStock}
                    onChange={(e) => setSoloConStock(e.target.checked)}
                  />
                  <span>Con stock</span>
                </label>
              </div>

              {isLoadingProductos ? (
                <p className="empty-state">Cargando catálogo disponible...</p>
              ) : productosFiltrados.length === 0 ? (
                <p className="empty-state">
                  No se encontraron productos disponibles con los filtros actuales.
                </p>
              ) : (
                <div className="table-responsive">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Producto</th>
                        <th>Presentación</th>
                        <th>Minorista</th>
                        <th>Disp.</th>
                        <th>Acción</th>
                      </tr>
                    </thead>
                    <tbody>
                      {productosFiltrados.map((prod) => {
                        const variantesActivas = prod.variantes.filter((v) => v.activo);

                        if (variantesActivas.length === 0) {
                          return (
                            <tr key={prod.id}>
                              <td>
                                <strong>{prod.nombre}</strong>
                                <div className="cell-subtext">{prod.categoriaNombre}</div>
                              </td>
                              <td>
                                <span className="pill pill-warning">Sin precio configurado</span>
                              </td>
                              <td>—</td>
                              <td>
                                <span className="stock-readonly stock-empty">—</span>
                              </td>
                              <td>
                                <span className="cell-subtext">No disponible</span>
                              </td>
                            </tr>
                          );
                        }

                        const kind = classifyProduct(variantesActivas);

                        if (kind === 'simple' || kind === 'unica_opcion') {
                          const v = variantesActivas[0];
                          const inCartQty = cartQuantityByVariant.get(v.id) ?? 0;
                          const canAdd = v.stockDisponible > inCartQty;
                          return (
                            <tr key={prod.id}>
                              <td>
                                <strong>{prod.nombre}</strong>
                                <div className="cell-subtext">
                                  {prod.categoriaNombre} · <code>{v.sku}</code>
                                </div>
                              </td>
                              <td>
                                {kind === 'simple' ? (
                                  <span className="pill pill-simple">Simple</span>
                                ) : (
                                  <strong>{v.atributo}</strong>
                                )}
                              </td>
                              <td>
                                <strong>{formatUsd(v.precioMinorista)}</strong>
                              </td>
                              <td>
                                <span
                                  className={`stock-readonly ${
                                    v.stockDisponible > 0 ? 'stock-available' : 'stock-empty'
                                  }`}
                                >
                                  {v.stockDisponible}
                                </span>
                              </td>
                              <td>
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  disabled={!canAdd || isSubmitting}
                                  onClick={() => handleAddVariantToCart(v)}
                                >
                                  {inCartQty > 0 ? `+ Agregar (${inCartQty})` : '+ Agregar'}
                                </button>
                              </td>
                            </tr>
                          );
                        }

                        // Producto con multiples opciones comerciales
                        const selectedId = selectedVarianteByProduct[prod.id];
                        const selectedVar =
                          variantesActivas.find((v) => v.id === selectedId) ?? null;
                        const inCartQty = selectedVar
                          ? cartQuantityByVariant.get(selectedVar.id) ?? 0
                          : 0;
                        const canAdd =
                          selectedVar !== null && selectedVar.stockDisponible > inCartQty;

                        return (
                          <tr key={prod.id}>
                            <td>
                              <strong>{prod.nombre}</strong>
                              <div className="cell-subtext">
                                {prod.categoriaNombre}
                                {selectedVar ? (
                                  <>
                                    {' '}
                                    · <code>{selectedVar.sku}</code>
                                  </>
                                ) : null}
                              </div>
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
                                aria-label={`Seleccionar variante para ${prod.nombre}`}
                              >
                                <option value="">
                                  Elegir opción ({variantesActivas.length})...
                                </option>
                                {variantesActivas.map((v) => (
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
                                <span className="cell-subtext">
                                  {formatPriceRange(variantesActivas.map((v) => v.precioMinorista))}
                                </span>
                              )}
                            </td>
                            <td>
                              {selectedVar ? (
                                <span
                                  className={`stock-readonly ${
                                    selectedVar.stockDisponible > 0
                                      ? 'stock-available'
                                      : 'stock-empty'
                                  }`}
                                >
                                  {selectedVar.stockDisponible}
                                </span>
                              ) : (
                                <span className="stock-readonly">—</span>
                              )}
                            </td>
                            <td>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={!canAdd || isSubmitting}
                                onClick={() => {
                                  if (selectedVar) handleAddVariantToCart(selectedVar);
                                }}
                              >
                                {!selectedVar
                                  ? 'Elige opción'
                                  : inCartQty > 0
                                    ? `+ Agregar (${inCartQty})`
                                    : '+ Agregar'}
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

            {/* Columna derecha: Carrito y cobro en efectivo */}
            <section className="panel-card" aria-labelledby="pos-carrito-titulo">
              <div className="panel-header-row">
                <div>
                  <h2 id="pos-carrito-titulo">Carrito y cobro</h2>
                  <div className="modal-meta-row" style={{ marginTop: '0.3rem' }}>
                    <span className="pill pill-info">Tarifa: MINORISTA</span>
                    <span className="pill pill-success">Pago: EFECTIVO</span>
                  </div>
                </div>
                {cart.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={isSubmitting}
                    onClick={() => {
                      setCart([]);
                      setCheckoutError(null);
                      setAwaitingConfirm(false);
                      setUncertainOutcome(false);
                    }}
                  >
                    Vaciar
                  </button>
                )}
              </div>

              {uncertainOutcome && (
                <div className="alert alert-warning" role="alert">
                  <strong>Resultado incierto de la operación:</strong> No se recibió confirmación
                  del servidor y no se realizó ningún reintento automático. Consulta el historial
                  antes de volver a intentar; si la venta ya se confirmó, el servidor devolverá el
                  comprobante original gracias a la clave de idempotencia persistente sin duplicar
                  el cobro ni el descuento de stock.
                  <div className="partial-actions">
                    <button
                      type="button"
                      className="inline-link-btn"
                      onClick={() => void Promise.all([refreshVentasCaja(), refreshProductos()])}
                    >
                      Actualizar ventas de esta caja ahora
                    </button>
                    <span>·</span>
                    <Link to="/cajero/historial" className="inline-link-btn">
                      Ir al historial completo
                    </Link>
                  </div>
                </div>
              )}

              {checkoutError && (
                <div className="alert alert-error" role="alert">
                  {checkoutError}
                </div>
              )}

              {enrichedCart.length === 0 ? (
                <p className="empty-state">
                  El carrito está vacío. Agrega uno o más artículos desde el catálogo para cobrar.
                </p>
              ) : (
                <div className="cart-list">
                  {enrichedCart.map((item) => (
                    <div
                      key={item.varianteId}
                      className={`cart-item-row ${
                        item.exceedsStock || item.isInactive ? 'cart-item-error' : ''
                      }`}
                    >
                      <div className="cart-item-info">
                        <strong>{item.productoNombre}</strong>
                        <div className="cell-subtext">
                          <code>{item.sku}</code> ·{' '}
                          {isAtributoEstandar(item.atributo) ? 'Estándar' : item.atributo} ·{' '}
                          {formatUsd(item.precioMinorista)} c/u
                        </div>
                        {item.exceedsStock && (
                          <div className="cart-item-warning">
                            Supera el disponible actual ({item.stockDisponible}). Reduce la cantidad.
                          </div>
                        )}
                        {item.isInactive && (
                          <div className="cart-item-warning">
                            Esta variante fue desactivada y no puede venderse.
                          </div>
                        )}
                      </div>

                      <div className="cart-item-controls">
                        <div className="qty-stepper">
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            aria-label={`Disminuir cantidad de ${item.productoNombre}`}
                            disabled={isSubmitting || item.cantidad <= 1}
                            onClick={() =>
                              handleUpdateCartQuantity(item.varianteId, item.cantidad - 1)
                            }
                          >
                            −
                          </button>
                          <input
                            type="number"
                            className="qty-input"
                            min={1}
                            max={item.stockDisponible ?? undefined}
                            step={1}
                            value={item.cantidad}
                            disabled={isSubmitting}
                            aria-label={`Cantidad de ${item.productoNombre}`}
                            onChange={(e) => {
                              const parsed = Number(e.target.value);
                              if (Number.isInteger(parsed) && parsed >= 1) {
                                handleUpdateCartQuantity(item.varianteId, parsed);
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            aria-label={`Aumentar cantidad de ${item.productoNombre}`}
                            disabled={
                              isSubmitting ||
                              (item.stockDisponible !== null &&
                                item.cantidad >= item.stockDisponible)
                            }
                            onClick={() =>
                              handleUpdateCartQuantity(item.varianteId, item.cantidad + 1)
                            }
                          >
                            +
                          </button>
                        </div>

                        <strong className="cart-line-subtotal">{formatUsd(item.subtotal)}</strong>

                        <button
                          type="button"
                          className="modal-close-btn"
                          aria-label={`Quitar ${item.productoNombre} del carrito`}
                          title="Quitar artículo"
                          disabled={isSubmitting}
                          onClick={() => handleRemoveFromCart(item.varianteId)}
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={handleRequestConfirm} className="login-form" noValidate>
                <div className="pos-summary-box">
                  <div className="pos-summary-line">
                    <span>Total estimado (tarifa minorista)</span>
                    <strong className="caja-amount-highlight">{formatUsd(totalEstimado)}</strong>
                  </div>
                  <span className="field-hint">
                    El servidor recalcula y valida los precios, total y vuelto definitivos al
                    confirmar. Precio mayorista y otros medios de pago siguen pendientes.
                  </span>
                </div>

                <div className="field-group">
                  <div className="panel-header-row" style={{ alignItems: 'center' }}>
                    <label htmlFor="pos-monto-recibido">Efectivo recibido (USD)</label>
                    {totalEstimado > 0 && (
                      <button
                        type="button"
                        className="inline-link-btn"
                        disabled={isSubmitting}
                        onClick={() => setMontoRecibidoInput(totalEstimado.toFixed(2))}
                      >
                        Monto exacto ({formatUsd(totalEstimado)})
                      </button>
                    )}
                  </div>
                  <input
                    id="pos-monto-recibido"
                    type="text"
                    inputMode="decimal"
                    placeholder="Ej. 100.00"
                    value={montoRecibidoInput}
                    onChange={(e) => {
                      setMontoRecibidoInput(e.target.value);
                      setAwaitingConfirm(false);
                    }}
                    disabled={isSubmitting || enrichedCart.length === 0}
                    required
                  />
                </div>

                {totalEstimado > 0 && parsedMontoRecibido !== null && (
                  <div
                    className={`diff-preview-box ${
                      montoInsuficiente ? 'diff-preview-danger' : 'diff-preview-positive'
                    }`}
                    aria-live="polite"
                  >
                    {montoInsuficiente ? (
                      <p>
                        <strong>Efectivo insuficiente:</strong> Faltan{' '}
                        <strong>{formatUsd(totalEstimado - parsedMontoRecibido)}</strong> para
                        cubrir el total estimado.
                      </p>
                    ) : (
                      <div className="diff-preview-row">
                        <span>Vuelto estimado:</span>
                        <strong>{formatUsd(vueltoEstimado ?? 0)}</strong>
                      </div>
                    )}
                  </div>
                )}

                {awaitingConfirm && parsedMontoRecibido !== null && !montoInsuficiente ? (
                  <div
                    className="confirm-action-box"
                    role="region"
                    aria-label="Confirmar cobro de venta"
                  >
                    <strong>Confirmar cobro en efectivo</strong>
                    <p>
                      Caja <strong>#{sesionAbierta.id}</strong> ·{' '}
                      <strong>{enrichedCart.reduce((s, i) => s + i.cantidad, 0)}</strong>{' '}
                      {enrichedCart.reduce((s, i) => s + i.cantidad, 0) === 1
                        ? 'unidad'
                        : 'unidades'}{' '}
                      · Total estimado <strong>{formatUsd(totalEstimado)}</strong> · Recibido{' '}
                      <strong>{formatUsd(parsedMontoRecibido)}</strong> · Vuelto estimado{' '}
                      <strong>{formatUsd(vueltoEstimado ?? 0)}</strong>.
                    </p>
                    <div className="action-row">
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => void handleConfirmSale()}
                        disabled={isSubmitting}
                      >
                        {isSubmitting ? (
                          <>
                            <span className="spinner" aria-hidden="true" />
                            <span>Registrando venta...</span>
                          </>
                        ) : (
                          'Confirmar y registrar venta'
                        )}
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => setAwaitingConfirm(false)}
                        disabled={isSubmitting}
                      >
                        Volver a editar
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="submit"
                    className="btn btn-primary btn-full"
                    disabled={
                      isSubmitting ||
                      enrichedCart.length === 0 ||
                      hasCartStockIssue ||
                      montoInsuficiente
                    }
                  >
                    {uncertainOutcome
                      ? 'Reintentar venta (misma clave)'
                      : 'Revisar y confirmar cobro'}
                  </button>
                )}
              </form>
            </section>
          </div>

          {/* Ventas recientes de esta caja abierta */}
          <section className="panel-card" aria-labelledby="pos-ventas-turno-titulo">
            <div className="panel-header-row">
              <div>
                <h2 id="pos-ventas-turno-titulo">
                  Ventas recientes de tu caja #{sesionAbierta.id}
                </h2>
                <p className="panel-description">
                  {ventasCajaActual.length}{' '}
                  {ventasCajaActual.length === 1
                    ? 'venta registrada en este turno'
                    : 'ventas registradas en este turno'}
                </p>
              </div>
              <Link to="/cajero/historial" className="btn btn-outline btn-sm">
                Ir a Historial completo
              </Link>
            </div>

            {ventasCajaActual.length === 0 ? (
              <p className="empty-state">
                Todavía no has registrado ventas en tu turno actual.
              </p>
            ) : (
              <div className="table-responsive">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Comprobante</th>
                      <th>Fecha y hora</th>
                      <th>Artículos</th>
                      <th>Total</th>
                      <th>Recibido / Vuelto</th>
                      <th>Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ventasCajaActual.map((v) => (
                      <tr key={v.id}>
                        <td>
                          <strong>{v.numeroComprobante}</strong>
                        </td>
                        <td className="nowrap-cell">{formatDateTime(v.fecha)}</td>
                        <td>
                          {v.detalles
                            .map((d) => `${d.cantidad}× ${d.productoNombre}`)
                            .join(', ')}
                        </td>
                        <td>
                          <strong>{formatUsd(v.total)}</strong>
                        </td>
                        <td className="nowrap-cell">
                          {v.montoRecibido !== null ? formatUsd(v.montoRecibido) : '—'} /{' '}
                          {v.vuelto !== null ? formatUsd(v.vuelto) : '—'}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => setLastConfirmedSale(v)}
                          >
                            Ver comprobante
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

