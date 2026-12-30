import { ApiError, apiRequest } from './apiClient';
import type {
  AbonoPlanSepareItem,
  CrearPlanSeparePayload,
  PlanSepareItem,
  PlanesSepareQueryParams,
  RegistrarAbonoPlanSeparePayload,
  RegistrarAbonoPlanSepareResponse,
} from '../types/planSepare';
import type { CotizacionVentaResponse, CotizarVentaPayload } from '../types/venta';

export function formatPlanSepareError(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.status) {
      case 0:
        return 'No se pudo conectar con el servidor. Verifica tu conexión y consulta los apartados registrados antes de reintentar.';
      case 400:
        return err.message || 'Verifica los datos ingresados del apartado o abono.';
      case 401:
        return 'Tu sesión ha expirado o no es válida. Inicia sesión nuevamente.';
      case 403:
        return err.message || 'No tienes permisos para operar el módulo Plan Separe.';
      case 404:
        return err.message || 'El apartado, cliente o artículo solicitado no fue encontrado.';
      case 409:
        return err.message || 'Conflicto al procesar el Plan Separe. Actualiza la información e intenta nuevamente.';
      case 502:
      case 503:
      case 504:
        return 'No se recibió confirmación definitiva del servidor. Consulta el listado o historial de abonos antes de volver a enviar.';
      default:
        return err.message || 'Ocurrió un error al procesar la operación de Plan Separe.';
    }
  }
  return 'Ocurrió un error inesperado al procesar la operación de Plan Separe.';
}

export async function cotizarPlanSepare(
  payload: CotizarVentaPayload,
  signal?: AbortSignal
): Promise<CotizacionVentaResponse> {
  return apiRequest<CotizacionVentaResponse>('/planes-separe/cotizar', {
    method: 'POST',
    body: payload,
    signal,
  });
}

export async function crearPlanSepare(
  payload: CrearPlanSeparePayload,
  idempotencyKey: string
): Promise<PlanSepareItem> {
  return apiRequest<PlanSepareItem>('/planes-separe', {
    method: 'POST',
    body: payload,
    headers: { 'Idempotency-Key': idempotencyKey },
  });
}

export async function listarPlanesSepare(
  params?: PlanesSepareQueryParams,
  signal?: AbortSignal
): Promise<PlanSepareItem[]> {
  const search = new URLSearchParams();
  if (params?.q && params.q.trim().length > 0) {
    search.set('q', params.q.trim());
  }
  if (params?.estado) {
    search.set('estado', params.estado);
  }
  if (params?.clienteId) {
    search.set('clienteId', String(params.clienteId));
  }
  if (params?.limite) {
    search.set('limite', String(params.limite));
  }
  const qs = search.toString();
  return apiRequest<PlanSepareItem[]>(`/planes-separe${qs ? `?${qs}` : ''}`, {
    method: 'GET',
    signal,
  });
}

export async function obtenerPlanSeparePorId(
  id: number,
  signal?: AbortSignal
): Promise<PlanSepareItem> {
  return apiRequest<PlanSepareItem>(`/planes-separe/${id}`, {
    method: 'GET',
    signal,
  });
}

export async function listarAbonosPlanSepare(
  id: number,
  signal?: AbortSignal
): Promise<AbonoPlanSepareItem[]> {
  return apiRequest<AbonoPlanSepareItem[]>(`/planes-separe/${id}/abonos`, {
    method: 'GET',
    signal,
  });
}

export async function registrarAbonoPlanSepare(
  planId: number,
  payload: RegistrarAbonoPlanSeparePayload,
  idempotencyKey: string
): Promise<RegistrarAbonoPlanSepareResponse> {
  return apiRequest<RegistrarAbonoPlanSepareResponse>(`/planes-separe/${planId}/abonos`, {
    method: 'POST',
    body: payload,
    headers: { 'Idempotency-Key': idempotencyKey },
  });
}

export async function entregarPlanSepare(planId: number): Promise<PlanSepareItem> {
  return apiRequest<PlanSepareItem>(`/planes-separe/${planId}/entregar`, {
    method: 'POST',
  });
}

