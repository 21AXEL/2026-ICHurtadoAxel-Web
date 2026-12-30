import { ApiError } from '../services/apiClient';
import type { ClienteItem, CrearClientePayload } from '../types/cliente';
import type {
  CrearPlanSeparePayload,
  EstadoPlanSepare,
  PlanSepareItem,
  RegistrarAbonoPlanSeparePayload,
  RegistrarAbonoPlanSepareResponse,
} from '../types/planSepare';
import type { ItemVentaPayload, MedioPago } from '../types/venta';
import { buildCartItemsKey, type ClienteResolutionKind } from './checkoutFlow';
import { containsControlChars } from './paymentMethods';

const MONTO_USD_PATTERN = /^\d{1,10}(\.\d{1,2})?$/;

export function generatePlanSepareIdempotencyKey(prefix: 'ps' | 'abn'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  const rand = Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  return `${prefix}-${Date.now()}-${rand}`;
}

export function isUncertainNetworkOutcome(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    (err.status === 0 || err.status === 502 || err.status === 503 || err.status === 504)
  );
}

export function getEstadoPlanLabel(estado: EstadoPlanSepare): string {
  switch (estado) {
    case 'ACTIVO':
      return 'Activo (con saldo)';
    case 'PAGADO':
      return 'Pagado · Listo para entrega';
    case 'ENTREGADO':
      return 'Entregado';
    case 'CANCELADO':
      return 'Cancelado';
    case 'VENCIDO':
      return 'Vencido';
  }
}

export function getEstadoPlanShortLabel(estado: EstadoPlanSepare): string {
  switch (estado) {
    case 'ACTIVO':
      return 'ACTIVO';
    case 'PAGADO':
      return 'PAGADO';
    case 'ENTREGADO':
      return 'ENTREGADO';
    case 'CANCELADO':
      return 'CANCELADO';
    case 'VENCIDO':
      return 'VENCIDO';
  }
}

export function getEstadoPlanPillClass(estado: EstadoPlanSepare): string {
  switch (estado) {
    case 'ACTIVO':
      return 'pill pill-warning';
    case 'PAGADO':
      return 'pill pill-info';
    case 'ENTREGADO':
      return 'pill pill-success';
    case 'CANCELADO':
    case 'VENCIDO':
      return 'pill pill-muted';
  }
}

export function canRegisterAbono(
  plan: PlanSepareItem | null,
  cajaAbierta: boolean
): boolean {
  return (
    plan !== null &&
    plan.estado === 'ACTIVO' &&
    plan.saldoPendiente > 0 &&
    cajaAbierta
  );
}

export function canDeliverPlan(plan: PlanSepareItem | null): boolean {
  return (
    plan !== null &&
    plan.estado === 'PAGADO' &&
    plan.listoParaEntrega &&
    plan.completamentePagado &&
    plan.saldoPendiente === 0
  );
}

export interface PlanSepareFingerprintInput {
  clienteId: number | null;
  pendingNewClienteIdentificacion?: string | null;
  items: ReadonlyArray<ItemVentaPayload>;
  totalEsperado: number | null;
  observacion: string;
}

export function buildPlanSepareFingerprint(input: PlanSepareFingerprintInput): string {
  const buyerPart =
    input.clienteId !== null
      ? `ID:${input.clienteId}`
      : input.pendingNewClienteIdentificacion
        ? `NEW:${input.pendingNewClienteIdentificacion}`
        : 'NONE';
  const itemsPart = buildCartItemsKey(input.items);
  const totalPart =
    input.totalEsperado !== null ? input.totalEsperado.toFixed(2) : 'NONE';
  const obsTrimmed = input.observacion.trim();
  const obsPart = obsTrimmed ? `${obsTrimmed.length}:${obsTrimmed}` : 'NONE';
  return `ps|${buyerPart}|${itemsPart}|${totalPart}|${obsPart}`;
}

export interface AbonoFingerprintInput {
  planId: number;
  montoText: string;
  medioPago: MedioPago;
  montoRecibidoText: string;
  referenciaPagoText: string;
}

export function buildAbonoFingerprint(input: AbonoFingerprintInput): string {
  const montoNorm = input.montoText.trim().replace(',', '.');
  const recibidoNorm =
    input.medioPago === 'EFECTIVO'
      ? input.montoRecibidoText.trim().replace(',', '.')
      : '';
  const refTrimmed = input.referenciaPagoText.trim();
  const refPart =
    input.medioPago !== 'EFECTIVO' ? `${refTrimmed.length}:${refTrimmed}` : '';
  return `abn|${input.planId}|${montoNorm}|${input.medioPago}|${recibidoNorm}|${refPart}`;
}

export interface AbonoValidationResult {
  error: string | null;
  payload: RegistrarAbonoPlanSeparePayload | null;
  vueltoEstimado: number | null;
}

