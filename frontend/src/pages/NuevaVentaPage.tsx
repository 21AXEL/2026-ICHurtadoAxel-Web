import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { VentaDetalleCard } from '../components/VentaDetalleCard';
import { useMiCajaLive } from '../hooks/useMiCajaLive';
import { useProductosLive } from '../hooks/useProductosLive';
import { formatVentaError, useVentasLive } from '../hooks/useVentasLive';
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
import { cotizarVenta, registrarVenta } from '../services/ventaService';
import type { CategoriaItem, VarianteItem } from '../types/catalogo';
import type { ClienteItem, CrearClientePayload } from '../types/cliente';
import type {
  CotizacionVentaResponse,
  ItemVentaPayload,
  LineaCotizacionVenta,
  MedioPago,
  VentaItem,
} from '../types/venta';
import {
  buildCartItemsKey,
  buildSaleFingerprint,
  executeUnifiedSaleSubmission,
  isPriceChangedConflictError,
  isQuoteValidForCart,
  type SubmitStage,
} from '../utils/checkoutFlow';
import {
  TIPOS_IDENTIFICACION_EC,
  canLookupIdentificacionInBackend,
  getTipoIdentificacionMeta,
  validateIdentificacionFormatoNuevoCliente,
  type TipoIdentificacionEc,
} from '../utils/ecuadorIdentification';
import {
  MEDIOS_PAGO_OPCIONES,
  containsControlChars,
  getPaymentMethodLabel,
  getPaymentMethodPillClass,
} from '../utils/paymentMethods';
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
  formatUnidades,
} from '../utils/quantityFormat';

const MONTO_USD_PATTERN = /^\d{1,10}(\.\d{1,2})?$/;
const CLIENTE_LOOKUP_DEBOUNCE_MS = 350;

type PosViewTab = 'pos' | 'recientes';

