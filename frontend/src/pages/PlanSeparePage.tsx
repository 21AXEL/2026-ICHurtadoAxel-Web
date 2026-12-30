import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PlanSepareDetallePanel } from '../components/PlanSepareDetallePanel';
import { useMiCajaLive } from '../hooks/useMiCajaLive';
import { usePlanesSepareLive } from '../hooks/usePlanesSepareLive';
import { useProductosLive } from '../hooks/useProductosLive';
import { ApiError } from '../services/apiClient';
import { listarCategorias } from '../services/catalogoService';
import {
  CONSUMIDOR_FINAL_IDENTIFICACION,
  buscarClienteExactoPorIdentificacion,
  formatClienteError,
  isIdentificacionFormatoValido,
  normalizeIdentificacion,
  registrarCliente,
  validateClienteInput,
} from '../services/clienteService';
import {
  cotizarPlanSepare,
  crearPlanSepare,
  formatPlanSepareError,
  obtenerPlanSeparePorId,
} from '../services/planSepareService';
import type { CategoriaItem, VarianteItem } from '../types/catalogo';
import type { ClienteItem, CrearClientePayload } from '../types/cliente';
import type { EstadoPlanSepare, PlanSepareItem } from '../types/planSepare';
import type {
  CotizacionVentaResponse,
  ItemVentaPayload,
  LineaCotizacionVenta,
} from '../types/venta';
import {
  buildCartItemsKey,
  isPriceChangedConflictError,
  isQuoteValidForCart,
} from '../utils/checkoutFlow';
import {
  buildPlanSepareFingerprint,
  executePlanSepareCreation,
  generatePlanSepareIdempotencyKey,
  getEstadoPlanPillClass,
  getEstadoPlanShortLabel,
  type PlanSubmitStage,
} from '../utils/planSepareFlow';
import {
  classifyProduct,
  formatPriceRange,
  formatUsd,
  isAtributoEstandar,
} from '../utils/productPresentation';

type PlanSepareView = 'buscar' | 'nuevo' | 'detalle';

type ClienteLookupStatus =
  | 'vacio'
  | 'consumidor_final_prohibido'
  | 'formato_invalido'
  | 'buscando'
  | 'encontrado'
  | 'no_encontrado'
  | 'error';

interface CartEntry {
  varianteId: number;
  cantidad: number;
  fallbackSku: string;
  fallbackProductoNombre: string;
  fallbackAtributo: string;
  fallbackPrecioMinorista: number;
}

const CLIENTE_LOOKUP_DEBOUNCE_MS = 350;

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