export function validateAbonoFormInput(params: {
  montoText: string;
  saldoPendiente: number;
  medioPago: MedioPago;
  montoRecibidoText: string;
  referenciaPagoText: string;
}): AbonoValidationResult {
  const montoNorm = params.montoText.trim().replace(',', '.');
  if (!montoNorm) {
    return { error: 'Ingresa el monto del abono.', payload: null, vueltoEstimado: null };
  }
  if (!MONTO_USD_PATTERN.test(montoNorm)) {
    return {
      error: 'El monto del abono debe ser un valor numérico válido con máximo 2 decimales.',
      payload: null,
      vueltoEstimado: null,
    };
  }
  const monto = Number(montoNorm);
  if (!Number.isFinite(monto) || monto <= 0) {
    return {
      error: 'El monto del abono debe ser mayor a $0.00.',
      payload: null,
      vueltoEstimado: null,
    };
  }
  const saldoRedondeado = Number(params.saldoPendiente.toFixed(2));
  if (monto > saldoRedondeado + 0.0001) {
    return {
      error: `El abono ($${monto.toFixed(2)}) no puede superar el saldo pendiente actual ($${saldoRedondeado.toFixed(2)}).`,
      payload: null,
      vueltoEstimado: null,
    };
  }

  if (params.medioPago === 'EFECTIVO') {
    const recNorm = params.montoRecibidoText.trim().replace(',', '.');
    if (!recNorm) {
      return {
        error: 'Ingresa el efectivo recibido del cliente para calcular el vuelto.',
        payload: null,
        vueltoEstimado: null,
      };
    }
    if (!MONTO_USD_PATTERN.test(recNorm)) {
      return {
        error: 'El efectivo recibido debe ser un valor numérico válido con máximo 2 decimales.',
        payload: null,
        vueltoEstimado: null,
      };
    }
    const montoRecibido = Number(recNorm);
    if (!Number.isFinite(montoRecibido) || montoRecibido < monto) {
      return {
        error: `El efectivo recibido ($${Number.isFinite(montoRecibido) ? montoRecibido.toFixed(2) : '0.00'}) no cubre el abono ($${monto.toFixed(2)}).`,
        payload: null,
        vueltoEstimado: null,
      };
    }
    const vuelto = Number((montoRecibido - monto).toFixed(2));
    return {
      error: null,
      payload: {
        monto: Number(monto.toFixed(2)),
        medioPago: 'EFECTIVO',
        montoRecibido: Number(montoRecibido.toFixed(2)),
      },
      vueltoEstimado: vuelto,
    };
  }

  const refTrimmed = params.referenciaPagoText.trim();
  if (!refTrimmed) {
    return {
      error:
        params.medioPago === 'TRANSFERENCIA'
          ? 'Ingresa el número de comprobante o referencia de la transferencia bancaria.'
          : 'Ingresa el número de autorización o comprobante del datáfono.',
      payload: null,
      vueltoEstimado: null,
    };
  }
  if (containsControlChars(refTrimmed)) {
    return {
      error: 'La referencia de pago contiene caracteres no permitidos.',
      payload: null,
      vueltoEstimado: null,
    };
  }
  if (refTrimmed.length < 3 || refTrimmed.length > 80) {
    return {
      error: 'La referencia de pago debe tener entre 3 y 80 caracteres.',
      payload: null,
      vueltoEstimado: null,
    };
  }

  return {
    error: null,
    payload: {
      monto: Number(monto.toFixed(2)),
      medioPago: params.medioPago,
      referenciaPago: refTrimmed,
    },
    vueltoEstimado: null,
  };
}

export type PlanSubmitStage = 'idle' | 'cliente' | 'plan';

export interface PlanCreationInput {
  existingCliente: ClienteItem | null;
  newClientePayload: CrearClientePayload | null;
  items: ItemVentaPayload[];
  totalEsperado: number | null;
  observacion: string;
  idempotencyKey: string;
}

export interface PlanCreationDeps {
  registrarCliente: (payload: CrearClientePayload) => Promise<ClienteItem>;
  buscarClienteExacto: (
    identificacion: string
  ) => Promise<{ cliente: ClienteItem | null; limiteAlcanzado: boolean }>;
  crearPlanSepare: (
    payload: CrearPlanSeparePayload,
    idempotencyKey: string
  ) => Promise<PlanSepareItem>;
  onStageChange?: (stage: PlanSubmitStage) => void;
  onClienteResolved?: (cliente: ClienteItem, kind: ClienteResolutionKind) => void;
}

export type PlanCreationResult =
  | {
      ok: true;
      plan: PlanSepareItem;
      resolvedCliente: ClienteItem;
      clienteCreatedNow: boolean;
      clienteRecoveredOn409: boolean;
    }
  | {
      ok: false;
      stage: 'cliente' | 'plan';
      error: unknown;
      resolvedCliente: ClienteItem | null;
      clienteCreatedNow: boolean;
      uncertainOutcome: boolean;
      unrecoverableDuplicate: boolean;
    };

