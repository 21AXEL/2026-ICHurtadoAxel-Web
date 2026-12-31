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
  normalizeIdentificacion,
  registrarCliente,
  validateClienteInput,
} from '../services/clienteService';
import {
  TIPOS_IDENTIFICACION_EC,
  canLookupIdentificacionInBackend,
  getTipoIdentificacionMeta,
  validateIdentificacionFormatoNuevoCliente,
  type TipoIdentificacionEc,
} from '../utils/ecuadorIdentification';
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
import {
  formatArticulosResumen,
  formatMayoristaDesde,
  formatReferenciasYUnidades,
} from '../utils/quantityFormat';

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
  const { estadoActual: estadoCaja, refreshNow: refreshCaja } = useMiCajaLive(5);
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

  // Resumen rapido de estados visibles
  const planCounts = useMemo(() => {
    let activos = 0;
    let pagados = 0;
    let entregados = 0;
    for (const p of planes) {
      if (p.estado === 'ACTIVO') activos += 1;
      else if (p.estado === 'PAGADO') pagados += 1;
      else if (p.estado === 'ENTREGADO') entregados += 1;
    }
    return { activos, pagados, entregados };
  }, [planes]);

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

  // 5. Estado de cliente registrado obligatorio para "Nuevo apartado" (se conserva al cambiar de pestana)
  const [tipoIdentificacion, setTipoIdentificacion] = useState<TipoIdentificacionEc>('CEDULA');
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

    if (!canLookupIdentificacionInBackend(normalized)) {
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

  const tipoIdentificacionMeta = useMemo(
    () => getTipoIdentificacionMeta(tipoIdentificacion),
    [tipoIdentificacion]
  );

  const newClienteFormatCheck = useMemo(() => {
    if (clienteLookupStatus !== 'no_encontrado' || selectedCliente !== null) {
      return { valid: true, error: null as string | null, provinciaInfo: null as string | null };
    }
    return validateIdentificacionFormatoNuevoCliente(identificacionInput, tipoIdentificacion);
  }, [clienteLookupStatus, identificacionInput, selectedCliente, tipoIdentificacion]);

  const newClienteValidation = useMemo(() => {
    if (clienteLookupStatus !== 'no_encontrado' || selectedCliente !== null) {
      return { error: null as string | null, payload: null as CrearClientePayload | null };
    }
    if (!newClienteFormatCheck.valid) {
      return { error: newClienteFormatCheck.error, payload: null };
    }
    return validateClienteInput({
      identificacion: identificacionInput,
      nombreCompleto: newClienteNombre,
      telefono: newClienteTelefono,
    });
  }, [
    clienteLookupStatus,
    identificacionInput,
    newClienteFormatCheck,
    newClienteNombre,
    newClienteTelefono,
    selectedCliente,
  ]);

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

  const currentCartKey = useMemo(() => buildCartItemsKey(cartItemsPayload), [cartItemsPayload]);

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
      setCreateError('Espera a que se calcule el total antes de continuar.');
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
          'No se recibió confirmación del servidor. Revisa «Buscar apartados» antes de reintentar para evitar duplicados.'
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

  const totalUnidadesCarrito = useMemo(
    () => cart.reduce((acc, item) => acc + item.cantidad, 0),
    [cart]
  );

  return (
    <div className="panel-page ps-page-shell">
      {/* Encabezado compacto del modulo + barra de pestanas principal */}
      <section className="panel-card ps-header-card">
        <div className="ps-header-top">
          <div className="ps-header-title-row">
            <h2>Plan Separe</h2>
          </div>

          <div className="ps-header-meta">
            {cajaAbierta ? (
              <span className="pill pill-success">Caja #{cajaId} abierta</span>
            ) : (
              <Link to="/cajero/mi-caja" className="pill pill-warning ps-link-pill">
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
              className="btn btn-outline btn-sm"
              onClick={() => void Promise.all([refreshPlanes(), refreshProductos(), refreshCaja()])}
            >
              Actualizar
            </button>
          </div>
        </div>

        {/* Tres vistas principales consistentes */}
        <div className="tab-bar ps-main-tabs" role="tablist" aria-label="Vistas de Plan Separe">
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'buscar'}
            className={`tab-btn ${activeView === 'buscar' ? 'is-active' : ''}`}
            onClick={() => setActiveView('buscar')}
          >
            Buscar apartados ({planes.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'nuevo'}
            className={`tab-btn ${activeView === 'nuevo' ? 'is-active' : ''}`}
            onClick={() => setActiveView('nuevo')}
          >
            Nuevo apartado
            {cart.length > 0 && (
              <span
                className="ps-tab-count"
                title={formatReferenciasYUnidades(cart.length, totalUnidadesCarrito)}
              >
                {totalUnidadesCarrito}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'detalle'}
            className={`tab-btn ${activeView === 'detalle' ? 'is-active' : ''}`}
            onClick={() => setActiveView('detalle')}
          >
            Detalle y abonos
          </button>
        </div>
      </section>

      {/* =====================================================================
          VISTA 1: BUSCAR APARTADOS
         ===================================================================== */}
      {activeView === 'buscar' && (
        <section className="panel-card">
          <div className="panel-header-row">
            <div>
              <h3>Buscar apartados</h3>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setCreatedPlanReceipt(null);
                setActiveView('nuevo');
              }}
            >
              Nuevo apartado
            </button>
          </div>

          {/* Buscador prominente + filtros por estado */}
          <div className="ps-search-toolbar">
            <div className="ps-search-input-wrap">
              <svg
                className="ps-search-icon"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <input
                type="search"
                className="search-input ps-search-input-prominent"
                placeholder="Nombre, identificación o comprobante"
                value={searchPlanesQuery}
                onChange={(e) => setSearchPlanesQuery(e.target.value)}
                aria-label="Buscar apartados"
              />
            </div>

            <div className="ps-filter-pills" role="group" aria-label="Filtrar apartados por estado">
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
                  aria-pressed={filterEstado === f.value}
                  className={`ps-filter-pill ${filterEstado === f.value ? 'is-selected' : ''}`}
                  onClick={() => setFilterEstado(f.value)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Conteo compacto de resultados */}
          {!isLoadingPlanes && planes.length > 0 && (
            <div className="ps-status-strip">
              <span className="ps-status-chip">
                Activos: <strong>{planCounts.activos}</strong>
              </span>
              <span className="ps-status-chip is-ready">
                Pagados (listos para entrega): <strong>{planCounts.pagados}</strong>
              </span>
              <span className="ps-status-chip">
                Entregados: <strong>{planCounts.entregados}</strong>
              </span>
            </div>
          )}

          {planesError && (
            <div className="alert alert-error" role="alert">
              {planesError}
            </div>
          )}

          {isLoadingPlanes ? (
            <div className="empty-state">Cargando apartados...</div>
          ) : planes.length === 0 ? (
            <div className="empty-state ps-empty-box">
              <p>
                <strong>No hay apartados para los filtros actuales.</strong>
              </p>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setActiveView('nuevo')}
              >
                Nuevo apartado
              </button>
            </div>
          ) : (
            <div className="table-responsive">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Comprobante</th>
                    <th>Cliente</th>
                    <th>Fecha</th>
                    <th className="text-right">Total</th>
                    <th className="text-right">Abonado</th>
                    <th className="text-right">Saldo pendiente</th>
                    <th>Estado</th>
                    <th className="text-right">Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {planes.map((plan) => {
                    const pct =
                      plan.total > 0
                        ? Math.min(100, Math.round((plan.totalAbonado / plan.total) * 100))
                        : 0;
                    return (
                      <tr key={plan.id}>
                        <td>
                          <code>{plan.numeroComprobante}</code>
                        </td>
                        <td>
                          <strong>{plan.clienteNombre}</strong>
                          <div className="table-subtext">{plan.clienteIdentificacion}</div>
                        </td>
                        <td className="date-cell">{formatDateTime(plan.fechaCreacion)}</td>
                        <td className="text-right">{formatUsd(plan.total)}</td>
                        <td className="text-right">
                          <div>{formatUsd(plan.totalAbonado)}</div>
                          <div className="table-subtext">{pct}% pagado</div>
                        </td>
                        <td className="text-right">
                          <strong
                            className={plan.saldoPendiente > 0 ? 'ps-text-pending' : 'ps-text-paid'}
                          >
                            {formatUsd(plan.saldoPendiente)}
                          </strong>
                        </td>
                        <td>
                          <span className={getEstadoPlanPillClass(plan.estado)}>
                            {getEstadoPlanShortLabel(plan.estado)}
                          </span>
                        </td>
                        <td className="text-right">
                          <button
                            type="button"
                            className={
                              plan.listoParaEntrega
                                ? 'btn btn-primary btn-sm'
                                : 'btn btn-outline btn-sm'
                            }
                            onClick={() => void handleOpenPlanDetail(plan)}
                          >
                            {plan.listoParaEntrega ? 'Ver / Entregar' : 'Ver detalle'}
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
      )}

      {/* =====================================================================
          VISTA 2: NUEVO APARTADO (2 columnas en escritorio, 1 en movil)
         ===================================================================== */}
      {activeView === 'nuevo' && (
        <div className="ps-new-stack">
          {/* Comprobante de apartado recien creado */}
          {createdPlanReceipt && (
            <section className="panel-card ps-created-receipt">
              <div className="panel-header-row">
                <div>
                  <span className="pill pill-warning">Apartado creado · ACTIVO</span>
                  <h3 className="ps-receipt-title">
                    Plan Separe {createdPlanReceipt.numeroComprobante} registrado
                  </h3>
                  <p className="panel-description">
                    Comprobante interno de reserva (no es factura electrónica SRI). La mercancía
                    quedó <strong>reservada</strong> en inventario.{' '}
                    <strong>Todavía no se ha cobrado ningún pago.</strong>
                  </p>
                </div>
                <div className="action-row">
                  <button
                    type="button"
                    className="btn btn-primary"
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
                    className="btn btn-outline"
                    onClick={() => setCreatedPlanReceipt(null)}
                  >
                    Crear otro apartado
                  </button>
                </div>
              </div>

              <div className="ps-kpi-row">
                <div className="ps-mini-kpi">
                  <span className="ps-mini-kpi-label">Cliente</span>
                  <strong>{createdPlanReceipt.clienteNombre}</strong>
                  <span className="table-subtext">{createdPlanReceipt.clienteIdentificacion}</span>
                </div>
                <div className="ps-mini-kpi">
                  <span className="ps-mini-kpi-label">Total acordado</span>
                  <strong>{formatUsd(createdPlanReceipt.total)}</strong>
                </div>
                <div className="ps-mini-kpi">
                  <span className="ps-mini-kpi-label">Abonado</span>
                  <strong>{formatUsd(createdPlanReceipt.totalAbonado)}</strong>
                </div>
                <div className="ps-mini-kpi">
                  <span className="ps-mini-kpi-label">Saldo pendiente</span>
                  <strong className="ps-text-pending">
                    {formatUsd(createdPlanReceipt.saldoPendiente)}
                  </strong>
                </div>
              </div>

              <ul className="ps-delivery-items-list">
                {createdPlanReceipt.detalles.map((d) => (
                  <li key={d.id}>
                    {d.cantidad} × <strong>{d.productoNombre}</strong>
                    {!isAtributoEstandar(d.atributo) ? ` (${d.atributo})` : ''} · {d.tarifaAplicada}{' '}
                    ({formatUsd(d.precioUnitario)} c/u) = <strong>{formatUsd(d.subtotal)}</strong>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="ps-create-layout">
            {/* Columna izquierda: Catalogo de productos */}
            <section className="panel-card ps-catalog-panel">
              <div className="panel-header-row">
                <h3>Catálogo</h3>
                <span className="pill pill-muted">
                  {productosFiltrados.length}{' '}
                  {productosFiltrados.length === 1 ? 'producto' : 'productos'}
                </span>
              </div>

              <div className="ps-catalog-filters">
                <input
                  type="search"
                  className="search-input"
                  placeholder="Nombre, SKU o categoría"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  aria-label="Buscar productos para apartar"
                />
                <div className="ps-catalog-filters-row">
                  <select
                    className="select-input ps-category-select"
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
                  <label className="ps-check-inline">
                    <input
                      type="checkbox"
                      checked={soloConStock}
                      onChange={(e) => setSoloConStock(e.target.checked)}
                    />
                    <span>Solo con disponible</span>
                  </label>
                </div>
              </div>

              {productosError && (
                <div className="alert alert-error" role="alert">
                  {productosError}
                </div>
              )}

              {isLoadingProductos ? (
                <div className="empty-state">Cargando catálogo...</div>
              ) : productosFiltrados.length === 0 ? (
                <div className="empty-state">
                  No hay productos disponibles con el filtro actual.
                </div>
              ) : (
                <div className="ps-product-list">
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
                      <article key={prod.id} className="ps-product-card">
                        <div className="ps-product-head">
                          <div className="ps-product-title-block">
                            <strong className="ps-product-name">{prod.nombre}</strong>
                            <div className="table-subtext">
                              {prod.categoriaNombre}
                              {prod.cantidadMinimaMayorista !== null
                                ? ` · ${formatMayoristaDesde(prod.cantidadMinimaMayorista)}`
                                : ' · Tarifa minorista'}
                            </div>
                          </div>
                          <div className="ps-product-price">
                            {chosenVar ? (
                              <>
                                <strong className="ps-price-main">
                                  {formatUsd(chosenVar.precioMinorista)}
                                </strong>
                                {prod.cantidadMinimaMayorista !== null && (
                                  <span className="table-subtext">
                                    May: {formatUsd(chosenVar.precioMayorista)}
                                  </span>
                                )}
                              </>
                            ) : (
                              <strong className="ps-price-main">
                                {formatPriceRange(activas.map((v) => v.precioMinorista))}
                              </strong>
                            )}
                          </div>
                        </div>

                        {!isSimple && activas.length > 1 && (
                          <div className="ps-variant-select-wrap">
                            <select
                              className="select-input"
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

                        <div className="ps-product-foot">
                          {chosenVar ? (
                            <>
                              <span className="table-subtext">
                                <code>{chosenVar.sku}</code> · Disponible:{' '}
                                <strong>{chosenVar.stockDisponible}</strong>
                                {chosenVar.stockReservado > 0
                                  ? ` · Reservado: ${chosenVar.stockReservado}`
                                  : ''}
                              </span>
                              <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                onClick={() => handleAddToCart(chosenVar, prod.nombre)}
                                disabled={chosenVar.stockDisponible <= 0}
                              >
                                {chosenVar.stockDisponible <= 0 ? 'Sin stock' : '+ Apartar'}
                              </button>
                            </>
                          ) : (
                            <span className="table-subtext">
                              Elige una variante para ver stock y apartar
                            </span>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Columna derecha: Panel de cliente y resumen claramente diferenciado */}
            <aside className="panel-card ps-summary-panel" aria-label="Cliente y resumen">
              <div className="ps-summary-header">
                <h3>Cliente y resumen</h3>
              </div>

              {/* Bloque Cliente registrado con selector compacto de identificacion ecuatoriana */}
              <div className="ps-client-section">
                <div className="ps-id-field-grid">
                  <div className="form-group">
                    <label htmlFor="ps-tipo-id">Tipo *</label>
                    <select
                      id="ps-tipo-id"
                      className="select-input"
                      value={tipoIdentificacion}
                      onChange={(e) => {
                        setTipoIdentificacion(e.target.value as TipoIdentificacionEc);
                        setCreateError(null);
                      }}
                      disabled={isCreatingPlan}
                    >
                      {TIPOS_IDENTIFICACION_EC.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.shortLabel}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-group">
                    <label htmlFor="ps-cliente-id">Identificación *</label>
                    <input
                      id="ps-cliente-id"
                      type="text"
                      inputMode={tipoIdentificacionMeta.inputMode}
                      value={identificacionInput}
                      onChange={(e) => {
                        setIdentificacionInput(e.target.value);
                        setCreateError(null);
                      }}
                      placeholder={tipoIdentificacionMeta.placeholder}
                      maxLength={tipoIdentificacionMeta.maxLength}
                      disabled={isCreatingPlan}
                      autoComplete="off"
                    />
                  </div>
                </div>

                {(clienteLookupStatus === 'vacio' || clienteLookupStatus === 'no_encontrado') && (
                  <p className="field-hint">{tipoIdentificacionMeta.helperText}</p>
                )}

                {clienteLookupStatus === 'consumidor_final_prohibido' && (
                  <div className="alert alert-error ps-compact-alert" role="alert">
                    Plan Separe no admite Consumidor Final. Ingresa la identificación del cliente.
                  </div>
                )}

                {clienteLookupStatus === 'formato_invalido' && (
                  <p className="field-hint ps-text-pending">
                    Ingresa al menos 5 caracteres alfanuméricos o guiones sin espacios.
                  </p>
                )}

                {clienteLookupStatus === 'buscando' && (
                  <p className="field-hint">Buscando cliente...</p>
                )}

                {clienteLookupStatus === 'encontrado' && selectedCliente && (
                  <div className="alert alert-success ps-compact-alert" role="status">
                    <strong>{selectedCliente.nombreCompleto}</strong> (
                    {selectedCliente.identificacion})
                    {selectedCliente.telefono ? ` · ${selectedCliente.telefono}` : ''}
                  </div>
                )}

                {clienteLookupStatus === 'no_encontrado' && (
                  <div className="ps-quick-client-box">
                    <p className="field-hint">
                      <strong>Cliente nuevo.</strong> Se registrará al crear el apartado:
                    </p>
                    {!newClienteFormatCheck.valid && newClienteFormatCheck.error && (
                      <div className="alert alert-warning ps-compact-alert" role="alert">
                        {newClienteFormatCheck.error}
                      </div>
                    )}
                    {newClienteFormatCheck.valid && newClienteFormatCheck.provinciaInfo && (
                      <p className="field-hint ps-text-paid">
                        Prefijo {normalizeIdentificacion(identificacionInput).slice(0, 2)} ·{' '}
                        {newClienteFormatCheck.provinciaInfo}
                      </p>
                    )}
                    {clienteLimiteAlcanzado && (
                      <div className="alert alert-warning ps-compact-alert" role="alert">
                        La búsqueda alcanzó el límite de resultados; verifica en el módulo Clientes
                        si ya existe antes de crearlo.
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
                    {newClienteFormatCheck.valid &&
                      newClienteValidation.error &&
                      newClienteNombre.length > 0 && (
                        <p className="field-hint text-danger">{newClienteValidation.error}</p>
                      )}
                  </div>
                )}

                {clienteLookupStatus === 'error' && clienteLookupError && (
                  <div className="alert alert-error ps-compact-alert" role="alert">
                    {clienteLookupError}
                  </div>
                )}
              </div>

              {/* Articulos seleccionados */}
              <div className="ps-cart-section">
                <div className="ps-section-subhead">
                  <h4>{formatArticulosResumen(cart.length, totalUnidadesCarrito)}</h4>
                  {cart.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => {
                        setCart([]);
                        setCreateError(null);
                        setPriceChangeNotice(null);
                      }}
                      disabled={isCreatingPlan}
                    >
                      Vaciar
                    </button>
                  )}
                </div>

                {cart.length === 0 ? (
                  <div className="empty-state ps-empty-compact">
                    Agrega artículos desde el catálogo para cotizar el apartado.
                  </div>
                ) : (
                  <div className="ps-cart-list">
                    {cart.map((entry) => {
                      const live = varianteById.get(entry.varianteId);
                      const lineQuote = quoteLineByVariante.get(entry.varianteId);
                      const maxDisp = live?.variante.stockDisponible ?? entry.cantidad;
                      const exceeds = live ? entry.cantidad > live.variante.stockDisponible : false;
                      return (
                        <div
                          key={entry.varianteId}
                          className={`ps-cart-item ${exceeds ? 'is-error' : ''}`}
                        >
                          <div className="ps-cart-item-info">
                            <strong>{live?.productoNombre ?? entry.fallbackProductoNombre}</strong>
                            <div className="table-subtext">
                              <code>{live?.variante.sku ?? entry.fallbackSku}</code>
                              {!isAtributoEstandar(live?.variante.atributo ?? entry.fallbackAtributo)
                                ? ` · ${live?.variante.atributo ?? entry.fallbackAtributo}`
                                : ''}
                            </div>
                            {lineQuote ? (
                              <div className="ps-cart-item-price">
                                <span
                                  className={
                                    lineQuote.tarifaAplicada === 'MAYORISTA'
                                      ? 'pill pill-info'
                                      : 'pill pill-muted'
                                  }
                                >
                                  {lineQuote.tarifaAplicada}
                                </span>
                                <span>
                                  {formatUsd(lineQuote.precioUnitario)} c/u ·{' '}
                                  <strong>{formatUsd(lineQuote.subtotal)}</strong>
                                </span>
                                {lineQuote.ahorroMayorista > 0 && (
                                  <span className="ps-text-paid">
                                    (−{formatUsd(lineQuote.ahorroMayorista)})
                                  </span>
                                )}
                              </div>
                            ) : (
                              <div className="table-subtext">Calculando...</div>
                            )}
                            {exceeds && (
                              <div className="table-subtext text-danger">
                                Supera disponible actual ({maxDisp})
                              </div>
                            )}
                          </div>

                          <div className="ps-cart-item-actions">
                            <div className="ps-qty-stepper">
                              <button
                                type="button"
                                className="btn btn-outline btn-sm ps-qty-btn"
                                onClick={() => handleUpdateQty(entry.varianteId, entry.cantidad - 1)}
                                disabled={isCreatingPlan}
                                aria-label="Disminuir cantidad"
                              >
                                −
                              </button>
                              <input
                                type="number"
                                className="ps-qty-input"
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
                                className="btn btn-outline btn-sm ps-qty-btn"
                                onClick={() => handleUpdateQty(entry.varianteId, entry.cantidad + 1)}
                                disabled={isCreatingPlan || entry.cantidad >= maxDisp}
                                aria-label="Aumentar cantidad"
                              >
                                +
                              </button>
                            </div>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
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

              {/* Resumen financiero cotizado por el servidor */}
              {cart.length > 0 && (
                <div className="ps-quote-summary">
                  {isQuoting && (
                    <p className="field-hint">Calculando total...</p>
                  )}
                  {quoteError && (
                    <div className="alert alert-error" role="alert">
                      <div>{quoteError}</div>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => void fetchLiveQuote(cartItemsPayload, currentCartKey)}
                      >
                        Reintentar cotización
                      </button>
                    </div>
                  )}
                  {quoteReady && quote && (
                    <div className="ps-totals-card">
                      {quote.contieneTarifaMayorista && quote.ahorroMayoristaTotal > 0 && (
                        <div className="ps-totals-row ps-text-paid">
                          <span>Minorista referencial: {formatUsd(quote.totalMinorista)}</span>
                          <strong>Ahorro: −{formatUsd(quote.ahorroMayoristaTotal)}</strong>
                        </div>
                      )}
                      <div className="ps-totals-row ps-totals-grand">
                        <span>Total del apartado</span>
                        <strong>{formatUsd(quote.total)}</strong>
                      </div>
                      <p className="field-hint">
                        Reserva stock sin cobrar todavía. La mercancía{' '}
                        <strong>no se entrega antes de completar el pago</strong>.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Observacion opcional plegable para reducir scroll (mantiene el valor sin guardar) */}
              <details
                className="ps-collapsible-note"
                open={observacionInput.trim().length > 0}
              >
                <summary>
                  Observación opcional
                  {observacionInput.trim().length > 0 ? ' (con texto)' : ''}
                </summary>
                <div className="form-group ps-collapsible-body">
                  <label htmlFor="ps-observacion">Nota interna del apartado</label>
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
              </details>

              {priceChangeNotice && (
                <div className="alert alert-warning" role="alert">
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
                <div className="alert alert-warning" role="alert">
                  <strong>Resultado incierto:</strong> {uncertainCreateWarning}
                  <div className="ps-inline-alert-action">
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => setActiveView('buscar')}
                    >
                      Ver apartados registrados
                    </button>
                  </div>
                </div>
              )}

              {(createError || stockViolationInCart) && (
                <div className="alert alert-error" role="alert">
                  {createError ?? stockViolationInCart}
                </div>
              )}

              <button
                type="button"
                className="btn btn-primary btn-full ps-submit-cta"
                onClick={handleOpenCreateConfirm}
                disabled={!canOpenCreateConfirm}
              >
                Crear apartado
              </button>
            </aside>
          </div>
        </div>
      )}

      {/* =====================================================================
          VISTA 3: DETALLE Y ABONOS
         ===================================================================== */}
      {activeView === 'detalle' && (
        <>
          {selectedPlan ? (
            <>
              {isLoadingSelectedPlan && (
                <p className="field-hint">Actualizando detalle...</p>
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
          ) : (
            <section className="panel-card">
              <div className="empty-state ps-empty-box">
                <p>
                  <strong>Selecciona un apartado para ver su detalle y abonos.</strong>
                </p>
                <div className="action-row">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => setActiveView('buscar')}
                  >
                    Buscar apartados
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => setActiveView('nuevo')}
                  >
                    Nuevo apartado
                  </button>
                </div>
              </div>
            </section>
          )}
        </>
      )}

      {/* Modal de confirmacion explicita antes de crear Plan Separe */}
      {showCreateConfirmModal && quoteReady && quote && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ps-create-confirm-title"
          onClick={() => !isCreatingPlan && setShowCreateConfirmModal(false)}
        >
          <div
            className="modal-dialog ps-confirm-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div className="modal-title-group">
                <h2 id="ps-create-confirm-title">Confirmar creación de Plan Separe</h2>
                <p className="modal-subtitle">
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

            <div className="modal-body">
              <div className="ps-modal-summary-box">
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
                        {!isAtributoEstandar(l.atributo) ? ` (${l.atributo})` : ''} ·{' '}
                        {l.tarifaAplicada} ({formatUsd(l.precioUnitario)}) ={' '}
                        <strong>{formatUsd(l.subtotal)}</strong>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="ps-modal-total-line">
                  <span>Total del apartado:</span>
                  <strong>{formatUsd(quote.total)}</strong>
                </div>
                {quote.ahorroMayoristaTotal > 0 && (
                  <div className="table-subtext ps-text-paid">
                    Incluye ahorro mayorista automático de {formatUsd(quote.ahorroMayoristaTotal)}.
                  </div>
                )}
                {observacionInput.trim() && (
                  <div>
                    <strong>Observación:</strong> {observacionInput.trim()}
                  </div>
                )}
              </div>

              <div className="alert alert-warning" role="note">
                Esta operación únicamente <strong>reserva el stock</strong> y deja el apartado en
                estado <strong>ACTIVO</strong> sin cobrar dinero todavía. La mercancía no se entrega
                hasta completar el pago total.
              </div>

              <div className="ps-modal-actions">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setShowCreateConfirmModal(false)}
                  disabled={isCreatingPlan}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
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
        </div>
      )}
    </div>
  );
}