export function PlanSeparePage() {
  const navigate = useNavigate();

  const [activeView, setActiveView] = useState<PlanSepareView>('buscar');

  // 1. Estado de caja en vivo (necesario para abonos; apartar y consultar funcionan incluso con caja cerrada)
  const {
    estadoActual: estadoCaja,
    refreshNow: refreshCaja,
  } = useMiCajaLive(5);
  const cajaAbierta = Boolean(estadoCaja?.tieneCajaAbierta && estadoCaja.sesion);
  const cajaId = estadoCaja?.sesion?.id ?? null;

  // 2. Listado y busqueda en vivo de apartados existentes
  const [searchPlanesQuery, setSearchPlanesQuery] = useState('');
  const [filterEstado, setFilterEstado] = useState<EstadoPlanSepare | ''>('');

  const {
    planes,
    isInitialLoading: isLoadingPlanes,
    isRefreshing: isRefreshingPlanes,
    error: planesError,
    lastUpdatedAt: planesUpdatedAt,
    refreshNow: refreshPlanes,
  } = usePlanesSepareLive({
    q: searchPlanesQuery,
    estado: filterEstado,
    limite: 100,
    enabled: true,
  });

  // 3. Plan seleccionado para detalle / abonos / entrega
  const [selectedPlan, setSelectedPlan] = useState<PlanSepareItem | null>(null);
  const [isLoadingSelectedPlan, setIsLoadingSelectedPlan] = useState(false);

  // Mantener sincronizado el detalle seleccionado cuando refrescan los planes en vivo (sin perder formularios)
  useEffect(() => {
    if (!selectedPlan) return;
    const match = planes.find((p) => p.id === selectedPlan.id);
    if (match) {
      setSelectedPlan(match);
    }
  }, [planes, selectedPlan?.id]);

  // 4. Catalogo activo en vivo para "Nuevo apartado"
  const [categorias, setCategorias] = useState<CategoriaItem[]>([]);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCategoriaId, setCatalogCategoriaId] = useState('');
  const [soloConStock, setSoloConStock] = useState(true);
  const [selectedVarianteByProduct, setSelectedVarianteByProduct] = useState<
    Record<number, number | ''>
  >({});

  const {
    productos,
    isInitialLoading: isLoadingProductos,
    isRefreshing: isRefreshingProductos,
    error: productosError,
    lastUpdatedAt: productosUpdatedAt,
    refreshNow: refreshProductos,
  } = useProductosLive({
    categoriaId: catalogCategoriaId ? Number(catalogCategoriaId) : undefined,
    soloActivos: true,
  });

  useEffect(() => {
    let active = true;
    const loadCats = async () => {
      try {
        const list = await listarCategorias(false);
        if (active) setCategorias(list);
      } catch {
        // El modulo sigue operativo sin el filtro de categorias
      }
    };
    void loadCats();
    return () => {
      active = false;
    };
  }, []);

  // 5. Estado de cliente registrado obligatorio para "Nuevo apartado"
  const [identificacionInput, setIdentificacionInput] = useState('');
  const [clienteLookupStatus, setClienteLookupStatus] = useState<ClienteLookupStatus>('vacio');
  const [selectedCliente, setSelectedCliente] = useState<ClienteItem | null>(null);
  const [clienteLookupError, setClienteLookupError] = useState<string | null>(null);
  const [clienteLimiteAlcanzado, setClienteLimiteAlcanzado] = useState(false);
  const [newClienteNombre, setNewClienteNombre] = useState('');
  const [newClienteTelefono, setNewClienteTelefono] = useState('');

  const clienteLookupSeqRef = useRef(0);
  const clienteLookupAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const normalized = normalizeIdentificacion(identificacionInput);
    clienteLookupAbortRef.current?.abort();

    if (!normalized) {
      setClienteLookupStatus('vacio');
      setSelectedCliente(null);
      setClienteLookupError(null);
      setClienteLimiteAlcanzado(false);
      return;
    }

    if (normalized === CONSUMIDOR_FINAL_IDENTIFICACION) {
      setClienteLookupStatus('consumidor_final_prohibido');
      setSelectedCliente(null);
      setClienteLookupError(null);
      setClienteLimiteAlcanzado(false);
      return;
    }

    if (!isIdentificacionFormatoValido(normalized)) {
      setClienteLookupStatus('formato_invalido');
      setSelectedCliente(null);
      setClienteLookupError(null);
      setClienteLimiteAlcanzado(false);
      return;
    }

    // Si el cliente ya resuelto coincide exactamente con esta identificacion, conservarlo sin reconsultar
    if (
      selectedCliente &&
      !selectedCliente.esConsumidorFinal &&
      normalizeIdentificacion(selectedCliente.identificacion) === normalized
    ) {
      setClienteLookupStatus('encontrado');
      setClienteLookupError(null);
      return;
    }

    setSelectedCliente(null);
    setClienteLookupError(null);
    setClienteLimiteAlcanzado(false);
    setClienteLookupStatus('buscando');

    const seq = ++clienteLookupSeqRef.current;
    const timer = window.setTimeout(async () => {
      const controller = new AbortController();
      clienteLookupAbortRef.current = controller;
      try {
        const res = await buscarClienteExactoPorIdentificacion(normalized, controller.signal);
        if (seq !== clienteLookupSeqRef.current) return;
        if (res.cliente) {
          setSelectedCliente(res.cliente);
          setClienteLookupStatus('encontrado');
          setClienteLimiteAlcanzado(false);
        } else {
          setSelectedCliente(null);
          setClienteLookupStatus('no_encontrado');
          setClienteLimiteAlcanzado(res.limiteAlcanzado);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (seq !== clienteLookupSeqRef.current) return;
        if (err instanceof ApiError && err.status === 401) {
          navigate('/login', { replace: true });
          return;
        }
        setClienteLookupStatus('error');
        setClienteLookupError(formatClienteError(err));
      }
    }, CLIENTE_LOOKUP_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
      clienteLookupAbortRef.current?.abort();
    };
  }, [identificacionInput, navigate, selectedCliente]);

  const newClienteValidation = useMemo(() => {
    if (clienteLookupStatus !== 'no_encontrado' || selectedCliente !== null) {
      return { error: null as string | null, payload: null as CrearClientePayload | null };
    }
    return validateClienteInput({
      identificacion: identificacionInput,
      nombreCompleto: newClienteNombre,
      telefono: newClienteTelefono,
    });
  }, [clienteLookupStatus, identificacionInput, newClienteNombre, newClienteTelefono, selectedCliente]);

  // 6. Carrito de articulos a apartar y cotizacion en vivo contra POST /api/planes-separe/cotizar
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [observacionInput, setObservacionInput] = useState('');
  const [quote, setQuote] = useState<CotizacionVentaResponse | null>(null);
  const [quotedCartKey, setQuotedCartKey] = useState<string | null>(null);
  const [isQuoting, setIsQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [priceChangeNotice, setPriceChangeNotice] = useState<{
    previousTotal: number;
    updatedTotal: number | null;
    message: string;
  } | null>(null);

  const [showCreateConfirmModal, setShowCreateConfirmModal] = useState(false);
  const [isCreatingPlan, setIsCreatingPlan] = useState(false);
  const [submitStage, setSubmitStage] = useState<PlanSubmitStage>('idle');
  const [createError, setCreateError] = useState<string | null>(null);
  const [uncertainCreateWarning, setUncertainCreateWarning] = useState<string | null>(null);
  const [createdPlanReceipt, setCreatedPlanReceipt] = useState<PlanSepareItem | null>(null);

  const quoteSeqRef = useRef(0);
  const quoteAbortRef = useRef<AbortController | null>(null);
  const createKeyRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const createLockRef = useRef(false);

  // Indice de variantes vivas por ID
  const varianteById = useMemo(() => {
    const map = new Map<
      number,
      {
        variante: VarianteItem;
        productoNombre: string;
        categoriaNombre: string;
        cantidadMinimaMayorista: number | null;
      }
    >();
    for (const prod of productos) {
      for (const v of prod.variantes) {
        map.set(v.id, {
          variante: v,
          productoNombre: prod.nombre,
          categoriaNombre: prod.categoriaNombre,
          cantidadMinimaMayorista: prod.cantidadMinimaMayorista,
        });
      }
    }
    return map;
  }, [productos]);

  const cartItemsPayload = useMemo<ItemVentaPayload[]>(
    () => cart.map((c) => ({ varianteId: c.varianteId, cantidad: c.cantidad })),
    [cart]
  );

  const currentCartKey = useMemo(
    () => buildCartItemsKey(cartItemsPayload),
    [cartItemsPayload]
  );

  // Clave de precios/reglas vigentes en catalogo para las variantes del carrito (dispara re-cotizacion si el Gerente edita precios)
  const cartCatalogPricingKey = useMemo(() => {
    if (cart.length === 0) return '';
    return [...cart]
      .sort((a, b) => a.varianteId - b.varianteId)
      .map((entry) => {
        const live = varianteById.get(entry.varianteId);
        if (!live) return `${entry.varianteId}:missing`;
        return `${entry.varianteId}:${live.variante.precioMinorista}:${live.variante.precioMayorista}:${live.cantidadMinimaMayorista ?? 'null'}:${live.variante.activo}`;
      })
      .join('|');
  }, [cart, varianteById]);

  const stockViolationInCart = useMemo(() => {
    for (const entry of cart) {
      const live = varianteById.get(entry.varianteId);
      if (!live) continue;
      if (!live.variante.activo) {
        return `La variante ${live.variante.sku} está inactiva y no puede apartarse.`;
      }
      if (entry.cantidad > live.variante.stockDisponible) {
        return `Stock disponible insuficiente para ${live.variante.sku}: solicitado ${entry.cantidad}, disponible ${live.variante.stockDisponible} (reservado: ${live.variante.stockReservado}).`;
      }
    }
    return null;
  }, [cart, varianteById]);

  const fetchLiveQuote = useCallback(
    async (items: ItemVentaPayload[], cartKey: string) => {
      quoteAbortRef.current?.abort();
      if (items.length === 0) {
        setQuote(null);
        setQuotedCartKey(null);
        setQuoteError(null);
        setIsQuoting(false);
        return null;
      }

      const controller = new AbortController();
      quoteAbortRef.current = controller;
      const seq = ++quoteSeqRef.current;

      setIsQuoting(true);
      setQuoteError(null);

      try {
        const res = await cotizarPlanSepare({ items }, controller.signal);
        if (seq !== quoteSeqRef.current) return null;
        setQuote(res);
        setQuotedCartKey(cartKey);
        setQuoteError(null);
        return res;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return null;
        if (seq !== quoteSeqRef.current) return null;
        if (err instanceof ApiError && err.status === 401) {
          navigate('/login', { replace: true });
          return null;
        }
        setQuote(null);
        setQuotedCartKey(null);
        setQuoteError(formatPlanSepareError(err));
        return null;
      } finally {
        if (seq === quoteSeqRef.current) {
          setIsQuoting(false);
        }
      }
    },
    [navigate]
  );

  useEffect(() => {
    if (cartItemsPayload.length === 0) {
      quoteAbortRef.current?.abort();
      setQuote(null);
      setQuotedCartKey(null);
      setQuoteError(null);
      setIsQuoting(false);
      setPriceChangeNotice(null);
      return;
    }
    void fetchLiveQuote(cartItemsPayload, currentCartKey);
    return () => {
      quoteAbortRef.current?.abort();
    };
  }, [cartCatalogPricingKey, cartItemsPayload, currentCartKey, fetchLiveQuote]);

  const quoteReady = isQuoteValidForCart({
    quote,
    quotedCartKey,
    currentCartKey,
    isQuoting,
    quoteError,
  });

  const quoteLineByVariante = useMemo(() => {
    const map = new Map<number, LineaCotizacionVenta>();
    if (quote) {
      for (const l of quote.lineas) {
        map.set(l.varianteId, l);
      }
    }
    return map;
  }, [quote]);

  // Catalogo filtrado para seleccion de productos
  const productosFiltrados = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return productos.filter((prod) => {
      const activas = prod.variantes.filter((v) => v.activo);
      if (activas.length === 0) return false;
      if (soloConStock && !activas.some((v) => v.stockDisponible > 0)) return false;
      if (!q) return true;
      const matchProd =
        prod.nombre.toLowerCase().includes(q) ||
        prod.categoriaNombre.toLowerCase().includes(q) ||
        (prod.descripcion ?? '').toLowerCase().includes(q);
      const matchVar = activas.some(
        (v) => v.sku.toLowerCase().includes(q) || v.atributo.toLowerCase().includes(q)
      );
      return matchProd || matchVar;
    });
  }, [catalogSearch, productos, soloConStock]);

  const handleAddToCart = (variante: VarianteItem, productoNombre: string) => {
    setCreateError(null);
    setUncertainCreateWarning(null);
    setPriceChangeNotice(null);

    setCart((prev) => {
      const existing = prev.find((c) => c.varianteId === variante.id);
      if (existing) {
        if (existing.cantidad >= variante.stockDisponible) {
          setCreateError(
            `No puedes apartar más de ${variante.stockDisponible} unidades disponibles de ${variante.sku}.`
          );
          return prev;
        }
        return prev.map((c) =>
          c.varianteId === variante.id ? { ...c, cantidad: c.cantidad + 1 } : c
        );
      }
      if (variante.stockDisponible <= 0) {
        setCreateError(`La variante ${variante.sku} no tiene stock disponible para apartar.`);
        return prev;
      }
      return [
        ...prev,
        {
          varianteId: variante.id,
          cantidad: 1,
          fallbackSku: variante.sku,
          fallbackProductoNombre: productoNombre,
          fallbackAtributo: variante.atributo,
          fallbackPrecioMinorista: variante.precioMinorista,
        },
      ];
    });
  };

  const handleUpdateQty = (varianteId: number, nextQty: number) => {
    setCreateError(null);
    setPriceChangeNotice(null);
    if (nextQty <= 0) {
      setCart((prev) => prev.filter((c) => c.varianteId !== varianteId));
      return;
    }
    const live = varianteById.get(varianteId);
    if (live && nextQty > live.variante.stockDisponible) {
      setCreateError(
        `Stock disponible máximo para ${live.variante.sku}: ${live.variante.stockDisponible} unidades.`
      );
      return;
    }
    setCart((prev) =>
      prev.map((c) => (c.varianteId === varianteId ? { ...c, cantidad: nextQty } : c))
    );
  };

  const buyerReady =
    (selectedCliente !== null && !selectedCliente.esConsumidorFinal) ||
    (clienteLookupStatus === 'no_encontrado' &&
      !clienteLimiteAlcanzado &&
      newClienteValidation.error === null &&
      newClienteValidation.payload !== null);

  const canOpenCreateConfirm =
    buyerReady &&
    cart.length > 0 &&
    stockViolationInCart === null &&
    quoteReady &&
    !isCreatingPlan;

  const handleOpenCreateConfirm = () => {
    setCreateError(null);
    setUncertainCreateWarning(null);
    if (!buyerReady) {
      setCreateError(
        'Debes identificar un cliente registrado (o completar el registro rápido) antes de crear el Plan Separe.'
      );
      return;
    }
    if (cart.length === 0) {
      setCreateError('Agrega al menos un artículo para crear el apartado.');
      return;
    }
    if (stockViolationInCart) {
      setCreateError(stockViolationInCart);
      return;
    }
    if (!quoteReady || !quote) {
      setCreateError('Espera a que se complete la cotización vigente del servidor antes de continuar.');
      return;
    }
    setShowCreateConfirmModal(true);
  };

  const handleConfirmCreatePlan = async () => {
    if (createLockRef.current || isCreatingPlan) return;
    if (!quoteReady || !quote) {
      setShowCreateConfirmModal(false);
      setCreateError('La cotización del apartado no está vigente. Revisa los precios e intenta nuevamente.');
      return;
    }

    createLockRef.current = true;
    setIsCreatingPlan(true);
    setCreateError(null);
    setUncertainCreateWarning(null);
    setPriceChangeNotice(null);

    const quotedTotalBeforeSubmit = quote.total;
    const fingerprint = buildPlanSepareFingerprint({
      clienteId: selectedCliente ? selectedCliente.id : null,
      pendingNewClienteIdentificacion:
        selectedCliente === null && newClienteValidation.payload
          ? newClienteValidation.payload.identificacion
          : null,
      items: cartItemsPayload,
      totalEsperado: quotedTotalBeforeSubmit,
      observacion: observacionInput,
    });

    if (!createKeyRef.current || createKeyRef.current.fingerprint !== fingerprint) {
      createKeyRef.current = {
        fingerprint,
        key: generatePlanSepareIdempotencyKey('ps'),
      };
    }
    const idempotencyKey = createKeyRef.current.key;

    try {
      const result = await executePlanSepareCreation(
        {
          existingCliente: selectedCliente,
          newClientePayload: selectedCliente === null ? newClienteValidation.payload : null,
          items: cartItemsPayload,
          totalEsperado: quotedTotalBeforeSubmit,
          observacion: observacionInput,
          idempotencyKey,
        },
        {
          registrarCliente,
          buscarClienteExacto: buscarClienteExactoPorIdentificacion,
          crearPlanSepare,
          onStageChange: setSubmitStage,
          onClienteResolved: (cliente) => {
            setSelectedCliente(cliente);
            setClienteLookupStatus('encontrado');
            setNewClienteNombre('');
            setNewClienteTelefono('');
          },
        }
      );

      if (result.ok) {
        createKeyRef.current = null;
        setShowCreateConfirmModal(false);
        setCreatedPlanReceipt(result.plan);
        setCart([]);
        setObservacionInput('');
        setQuote(null);
        setQuotedCartKey(null);
        setIdentificacionInput('');
        setSelectedCliente(null);
        setClienteLookupStatus('vacio');
        setNewClienteNombre('');
        setNewClienteTelefono('');
        void Promise.all([refreshProductos(), refreshPlanes()]);
        return;
      }

      if (result.error instanceof ApiError && result.error.status === 401) {
        navigate('/login', { replace: true });
        return;
      }

      setShowCreateConfirmModal(false);

      if (result.stage === 'cliente') {
        setCreateError(formatClienteError(result.error));
        return;
      }

      if (isPriceChangedConflictError(result.error)) {
        createKeyRef.current = null;
        const freshQuote = await fetchLiveQuote(cartItemsPayload, currentCartKey);
        setPriceChangeNotice({
          previousTotal: quotedTotalBeforeSubmit,
          updatedTotal: freshQuote ? freshQuote.total : null,
          message:
            result.error instanceof ApiError
              ? result.error.message
              : 'Los precios o reglas mayoristas se actualizaron antes de confirmar el apartado.',
        });
        void refreshProductos();
        return;
      }

      if (result.uncertainOutcome) {
        setUncertainCreateWarning(
          'No se recibió confirmación definitiva del servidor al crear el apartado. Revisa «Buscar apartados» antes de intentar nuevamente (se mantiene la misma clave de protección para evitar duplicados).'
        );
        void Promise.all([refreshPlanes(), refreshProductos()]);
        return;
      }

      setCreateError(formatPlanSepareError(result.error));
      void refreshProductos();
    } finally {
      createLockRef.current = false;
      setIsCreatingPlan(false);
      setSubmitStage('idle');
    }
  };

  const handleOpenPlanDetail = async (plan: PlanSepareItem) => {
    setSelectedPlan(plan);
    setActiveView('detalle');
    setIsLoadingSelectedPlan(true);
    try {
      const fresh = await obtenerPlanSeparePorId(plan.id);
      setSelectedPlan(fresh);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/login', { replace: true });
      }
    } finally {
      setIsLoadingSelectedPlan(false);
    }
  };

  return (
    <div className="panel-page">
      <div className="page-header-row">
        <div className="page-header">
          <span className="pill pill-cashier">Cajero · Plan Separe</span>
          <h2>Plan Separe</h2>
          <p className="welcome-subtitle">
            Aparta mercancía con reserva real de stock, recibe abonos parciales en tu caja y
            confirma la entrega únicamente cuando el pago esté completado.
          </p>
        </div>

        <div className="live-status-bar">
          {cajaAbierta ? (
            <span className="pill pill-success">Caja #{cajaId} abierta</span>
          ) : (
            <Link to="/cajero/mi-caja" className="pill pill-warning" style={{ textDecoration: 'none' }}>
              Caja cerrada · Abrir para abonos
            </Link>
          )}
          <span className="live-indicator" title="Actualización automática cada 5 segundos">
            <span
              className={`live-dot ${isRefreshingPlanes || isRefreshingProductos ? 'is-syncing' : ''}`}
              aria-hidden="true"
            />
            <span>En vivo · {formatTime(planesUpdatedAt ?? productosUpdatedAt)}</span>
          </span>
          <button
            type="button"
            className="secondary-btn"
            onClick={() => void Promise.all([refreshPlanes(), refreshProductos(), refreshCaja()])}
          >
            Actualizar
          </button>
        </div>
      </div>

      {/* Navegacion por secciones del modulo */}
      <div className="ps-tabs-bar" role="tablist" aria-label="Secciones de Plan Separe">
        <button
          type="button"
          role="tab"
          aria-selected={activeView === 'buscar'}
          className={`ps-tab-btn ${activeView === 'buscar' ? 'is-active' : ''}`}
          onClick={() => setActiveView('buscar')}
        >
          Buscar apartados ({planes.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeView === 'nuevo'}
          className={`ps-tab-btn ${activeView === 'nuevo' ? 'is-active' : ''}`}
          onClick={() => setActiveView('nuevo')}
        >
          + Nuevo apartado {cart.length > 0 ? `(${cart.length})` : ''}
        </button>
        {selectedPlan && (
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'detalle'}
            className={`ps-tab-btn ${activeView === 'detalle' ? 'is-active' : ''}`}
            onClick={() => setActiveView('detalle')}
          >
            Detalle {selectedPlan.numeroComprobante} ({getEstadoPlanShortLabel(selectedPlan.estado)})
          </button>
        )}
      </div>

      {/* =====================================================================
          SECCION 1: BUSCAR APARTADOS EXISTENTES
         ===================================================================== */}
      {activeView === 'buscar' && (
        <div className="panel-card">
          <div className="card-header-row">
            <div>
              <h3>Apartados registrados</h3>
              <p className="card-subtitle">
                Busca por identificación, nombre del cliente o comprobante <code>PS-...</code>.
              </p>
            </div>
            <button
              type="button"
              className="primary-btn"
              onClick={() => {
                setCreatedPlanReceipt(null);
                setActiveView('nuevo');
              }}
            >
              + Nuevo apartado
            </button>
          </div>

          <div className="filter-bar" style={{ marginTop: '0.85rem' }}>
            <input
              type="search"
              className="search-input"
              placeholder="Buscar por cédula/RUC, nombre del cliente o PS-000001..."
              value={searchPlanesQuery}
              onChange={(e) => setSearchPlanesQuery(e.target.value)}
              aria-label="Buscar apartados"
            />
            <div className="ps-filter-pills" role="group" aria-label="Filtrar por estado">
              {(
                [
                  { value: '', label: 'Todos' },
                  { value: 'ACTIVO', label: 'ACTIVO' },
                  { value: 'PAGADO', label: 'PAGADO' },
                  { value: 'ENTREGADO', label: 'ENTREGADO' },
                ] as const
              ).map((f) => (
                <button
                  key={f.label}
                  type="button"
                  className={`ps-filter-pill ${filterEstado === f.value ? 'is-selected' : ''}`}
                  onClick={() => setFilterEstado(f.value)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {planesError && (
            <div className="alert alert-error" role="alert" style={{ marginTop: '0.75rem' }}>
              {planesError}
            </div>
          )}

          {isLoadingPlanes ? (
            <p className="empty-state-inline" style={{ marginTop: '1rem' }}>
              Cargando apartados...
            </p>
          ) : planes.length === 0 ? (
            <p className="empty-state-inline" style={{ marginTop: '1rem' }}>
              No se encontraron apartados con los criterios seleccionados.
            </p>
          ) : (
            <div className="table-scroll" style={{ marginTop: '0.85rem' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Comprobante</th>
                    <th>Cliente</th>
                    <th>Fecha</th>
                    <th>Total</th>
                    <th>Abonado</th>
                    <th>Saldo pendiente</th>
                    <th>Estado</th>
                    <th>Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {planes.map((plan) => (
                    <tr key={plan.id}>
                      <td>
                        <code>{plan.numeroComprobante}</code>
                      </td>
                      <td>
                        <strong>{plan.clienteNombre}</strong>
                        <div className="cell-subtext-inline">{plan.clienteIdentificacion}</div>
                      </td>
                      <td className="nowrap-cell">{formatDateTime(plan.fechaCreacion)}</td>
                      <td>{formatUsd(plan.total)}</td>
                      <td>{formatUsd(plan.totalAbonado)}</td>
                      <td>
                        <strong style={{ color: plan.saldoPendiente > 0 ? '#b45309' : '#166534' }}>
                          {formatUsd(plan.saldoPendiente)}
                        </strong>
                      </td>
                      <td>
                        <span className={getEstadoPlanPillClass(plan.estado)}>
                          {getEstadoPlanShortLabel(plan.estado)}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="secondary-btn"
                          onClick={() => void handleOpenPlanDetail(plan)}
                        >
                          {plan.listoParaEntrega ? 'Ver / Entregar' : 'Ver detalle'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          SECCION 2: NUEVO APARTADO
         ===================================================================== */}
      {activeView === 'nuevo' && (
        <div className="ps-new-stack">
          {/* Comprobante de apartado recien creado */}
          {createdPlanReceipt && (
            <div className="panel-card ps-created-receipt">
              <div className="card-header-row">
                <div>
                  <span className="pill pill-warning">Apartado creado · ACTIVO</span>
                  <h3 style={{ marginTop: '0.45rem' }}>
                    Plan Separe {createdPlanReceipt.numeroComprobante} registrado
                  </h3>
                  <p className="card-subtitle">
                    Comprobante interno de reserva (no es factura electrónica SRI). La mercancía
                    quedó <strong>reservada</strong> en inventario.{' '}
                    <strong>Todavía no se ha cobrado ningún pago.</strong>
                  </p>
                </div>
                <div className="action-row">
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={() => {
                      const created = createdPlanReceipt;
                      setCreatedPlanReceipt(null);
                      void handleOpenPlanDetail(created);
                    }}
                  >
                    Registrar primer abono
                  </button>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => setCreatedPlanReceipt(null)}
                  >
                    Crear otro apartado
                  </button>
                </div>
              </div>

              <dl className="caja-detail-grid" style={{ marginTop: '0.75rem' }}>
                <div className="caja-detail-item">
                  <dt>Cliente</dt>
                  <dd>{createdPlanReceipt.clienteNombre}</dd>
                  <span className="cell-subtext-inline">{createdPlanReceipt.clienteIdentificacion}</span>
                </div>
                <div className="caja-detail-item">
                  <dt>Total del apartado</dt>
                  <dd>{formatUsd(createdPlanReceipt.total)}</dd>
                </div>
                <div className="caja-detail-item">
                  <dt>Total abonado</dt>
                  <dd>{formatUsd(createdPlanReceipt.totalAbonado)}</dd>
                </div>
                <div className="caja-detail-item">
                  <dt>Saldo pendiente</dt>
                  <dd style={{ color: '#b45309' }}>
                    {formatUsd(createdPlanReceipt.saldoPendiente)}
                  </dd>
                </div>
              </dl>

              <ul className="ps-delivery-items-list" style={{ marginTop: '0.75rem' }}>
                {createdPlanReceipt.detalles.map((d) => (
                  <li key={d.id}>
                    {d.cantidad} × <strong>{d.productoNombre}</strong>
                    {!isAtributoEstandar(d.atributo) ? ` (${d.atributo})` : ''} · {d.tarifaAplicada}{' '}
                    ({formatUsd(d.precioUnitario)} c/u) = <strong>{formatUsd(d.subtotal)}</strong>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="pos-grid">
            {/* Columna izquierda: catalogo de productos */}
            <div className="panel-card">
              <div className="card-header-row">
                <div>
                  <h3>1. Seleccionar artículos a apartar</h3>
                  <p className="card-subtitle">
                    Solo se permiten cantidades dentro del stock disponible actual.
                  </p>
                </div>
              </div>

              <div className="filter-bar" style={{ marginTop: '0.75rem' }}>
                <input
                  type="search"
                  className="search-input"
                  placeholder="Buscar por nombre, SKU, categoría o variante..."
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  aria-label="Buscar productos para apartar"
                />
                <select
                  className="filter-select-compact"
                  value={catalogCategoriaId}
                  onChange={(e) => setCatalogCategoriaId(e.target.value)}
                  aria-label="Filtrar por categoría"
                >
                  <option value="">Todas las categorías</option>
                  {categorias.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
                </select>
                <label className="checkbox-inline">
                  <input
                    type="checkbox"
                    checked={soloConStock}
                    onChange={(e) => setSoloConStock(e.target.checked)}
                  />
                  <span>Solo con disponible</span>
                </label>
              </div>

              {productosError && (
                <div className="alert alert-error" role="alert" style={{ marginTop: '0.75rem' }}>
                  {productosError}
                </div>
              )}

              {isLoadingProductos ? (
                <p className="empty-state-inline" style={{ marginTop: '0.75rem' }}>
                  Cargando catálogo...
                </p>
              ) : productosFiltrados.length === 0 ? (
                <p className="empty-state-inline" style={{ marginTop: '0.75rem' }}>
                  No hay productos disponibles con el filtro actual.
                </p>
              ) : (
                <div className="pos-product-list" style={{ marginTop: '0.75rem' }}>
                  {productosFiltrados.map((prod) => {
                    const activas = prod.variantes.filter((v) => v.activo);
                    const presentation = classifyProduct(activas);
                    const isSimple = presentation === 'simple' || presentation === 'unica_opcion';
                    const singleVar = isSimple ? activas[0] : null;
                    const chosenId = selectedVarianteByProduct[prod.id] ?? '';
                    const chosenVar =
                      singleVar ??
                      activas.find((v) => v.id === Number(chosenId)) ??
                      (activas.length === 1 ? activas[0] : null);

                    return (
                      <div key={prod.id} className="pos-product-card">
                        <div className="pos-product-head">
                          <div>
                            <strong>{prod.nombre}</strong>
                            <div className="cell-subtext-inline">
                              {prod.categoriaNombre}
                              {prod.cantidadMinimaMayorista !== null
                                ? ` · Mayorista desde ${prod.cantidadMinimaMayorista} u.`
                                : ' · Solo minorista'}
                            </div>
                          </div>
                          <div className="pos-product-price">
                            {chosenVar ? (
                              <>
                                <strong>{formatUsd(chosenVar.precioMinorista)}</strong>
                                {prod.cantidadMinimaMayorista !== null && (
                                  <span className="cell-subtext-inline">
                                    May: {formatUsd(chosenVar.precioMayorista)}
                                  </span>
                                )}
                              </>
                            ) : (
                              <strong>{formatPriceRange(activas.map((v) => v.precioMinorista))}</strong>
                            )}
                          </div>
                        </div>

                        {!isSimple && activas.length > 1 && (
                          <div style={{ marginTop: '0.45rem' }}>
                            <select
                              className="filter-select-compact"
                              style={{ width: '100%' }}
                              value={chosenId}
                              onChange={(e) =>
                                setSelectedVarianteByProduct((prev) => ({
                                  ...prev,
                                  [prod.id]: e.target.value ? Number(e.target.value) : '',
                                }))
                              }
                              aria-label={`Seleccionar opción de ${prod.nombre}`}
                            >
                              <option value="">Selecciona una opción...</option>
                              {activas.map((v) => (
                                <option key={v.id} value={v.id} disabled={v.stockDisponible <= 0}>
                                  {v.atributo} ({v.sku}) — {formatUsd(v.precioMinorista)} · Disp:{' '}
                                  {v.stockDisponible}
                                  {v.stockReservado > 0 ? ` (Res: ${v.stockReservado})` : ''}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        <div className="pos-product-foot" style={{ marginTop: '0.5rem' }}>
                          {chosenVar ? (
                            <>
                              <span className="cell-subtext-inline">
                                <code>{chosenVar.sku}</code> · Disponible:{' '}
                                <strong>{chosenVar.stockDisponible}</strong>
                                {chosenVar.stockReservado > 0
                                  ? ` · Reservado: ${chosenVar.stockReservado}`
                                  : ''}
                              </span>
                              <button
                                type="button"
                                className="secondary-btn"
                                onClick={() => handleAddToCart(chosenVar, prod.nombre)}
                                disabled={chosenVar.stockDisponible <= 0}
                              >
                                {chosenVar.stockDisponible <= 0 ? 'Sin stock' : '+ Apartar'}
                              </button>
                            </>
                          ) : (
                            <span className="cell-subtext-inline">
                              Elige una variante para ver stock y apartar
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Columna derecha: cliente obligatorio + resumen cotizado + observacion */}
            <div className="panel-card">
              <h3>2. Cliente y resumen del apartado</h3>
              <p className="card-subtitle">
                El Plan Separe exige un cliente registrado (no admite Consumidor Final).
              </p>

              {/* Bloque Cliente registrado */}
              <div className="buyer-lookup-box" style={{ marginTop: '0.75rem' }}>
                <div className="form-group">
                  <label htmlFor="ps-cliente-id">Identificación del cliente (Cédula / RUC / Pasaporte) *</label>
                  <input
                    id="ps-cliente-id"
                    type="text"
                    value={identificacionInput}
                    onChange={(e) => {
                      setIdentificacionInput(e.target.value);
                      setCreateError(null);
                    }}
                    placeholder="Ej. 0801234567"
                    maxLength={20}
                    disabled={isCreatingPlan}
                  />
                </div>

                {clienteLookupStatus === 'vacio' && (
                  <p className="field-hint">
                    Ingresa la identificación del cliente para buscarlo automáticamente o registrarlo.
                  </p>
                )}

                {clienteLookupStatus === 'consumidor_final_prohibido' && (
                  <div className="alert alert-error" role="alert">
                    El Plan Separe <strong>no permite Consumidor Final</strong>. Ingresa la cédula,
                    RUC o pasaporte real del cliente.
                  </div>
                )}

                {clienteLookupStatus === 'formato_invalido' && (
                  <p className="field-hint" style={{ color: '#b45309' }}>
                    Ingresa entre 5 y 20 caracteres alfanuméricos o guiones (sin espacios).
                  </p>
                )}

                {clienteLookupStatus === 'buscando' && (
                  <p className="field-hint">Buscando cliente registrado...</p>
                )}

                {clienteLookupStatus === 'encontrado' && selectedCliente && (
                  <div className="alert alert-success" role="status">
                    <strong>Cliente encontrado:</strong> {selectedCliente.nombreCompleto} (
                    {selectedCliente.identificacion})
                    {selectedCliente.telefono ? ` · Tel: ${selectedCliente.telefono}` : ''}
                  </div>
                )}

                {clienteLookupStatus === 'no_encontrado' && (
                  <div className="ps-quick-client-box">
                    <p className="field-hint">
                      <strong>Cliente no registrado.</strong> Completa sus datos para registrarlo
                      automáticamente al crear el apartado:
                    </p>
                    {clienteLimiteAlcanzado && (
                      <div className="alert alert-warning" role="alert">
                        La búsqueda alcanzó el límite de resultados; verifica en el módulo Clientes si
                        ya existe antes de crearlo.
                      </div>
                    )}
                    <div className="form-group">
                      <label htmlFor="ps-new-client-name">Nombre completo *</label>
                      <input
                        id="ps-new-client-name"
                        type="text"
                        value={newClienteNombre}
                        onChange={(e) => setNewClienteNombre(e.target.value)}
                        placeholder="Ej. María Quintero"
                        maxLength={150}
                        disabled={isCreatingPlan}
                      />
                    </div>
                    <div className="form-group">
                      <label htmlFor="ps-new-client-phone">Teléfono (opcional)</label>
                      <input
                        id="ps-new-client-phone"
                        type="text"
                        value={newClienteTelefono}
                        onChange={(e) => setNewClienteTelefono(e.target.value)}
                        placeholder="Ej. 0991234567"
                        maxLength={25}
                        disabled={isCreatingPlan}
                      />
                    </div>
                    {newClienteValidation.error && newClienteNombre.length > 0 && (
                      <p className="field-hint" style={{ color: '#b91c1c' }}>
                        {newClienteValidation.error}
                      </p>
                    )}
                  </div>
                )}

                {clienteLookupStatus === 'error' && clienteLookupError && (
                  <div className="alert alert-error" role="alert">
                    {clienteLookupError}
                  </div>
                )}
              </div>

              {/* Articulos en el apartado */}
              <div style={{ marginTop: '1rem' }}>
                <h4>Artículos seleccionados ({cart.length})</h4>
                {cart.length === 0 ? (
                  <p className="empty-state-inline" style={{ marginTop: '0.5rem' }}>
                    Agrega artículos desde el catálogo de la izquierda para cotizar el apartado.
                  </p>
                ) : (
                  <div className="cart-list" style={{ marginTop: '0.5rem' }}>
                    {cart.map((entry) => {
                      const live = varianteById.get(entry.varianteId);
                      const lineQuote = quoteLineByVariante.get(entry.varianteId);
                      const maxDisp = live?.variante.stockDisponible ?? entry.cantidad;
                      const exceeds = live ? entry.cantidad > live.variante.stockDisponible : false;
                      return (
                        <div
                          key={entry.varianteId}
                          className={`cart-item-row ${exceeds ? 'cart-item-error' : ''}`}
                        >
                          <div className="cart-item-info">
                            <strong>{live?.productoNombre ?? entry.fallbackProductoNombre}</strong>
                            <div className="cell-subtext-inline">
                              <code>{live?.variante.sku ?? entry.fallbackSku}</code>
                              {!isAtributoEstandar(live?.variante.atributo ?? entry.fallbackAtributo)
                                ? ` · ${live?.variante.atributo ?? entry.fallbackAtributo}`
                                : ''}
                            </div>
                            {lineQuote ? (
                              <div className="cell-subtext-inline" style={{ marginTop: '0.2rem' }}>
                                <span
                                  className={
                                    lineQuote.tarifaAplicada === 'MAYORISTA'
                                      ? 'pill pill-info'
                                      : 'pill pill-muted'
                                  }
                                >
                                  {lineQuote.tarifaAplicada}
                                </span>{' '}
                                {formatUsd(lineQuote.precioUnitario)} c/u · Subtotal:{' '}
                                <strong>{formatUsd(lineQuote.subtotal)}</strong>
                                {lineQuote.ahorroMayorista > 0 && (
                                  <span style={{ color: '#166534', fontWeight: 600 }}>
                                    {' '}
                                    (Ahorro {formatUsd(lineQuote.ahorroMayorista)})
                                  </span>
                                )}
                              </div>
                            ) : (
                              <div className="cell-subtext-inline">Cotizando con el servidor...</div>
                            )}
                            {exceeds && (
                              <div className="cart-item-warning">
                                Supera disponible actual ({maxDisp})
                              </div>
                            )}
                          </div>

                          <div className="cart-item-controls">
                            <div className="qty-stepper">
                              <button
                                type="button"
                                className="secondary-btn"
                                onClick={() => handleUpdateQty(entry.varianteId, entry.cantidad - 1)}
                                disabled={isCreatingPlan}
                                aria-label="Disminuir cantidad"
                              >
                                −
                              </button>
                              <input
                                type="number"
                                className="qty-input"
                                min={1}
                                max={Math.max(1, maxDisp)}
                                value={entry.cantidad}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  if (Number.isInteger(val) && val >= 1) {
                                    handleUpdateQty(entry.varianteId, val);
                                  }
                                }}
                                disabled={isCreatingPlan}
                                aria-label="Cantidad a apartar"
                              />
                              <button
                                type="button"
                                className="secondary-btn"
                                onClick={() => handleUpdateQty(entry.varianteId, entry.cantidad + 1)}
                                disabled={isCreatingPlan || entry.cantidad >= maxDisp}
                                aria-label="Aumentar cantidad"
                              >
                                +
                              </button>
                            </div>
                            <button
                              type="button"
                              className="secondary-btn"
                              onClick={() => handleUpdateQty(entry.varianteId, 0)}
                              disabled={isCreatingPlan}
                            >
                              Quitar
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Resumen financiero cotizado */}
              {cart.length > 0 && (
                <div className="ps-quote-summary" style={{ marginTop: '0.85rem' }}>
                  {isQuoting && (
                    <p className="field-hint">Calculando cotización vigente en el servidor...</p>
                  )}
                  {quoteError && (
                    <div className="alert alert-error" role="alert">
                      {quoteError}{' '}
                      <button
                        type="button"
                        className="secondary-btn"
                        style={{ marginLeft: '0.5rem' }}
                        onClick={() => void fetchLiveQuote(cartItemsPayload, currentCartKey)}
                      >
                        Reintentar cotización
                      </button>
                    </div>
                  )}
                  {quoteReady && quote && (
                    <div className="ps-totals-card">
                      {quote.contieneTarifaMayorista && quote.ahorroMayoristaTotal > 0 && (
                        <div className="diff-preview-row" style={{ color: '#166534' }}>
                          <span>Precio minorista referencial: {formatUsd(quote.totalMinorista)}</span>
                          <strong>Ahorro mayorista: −{formatUsd(quote.ahorroMayoristaTotal)}</strong>
                        </div>
                      )}
                      <div className="diff-preview-row" style={{ fontSize: '1.1rem' }}>
                        <strong>Total del apartado (servidor):</strong>
                        <strong>{formatUsd(quote.total)}</strong>
                      </div>
                      <span className="field-hint">
                        Al crear el apartado se reserva el stock sin cobrar dinero todavía. El primer
                        abono se registra en el paso siguiente.
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Observacion opcional */}
              <div className="form-group" style={{ marginTop: '0.85rem' }}>
                <label htmlFor="ps-observacion">Observación (opcional)</label>
                <textarea
                  id="ps-observacion"
                  rows={2}
                  maxLength={500}
                  value={observacionInput}
                  onChange={(e) => setObservacionInput(e.target.value)}
                  placeholder="Ej. Cliente retira el fin de semana tras completar pagos"
                  disabled={isCreatingPlan}
                />
              </div>

              {priceChangeNotice && (
                <div className="alert alert-warning" role="alert" style={{ marginTop: '0.75rem' }}>
                  <strong>Precios o regla mayorista actualizados:</strong>{' '}
                  {priceChangeNotice.message}
                  <div>
                    Total anterior: <strong>{formatUsd(priceChangeNotice.previousTotal)}</strong>
                    {priceChangeNotice.updatedTotal !== null && (
                      <>
                        {' '}
                        → Total vigente:{' '}
                        <strong>{formatUsd(priceChangeNotice.updatedTotal)}</strong>
                      </>
                    )}
                    . Revisa el nuevo total y confirma nuevamente si deseas crear el apartado.
                  </div>
                </div>
              )}

              {uncertainCreateWarning && (
                <div className="alert alert-warning" role="alert" style={{ marginTop: '0.75rem' }}>
                  <strong>Resultado incierto:</strong> {uncertainCreateWarning}{' '}
                  <button
                    type="button"
                    className="secondary-btn"
                    style={{ marginLeft: '0.4rem' }}
                    onClick={() => setActiveView('buscar')}
                  >
                    Ver apartados registrados
                  </button>
                </div>
              )}

              {(createError || stockViolationInCart) && (
                <div className="alert alert-error" role="alert" style={{ marginTop: '0.75rem' }}>
                  {createError ?? stockViolationInCart}
                </div>
              )}

              <div className="action-row" style={{ marginTop: '0.85rem' }}>
                <button
                  type="button"
                  className="primary-btn"
                  onClick={handleOpenCreateConfirm}
                  disabled={!canOpenCreateConfirm}
                >
                  Revisar y crear apartado
                </button>
                {cart.length > 0 && (
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => {
                      setCart([]);
                      setCreateError(null);
                      setPriceChangeNotice(null);
                    }}
                    disabled={isCreatingPlan}
                  >
                    Vaciar selección
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SECCION 3 y 4: DETALLE, ABONOS Y ENTREGA DE MERCANCIA
         ===================================================================== */}
      {activeView === 'detalle' && selectedPlan && (
        <>
          {isLoadingSelectedPlan && (
            <p className="field-hint">Sincronizando detalle más reciente del apartado...</p>
          )}
          <PlanSepareDetallePanel
            plan={selectedPlan}
            cajaAbierta={cajaAbierta}
            cajaId={cajaId}
            onPlanUpdated={(updated) => setSelectedPlan(updated)}
            onAfterAbono={() => {
              void Promise.all([refreshPlanes(), refreshCaja()]);
            }}
            onAfterEntrega={() => {
              void Promise.all([refreshPlanes(), refreshProductos()]);
            }}
            onBackToList={() => setActiveView('buscar')}
          />
        </>
      )}

      {/* Modal de confirmacion explicita antes de crear Plan Separe */}
      {showCreateConfirmModal && quoteReady && quote && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ps-create-confirm-title">
          <div className="modal-card modal-card-sm">
            <div className="modal-header">
              <div>
                <h3 id="ps-create-confirm-title">Confirmar creación de Plan Separe</h3>
                <p className="card-subtitle">
                  Verifica el cliente, los artículos y el total cotizado antes de reservar el stock.
                </p>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setShowCreateConfirmModal(false)}
                disabled={isCreatingPlan}
                aria-label="Cerrar confirmación de apartado"
              >
                ×
              </button>
            </div>

            <div className="confirm-action-box">
              <div>
                <strong>Cliente:</strong>{' '}
                {selectedCliente
                  ? `${selectedCliente.nombreCompleto} (${selectedCliente.identificacion})`
                  : `${newClienteValidation.payload?.nombreCompleto ?? ''} (${newClienteValidation.payload?.identificacion ?? ''}) · se registrará al confirmar`}
              </div>
              <div>
                <strong>Artículos a reservar:</strong>
                <ul className="ps-delivery-items-list">
                  {quote.lineas.map((l) => (
                    <li key={l.varianteId}>
                      {l.cantidad} × {l.productoNombre}
                      {!isAtributoEstandar(l.atributo) ? ` (${l.atributo})` : ''} · {l.tarifaAplicada}{' '}
                      ({formatUsd(l.precioUnitario)}) = <strong>{formatUsd(l.subtotal)}</strong>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <strong>Total del apartado:</strong> {formatUsd(quote.total)}
                {quote.ahorroMayoristaTotal > 0 &&
                  ` (incluye ahorro mayorista de ${formatUsd(quote.ahorroMayoristaTotal)})`}
              </div>
              {observacionInput.trim() && (
                <div>
                  <strong>Observación:</strong> {observacionInput.trim()}
                </div>
              )}
              <div className="confirm-action-motivo">
                Esta operación únicamente <strong>reserva el stock</strong> y deja el apartado en
                estado <strong>ACTIVO</strong> sin cobrar dinero todavía. Luego podrás registrar el
                primer abono por separado.
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setShowCreateConfirmModal(false)}
                disabled={isCreatingPlan}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="primary-btn"
                onClick={() => void handleConfirmCreatePlan()}
                disabled={isCreatingPlan}
              >
                {isCreatingPlan
                  ? submitStage === 'cliente'
                    ? 'Registrando cliente...'
                    : 'Creando apartado...'
                  : 'Confirmar y reservar stock'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