type BuyerLookupStatus =
  | 'consumidor_final'
  | 'consumidor_final_reservado'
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

  const [activeTab, setActiveTab] = useState<PosViewTab>('pos');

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

  // 3. Ventas recientes de la caja abierta actual (pestana secundaria)
  const {
    ventas: ventasCajaActual,
    refreshNow: refreshVentasCaja,
  } = useVentasLive({
    mode: 'mi-caja-actual',
    limite: 10,
  });
  const [recentReceiptVenta, setRecentReceiptVenta] = useState<VentaItem | null>(null);

  // 4. Datos del comprador: Consumidor Final, busqueda exacta o registro al confirmar
  const [tipoIdentificacion, setTipoIdentificacion] = useState<TipoIdentificacionEc>('CEDULA');
  const [identificacionInput, setIdentificacionInput] = useState('');
  const [buyerLookupStatus, setBuyerLookupStatus] =
    useState<BuyerLookupStatus>('consumidor_final');
  const [selectedCliente, setSelectedCliente] = useState<ClienteItem | null>(null);
  const [buyerLookupError, setBuyerLookupError] = useState<string | null>(null);
  const [buyerLimitWarning, setBuyerLimitWarning] = useState(false);

  const [nuevoClienteNombre, setNuevoClienteNombre] = useState('');
  const [nuevoClienteTelefono, setNuevoClienteTelefono] = useState('');
  const [clientBannerMsg, setClientBannerMsg] = useState<string | null>(null);

  const lookupSeqRef = useRef(0);
  const lookupAbortRef = useRef<AbortController | null>(null);
  const lookupDebounceRef = useRef<number | null>(null);

  const sesionAbierta = estadoActual?.tieneCajaAbierta ? estadoActual.sesion : null;
  const normalizedIdentificacion = normalizeIdentificacion(identificacionInput);
  const tipoIdentificacionMeta = useMemo(
    () => getTipoIdentificacionMeta(tipoIdentificacion),
    [tipoIdentificacion]
  );

  const runExactClienteLookup = useCallback(
    async (targetNormalizedId: string) => {
      lookupAbortRef.current?.abort();
      const controller = new AbortController();
      lookupAbortRef.current = controller;

      const seq = ++lookupSeqRef.current;
      setBuyerLookupStatus('buscando');
      setBuyerLookupError(null);
      setBuyerLimitWarning(false);

      try {
        const { cliente, limiteAlcanzado } = await buscarClienteExactoPorIdentificacion(
          targetNormalizedId,
          controller.signal
        );
        if (seq !== lookupSeqRef.current) return;
        if (cliente) {
          setSelectedCliente(cliente);
          setBuyerLookupStatus('encontrado');
          setBuyerLimitWarning(false);
          setNuevoClienteNombre('');
          setNuevoClienteTelefono('');
        } else {
          setSelectedCliente(null);
          setBuyerLookupStatus('no_encontrado');
          setBuyerLimitWarning(limiteAlcanzado);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (seq !== lookupSeqRef.current) return;
        if (err instanceof ApiError && err.status === 401) {
          navigate('/login', { replace: true });
          return;
        }
        setSelectedCliente(null);
        setBuyerLookupStatus('error');
        setBuyerLookupError(formatClienteError(err));
      }
    },
    [navigate]
  );

  useEffect(() => {
    return () => {
      if (lookupDebounceRef.current !== null) {
        window.clearTimeout(lookupDebounceRef.current);
      }
      lookupAbortRef.current?.abort();
    };
  }, []);

  // 5. Carrito, cotizacion autoritativa del backend y cobro (EFECTIVO, TRANSFERENCIA o TARJETA; tarifa AUTO)
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [quote, setQuote] = useState<CotizacionVentaResponse | null>(null);
  const [quotedCartKey, setQuotedCartKey] = useState<string | null>(null);
  const [isQuoting, setIsQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [priceChangeNotice, setPriceChangeNotice] = useState<{
    previousTotal: number;
    message: string;
    isExternalPayment: boolean;
  } | null>(null);
  const quoteSeqRef = useRef(0);
  const quoteAbortRef = useRef<AbortController | null>(null);

  const [medioPago, setMedioPago] = useState<MedioPago>('EFECTIVO');
  const [montoRecibidoInput, setMontoRecibidoInput] = useState('');
  const [referenciaPagoInput, setReferenciaPagoInput] = useState('');
  const [awaitingConfirm, setAwaitingConfirm] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitStage, setSubmitStage] = useState<SubmitStage>('idle');
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [uncertainOutcome, setUncertainOutcome] = useState(false);
  const [lastConfirmedSale, setLastConfirmedSale] = useState<VentaItem | null>(null);

  // Clave de idempotencia vinculada al intento de venta actual
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateIdempotencyKey());
  const lastFingerprintRef = useRef<string>('');
  const submitLockRef = useRef<boolean>(false);
  const isFormLocked = isSubmitting || uncertainOutcome;

  useEffect(() => {
    let active = true;
    const loadCategorias = async () => {
      try {
        const cats = await listarCategorias(true);
        if (active) setCategorias(cats);
      } catch {
        // El catalogo opera normalmente sin el filtro de categorias
      }
    };
    void loadCategorias();
    return () => {
      active = false;
    };
  }, []);

  // Cerrar modal de confirmacion con Escape si no esta enviando
  useEffect(() => {
    if (!awaitingConfirm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) {
        setAwaitingConfirm(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [awaitingConfirm, isSubmitting]);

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

  const totalUnidadesCart = useMemo(
    () => cart.reduce((sum, entry) => sum + entry.cantidad, 0),
    [cart]
  );

  const effectiveClienteId =
    buyerLookupStatus === 'encontrado' && selectedCliente ? selectedCliente.id : null;

  const cartItemsPayload = useMemo<ItemVentaPayload[]>(
    () => cart.map((entry) => ({ varianteId: entry.varianteId, cantidad: entry.cantidad })),
    [cart]
  );

  const currentCartKey = useMemo(
    () => buildCartItemsKey(cartItemsPayload),
    [cartItemsPayload]
  );

  const cartCatalogPricingKey = useMemo(() => {
    return [...cart]
      .sort((a, b) => a.varianteId - b.varianteId)
      .map((entry) => {
        const live = liveVariantById.get(entry.varianteId);
        if (!live) return `${entry.varianteId}:missing`;
        return `${entry.varianteId}:${live.precioMinorista}:${live.precioMayorista}:${live.productoCantidadMinimaMayorista ?? 'NONE'}:${live.activo}`;
      })
      .join(';');
  }, [cart, liveVariantById]);

  const quoteReady = isQuoteValidForCart({
    quote,
    quotedCartKey,
    currentCartKey,
    isQuoting,
    quoteError,
  });

  const totalVigente = quoteReady && quote ? quote.total : null;

  const quoteLineByVariantId = useMemo(() => {
    const map = new Map<number, LineaCotizacionVenta>();
    if (quoteReady && quote) {
      for (const line of quote.lineas) {
        map.set(line.varianteId, line);
      }
    }
    return map;
  }, [quoteReady, quote]);

  const currentFingerprint = useMemo(
    () =>
      buildSaleFingerprint({
        items: cartItemsPayload,
        medioPago,
        montoRecibidoText: montoRecibidoInput,
        referenciaPagoText: referenciaPagoInput,
        clienteId: effectiveClienteId,
        pendingNewClienteIdentificacion:
          buyerLookupStatus === 'no_encontrado' ? normalizedIdentificacion : null,
        totalEsperado: totalVigente,
      }),
    [
      cartItemsPayload,
      medioPago,
      montoRecibidoInput,
      referenciaPagoInput,
      effectiveClienteId,
      buyerLookupStatus,
      normalizedIdentificacion,
      totalVigente,
    ]
  );

  useEffect(() => {
    if (uncertainOutcome || isSubmitting) return;
    if (lastFingerprintRef.current && lastFingerprintRef.current !== currentFingerprint) {
      setIdempotencyKey(generateIdempotencyKey());
      setAwaitingConfirm(false);
    }
    lastFingerprintRef.current = currentFingerprint;
  }, [currentFingerprint, uncertainOutcome, isSubmitting]);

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

  const enrichedCart = useMemo(() => {
    return cart.map((entry) => {
      const live = liveVariantById.get(entry.varianteId);
      const quotedLine = quoteLineByVariantId.get(entry.varianteId) ?? null;
      const precioMinorista = quotedLine
        ? quotedLine.precioMinorista
        : live
          ? live.precioMinorista
          : entry.fallbackPrecioMinorista;
      const precioUnitarioAplicado = quotedLine ? quotedLine.precioUnitario : precioMinorista;
      const stockDisponible = live ? live.stockDisponible : null;
      const isInactive = live ? !live.activo : false;
      const exceedsStock = stockDisponible !== null && entry.cantidad > stockDisponible;
      const subtotal = quotedLine
        ? quotedLine.subtotal
        : Number((precioMinorista * entry.cantidad).toFixed(2));
      return {
        ...entry,
        sku: quotedLine ? quotedLine.sku : live ? live.sku : entry.fallbackSku,
        productoNombre: quotedLine
          ? quotedLine.productoNombre
          : live
            ? live.productoNombre
            : entry.fallbackProductoNombre,
        atributo: quotedLine
          ? quotedLine.atributo
          : live
            ? live.atributo
            : entry.fallbackAtributo,
        precioMinorista,
        precioUnitarioAplicado,
        tarifaAplicada: quotedLine ? quotedLine.tarifaAplicada : null,
        cantidadMinimaMayorista: quotedLine
          ? quotedLine.cantidadMinimaMayorista
          : live
            ? live.productoCantidadMinimaMayorista
            : null,
        cantidadTotalProducto: quotedLine ? quotedLine.cantidadTotalProducto : null,
        ahorroMayorista: quotedLine ? quotedLine.ahorroMayorista : 0,
        stockDisponible,
        isInactive,
        exceedsStock,
        subtotal,
      };
    });
  }, [cart, liveVariantById, quoteLineByVariantId]);

  const hasCartStockIssue = enrichedCart.some((item) => item.exceedsStock || item.isInactive);

  const runServerQuote = useCallback(
    async (itemsToQuote: ItemVentaPayload[], targetCartKey: string) => {
      quoteAbortRef.current?.abort();
      const controller = new AbortController();
      quoteAbortRef.current = controller;

      const seq = ++quoteSeqRef.current;
      setIsQuoting(true);
      setQuoteError(null);

      try {
        const result = await cotizarVenta({ items: itemsToQuote }, controller.signal);
        if (seq !== quoteSeqRef.current) return;
        setQuote(result);
        setQuotedCartKey(targetCartKey);
        setQuoteError(null);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (seq !== quoteSeqRef.current) return;
        if (err instanceof ApiError && err.status === 401) {
          navigate('/login', { replace: true });
          return;
        }
        setQuote(null);
        setQuotedCartKey(null);
        setQuoteError(formatVentaError(err));
      } finally {
        if (seq === quoteSeqRef.current) {
          setIsQuoting(false);
        }
      }
    },
    [navigate]
  );

  useEffect(() => {
    if (uncertainOutcome || isSubmitting) return;
    if (!sesionAbierta || !currentCartKey || hasCartStockIssue) {
      quoteAbortRef.current?.abort();
      quoteSeqRef.current += 1;
      setQuote(null);
      setQuotedCartKey(null);
      setQuoteError(null);
      setIsQuoting(false);
      return;
    }
    void runServerQuote(cartItemsPayload, currentCartKey);
  }, [
    sesionAbierta,
    currentCartKey,
    cartCatalogPricingKey,
    hasCartStockIssue,
    uncertainOutcome,
    isSubmitting,
    cartItemsPayload,
    runServerQuote,
  ]);

  useEffect(() => {
    return () => {
      quoteAbortRef.current?.abort();
    };
  }, []);

  const normalizedMontoText = montoRecibidoInput.trim().replace(',', '.');
  const montoFormatValid = MONTO_USD_PATTERN.test(normalizedMontoText);
  const parsedMontoRecibido = montoFormatValid ? Number(normalizedMontoText) : null;
  const vueltoEstimado =
    medioPago === 'EFECTIVO' && parsedMontoRecibido !== null && totalVigente !== null
      ? Number((parsedMontoRecibido - totalVigente).toFixed(2))
      : null;
  const montoInsuficiente =
    medioPago === 'EFECTIVO' &&
    parsedMontoRecibido !== null &&
    totalVigente !== null &&
    parsedMontoRecibido < totalVigente;

  const trimmedReferencia = referenciaPagoInput.trim();
  const referenciaFormatInvalid =
    medioPago !== 'EFECTIVO' &&
    trimmedReferencia.length > 0 &&
    (trimmedReferencia.length < 3 ||
      trimmedReferencia.length > 80 ||
      containsControlChars(trimmedReferencia));

  const handleAddVariantToCart = (variante: VarianteItem) => {
    if (isFormLocked) return;
    setCheckoutError(null);
    setPriceChangeNotice(null);
    setLastConfirmedSale(null);

    if (!variante.activo || variante.stockDisponible <= 0) return;

    setCart((prev) => {
      const existing = prev.find((e) => e.varianteId === variante.id);
      if (existing) {
        if (existing.cantidad >= variante.stockDisponible) {
          setCheckoutError(
            `No puedes agregar más unidades de ${variante.sku}; el disponible actual es ${variante.stockDisponible}.`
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
    if (isFormLocked) return;
    setCheckoutError(null);
    setPriceChangeNotice(null);
    if (!Number.isInteger(nextQty) || nextQty < 1) return;

    const live = liveVariantById.get(varianteId);
    if (live && nextQty > live.stockDisponible) {
      setCheckoutError(
        `La cantidad para ${live.sku} no puede superar el stock disponible (${live.stockDisponible}).`
      );
      return;
    }

    setCart((prev) =>
      prev.map((e) => (e.varianteId === varianteId ? { ...e, cantidad: nextQty } : e))
    );
  };

  const handleRemoveFromCart = (varianteId: number) => {
    if (isFormLocked) return;
    setCheckoutError(null);
    setPriceChangeNotice(null);
    setCart((prev) => prev.filter((e) => e.varianteId !== varianteId));
  };

  const handleIdentificacionChange = (rawValue: string) => {
    if (isFormLocked) return;
    setIdentificacionInput(rawValue);
    setCheckoutError(null);
    setClientBannerMsg(null);
    setBuyerLookupError(null);
    setBuyerLimitWarning(false);
    setAwaitingConfirm(false);

    if (lookupDebounceRef.current !== null) {
      window.clearTimeout(lookupDebounceRef.current);
      lookupDebounceRef.current = null;
    }
    lookupAbortRef.current?.abort();
    lookupSeqRef.current += 1;

    const normalized = normalizeIdentificacion(rawValue);
    if (!normalized) {
      setSelectedCliente(null);
      setBuyerLookupStatus('consumidor_final');
      setNuevoClienteNombre('');
      setNuevoClienteTelefono('');
      return;
    }

    if (normalized === CONSUMIDOR_FINAL_IDENTIFICACION) {
      setSelectedCliente(null);
      setBuyerLookupStatus('consumidor_final_reservado');
      setNuevoClienteNombre('');
      setNuevoClienteTelefono('');
      return;
    }

    if (!canLookupIdentificacionInBackend(normalized)) {
      setSelectedCliente(null);
      setBuyerLookupStatus('formato_invalido');
      return;
    }

    if (
      selectedCliente &&
      normalizeIdentificacion(selectedCliente.identificacion) === normalized
    ) {
      setBuyerLookupStatus('encontrado');
      return;
    }

    setSelectedCliente(null);
    setBuyerLookupStatus('buscando');
    lookupDebounceRef.current = window.setTimeout(() => {
      lookupDebounceRef.current = null;
      void runExactClienteLookup(normalized);
    }, CLIENTE_LOOKUP_DEBOUNCE_MS);
  };

  const handleResetToConsumidorFinal = () => {
    if (isFormLocked) return;
    if (lookupDebounceRef.current !== null) {
      window.clearTimeout(lookupDebounceRef.current);
      lookupDebounceRef.current = null;
    }
    lookupAbortRef.current?.abort();
    lookupSeqRef.current += 1;
    setIdentificacionInput('');
    setSelectedCliente(null);
    setBuyerLookupStatus('consumidor_final');
    setBuyerLookupError(null);
    setBuyerLimitWarning(false);
    setNuevoClienteNombre('');
    setNuevoClienteTelefono('');
    setClientBannerMsg(null);
    setCheckoutError(null);
    setAwaitingConfirm(false);
  };

  const handleRetryClienteLookup = () => {
    if (isFormLocked) return;
    if (!canLookupIdentificacionInBackend(normalizedIdentificacion)) return;
    void runExactClienteLookup(normalizedIdentificacion);
  };

  const handleSelectMedioPago = (nextMedio: MedioPago) => {
    if (isFormLocked || nextMedio === medioPago) return;
    setCheckoutError(null);
    setAwaitingConfirm(false);
    setMedioPago(nextMedio);
    if (nextMedio === 'EFECTIVO') {
      setReferenciaPagoInput('');
    } else {
      setMontoRecibidoInput('');
    }
  };

  const handleResolveUncertainAndReset = () => {
    if (isSubmitting) return;
    if (lookupDebounceRef.current !== null) {
      window.clearTimeout(lookupDebounceRef.current);
      lookupDebounceRef.current = null;
    }
    lookupAbortRef.current?.abort();
    lookupSeqRef.current += 1;

    setUncertainOutcome(false);
    setAwaitingConfirm(false);
    setCheckoutError(null);
    setPriceChangeNotice(null);
    setClientBannerMsg(null);
    setCart([]);
    setQuote(null);
    setQuotedCartKey(null);
    setQuoteError(null);
    setMedioPago('EFECTIVO');
    setMontoRecibidoInput('');
    setReferenciaPagoInput('');
    setIdentificacionInput('');
    setSelectedCliente(null);
    setBuyerLookupStatus('consumidor_final');
    setBuyerLookupError(null);
    setBuyerLimitWarning(false);
    setNuevoClienteNombre('');
    setNuevoClienteTelefono('');
    setIdempotencyKey(generateIdempotencyKey());
    lastFingerprintRef.current = buildSaleFingerprint({
      items: [],
      medioPago: 'EFECTIVO',
      montoRecibidoText: '',
      referenciaPagoText: '',
      clienteId: null,
    });
    void Promise.all([refreshProductos(), refreshVentasCaja(), refreshCaja()]);
  };

  // Validacion local de formato para cliente NUEVO reutilizando ecuadorIdentification.ts
  const newBuyerFormatCheck = useMemo(() => {
    if (buyerLookupStatus !== 'no_encontrado') {
      return { valid: true, error: null as string | null, provinciaInfo: null as string | null };
    }
    return validateIdentificacionFormatoNuevoCliente(identificacionInput, tipoIdentificacion);
  }, [buyerLookupStatus, identificacionInput, tipoIdentificacion]);

  const pendingNewClienteValidation = useMemo(() => {
    if (buyerLookupStatus !== 'no_encontrado') return null;
    if (!newBuyerFormatCheck.valid) {
      return { error: newBuyerFormatCheck.error, payload: null as CrearClientePayload | null };
    }
    return validateClienteInput({
      identificacion: normalizedIdentificacion,
      nombreCompleto: nuevoClienteNombre,
      telefono: nuevoClienteTelefono,
    });
  }, [
    buyerLookupStatus,
    newBuyerFormatCheck,
    normalizedIdentificacion,
    nuevoClienteNombre,
    nuevoClienteTelefono,
  ]);

  const buyerBlockingReason = useMemo<string | null>(() => {
    if (
      buyerLookupStatus === 'consumidor_final' ||
      buyerLookupStatus === 'consumidor_final_reservado'
    ) {
      return null;
    }
    if (buyerLookupStatus === 'encontrado' && selectedCliente) {
      return null;
    }
    if (buyerLookupStatus === 'no_encontrado') {
      if (!newBuyerFormatCheck.valid) {
        return newBuyerFormatCheck.error;
      }
      if (!nuevoClienteNombre.trim()) {
        return 'Ingresa el nombre completo del cliente nuevo o limpia la identificación para Consumidor Final.';
      }
      return pendingNewClienteValidation?.error ?? null;
    }
    if (buyerLookupStatus === 'buscando') {
      return 'Espera a que finalice la búsqueda del comprador.';
    }
    if (buyerLookupStatus === 'formato_invalido') {
      return 'Identificación inválida (5 a 20 caracteres alfanuméricos o guiones sin espacios). Corrígela o déjala vacía para Consumidor Final.';
    }
    if (buyerLookupStatus === 'error') {
      return 'No se pudo verificar la identificación del comprador. Reintenta o limpia el campo para Consumidor Final.';
    }
    return 'Verifica los datos del comprador antes de confirmar.';
  }, [
    buyerLookupStatus,
    selectedCliente,
    newBuyerFormatCheck,
    nuevoClienteNombre,
    pendingNewClienteValidation,
  ]);

  const validateCheckout = (): {
    montoRecibido: number | null;
    referenciaPago: string | null;
    newClientePayload: CrearClientePayload | null;
    totalEsperado: number;
  } | null => {
    if (buyerBlockingReason) {
      setCheckoutError(buyerBlockingReason);
      return null;
    }
    if (enrichedCart.length === 0) {
      setCheckoutError('Agrega al menos un artículo al carrito antes de cobrar.');
      return null;
    }
    if (hasCartStockIssue) {
      setCheckoutError(
        'Revisa el carrito: hay artículos cuya cantidad supera el stock disponible o están inactivos.'
      );
      return null;
    }
    if (!quoteReady || quote === null || totalVigente === null) {
      setCheckoutError(
        isQuoting
          ? 'Espera a que se calculen los precios vigentes antes de cobrar.'
          : quoteError ??
              'No hay un cálculo vigente para el carrito actual. Actualiza antes de confirmar.'
      );
      return null;
    }

    const newClientePayload =
      buyerLookupStatus === 'no_encontrado'
        ? pendingNewClienteValidation?.payload ?? null
        : null;

    if (buyerLookupStatus === 'no_encontrado' && !newClientePayload) {
      setCheckoutError(
        pendingNewClienteValidation?.error ??
          'Completa el nombre del cliente nuevo antes de confirmar.'
      );
      return null;
    }

    if (medioPago === 'EFECTIVO') {
      if (!normalizedMontoText) {
        setCheckoutError('Ingresa el efectivo recibido del cliente.');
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
      if (parsedMontoRecibido < totalVigente) {
        setCheckoutError(
          `El efectivo recibido (${formatUsd(parsedMontoRecibido)}) es menor al total (${formatUsd(totalVigente)}).`
        );
        return null;
      }
      return {
        montoRecibido: Number(parsedMontoRecibido.toFixed(2)),
        referenciaPago: null,
        newClientePayload,
        totalEsperado: totalVigente,
      };
    }

    if (!trimmedReferencia) {
      setCheckoutError(
        medioPago === 'TRANSFERENCIA'
          ? 'Ingresa el N.º de comprobante o referencia bancaria (3 a 80 caracteres).'
          : 'Ingresa el número de autorización del datáfono (3 a 80 caracteres).'
      );
      return null;
    }
    if (trimmedReferencia.length < 3 || trimmedReferencia.length > 80) {
      setCheckoutError('La referencia de pago debe tener entre 3 y 80 caracteres.');
      return null;
    }
    if (containsControlChars(trimmedReferencia)) {
      setCheckoutError('La referencia de pago contiene caracteres no permitidos.');
      return null;
    }
    return {
      montoRecibido: null,
      referenciaPago: trimmedReferencia,
      newClientePayload,
      totalEsperado: totalVigente,
    };
  };

  const handleRequestConfirm = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitLockRef.current || isSubmitting) return;
    setCheckoutError(null);

    if (validateCheckout() === null) return;
    setPriceChangeNotice(null);
    setAwaitingConfirm(true);
  };

  const handleConfirmSale = async () => {
    if (submitLockRef.current || isSubmitting) return;
    setCheckoutError(null);

    const validated = validateCheckout();
    if (validated === null) {
      setAwaitingConfirm(false);
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);

    const itemsPayload = cart.map((entry) => ({
      varianteId: entry.varianteId,
      cantidad: entry.cantidad,
    }));
    const keyForThisAttempt = idempotencyKey;
    const expectedTotalForAttempt = validated.totalEsperado;

    try {
      const result = await executeUnifiedSaleSubmission(
        {
          existingCliente: buyerLookupStatus === 'encontrado' ? selectedCliente : null,
          newClientePayload: validated.newClientePayload,
          items: itemsPayload,
          medioPago,
          montoRecibido: validated.montoRecibido,
          referenciaPago: validated.referenciaPago,
          totalEsperado: expectedTotalForAttempt,
          idempotencyKey: keyForThisAttempt,
        },
        {
          registrarCliente,
          buscarClienteExacto: buscarClienteExactoPorIdentificacion,
          registrarVenta,
          onStageChange: setSubmitStage,
          onClienteResolved: (cliente, kind) => {
            setSelectedCliente(cliente);
            setBuyerLookupStatus('encontrado');
            setBuyerLimitWarning(false);
            setNuevoClienteNombre('');
            setNuevoClienteTelefono('');
            lastFingerprintRef.current = buildSaleFingerprint({
              items: itemsPayload,
              medioPago,
              montoRecibidoText: montoRecibidoInput,
              referenciaPagoText: referenciaPagoInput,
              clienteId: cliente.id,
              totalEsperado: expectedTotalForAttempt,
            });
            setClientBannerMsg(
              kind === 'created'
                ? `Cliente ${cliente.nombreCompleto} (${cliente.identificacion}) registrado.`
                : `Cliente ${cliente.nombreCompleto} (${cliente.identificacion}) recuperado automáticamente.`
            );
          },
        }
      );

      if (result.ok) {
        if (lookupDebounceRef.current !== null) {
          window.clearTimeout(lookupDebounceRef.current);
          lookupDebounceRef.current = null;
        }
        lookupAbortRef.current?.abort();
        lookupSeqRef.current += 1;
        quoteAbortRef.current?.abort();
        quoteSeqRef.current += 1;

        setLastConfirmedSale(result.venta);
        setCart([]);
        setQuote(null);
        setQuotedCartKey(null);
        setQuoteError(null);
        setPriceChangeNotice(null);
        setMedioPago('EFECTIVO');
        setMontoRecibidoInput('');
        setReferenciaPagoInput('');
        setIdentificacionInput('');
        setSelectedCliente(null);
        setBuyerLookupStatus('consumidor_final');
        setBuyerLookupError(null);
        setBuyerLimitWarning(false);
        setNuevoClienteNombre('');
        setNuevoClienteTelefono('');
        setClientBannerMsg(null);
        setAwaitingConfirm(false);
        setUncertainOutcome(false);
        setIdempotencyKey(generateIdempotencyKey());
        lastFingerprintRef.current = buildSaleFingerprint({
          items: [],
          medioPago: 'EFECTIVO',
          montoRecibidoText: '',
          referenciaPagoText: '',
          clienteId: null,
          totalEsperado: null,
        });

        await Promise.all([refreshProductos(), refreshVentasCaja(), refreshCaja()]);
        return;
      }

      if (result.unauthorized) {
        navigate('/login', { replace: true });
        return;
      }

      if (result.stage === 'cliente') {
        setAwaitingConfirm(false);
        if (result.unrecoverableDuplicate) {
          setCheckoutError(
            'La identificación ya existe en el directorio, pero no se pudo recuperar su registro. La venta no se registró; verifica e intenta nuevamente.'
          );
        } else {
          setCheckoutError(formatClienteError(result.error));
        }
        return;
      }

      if (result.uncertainOutcome) {
        setUncertainOutcome(true);
        setAwaitingConfirm(false);
        const clienteNota =
          result.resolvedCliente && result.clienteCreatedNow
            ? ` El cliente ${result.resolvedCliente.nombreCompleto} (${result.resolvedCliente.identificacion}) ya quedó guardado y se reutilizará si reintentas.`
            : '';
        setCheckoutError(`${formatVentaError(result.error)}${clienteNota}`);
        return;
      }

      if (isPriceChangedConflictError(result.error)) {
        setAwaitingConfirm(false);
        if (result.resolvedCliente && (result.clienteCreatedNow || result.clienteRecoveredOn409)) {
          setClientBannerMsg(
            `Cliente ${result.resolvedCliente.nombreCompleto} (${result.resolvedCliente.identificacion}) conservado tras actualizar precios.`
          );
        }
        setPriceChangeNotice({
          previousTotal: expectedTotalForAttempt,
          message: formatVentaError(result.error),
          isExternalPayment: medioPago !== 'EFECTIVO',
        });
        await Promise.all([
          refreshProductos(),
          runServerQuote(itemsPayload, currentCartKey),
        ]);
        return;
      }

      setAwaitingConfirm(false);
      if (result.resolvedCliente && (result.clienteCreatedNow || result.clienteRecoveredOn409)) {
        setClientBannerMsg(
          `Cliente ${result.resolvedCliente.nombreCompleto} (${result.resolvedCliente.identificacion}) conservado para este cobro.`
        );
      }
      setCheckoutError(formatVentaError(result.error));
      await refreshProductos();
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
      setSubmitStage('idle');
    }
  };

  const isSyncing = isRefreshingCaja || isRefreshingProductos;
  const canSubmitCheckout =
    !isSubmitting &&
    enrichedCart.length > 0 &&
    !hasCartStockIssue &&
    quoteReady &&
    !buyerBlockingReason &&
    !montoInsuficiente &&
    !referenciaFormatInvalid;

  return (
    <div className="panel-page pos-page-shell">
      {/* Encabezado compacto con pestanas Punto de venta / Ventas recientes */}
      <section className="panel-card pos-header-card">
        <div className="pos-header-top">
          <div className="pos-header-left">
            <h2>Nueva venta</h2>
            {sesionAbierta && (
              <div className="tab-bar pos-view-tabs" role="tablist" aria-label="Vistas de Nueva venta">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'pos'}
                  className={`tab-btn ${activeTab === 'pos' ? 'is-active' : ''}`}
                  onClick={() => setActiveTab('pos')}
                >
                  Punto de venta
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'recientes'}
                  className={`tab-btn ${activeTab === 'recientes' ? 'is-active' : ''}`}
                  onClick={() => setActiveTab('recientes')}
                >
                  Ventas recientes ({ventasCajaActual.length})
                </button>
              </div>
            )}
          </div>

          <div className="pos-header-meta">
            {sesionAbierta && (
              <span className="pill pill-success">Caja #{sesionAbierta.id} abierta</span>
            )}
            <span className="live-indicator" title="Actualización automática cada 5 segundos">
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
              Historial
            </Link>
          </div>
        </div>
      </section>

      {(cajaError || productosError) && (
        <div className="alert alert-error" role="alert">
          {cajaError || productosError}
        </div>
      )}

      {isLoadingCaja ? (
        <section className="panel-card">
          <p className="empty-state">Verificando estado de caja...</p>
        </section>
      ) : !sesionAbierta ? (
        <section className="panel-card caja-open-card" aria-labelledby="caja-requerida-titulo">
          <span className="pill pill-warning">Caja cerrada</span>
          <h2 id="caja-requerida-titulo">Abre tu caja antes de vender</h2>
          <p className="panel-description">
            Para registrar ventas y controlar el efectivo de tu turno, abre primero tu caja con el
            fondo inicial en USD.
          </p>
          <div className="action-row">
            <Link to="/cajero/mi-caja" className="btn btn-primary">
              Ir a Mi caja
            </Link>
            <Link to="/cajero" className="btn btn-outline">
              Inicio
            </Link>
          </div>
        </section>
      ) : activeTab === 'recientes' ? (
        /* =====================================================================
           PESTANA SECUNDARIA: VENTAS RECIENTES DEL TURNO
           ===================================================================== */
        <div className="pos-recent-stack">
          {recentReceiptVenta && (
            <VentaDetalleCard
              venta={recentReceiptVenta}
              onClose={() => setRecentReceiptVenta(null)}
              closeLabel="Cerrar"
            />
          )}

          <section className="panel-card" aria-labelledby="pos-ventas-turno-titulo">
            <div className="panel-header-row">
              <h2 id="pos-ventas-turno-titulo">
                Ventas del turno · Caja #{sesionAbierta.id}
              </h2>
              <div className="action-row">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setActiveTab('pos')}
                >
                  Volver a cobrar
                </button>
                <Link to="/cajero/historial" className="btn btn-outline btn-sm">
                  Historial completo
                </Link>
              </div>
            </div>

            {ventasCajaActual.length === 0 ? (
              <p className="empty-state">
                Todavía no hay ventas registradas en tu turno actual.
              </p>
            ) : (
              <div className="table-responsive">
                <table className="data-table pos-compact-table">
                  <thead>
                    <tr>
                      <th>Comprobante</th>
                      <th>Fecha</th>
                      <th>Cliente</th>
                      <th>Artículos</th>
                      <th>Medio</th>
                      <th className="text-right">Total</th>
                      <th>Cobro / Ref.</th>
                      <th className="text-right">Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ventasCajaActual.map((v) => {
                      const esCF =
                        v.clienteEsConsumidorFinal ||
                        v.clienteIdentificacion === CONSUMIDOR_FINAL_IDENTIFICACION;
                      return (
                        <tr key={v.id}>
                          <td>
                            <strong>{v.numeroComprobante}</strong>
                          </td>
                          <td className="nowrap-cell">{formatDateTime(v.fecha)}</td>
                          <td>
                            <strong>{v.clienteNombre}</strong>
                            {!esCF && (
                              <div className="table-subtext">
                                <code>{v.clienteIdentificacion}</code>
                              </div>
                            )}
                          </td>
                          <td>
                            {v.detalles
                              .map((d) => `${d.cantidad}× ${d.productoNombre}`)
                              .join(', ')}
                          </td>
                          <td>
                            <span className={getPaymentMethodPillClass(v.medioPago)}>
                              {getPaymentMethodLabel(v.medioPago)}
                            </span>
                          </td>
                          <td className="text-right">
                            <strong>{formatUsd(v.total)}</strong>
                          </td>
                          <td className="nowrap-cell">
                            {v.medioPago === 'EFECTIVO' ? (
                              <>
                                {v.montoRecibido !== null ? formatUsd(v.montoRecibido) : '—'} /{' '}
                                {v.vuelto !== null ? formatUsd(v.vuelto) : '—'}
                              </>
                            ) : v.referenciaPago ? (
                              <code className="ref-code-cell" title={v.referenciaPago}>
                                {v.referenciaPago}
                              </code>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="text-right">
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => setRecentReceiptVenta(v)}
                            >
                              Ver comprobante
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
      ) : (
        /* =====================================================================
           PESTANA PRINCIPAL: PUNTO DE VENTA (BUSCAR -> AGREGAR -> COBRAR)
           ===================================================================== */
        <>
          {lastConfirmedSale && (
            <VentaDetalleCard
              venta={lastConfirmedSale}
              title={`Venta registrada — ${lastConfirmedSale.numeroComprobante}`}
              isConfirmation
              onClose={() => setLastConfirmedSale(null)}
              closeLabel="Nueva venta"
            />
          )}

          <div className="pos-workspace">
            {/* COLUMNA IZQUIERDA: CATALOGO RAPIDO */}
            <section className="panel-card pos-catalog-panel" aria-labelledby="pos-catalogo-titulo">
              <div className="pos-panel-head">
                <h2 id="pos-catalogo-titulo">Catálogo</h2>
                <span className="table-subtext">
                  {productosFiltrados.length}{' '}
                  {productosFiltrados.length === 1 ? 'producto' : 'productos'}
                </span>
              </div>

              <div className="pos-search-bar">
                <div className="pos-search-wrap">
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
                    <path d="m21 21-4.3-4.3" />
                  </svg>
                  <input
                    type="search"
                    className="search-input pos-search-input"
                    placeholder="Buscar por nombre, SKU, categoría o presentación"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    aria-label="Buscar productos"
                  />
                </div>

                <select
                  className="select-input pos-cat-select"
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

                <label className="checkbox-row pos-stock-toggle">
                  <input
                    type="checkbox"
                    checked={soloConStock}
                    onChange={(e) => setSoloConStock(e.target.checked)}
                  />
                  <span>Con stock</span>
                </label>
              </div>

              {isLoadingProductos ? (
                <p className="empty-state">Cargando catálogo...</p>
              ) : productosFiltrados.length === 0 ? (
                <p className="empty-state">
                  No hay productos que coincidan con la búsqueda.
                </p>
              ) : (
                <div className="table-responsive pos-catalog-scroll">
                  <table className="data-table pos-compact-table">
                    <thead>
                      <tr>
                        <th>Producto</th>
                        <th>Presentación</th>
                        <th className="text-right">Precio</th>
                        <th className="text-right">Disp.</th>
                        <th className="text-right">Acción</th>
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
                                <div className="table-subtext">{prod.categoriaNombre}</div>
                              </td>
                              <td>
                                <span className="pill pill-warning">Sin precio</span>
                              </td>
                              <td className="text-right">—</td>
                              <td className="text-right">
                                <span className="stock-readonly stock-empty">—</span>
                              </td>
                              <td className="text-right">
                                <span className="table-subtext">No disponible</span>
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
                                <div className="pos-prod-name-row">
                                  <strong>{prod.nombre}</strong>
                                </div>
                                <div className="table-subtext">
                                  <code>{v.sku}</code> · {prod.categoriaNombre}
                                  {prod.cantidadMinimaMayorista !== null && (
                                    <span className="pos-wholesale-hint">
                                      {' '}
                                      · {formatMayoristaDesde(prod.cantidadMinimaMayorista)}
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td>
                                {kind === 'simple' ? (
                                  <span className="pill pill-simple">Simple</span>
                                ) : (
                                  <span>{v.atributo}</span>
                                )}
                              </td>
                              <td className="text-right">
                                <strong>{formatUsd(v.precioMinorista)}</strong>
                              </td>
                              <td className="text-right">
                                <span
                                  className={`stock-readonly ${
                                    v.stockDisponible > 0 ? 'stock-available' : 'stock-empty'
                                  }`}
                                >
                                  {v.stockDisponible}
                                </span>
                              </td>
                              <td className="text-right">
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm pos-add-btn"
                                  disabled={!canAdd || isFormLocked}
                                  onClick={() => handleAddVariantToCart(v)}
                                >
                                  {inCartQty > 0 ? `Agregar (${inCartQty})` : 'Agregar'}
                                </button>
                              </td>
                            </tr>
                          );
                        }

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
                              <div className="table-subtext">
                                {selectedVar ? (
                                  <>
                                    <code>{selectedVar.sku}</code> ·{' '}
                                  </>
                                ) : null}
                                {prod.categoriaNombre}
                                {prod.cantidadMinimaMayorista !== null && (
                                  <span className="pos-wholesale-hint">
                                    {' '}
                                    · {formatMayoristaDesde(prod.cantidadMinimaMayorista)}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td>
                              <select
                                className="select-input pos-variant-select"
                                value={selectedVar ? selectedVar.id : ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setSelectedVarianteByProduct((prev) => ({
                                    ...prev,
                                    [prod.id]: val ? Number(val) : '',
                                  }));
                                }}
                                aria-label={`Seleccionar presentación de ${prod.nombre}`}
                              >
                                <option value="">
                                  Opción ({variantesActivas.length})...
                                </option>
                                {variantesActivas.map((v) => (
                                  <option key={v.id} value={v.id}>
                                    {v.atributo} — {formatUsd(v.precioMinorista)} (Disp:{' '}
                                    {v.stockDisponible})
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="text-right">
                              {selectedVar ? (
                                <strong>{formatUsd(selectedVar.precioMinorista)}</strong>
                              ) : (
                                <span className="table-subtext">
                                  {formatPriceRange(variantesActivas.map((v) => v.precioMinorista))}
                                </span>
                              )}
                            </td>
                            <td className="text-right">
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
                            <td className="text-right">
                              <button
                                type="button"
                                className="btn btn-primary btn-sm pos-add-btn"
                                disabled={!canAdd || isFormLocked}
                                onClick={() => {
                                  if (selectedVar) handleAddVariantToCart(selectedVar);
                                }}
                              >
                                {!selectedVar
                                  ? 'Elegir'
                                  : inCartQty > 0
                                    ? `Agregar (${inCartQty})`
                                    : 'Agregar'}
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

            {/* COLUMNA DERECHA: CARRITO COMPACTO + TOTAL + COMPRADOR + PAGO */}
            <section
              className="panel-card pos-checkout-panel"
              aria-labelledby="pos-carrito-titulo"
            >
              {/* 1. Cabecera del carrito */}
              <div className="pos-panel-head">
                <div className="pos-cart-title-group">
                  <h2 id="pos-carrito-titulo">Carrito</h2>
                  {cart.length > 0 && (
                    <span className="table-subtext">
                      {formatArticulosResumen(cart.length, totalUnidadesCart)}
                    </span>
                  )}
                </div>
                {cart.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={isFormLocked}
                    onClick={() => {
                      setCart([]);
                      setQuote(null);
                      setQuotedCartKey(null);
                      setQuoteError(null);
                      setPriceChangeNotice(null);
                      setCheckoutError(null);
                      setAwaitingConfirm(false);
                    }}
                  >
                    Vaciar
                  </button>
                )}
              </div>

              {uncertainOutcome && (
                <div className="alert alert-warning ps-compact-alert" role="alert">
                  <strong>Resultado sin confirmar:</strong> No se recibió respuesta del servidor. La
                  edición queda bloqueada para evitar duplicados. Verifica el historial antes de
                  reintentar.
                  <div className="partial-actions">
                    <button
                      type="button"
                      className="inline-link-btn"
                      onClick={() => void Promise.all([refreshVentasCaja(), refreshProductos()])}
                    >
                      Actualizar ventas
                    </button>
                    <span>·</span>
                    <button
                      type="button"
                      className="inline-link-btn"
                      onClick={() => setActiveTab('recientes')}
                    >
                      Ver recientes
                    </button>
                    <span>·</span>
                    <button
                      type="button"
                      className="inline-link-btn"
                      onClick={handleResolveUncertainAndReset}
                      disabled={isSubmitting}
                    >
                      Ya verifiqué · Nueva venta
                    </button>
                  </div>
                </div>
              )}

              {priceChangeNotice && (
                <div className="alert alert-warning ps-compact-alert" role="alert">
                  <strong>Precios actualizados antes de confirmar:</strong>{' '}
                  {priceChangeNotice.message}
                  <div style={{ marginTop: '0.25rem' }}>
                    Anterior: <strong>{formatUsd(priceChangeNotice.previousTotal)}</strong>
                    {totalVigente !== null ? (
                      <>
                        {' '}
                        → Nuevo total: <strong>{formatUsd(totalVigente)}</strong>
                      </>
                    ) : (
                      ' · Calculando nuevo total...'
                    )}
                  </div>
                  {priceChangeNotice.isExternalPayment && (
                    <div style={{ marginTop: '0.25rem' }}>
                      <strong>Pago externo:</strong> Si el cliente ya pagó el importe anterior por
                      transferencia o tarjeta, concilia la diferencia antes de confirmar.
                    </div>
                  )}
                </div>
              )}

              {checkoutError && (
                <div className="alert alert-error ps-compact-alert" role="alert">
                  {checkoutError}
                </div>
              )}

              {quoteError && enrichedCart.length > 0 && !hasCartStockIssue && (
                <div className="alert alert-error ps-compact-alert" role="alert">
                  <strong>No se pudo calcular el total:</strong> {quoteError}{' '}
                  <button
                    type="button"
                    className="inline-link-btn"
                    disabled={isQuoting || isFormLocked}
                    onClick={() => void runServerQuote(cartItemsPayload, currentCartKey)}
                  >
                    Reintentar
                  </button>
                </div>
              )}

              {/* 2. Lista compacta de articulos con desplazamiento interno controlado */}
              {enrichedCart.length === 0 ? (
                <div className="empty-state pos-cart-empty">
                  Agrega productos desde el catálogo para cobrar.
                </div>
              ) : (
                <div className="pos-cart-scroll">
                  {enrichedCart.map((item) => (
                    <div
                      key={item.varianteId}
                      className={`pos-cart-row ${
                        item.exceedsStock || item.isInactive ? 'cart-item-error' : ''
                      }`}
                    >
                      <div className="pos-cart-row-top">
                        <div className="pos-cart-row-name">
                          <strong>{item.productoNombre}</strong>
                          {!isAtributoEstandar(item.atributo) && (
                            <span className="table-subtext"> · {item.atributo}</span>
                          )}
                          {item.tarifaAplicada && (
                            <span
                              className={`pill ps-pill-xs ${
                                item.tarifaAplicada === 'MAYORISTA' ? 'pill-info' : 'pill-muted'
                              }`}
                            >
                              {item.tarifaAplicada}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          className="pos-remove-btn"
                          aria-label={`Quitar ${item.productoNombre}`}
                          title="Quitar"
                          disabled={isFormLocked}
                          onClick={() => handleRemoveFromCart(item.varianteId)}
                        >
                          ✕
                        </button>
                      </div>

                      <div className="pos-cart-row-bottom">
                        <div className="qty-stepper">
                          <button
                            type="button"
                            className="btn btn-outline btn-sm pos-qty-btn"
                            aria-label={`Disminuir cantidad de ${item.productoNombre}`}
                            disabled={isFormLocked || item.cantidad <= 1}
                            onClick={() =>
                              handleUpdateCartQuantity(item.varianteId, item.cantidad - 1)
                            }
                          >
                            −
                          </button>
                          <input
                            type="number"
                            className="qty-input pos-qty-input"
                            min={1}
                            max={item.stockDisponible ?? undefined}
                            step={1}
                            value={item.cantidad}
                            disabled={isFormLocked}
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
                            className="btn btn-outline btn-sm pos-qty-btn"
                            aria-label={`Aumentar cantidad de ${item.productoNombre}`}
                            disabled={
                              isFormLocked ||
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

                        <div className="pos-cart-unit-price">
                          <span>{formatUsd(item.precioUnitarioAplicado)} c/u</span>
                          {item.tarifaAplicada === 'MAYORISTA' && item.ahorroMayorista > 0 && (
                            <span className="ps-text-paid">
                              {' '}
                              (−{formatUsd(item.ahorroMayorista)})
                            </span>
                          )}
                        </div>

                        <strong className="pos-cart-subtotal">
                          {quoteReady ? formatUsd(item.subtotal) : '—'}
                        </strong>
                      </div>

                      {item.cantidadMinimaMayorista !== null &&
                        item.cantidadTotalProducto !== null &&
                        item.tarifaAplicada !== 'MAYORISTA' && (
                          <div className="table-subtext">
                            {formatMayoristaDesde(item.cantidadMinimaMayorista)} (llevas{' '}
                            {formatUnidades(item.cantidadTotalProducto)})
                          </div>
                        )}
                      {item.exceedsStock && (
                        <div className="cart-item-warning">
                          Supera el disponible ({item.stockDisponible}).
                        </div>
                      )}
                      {item.isInactive && (
                        <div className="cart-item-warning">Variante inactiva.</div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* 3. Total cotizado siempre facil de localizar */}
              <div className="pos-total-strip">
                <div className="pos-total-main">
                  <div>
                    <span className="pos-total-label">Total a cobrar</span>
                    {cart.length > 0 && (
                      <div className="table-subtext">
                        {formatReferenciasYUnidades(cart.length, totalUnidadesCart)}
                      </div>
                    )}
                  </div>
                  <strong className="pos-total-amount">
                    {enrichedCart.length === 0
                      ? formatUsd(0)
                      : isQuoting
                        ? 'Calculando...'
                        : totalVigente !== null
                          ? formatUsd(totalVigente)
                          : '—'}
                  </strong>
                </div>

                {quoteReady && quote && quote.ahorroMayoristaTotal > 0 && (
                  <div className="pos-savings-row">
                    <span>Ahorro mayorista (minorista {formatUsd(quote.totalMinorista)})</span>
                    <strong>−{formatUsd(quote.ahorroMayoristaTotal)}</strong>
                  </div>
                )}
              </div>

              {/* 4. Comprador compacto con identificacion ecuatoriana */}
              <div className="pos-buyer-compact" aria-labelledby="pos-cliente-titulo">
                <div className="pos-buyer-top-row">
                  <span id="pos-cliente-titulo" className="pos-section-label">
                    Cliente
                  </span>
                  {identificacionInput.trim().length > 0 ? (
                    <button
                      type="button"
                      className="inline-link-btn pos-clear-buyer-btn"
                      disabled={isFormLocked}
                      onClick={handleResetToConsumidorFinal}
                    >
                      Usar Consumidor Final
                    </button>
                  ) : (
                    <span className="pill pill-muted">Consumidor Final</span>
                  )}
                </div>

                <div className="pos-buyer-id-grid">
                  <div className="form-group">
                    <label htmlFor="pos-buyer-tipo">Tipo</label>
                    <select
                      id="pos-buyer-tipo"
                      className="select-input"
                      value={tipoIdentificacion}
                      onChange={(e) => {
                        setTipoIdentificacion(e.target.value as TipoIdentificacionEc);
                        setCheckoutError(null);
                      }}
                      disabled={isFormLocked}
                    >
                      {TIPOS_IDENTIFICACION_EC.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.shortLabel}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-group">
                    <label htmlFor="pos-buyer-identificacion">
                      {tipoIdentificacionMeta.helperText} — Opcional
                    </label>
                    <input
                      id="pos-buyer-identificacion"
                      type="text"
                      maxLength={20}
                      placeholder="Vacío = Consumidor Final"
                      value={identificacionInput}
                      onChange={(e) => handleIdentificacionChange(e.target.value)}
                      onKeyDown={(e) => {
                        if (
                          e.key === 'Enter' &&
                          !isFormLocked &&
                          canLookupIdentificacionInBackend(normalizedIdentificacion)
                        ) {
                          e.preventDefault();
                          if (lookupDebounceRef.current !== null) {
                            window.clearTimeout(lookupDebounceRef.current);
                            lookupDebounceRef.current = null;
                          }
                          void runExactClienteLookup(normalizedIdentificacion);
                        }
                      }}
                      disabled={isFormLocked}
                      autoComplete="off"
                    />
                  </div>
                </div>

                {clientBannerMsg && (
                  <div className="alert alert-success ps-compact-alert" role="status">
                    {clientBannerMsg}
                  </div>
                )}

                {buyerLookupStatus === 'consumidor_final_reservado' && (
                  <p className="field-hint">
                    <code>{CONSUMIDOR_FINAL_IDENTIFICACION}</code> se registrará como Consumidor
                    Final.
                  </p>
                )}

                {buyerLookupStatus === 'formato_invalido' && (
                  <p className="field-hint ps-text-pending">
                    Ingresa entre 5 y 20 caracteres alfanuméricos o guiones sin espacios.
                  </p>
                )}

                {buyerLookupStatus === 'buscando' && (
                  <p className="field-hint">Buscando cliente...</p>
                )}

                {buyerLookupStatus === 'encontrado' && selectedCliente && (
                  <div className="alert alert-success ps-compact-alert" role="status">
                    <strong>{selectedCliente.nombreCompleto}</strong> (
                    <code>{selectedCliente.identificacion}</code>)
                    {selectedCliente.telefono ? ` · ${selectedCliente.telefono}` : ''}
                  </div>
                )}

                {buyerLookupStatus === 'error' && (
                  <div className="alert alert-error ps-compact-alert" role="alert">
                    {buyerLookupError ?? 'No se pudo verificar la identificación.'}{' '}
                    <button
                      type="button"
                      className="inline-link-btn"
                      disabled={isFormLocked}
                      onClick={handleRetryClienteLookup}
                    >
                      Reintentar
                    </button>
                  </div>
                )}

                {buyerLookupStatus === 'no_encontrado' && (
                  <div className="pos-new-buyer-box" role="region" aria-label="Cliente nuevo">
                    <div className="pos-new-buyer-head">
                      <span className="pill pill-warning">Cliente nuevo</span>
                      <span className="table-subtext">Se registrará al confirmar la venta</span>
                    </div>

                    {!newBuyerFormatCheck.valid && newBuyerFormatCheck.error && (
                      <div className="alert alert-warning ps-compact-alert" role="alert">
                        {newBuyerFormatCheck.error}
                      </div>
                    )}

                    {newBuyerFormatCheck.valid && newBuyerFormatCheck.provinciaInfo && (
                      <p className="field-hint ps-text-paid">
                        Prefijo {normalizedIdentificacion.slice(0, 2)} ·{' '}
                        {newBuyerFormatCheck.provinciaInfo}
                      </p>
                    )}

                    {buyerLimitWarning && (
                      <p className="field-hint ps-text-pending">
                        Límite de búsqueda alcanzado; si ya existe, se recuperará automáticamente al
                        confirmar.
                      </p>
                    )}

                    <div className="buyer-inline-fields">
                      <div className="form-group">
                        <label htmlFor="pos-new-buyer-nombre">Nombre completo *</label>
                        <input
                          id="pos-new-buyer-nombre"
                          type="text"
                          maxLength={150}
                          placeholder="Ej. María Quintero"
                          value={nuevoClienteNombre}
                          onChange={(e) => {
                            setNuevoClienteNombre(e.target.value);
                            setCheckoutError(null);
                            setAwaitingConfirm(false);
                          }}
                          disabled={isFormLocked}
                          autoComplete="off"
                          required
                        />
                      </div>

                      <div className="form-group">
                        <label htmlFor="pos-new-buyer-telefono">Teléfono (opcional)</label>
                        <input
                          id="pos-new-buyer-telefono"
                          type="tel"
                          maxLength={25}
                          placeholder="0991234567"
                          value={nuevoClienteTelefono}
                          onChange={(e) => {
                            setNuevoClienteTelefono(e.target.value);
                            setCheckoutError(null);
                            setAwaitingConfirm(false);
                          }}
                          disabled={isFormLocked}
                          autoComplete="off"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* 5. Medio de pago y boton principal de cobro */}
              <form onSubmit={handleRequestConfirm} className="pos-payment-form" noValidate>
                <div className="form-group">
                  <label id="pos-medio-pago-label">Medio de pago</label>
                  <div
                    className="pos-payment-grid"
                    role="radiogroup"
                    aria-labelledby="pos-medio-pago-label"
                  >
                    {MEDIOS_PAGO_OPCIONES.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={medioPago === opt.value}
                        className={`pos-pay-btn ${medioPago === opt.value ? 'is-selected' : ''}`}
                        disabled={isFormLocked}
                        onClick={() => handleSelectMedioPago(opt.value)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {medioPago === 'EFECTIVO' ? (
                  <div className="pos-cash-grid">
                    <div className="form-group">
                      <div className="pos-label-row">
                        <label htmlFor="pos-monto-recibido">Efectivo recibido (USD)</label>
                        {totalVigente !== null && totalVigente > 0 && (
                          <button
                            type="button"
                            className="inline-link-btn pos-exact-btn"
                            disabled={isFormLocked}
                            onClick={() => setMontoRecibidoInput(totalVigente.toFixed(2))}
                          >
                            Exacto
                          </button>
                        )}
                      </div>
                      <input
                        id="pos-monto-recibido"
                        type="text"
                        inputMode="decimal"
                        placeholder="0.00"
                        value={montoRecibidoInput}
                        onChange={(e) => {
                          setMontoRecibidoInput(e.target.value);
                          setAwaitingConfirm(false);
                        }}
                        disabled={isFormLocked || enrichedCart.length === 0}
                        required
                      />
                    </div>

                    <div className="form-group">
                      <label>Vuelto</label>
                      <div
                        className={`pos-vuelto-box ${montoInsuficiente ? 'is-insufficient' : ''}`}
                        aria-live="polite"
                      >
                        {montoInsuficiente && totalVigente !== null && parsedMontoRecibido !== null
                          ? `Faltan ${formatUsd(totalVigente - parsedMontoRecibido)}`
                          : vueltoEstimado !== null
                            ? formatUsd(vueltoEstimado)
                            : '—'}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="pos-external-pay-stack">
                    <div className="payment-verify-notice pos-verify-compact" role="note">
                      {medioPago === 'TRANSFERENCIA' ? (
                        <>
                          <strong>Verificación obligatoria:</strong> confirma que el dinero esté
                          acreditado en la cuenta bancaria del negocio por el total exacto. Una
                          captura de pantalla por sí sola no garantiza acreditación; no ingresa
                          efectivo en gaveta.
                        </>
                      ) : (
                        <>
                          <strong>Verificación obligatoria:</strong> confirma la aprobación del
                          cobro en el datáfono antes de registrar la venta. No ingresa efectivo en
                          gaveta.
                        </>
                      )}
                    </div>

                    <div className="form-group">
                      <div className="pos-label-row">
                        <label htmlFor="pos-referencia-pago">
                          {medioPago === 'TRANSFERENCIA'
                            ? 'N.º de comprobante o referencia bancaria'
                            : 'Referencia / autorización del datáfono'}
                        </label>
                        <span className="table-subtext">{trimmedReferencia.length}/80</span>
                      </div>
                      <input
                        id="pos-referencia-pago"
                        type="text"
                        maxLength={80}
                        placeholder={
                          medioPago === 'TRANSFERENCIA' ? 'Ej. 123456789' : 'Ej. AUTH-884921'
                        }
                        value={referenciaPagoInput}
                        onChange={(e) => {
                          setReferenciaPagoInput(e.target.value);
                          setAwaitingConfirm(false);
                        }}
                        disabled={isFormLocked || enrichedCart.length === 0}
                        autoComplete="off"
                        required
                      />
                    </div>

                    {referenciaFormatInvalid && (
                      <p className="field-hint text-danger" aria-live="polite">
                        Ingresa entre 3 y 80 caracteres válidos.
                      </p>
                    )}
                  </div>
                )}

                {buyerBlockingReason && enrichedCart.length > 0 && (
                  <div className="alert alert-warning ps-compact-alert" role="status">
                    {buyerBlockingReason}
                  </div>
                )}

                <button
                  type="submit"
                  className="btn btn-primary btn-full pos-cobrar-btn"
                  disabled={!canSubmitCheckout}
                >
                  {isQuoting
                    ? 'Calculando total...'
                    : uncertainOutcome
                      ? 'Reintentar venta'
                      : totalVigente !== null && enrichedCart.length > 0
                        ? `Cobrar ${formatUsd(totalVigente)}`
                        : 'Cobrar'}
                </button>
              </form>
            </section>
          </div>
        </>
      )}

      {/* =====================================================================
          MODAL COMPACTO DE CONFIRMACION EXPLICITA ANTES DE REGISTRAR LA VENTA
         ===================================================================== */}
      {awaitingConfirm && sesionAbierta && quoteReady && totalVigente !== null && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pos-confirm-modal-title"
          onClick={() => !isSubmitting && setAwaitingConfirm(false)}
        >
          <div className="modal-dialog ps-confirm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-title-group">
                <h2 id="pos-confirm-modal-title">Confirmar venta</h2>
                <p className="modal-subtitle">
                  Caja #{sesionAbierta.id} · {getPaymentMethodLabel(medioPago)}
                </p>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setAwaitingConfirm(false)}
                disabled={isSubmitting}
                aria-label="Cerrar confirmación de venta"
              >
                ×
              </button>
            </div>

            <div className="modal-body">
              <div className="ps-modal-summary-box">
                <div>
                  <strong>Cliente:</strong>{' '}
                  {buyerLookupStatus === 'no_encontrado' && pendingNewClienteValidation?.payload ? (
                    <>
                      {pendingNewClienteValidation.payload.nombreCompleto} (
                      <code>{pendingNewClienteValidation.payload.identificacion}</code>) · se
                      registrará al confirmar
                    </>
                  ) : buyerLookupStatus === 'encontrado' && selectedCliente ? (
                    <>
                      {selectedCliente.nombreCompleto} (<code>{selectedCliente.identificacion}</code>)
                    </>
                  ) : (
                    'Consumidor Final'
                  )}
                </div>

                <div>
                  <strong>
                    Artículos ({formatReferenciasYUnidades(enrichedCart.length, totalUnidadesCart)}):
                  </strong>
                  <ul className="ps-delivery-items-list">
                    {enrichedCart.map((item) => (
                      <li key={item.varianteId}>
                        {item.cantidad} × <strong>{item.productoNombre}</strong>
                        {!isAtributoEstandar(item.atributo) ? ` (${item.atributo})` : ''} ·{' '}
                        {item.tarifaAplicada ?? 'MINORISTA'} ({formatUsd(item.precioUnitarioAplicado)}
                        ) = <strong>{formatUsd(item.subtotal)}</strong>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="ps-modal-total-line">
                  <span>Total definitivo:</span>
                  <strong>{formatUsd(totalVigente)}</strong>
                </div>

                {quote && quote.ahorroMayoristaTotal > 0 && (
                  <div className="table-subtext ps-text-paid">
                    Incluye ahorro mayorista de {formatUsd(quote.ahorroMayoristaTotal)}.
                  </div>
                )}

                <div>
                  <strong>Medio de pago:</strong> {getPaymentMethodLabel(medioPago)}
                  {medioPago === 'EFECTIVO' && parsedMontoRecibido !== null ? (
                    <>
                      {' '}
                      · Recibido: <strong>{formatUsd(parsedMontoRecibido)}</strong> · Vuelto:{' '}
                      <strong>{formatUsd(vueltoEstimado ?? 0)}</strong>
                    </>
                  ) : (
                    <>
                      {' '}
                      · Ref.: <code>{trimmedReferencia}</code>
                    </>
                  )}
                </div>
              </div>

              <div className="ps-modal-actions">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setAwaitingConfirm(false)}
                  disabled={isSubmitting}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void handleConfirmSale()}
                  disabled={isSubmitting || !quoteReady}
                >
                  {isSubmitting ? (
                    <>
                      <span className="spinner" aria-hidden="true" />
                      <span>
                        {submitStage === 'cliente'
                          ? 'Registrando cliente...'
                          : 'Registrando venta...'}
                      </span>
                    </>
                  ) : (
                    'Confirmar venta'
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
