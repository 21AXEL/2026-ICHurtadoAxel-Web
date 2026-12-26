import { ApiError } from '../services/apiClient';
import type { ClienteItem, CrearClientePayload } from '../types/cliente';
import type {
  CotizacionVentaResponse,
  CrearVentaPayload,
  ItemVentaPayload,
  MedioPago,
  VentaItem,
} from '../types/venta';

export type SubmitStage = 'idle' | 'cliente' | 'venta';
export type ClienteResolutionKind = 'created' | 'recovered';

export interface FingerprintInput {
  items: ReadonlyArray<ItemVentaPayload>;
  medioPago: MedioPago;
  montoRecibidoText: string;
  referenciaPagoText: string;
  clienteId: number | null;
  pendingNewClienteIdentificacion?: string | null;
  totalEsperado?: number | null;
}

/**
 * Clave determinista del contenido del carrito (variantes ordenadas y cantidades)
 * para detectar si una cotizacion corresponde exactamente al carrito vigente.
 */
export function buildCartItemsKey(items: ReadonlyArray<ItemVentaPayload>): string {
  return [...items]
    .sort((a, b) => a.varianteId - b.varianteId)
    .map((item) => `${item.varianteId}:${item.cantidad}`)
    .join(';');
}

/**
 * Valida la entrada de cantidad minima mayorista en el catalogo del Gerente.
 * Vacio -> null (solo minorista); entero entre 2 y 100000 -> habilitado.
 */
export function parseCantidadMinimaMayorista(raw: string): {
  value: number | null;
  error: string | null;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { value: null, error: null };
  }
  if (!/^\d+$/.test(trimmed)) {
    return {
      value: null,
      error:
        'La cantidad mínima mayorista debe ser un número entero mayor o igual a 2 (sin decimales ni signos), o quedar vacía.',
    };
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 2) {
    return {
      value: null,
      error:
        'La cantidad mínima mayorista debe ser al menos 2 unidades, o quedar vacía para vender solo a precio minorista.',
    };
  }
  if (parsed > 100000) {
    return {
      value: null,
      error: 'La cantidad mínima mayorista no puede superar 100000 unidades.',
    };
  }
  return { value: parsed, error: null };
}

/**
 * Verifica que la cotizacion del servidor este vigente y corresponda exactamente al carrito actual.
 */
export function isQuoteValidForCart(params: {
  quote: CotizacionVentaResponse | null;
  quotedCartKey: string | null;
  currentCartKey: string;
  isQuoting: boolean;
  quoteError: string | null;
}): boolean {
  if (!params.currentCartKey) return false;
  if (params.isQuoting) return false;
  if (params.quoteError !== null) return false;
  if (params.quote === null) return false;
  return params.quotedCartKey === params.currentCartKey;
}

/**
 * Identifica si un error 409 del backend corresponde a precios o reglas mayoristas
 * actualizadas entre la cotizacion y la confirmacion de la venta.
 */
export function isPriceChangedConflictError(err: unknown): boolean {
  if (!(err instanceof ApiError) || err.status !== 409) {
    return false;
  }
  const msg = (err.message ?? '').toLowerCase();
  return (
    msg.includes('cotizado') ||
    msg.includes('tarifa mayorista') ||
    msg.includes('precios')
  );
}

/**
 * Huella determinista del intento de venta en el frontend para gestionar la rotacion
 * de Idempotency-Key antes de confirmar.
 */
export function buildSaleFingerprint(input: FingerprintInput): string {
  const sortedItems = buildCartItemsKey(input.items);
  const montoPart =
    input.medioPago === 'EFECTIVO'
      ? input.montoRecibidoText.trim().replace(',', '.')
      : '';
  const trimmedRef = input.referenciaPagoText.trim();
  const refPart =
    input.medioPago !== 'EFECTIVO' ? `${trimmedRef.length}:${trimmedRef}` : '';
  const buyerPart =
    input.clienteId !== null
      ? `ID:${input.clienteId}`
      : input.pendingNewClienteIdentificacion
        ? `NEW:${input.pendingNewClienteIdentificacion}`
        : 'CF';
  const totalPart =
    input.totalEsperado !== undefined && input.totalEsperado !== null
      ? input.totalEsperado.toFixed(2)
      : 'NONE';
  return `${sortedItems}|${input.medioPago}|AUTO|${montoPart}|${refPart}|${buyerPart}|${totalPart}`;
}

export interface UnifiedSaleSubmissionInput {
  existingCliente: ClienteItem | null;
  newClientePayload: CrearClientePayload | null;
  items: ItemVentaPayload[];
  medioPago: MedioPago;
  montoRecibido: number | null;
  referenciaPago: string | null;
  totalEsperado?: number | null;
  idempotencyKey: string;
}

export interface UnifiedSaleSubmissionDeps {
  registrarCliente: (payload: CrearClientePayload) => Promise<ClienteItem>;
  buscarClienteExacto: (
    identificacion: string
  ) => Promise<{ cliente: ClienteItem | null; limiteAlcanzado: boolean }>;
  registrarVenta: (payload: CrearVentaPayload, idempotencyKey?: string) => Promise<VentaItem>;
  onStageChange?: (stage: SubmitStage) => void;
  onClienteResolved?: (cliente: ClienteItem, kind: ClienteResolutionKind) => void;
}

