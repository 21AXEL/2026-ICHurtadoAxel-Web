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
  isIdentificacionFormatoValido,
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

const MONTO_USD_PATTERN = /^\d{1,10}(\.\d{1,2})?$/;
const CLIENTE_LOOKUP_DEBOUNCE_MS = 350;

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

  // 4. Datos del comprador: identificacion rapida por cedula/RUC/pasaporte o Consumidor Final
  const [identificacionInput, setIdentificacionInput] = useState('');
  const [buyerLookupStatus, setBuyerLookupStatus] =
    useState<BuyerLookupStatus>('consumidor_final');
  const [selectedCliente, setSelectedCliente] = useState<ClienteItem | null>(null);
  const [buyerLookupError, setBuyerLookupError] = useState<string | null>(null);
  const [buyerLimitWarning, setBuyerLimitWarning] = useState(false);

  // Datos temporales del comprador nuevo (se registra solo al confirmar la venta)
  const [nuevoClienteNombre, setNuevoClienteNombre] = useState('');
  const [nuevoClienteTelefono, setNuevoClienteTelefono] = useState('');
  const [clientBannerMsg, setClientBannerMsg] = useState<string | null>(null);

  const lookupSeqRef = useRef(0);
  const lookupAbortRef = useRef<AbortController | null>(null);
  const lookupDebounceRef = useRef<number | null>(null);

  const sesionAbierta = estadoActual?.tieneCajaAbierta ? estadoActual.sesion : null;
  const normalizedIdentificacion = normalizeIdentificacion(identificacionInput);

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
        if (seq !== lookupSeqRef.current) {
          return;
        }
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
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        if (seq !== lookupSeqRef.current) {
          return;
        }
        if (err instanceof ApiError && err.status === 401) {
          navigate('/login', { replace: true });
          return;
        }
        // Nunca interpretar un error de red/servidor como cliente inexistente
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

  // 5. Carrito, cotizacion real del servidor y cobro (EFECTIVO, TRANSFERENCIA o TARJETA; tarifa AUTO)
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

  // Clave de idempotencia vinculada exactamente al contenido actual del intento de venta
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

  // Firma de precios y reglas mayoristas vigentes del catalogo en vivo para re-cotizar si el Gerente los edita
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

  // Huella logica del intento de venta actual: incluye carrito, medio de pago, monto/referencia,
  // comprador y totalEsperado cotizado. Durante isSubmitting o uncertainOutcome NUNCA rotar la clave.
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
    if (uncertainOutcome || isSubmitting) {
      return;
    }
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

  // Carrito enriquecido con existencias en vivo y precios/tarifas reales provenientes de POST /api/ventas/cotizar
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
        if (seq !== quoteSeqRef.current) {
          return;
        }
        setQuote(result);
        setQuotedCartKey(targetCartKey);
        setQuoteError(null);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        if (seq !== quoteSeqRef.current) {
          return;
        }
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

  // Re-cotizar automaticamente al cambiar carrito o cuando se actualizan precios/reglas en catalogo
  useEffect(() => {
    if (uncertainOutcome || isSubmitting) {
      return;
    }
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
    if (isFormLocked) return;
    setCheckoutError(null);
    setPriceChangeNotice(null);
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

    if (!isIdentificacionFormatoValido(normalized)) {
      setSelectedCliente(null);
      setBuyerLookupStatus('formato_invalido');
      return;
    }

    // Si ya coincide exactamente con el cliente cargado (p. ej. cambio solo de espacios), conservarlo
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
    if (!isIdentificacionFormatoValido(normalizedIdentificacion)) return;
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
    const nextKey = generateIdempotencyKey();
    setIdempotencyKey(nextKey);
    lastFingerprintRef.current = buildSaleFingerprint({
      items: [],
      medioPago: 'EFECTIVO',
      montoRecibidoText: '',
      referenciaPagoText: '',
      clienteId: null,
    });
    void Promise.all([refreshProductos(), refreshVentasCaja(), refreshCaja()]);
  };

  // Validacion en tiempo real de los datos del comprador nuevo cuando la identificacion no existe
  const pendingNewClienteValidation = useMemo(() => {
    if (buyerLookupStatus !== 'no_encontrado') {
      return null;
    }
    return validateClienteInput({
      identificacion: normalizedIdentificacion,
      nombreCompleto: nuevoClienteNombre,
      telefono: nuevoClienteTelefono,
    });
  }, [buyerLookupStatus, normalizedIdentificacion, nuevoClienteNombre, nuevoClienteTelefono]);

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
      if (!nuevoClienteNombre.trim()) {
        return 'Ingresa el nombre completo del cliente nuevo (se registrará automáticamente al confirmar la venta) o limpia la identificación para vender como Consumidor Final.';
      }
      return pendingNewClienteValidation?.error ?? null;
    }
    if (buyerLookupStatus === 'buscando') {
      return 'Espera a que finalice la búsqueda del comprador antes de confirmar la venta.';
    }
    if (buyerLookupStatus === 'formato_invalido') {
      return 'La identificación ingresada no es válida (5 a 20 caracteres alfanuméricos o guiones, sin espacios). Corrígela o déjala vacía para vender como Consumidor Final.';
    }
    if (buyerLookupStatus === 'error') {
      return 'No se pudo verificar la identificación del comprador en el servidor. Reintenta la búsqueda o limpia el campo para vender como Consumidor Final.';
    }
    return 'Verifica los datos del comprador antes de confirmar la venta.';
  }, [buyerLookupStatus, selectedCliente, nuevoClienteNombre, pendingNewClienteValidation]);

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
      setCheckoutError('Agrega al menos un producto al carrito antes de cobrar.');
      return null;
    }
    if (hasCartStockIssue) {
      setCheckoutError(
        'Revisa el carrito: hay artículos cuya cantidad supera el stock disponible actual o están inactivos.'
      );
      return null;
    }
    if (!quoteReady || quote === null || totalVigente === null) {
      setCheckoutError(
        isQuoting
          ? 'Espera a que el servidor termine de cotizar los precios vigentes antes de cobrar.'
          : quoteError ??
              'No hay una cotización vigente del servidor para el carrito actual. Actualiza la cotización antes de confirmar.'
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
      if (parsedMontoRecibido < totalVigente) {
        setCheckoutError(
          `El efectivo recibido (${formatUsd(parsedMontoRecibido)}) es inferior al total cotizado vigente (${formatUsd(totalVigente)}).`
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
          ? 'Ingresa el N.º de comprobante o referencia bancaria (de 3 a 80 caracteres).'
          : 'Ingresa el número de autorización o comprobante del datáfono (de 3 a 80 caracteres).'
      );
      return null;
    }
    if (trimmedReferencia.length < 3 || trimmedReferencia.length > 80) {
      setCheckoutError('La referencia de pago debe tener entre 3 y 80 caracteres.');
      return null;
    }
    if (containsControlChars(trimmedReferencia)) {
      setCheckoutError('La referencia de pago no puede contener saltos de línea ni caracteres de control.');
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
    // Candado sincronico + estado React para impedir doble envio de cliente y/o venta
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
            // Persistir clienteId de inmediato y sincronizar la huella sin rotar keyForThisAttempt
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
                ? `Cliente ${cliente.nombreCompleto} (${cliente.identificacion}) registrado en el directorio.`
                : `El cliente ${cliente.nombreCompleto} (${cliente.identificacion}) ya existía y fue recuperado automáticamente.`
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

      // Fallo al registrar/recuperar el cliente -> NO se ejecuto POST /api/ventas
      if (result.stage === 'cliente') {
        setAwaitingConfirm(false);
        if (result.unrecoverableDuplicate) {
          setCheckoutError(
            'La identificación ya existe en el directorio, pero no se pudo recuperar de forma fiable su registro. La venta no se registró; verifica la identificación e intenta nuevamente.'
          );
        } else {
          setCheckoutError(formatClienteError(result.error));
        }
        return;
      }

      // Fallo ambiguo de red o 5xx en POST /api/ventas -> conservar clienteId, conservar Idempotency-Key y bloquear cambios
      if (result.uncertainOutcome) {
        setUncertainOutcome(true);
        setAwaitingConfirm(false);
        const clienteNota =
          result.resolvedCliente && result.clienteCreatedNow
            ? ` El cliente ${result.resolvedCliente.nombreCompleto} (${result.resolvedCliente.identificacion}) ya quedó guardado y se reutilizará si decides reintentar.`
            : '';
        setCheckoutError(`${formatVentaError(result.error)}${clienteNota}`);
        return;
      }

      // Conflicto 409 por cambio de precios o minimo mayorista entre cotizacion y confirmacion:
      // NO borrar carrito ni cliente, re-cotizar y exigir nueva revision y confirmacion explicita.
      if (isPriceChangedConflictError(result.error)) {
        setAwaitingConfirm(false);
        if (result.resolvedCliente && (result.clienteCreatedNow || result.clienteRecoveredOn409)) {
          setClientBannerMsg(
            `Cliente ${result.resolvedCliente.nombreCompleto} (${result.resolvedCliente.identificacion}) conservado y listo para reutilizar tras revisar el nuevo total.`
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

      // Error definitivo en POST /api/ventas (400/404/409): conservar cliente registrado, carrito y datos de pago
      setAwaitingConfirm(false);
      if (result.resolvedCliente && (result.clienteCreatedNow || result.clienteRecoveredOn409)) {
        setClientBannerMsg(
          `Cliente ${result.resolvedCliente.nombreCompleto} (${result.resolvedCliente.identificacion}) conservado y listo para reutilizar en este cobro.`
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

  return (
    <div className="panel-page">
      <div className="page-header-row">
        <div className="page-header">
          <span className="pill pill-cashier">Cajero · Punto de venta</span>
          <h2>Nueva venta</h2>
          <p className="welcome-subtitle">
            Registra ventas presenciales en efectivo, transferencia o tarjeta. El servidor cotiza y
            aplica automáticamente tarifas minoristas o mayoristas por producto, validando precios,
            total, vuelto y descuento de stock de forma atómica.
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
                    Tarifas automáticas por producto · Stock disponible actualizado en vivo.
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
                                {prod.cantidadMinimaMayorista !== null && (
                                  <div className="cell-subtext">
                                    <span className="pill pill-info">
                                      May. {formatUsd(v.precioMayorista)} desde{' '}
                                      {prod.cantidadMinimaMayorista} u.
                                    </span>
                                  </div>
                                )}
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
                                  disabled={!canAdd || isFormLocked}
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
                              {prod.cantidadMinimaMayorista !== null && (
                                <div className="cell-subtext">
                                  <span className="pill pill-info">
                                    Mayorista desde {prod.cantidadMinimaMayorista} u.
                                    {selectedVar
                                      ? ` (${formatUsd(selectedVar.precioMayorista)})`
                                      : ''}
                                  </span>
                                </div>
                              )}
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
                                disabled={!canAdd || isFormLocked}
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

            {/* Columna derecha: Carrito y cobro */}
            <section className="panel-card" aria-labelledby="pos-carrito-titulo">
              <div className="panel-header-row">
                <div>
                  <h2 id="pos-carrito-titulo">Carrito y cobro</h2>
                  <div className="modal-meta-row" style={{ marginTop: '0.3rem' }}>
                    <span className="pill pill-info">
                      {quoteReady && quote?.contieneTarifaMayorista
                        ? 'Tarifa: AUTO (incluye MAYORISTA)'
                        : 'Tarifa: AUTO (servidor)'}
                    </span>
                    <span className={getPaymentMethodPillClass(medioPago)}>
                      Pago: {medioPago}
                    </span>
                  </div>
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
                <div className="alert alert-warning" role="alert">
                  <strong>Resultado incierto de la operación:</strong> No se recibió confirmación
                  del servidor y no se realizó ningún reintento automático. La edición del carrito,
                  del medio de pago y del cliente queda bloqueada temporalmente para evitar crear
                  una segunda venta por error. Consulta el historial primero; si no se registró,
                  puedes reintentar con la misma clave de idempotencia persistente.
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
                    <span>·</span>
                    <button
                      type="button"
                      className="inline-link-btn"
                      onClick={handleResolveUncertainAndReset}
                      disabled={isSubmitting}
                    >
                      Ya verifiqué el historial · Iniciar nueva venta
                    </button>
                  </div>
                </div>
              )}

              {/* Seccion compacta: Datos del comprador */}
              <div className="buyer-section" aria-labelledby="pos-cliente-titulo">
                <div className="buyer-section-header">
                  <div>
                    <h3 id="pos-cliente-titulo" className="buyer-section-title">
                      Datos del comprador
                    </h3>
                    <span className="field-hint">
                      Deja el campo vacío para vender como Consumidor Final o ingresa una
                      identificación para buscar o registrar al cliente sin perder tu carrito.
                    </span>
                  </div>
                  {identificacionInput.trim().length > 0 && (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={isFormLocked}
                      onClick={handleResetToConsumidorFinal}
                    >
                      Usar Consumidor Final
                    </button>
                  )}
                </div>

                <div className="field-group">
                  <label htmlFor="pos-buyer-identificacion">
                    Identificación (cédula, RUC o pasaporte) — Opcional
                  </label>
                  <input
                    id="pos-buyer-identificacion"
                    type="text"
                    maxLength={20}
                    placeholder="Ej. 0801234567 (vacío = Consumidor Final)"
                    value={identificacionInput}
                    onChange={(e) => handleIdentificacionChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        e.key === 'Enter' &&
                        !isFormLocked &&
                        isIdentificacionFormatoValido(normalizedIdentificacion) &&
                        normalizedIdentificacion !== CONSUMIDOR_FINAL_IDENTIFICACION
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

                {clientBannerMsg && (
                  <div className="alert alert-success" role="status">
                    {clientBannerMsg}
                  </div>
                )}

                {buyerLookupStatus === 'consumidor_final' && (
                  <div className="buyer-selected-box buyer-cf-box">
                    <div>
                      <strong>Consumidor Final</strong>
                      <div className="cell-subtext">
                        Venta presencial sin identificación específica de cliente.
                      </div>
                    </div>
                    <span className="pill pill-muted">Predeterminado</span>
                  </div>
                )}

                {buyerLookupStatus === 'consumidor_final_reservado' && (
                  <div className="buyer-selected-box buyer-cf-box">
                    <div>
                      <strong>Consumidor Final</strong>
                      <div className="cell-subtext">
                        La identificación <code>{CONSUMIDOR_FINAL_IDENTIFICACION}</code> está
                        reservada para Consumidor Final y se aplicará automáticamente al cobrar.
                      </div>
                    </div>
                    <span className="pill pill-muted">Consumidor Final</span>
                  </div>
                )}

                {buyerLookupStatus === 'formato_invalido' && (
                  <div className="diff-preview-box diff-preview-neutral" role="status">
                    Ingresa entre 5 y 20 caracteres alfanuméricos o guiones (sin espacios) para
                    buscar al comprador, o deja el campo vacío para Consumidor Final.
                  </div>
                )}

                {buyerLookupStatus === 'buscando' && (
                  <div className="buyer-status-row" role="status" aria-live="polite">
                    <span className="spinner spinner-dark" aria-hidden="true" />
                    <span>
                      Buscando cliente con identificación{' '}
                      <code>{normalizedIdentificacion}</code>...
                    </span>
                  </div>
                )}

                {buyerLookupStatus === 'encontrado' && selectedCliente && (
                  <div className="buyer-selected-box buyer-found-box" role="status">
                    <div>
                      <div className="modal-meta-row" style={{ marginBottom: '0.2rem' }}>
                        <span className="pill pill-success">Cliente encontrado</span>
                      </div>
                      <strong>{selectedCliente.nombreCompleto}</strong>
                      <div className="cell-subtext">
                        ID: <code>{selectedCliente.identificacion}</code>
                        {selectedCliente.telefono ? ` · Tel: ${selectedCliente.telefono}` : ''}
                      </div>
                    </div>
                  </div>
                )}

                {buyerLookupStatus === 'error' && (
                  <div className="alert alert-error" role="alert">
                    <div>
                      <strong>Error al consultar el comprador:</strong>{' '}
                      {buyerLookupError ??
                        'No se pudo verificar la identificación en el servidor.'}
                    </div>
                    <div className="partial-actions">
                      <button
                        type="button"
                        className="inline-link-btn"
                        disabled={isFormLocked}
                        onClick={handleRetryClienteLookup}
                      >
                        Reintentar búsqueda
                      </button>
                      <span>·</span>
                      <button
                        type="button"
                        className="inline-link-btn"
                        disabled={isFormLocked}
                        onClick={handleResetToConsumidorFinal}
                      >
                        Continuar como Consumidor Final
                      </button>
                    </div>
                  </div>
                )}

                {buyerLookupStatus === 'no_encontrado' && (
                  <div className="buyer-inline-register" role="region" aria-label="Datos del cliente nuevo">
                    <div className="modal-meta-row">
                      <span className="pill pill-warning">Cliente no registrado</span>
                      <span className="cell-subtext-inline">
                        ID: <code>{normalizedIdentificacion}</code> · Se registrará al confirmar la
                        venta
                      </span>
                    </div>

                    {buyerLimitWarning && (
                      <div className="diff-preview-box diff-preview-negative" role="status">
                        La consulta devolvió el máximo de coincidencias posibles; si este cliente
                        ya existiera, al confirmar se impedirá duplicarlo y se intentará recuperar
                        su registro exacto.
                      </div>
                    )}

                    <div className="buyer-inline-fields">
                      <div className="field-group">
                        <label htmlFor="pos-new-buyer-nombre">Nombre completo *</label>
                        <input
                          id="pos-new-buyer-nombre"
                          type="text"
                          maxLength={150}
                          placeholder="Ej. María Elena Quintero"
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

                      <div className="field-group">
                        <label htmlFor="pos-new-buyer-telefono">Teléfono (opcional)</label>
                        <input
                          id="pos-new-buyer-telefono"
                          type="tel"
                          maxLength={25}
                          placeholder="Ej. 0991234567"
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

              {priceChangeNotice && (
                <div className="alert alert-warning" role="alert">
                  <strong>Precios o tarifa mayorista actualizados antes de confirmar:</strong>{' '}
                  {priceChangeNotice.message}
                  <div style={{ marginTop: '0.35rem' }}>
                    Total cotizado anterior:{' '}
                    <strong>{formatUsd(priceChangeNotice.previousTotal)}</strong>
                    {totalVigente !== null ? (
                      <>
                        {' '}
                        → Nuevo total vigente: <strong>{formatUsd(totalVigente)}</strong>.
                      </>
                    ) : (
                      ' · Obteniendo nueva cotización vigente...'
                    )}
                  </div>
                  {priceChangeNotice.isExternalPayment && (
                    <div style={{ marginTop: '0.35rem' }}>
                      <strong>Importante (pago externo):</strong> Si el cliente ya realizó el pago
                      por transferencia o tarjeta por el importe anterior, concilia primero la
                      diferencia antes de confirmar una nueva operación.
                    </div>
                  )}
                  <div style={{ marginTop: '0.3rem' }}>
                    No se registró ninguna venta ni se modificó el inventario. Revisa el nuevo total
                    y confirma explícitamente cuando estés lista.
                  </div>
                </div>
              )}

              {checkoutError && (
                <div className="alert alert-error" role="alert">
                  {checkoutError}
                </div>
              )}

              {quoteError && enrichedCart.length > 0 && !hasCartStockIssue && (
                <div className="alert alert-error" role="alert">
                  <strong>No se pudo cotizar el carrito:</strong> {quoteError}
                  <div className="partial-actions">
                    <button
                      type="button"
                      className="inline-link-btn"
                      disabled={isQuoting || isFormLocked}
                      onClick={() => void runServerQuote(cartItemsPayload, currentCartKey)}
                    >
                      Reintentar cotización
                    </button>
                  </div>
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
                        <div className="modal-meta-row" style={{ marginBottom: '0.2rem' }}>
                          <strong>{item.productoNombre}</strong>
                          {item.tarifaAplicada && (
                            <span
                              className={`pill ${
                                item.tarifaAplicada === 'MAYORISTA'
                                  ? 'pill-info'
                                  : 'pill-muted'
                              }`}
                            >
                              {item.tarifaAplicada}
                            </span>
                          )}
                        </div>
                        <div className="cell-subtext">
                          <code>{item.sku}</code> ·{' '}
                          {isAtributoEstandar(item.atributo) ? 'Estándar' : item.atributo} ·{' '}
                          <strong>{formatUsd(item.precioUnitarioAplicado)} c/u</strong>
                          {item.tarifaAplicada === 'MAYORISTA' && item.ahorroMayorista > 0 && (
                            <>
                              {' '}
                              · Ahorro: <strong>{formatUsd(item.ahorroMayorista)}</strong>
                            </>
                          )}
                        </div>
                        {item.cantidadMinimaMayorista !== null &&
                          item.cantidadTotalProducto !== null && (
                            <div className="cell-subtext">
                              {item.tarifaAplicada === 'MAYORISTA'
                                ? `Mayorista aplicado (${item.cantidadTotalProducto} u. del producto · mín. ${item.cantidadMinimaMayorista})`
                                : `Mayorista desde ${item.cantidadMinimaMayorista} u. del producto (llevas ${item.cantidadTotalProducto})`}
                            </div>
                          )}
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
                            disabled={isFormLocked || item.cantidad <= 1}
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
                            className="btn btn-outline btn-sm"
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

                        <strong className="cart-line-subtotal">
                          {quoteReady ? formatUsd(item.subtotal) : '—'}
                        </strong>

                        <button
                          type="button"
                          className="modal-close-btn"
                          aria-label={`Quitar ${item.productoNombre} del carrito`}
                          title="Quitar artículo"
                          disabled={isFormLocked}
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
                    <span>Total cotizado vigente (servidor)</span>
                    <strong className="caja-amount-highlight">
                      {enrichedCart.length === 0
                        ? formatUsd(0)
                        : isQuoting
                          ? 'Cotizando...'
                          : totalVigente !== null
                            ? formatUsd(totalVigente)
                            : '—'}
                    </strong>
                  </div>
                  {quoteReady && quote && quote.ahorroMayoristaTotal > 0 && (
                    <div className="diff-preview-box diff-preview-positive">
                      <div className="diff-preview-row">
                        <span>
                          Ahorro mayorista aplicado (minorista {formatUsd(quote.totalMinorista)}):
                        </span>
                        <strong>−{formatUsd(quote.ahorroMayoristaTotal)}</strong>
                      </div>
                    </div>
                  )}
                  <span className="field-hint">
                    El servidor aplica automáticamente tarifa minorista o mayorista por producto y
                    valida que los precios no cambien al confirmar. Un solo medio de pago por venta.
                  </span>
                </div>

                {/* Selector claro de medio de pago */}
                <div className="field-group">
                  <label id="pos-medio-pago-label">Medio de pago</label>
                  <div
                    className="payment-mode-toggle"
                    role="radiogroup"
                    aria-labelledby="pos-medio-pago-label"
                  >
                    {MEDIOS_PAGO_OPCIONES.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={medioPago === opt.value}
                        className={`payment-mode-btn ${
                          medioPago === opt.value ? 'is-selected' : ''
                        }`}
                        disabled={isFormLocked}
                        onClick={() => handleSelectMedioPago(opt.value)}
                      >
                        <strong>{opt.label}</strong>
                        <small>{opt.shortDesc}</small>
                      </button>
                    ))}
                  </div>
                </div>

                {medioPago === 'EFECTIVO' ? (
                  <>
                    <div className="field-group">
                      <div className="panel-header-row" style={{ alignItems: 'center' }}>
                        <label htmlFor="pos-monto-recibido">Efectivo recibido (USD)</label>
                        {totalVigente !== null && totalVigente > 0 && (
                          <button
                            type="button"
                            className="inline-link-btn"
                            disabled={isFormLocked}
                            onClick={() => setMontoRecibidoInput(totalVigente.toFixed(2))}
                          >
                            Monto exacto ({formatUsd(totalVigente)})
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
                        disabled={isFormLocked || enrichedCart.length === 0}
                        required
                      />
                    </div>

                    {totalVigente !== null && parsedMontoRecibido !== null && (
                      <div
                        className={`diff-preview-box ${
                          montoInsuficiente ? 'diff-preview-danger' : 'diff-preview-positive'
                        }`}
                        aria-live="polite"
                      >
                        {montoInsuficiente ? (
                          <p>
                            <strong>Efectivo insuficiente:</strong> Faltan{' '}
                            <strong>{formatUsd(totalVigente - parsedMontoRecibido)}</strong> para
                            cubrir el total cotizado vigente.
                          </p>
                        ) : (
                          <div className="diff-preview-row">
                            <span>Vuelto estimado:</span>
                            <strong>{formatUsd(vueltoEstimado ?? 0)}</strong>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    {totalVigente !== null && (
                      <div className="diff-preview-box diff-preview-positive" role="status">
                        <div className="diff-preview-row">
                          <span>
                            {medioPago === 'TRANSFERENCIA'
                              ? 'Total exacto que debe acreditarse en la cuenta:'
                              : 'Total exacto a cobrar en el datáfono:'}
                          </span>
                          <strong>{formatUsd(totalVigente)}</strong>
                        </div>
                      </div>
                    )}

                    <div className="payment-verify-notice" role="note">
                      {medioPago === 'TRANSFERENCIA' ? (
                        <>
                          <strong>Verificación obligatoria:</strong> Antes de registrar la venta,
                          verifica que el dinero esté acreditado en la cuenta bancaria del negocio
                          y que el importe recibido coincida con el total de la compra. Una captura
                          de pantalla por sí sola no garantiza la acreditación; el sistema registra
                          una transferencia confirmada externamente y no ingresa efectivo físico en
                          gaveta.
                        </>
                      ) : (
                        <>
                          <strong>Verificación obligatoria antes de registrar:</strong> confirma la
                          aprobación del cobro en el datáfono externo antes de completar la venta.
                          Este cobro se registra separado del efectivo físico de la gaveta.
                        </>
                      )}
                    </div>

                    <div className="field-group">
                      <div className="panel-header-row" style={{ alignItems: 'center' }}>
                        <label htmlFor="pos-referencia-pago">
                          {medioPago === 'TRANSFERENCIA'
                            ? 'N.º de comprobante o referencia bancaria'
                            : 'Referencia de autorización / comprobante del datáfono'}
                        </label>
                        <span className="field-hint">{trimmedReferencia.length}/80</span>
                      </div>
                      <input
                        id="pos-referencia-pago"
                        type="text"
                        maxLength={80}
                        placeholder={
                          medioPago === 'TRANSFERENCIA'
                            ? 'Ej. 123456789'
                            : 'Ej. AUTH-884921-LOTE04'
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
                      <span className="field-hint">
                        {medioPago === 'TRANSFERENCIA'
                          ? 'Introduce el número de comprobante, referencia o código de operación proporcionado por el banco (3 a 80 caracteres; se conservan ceros iniciales y no se calcula vuelto).'
                          : 'Obligatoria: entre 3 y 80 caracteres. No se recibe efectivo ni se calcula vuelto.'}
                      </span>
                    </div>

                    {referenciaFormatInvalid && (
                      <div className="diff-preview-box diff-preview-danger" aria-live="polite">
                        La referencia debe tener entre 3 y 80 caracteres válidos sin saltos de
                        línea.
                      </div>
                    )}
                  </>
                )}

                {buyerBlockingReason && enrichedCart.length > 0 && (
                  <div className="diff-preview-box diff-preview-negative" role="status">
                    {buyerBlockingReason}
                  </div>
                )}

                {awaitingConfirm &&
                quoteReady &&
                totalVigente !== null &&
                !buyerBlockingReason &&
                ((medioPago === 'EFECTIVO' &&
                  parsedMontoRecibido !== null &&
                  !montoInsuficiente) ||
                  (medioPago !== 'EFECTIVO' &&
                    trimmedReferencia.length >= 3 &&
                    !referenciaFormatInvalid)) ? (
                  <div
                    className="confirm-action-box"
                    role="region"
                    aria-label="Confirmar cobro de venta"
                  >
                    <strong>
                      Confirmar cobro · {getPaymentMethodLabel(medioPago)}
                    </strong>
                    <p>
                      {buyerLookupStatus === 'no_encontrado' &&
                      pendingNewClienteValidation?.payload ? (
                        <>
                          <strong>Cliente nuevo: se registrará al confirmar la venta</strong> —{' '}
                          <strong>{pendingNewClienteValidation.payload.nombreCompleto}</strong> (
                          <code>{pendingNewClienteValidation.payload.identificacion}</code>
                          {pendingNewClienteValidation.payload.telefono
                            ? ` · Tel: ${pendingNewClienteValidation.payload.telefono}`
                            : ''}
                          )
                        </>
                      ) : (
                        <>
                          Cliente:{' '}
                          <strong>
                            {buyerLookupStatus === 'encontrado' && selectedCliente
                              ? `${selectedCliente.nombreCompleto} (${selectedCliente.identificacion})`
                              : 'Consumidor Final'}
                          </strong>
                        </>
                      )}{' '}
                      · Caja <strong>#{sesionAbierta.id}</strong> · Medio de pago:{' '}
                      <strong>{medioPago}</strong>
                    </p>
                    {buyerLookupStatus === 'no_encontrado' && (
                      <span className="field-hint">
                        Al confirmar, primero se registrará el cliente en el directorio y luego se
                        registrará la venta asociada a ese comprador (dos operaciones secuenciales).
                      </span>
                    )}
                    <ul className="confirm-items-list">
                      {enrichedCart.map((item) => (
                        <li key={item.varianteId}>
                          <strong>{item.cantidad}×</strong> {item.productoNombre}{' '}
                          (<code>{item.sku}</code>) ·{' '}
                          <strong>{item.tarifaAplicada ?? 'MINORISTA'}</strong> (
                          {formatUsd(item.precioUnitarioAplicado)} c/u) —{' '}
                          {formatUsd(item.subtotal)}
                        </li>
                      ))}
                    </ul>
                    <p>
                      Total cotizado:{' '}
                      <strong>{formatUsd(totalVigente)}</strong> (
                      {enrichedCart.reduce((s, i) => s + i.cantidad, 0)}{' '}
                      {enrichedCart.reduce((s, i) => s + i.cantidad, 0) === 1
                        ? 'unidad'
                        : 'unidades'}
                      )
                      {quote && quote.ahorroMayoristaTotal > 0 ? (
                        <>
                          {' '}
                          · Ahorro mayorista{' '}
                          <strong>{formatUsd(quote.ahorroMayoristaTotal)}</strong>
                        </>
                      ) : null}
                      {medioPago === 'EFECTIVO' && parsedMontoRecibido !== null ? (
                        <>
                          {' '}
                          · Recibido <strong>{formatUsd(parsedMontoRecibido)}</strong> · Vuelto
                          estimado <strong>{formatUsd(vueltoEstimado ?? 0)}</strong>
                        </>
                      ) : (
                        <>
                          {' '}
                          ·{' '}
                          {medioPago === 'TRANSFERENCIA'
                            ? 'N.º comprobante / ref.: '
                            : 'Referencia: '}
                          <code>{trimmedReferencia}</code>
                        </>
                      )}
                      .
                    </p>
                    <div className="action-row">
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
                      !quoteReady ||
                      Boolean(buyerBlockingReason) ||
                      montoInsuficiente ||
                      referenciaFormatInvalid
                    }
                  >
                    {isQuoting
                      ? 'Cotizando precios vigentes...'
                      : uncertainOutcome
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
                      <th>Cliente</th>
                      <th>Artículos</th>
                      <th>Medio de pago</th>
                      <th>Total</th>
                      <th>Cobro / Referencia</th>
                      <th>Acción</th>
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
                            <div className="cell-subtext">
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
                        <td>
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
                      );
                    })}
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