/**
 * Orquesta de forma secuencial y segura la creacion del Plan Separe:
 * 1) Exige cliente registrado (si es nuevo, lo crea en POST /api/clientes con recuperacion 409).
 * 2) Envia POST /api/planes-separe con tarifa AUTO, totalEsperado e Idempotency-Key persistente.
 * Nunca realiza reintentos automaticos ante fallos ambiguos.
 */
export async function executePlanSepareCreation(
  input: PlanCreationInput,
  deps: PlanCreationDeps
): Promise<PlanCreationResult> {
  let resolvedCliente: ClienteItem | null = input.existingCliente;
  let clienteCreatedNow = false;
  let clienteRecoveredOn409 = false;

  if (resolvedCliente !== null && resolvedCliente.esConsumidorFinal) {
    return {
      ok: false,
      stage: 'cliente',
      error: new ApiError(
        400,
        'El Plan Separe requiere un cliente registrado con identificación; no se permite Consumidor Final.'
      ),
      resolvedCliente: null,
      clienteCreatedNow: false,
      uncertainOutcome: false,
      unrecoverableDuplicate: false,
    };
  }

  if (resolvedCliente === null) {
    if (input.newClientePayload === null) {
      return {
        ok: false,
        stage: 'cliente',
        error: new ApiError(
          400,
          'Debes identificar o registrar un cliente antes de crear un Plan Separe.'
        ),
        resolvedCliente: null,
        clienteCreatedNow: false,
        uncertainOutcome: false,
        unrecoverableDuplicate: false,
      };
    }

    deps.onStageChange?.('cliente');
    try {
      const created = await deps.registrarCliente(input.newClientePayload);
      resolvedCliente = created;
      clienteCreatedNow = true;
      deps.onClienteResolved?.(created, 'created');
    } catch (cliErr) {
      if (cliErr instanceof ApiError && cliErr.status === 409) {
        try {
          const lookup = await deps.buscarClienteExacto(input.newClientePayload.identificacion);
          if (lookup.cliente && !lookup.cliente.esConsumidorFinal) {
            resolvedCliente = lookup.cliente;
            clienteRecoveredOn409 = true;
            deps.onClienteResolved?.(lookup.cliente, 'recovered');
          } else {
            return {
              ok: false,
              stage: 'cliente',
              error: new ApiError(
                409,
                `La identificación ${input.newClientePayload.identificacion} ya está registrada, pero no fue posible recuperar el cliente automáticamente. Búscalo en el módulo Clientes e intenta nuevamente.`
              ),
              resolvedCliente: null,
              clienteCreatedNow: false,
              uncertainOutcome: false,
              unrecoverableDuplicate: true,
            };
          }
        } catch (lookupErr) {
          return {
            ok: false,
            stage: 'cliente',
            error: lookupErr,
            resolvedCliente: null,
            clienteCreatedNow: false,
            uncertainOutcome: false,
            unrecoverableDuplicate: true,
          };
        }
      } else {
        return {
          ok: false,
          stage: 'cliente',
          error: cliErr,
          resolvedCliente: null,
          clienteCreatedNow: false,
          uncertainOutcome: false,
          unrecoverableDuplicate: false,
        };
      }
    }
  }

  deps.onStageChange?.('plan');

  const trimmedObs = input.observacion.trim();
  const payload: CrearPlanSeparePayload = {
    clienteId: resolvedCliente.id,
    items: input.items,
    tarifa: 'AUTO',
    ...(input.totalEsperado !== null ? { totalEsperado: input.totalEsperado } : {}),
    ...(trimmedObs.length > 0 ? { observacion: trimmedObs } : {}),
  };

  try {
    const plan = await deps.crearPlanSepare(payload, input.idempotencyKey);
    return {
      ok: true,
      plan,
      resolvedCliente,
      clienteCreatedNow,
      clienteRecoveredOn409,
    };
  } catch (planErr) {
    return {
      ok: false,
      stage: 'plan',
      error: planErr,
      resolvedCliente,
      clienteCreatedNow,
      uncertainOutcome: isUncertainNetworkOutcome(planErr),
      unrecoverableDuplicate: false,
    };
  }
}

export type AbonoSubmissionResult =
  | {
      ok: true;
      response: RegistrarAbonoPlanSepareResponse;
    }
  | {
      ok: false;
      error: unknown;
      uncertainOutcome: boolean;
    };

export async function executeAbonoSubmission(
  params: {
    planId: number;
    payload: RegistrarAbonoPlanSeparePayload;
    idempotencyKey: string;
  },
  registrarAbono: (
    planId: number,
    payload: RegistrarAbonoPlanSeparePayload,
    idempotencyKey: string
  ) => Promise<RegistrarAbonoPlanSepareResponse>
): Promise<AbonoSubmissionResult> {
  try {
    const response = await registrarAbono(
      params.planId,
      params.payload,
      params.idempotencyKey
    );
    return { ok: true, response };
  } catch (err) {
    return {
      ok: false,
      error: err,
      uncertainOutcome: isUncertainNetworkOutcome(err),
    };
  }
}