export type UnifiedSaleSubmissionResult =
  | {
      ok: true;
      venta: VentaItem;
      resolvedCliente: ClienteItem | null;
      clienteCreatedNow: boolean;
      clienteRecoveredOn409: boolean;
    }
  | {
      ok: false;
      stage: 'cliente' | 'venta';
      error: unknown;
      unauthorized: boolean;
      uncertainOutcome: boolean;
      unrecoverableDuplicate: boolean;
      resolvedCliente: ClienteItem | null;
      clienteCreatedNow: boolean;
      clienteRecoveredOn409: boolean;
    };

/**
 * Orquesta dos peticiones HTTP independientes y secuenciales cuando el comprador es nuevo:
 * 1) POST /api/clientes (con recuperacion exacta ante 409 duplicado).
 * 2) POST /api/ventas usando el clienteId real devuelto por el servidor.
 *
 * No son una unica transaccion: si el cliente se guarda y luego falla la venta,
 * el cliente creado se conserva y se notifica inmediatamente para reutilizarlo sin duplicarlo.
 */
export async function executeUnifiedSaleSubmission(
  input: UnifiedSaleSubmissionInput,
  deps: UnifiedSaleSubmissionDeps
): Promise<UnifiedSaleSubmissionResult> {
  let resolvedCliente: ClienteItem | null = input.existingCliente;
  let clienteCreatedNow = false;
  let clienteRecoveredOn409 = false;

  // Paso 1: Si es cliente nuevo (no existe aun en el directorio), registrarlo primero
  if (resolvedCliente === null && input.newClientePayload !== null) {
    deps.onStageChange?.('cliente');
    try {
      const creado = await deps.registrarCliente(input.newClientePayload);
      resolvedCliente = creado;
      clienteCreatedNow = true;
      deps.onClienteResolved?.(creado, 'created');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        return {
          ok: false,
          stage: 'cliente',
          error: err,
          unauthorized: true,
          uncertainOutcome: false,
          unrecoverableDuplicate: false,
          resolvedCliente: null,
          clienteCreatedNow: false,
          clienteRecoveredOn409: false,
        };
      }

      if (err instanceof ApiError && err.status === 409) {
        // Reconsultar coincidencia exacta para recuperar cliente existente sin duplicar
        try {
          const { cliente } = await deps.buscarClienteExacto(
            input.newClientePayload.identificacion
          );
          if (cliente !== null) {
            resolvedCliente = cliente;
            clienteRecoveredOn409 = true;
            deps.onClienteResolved?.(cliente, 'recovered');
          } else {
            return {
              ok: false,
              stage: 'cliente',
              error: err,
              unauthorized: false,
              uncertainOutcome: false,
              unrecoverableDuplicate: true,
              resolvedCliente: null,
              clienteCreatedNow: false,
              clienteRecoveredOn409: false,
            };
          }
        } catch (lookupErr) {
          const isUnauth = lookupErr instanceof ApiError && lookupErr.status === 401;
          return {
            ok: false,
            stage: 'cliente',
            error: lookupErr,
            unauthorized: isUnauth,
            uncertainOutcome: false,
            unrecoverableDuplicate: !isUnauth,
            resolvedCliente: null,
            clienteCreatedNow: false,
            clienteRecoveredOn409: false,
          };
        }
      } else {
        return {
          ok: false,
          stage: 'cliente',
          error: err,
          unauthorized: false,
          uncertainOutcome: false,
          unrecoverableDuplicate: false,
          resolvedCliente: null,
          clienteCreatedNow: false,
          clienteRecoveredOn409: false,
        };
      }
    }
  }

  // Paso 2: Ejecutar POST /api/ventas con tarifa AUTO, clienteId definitivo y totalEsperado cotizado
  deps.onStageChange?.('venta');
  const totalEsperadoPart =
    input.totalEsperado !== undefined && input.totalEsperado !== null
      ? { totalEsperado: input.totalEsperado }
      : {};
  const salePayload: CrearVentaPayload =
    input.medioPago === 'EFECTIVO'
      ? {
          items: input.items,
          medioPago: 'EFECTIVO',
          tarifa: 'AUTO',
          montoRecibido: input.montoRecibido ?? undefined,
          ...(resolvedCliente !== null ? { clienteId: resolvedCliente.id } : {}),
          ...totalEsperadoPart,
        }
      : {
          items: input.items,
          medioPago: input.medioPago,
          tarifa: 'AUTO',
          referenciaPago: input.referenciaPago ?? undefined,
          ...(resolvedCliente !== null ? { clienteId: resolvedCliente.id } : {}),
          ...totalEsperadoPart,
        };

  try {
    const venta = await deps.registrarVenta(salePayload, input.idempotencyKey);
    return {
      ok: true,
      venta,
      resolvedCliente,
      clienteCreatedNow,
      clienteRecoveredOn409,
    };
  } catch (saleErr) {
    const unauthorized = saleErr instanceof ApiError && saleErr.status === 401;
    const uncertainOutcome =
      saleErr instanceof ApiError && (saleErr.status === 0 || saleErr.status >= 500);
    return {
      ok: false,
      stage: 'venta',
      error: saleErr,
      unauthorized,
      uncertainOutcome,
      unrecoverableDuplicate: false,
      resolvedCliente,
      clienteCreatedNow,
      clienteRecoveredOn409,
    };
  }
}

