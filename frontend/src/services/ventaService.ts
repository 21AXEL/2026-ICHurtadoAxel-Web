import { apiRequest } from './apiClient';
import type {
  CotizacionVentaResponse,
  CotizarVentaPayload,
  CrearVentaPayload,
  VentaItem,
  VentasSupervisionQueryParams,
} from '../types/venta';

export async function cotizarVenta(
  payload: CotizarVentaPayload,
  signal?: AbortSignal
): Promise<CotizacionVentaResponse> {
  return apiRequest<CotizacionVentaResponse>('/ventas/cotizar', {
    method: 'POST',
    body: payload,
    signal,
  });
}

export async function registrarVenta(
  payload: CrearVentaPayload,
  idempotencyKey?: string
): Promise<VentaItem> {
  return apiRequest<VentaItem>('/ventas', {
    method: 'POST',
    body: payload,
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
  });
}

export async function listarMisVentas(
  params?: { sesionCajaId?: number; limite?: number },
  signal?: AbortSignal
): Promise<VentaItem[]> {
  const search = new URLSearchParams();
  if (params?.sesionCajaId) {
    search.set('sesionCajaId', String(params.sesionCajaId));
  }
  if (params?.limite) {
    search.set('limite', String(params.limite));
  }
  const qs = search.toString();
  return apiRequest<VentaItem[]>(`/ventas/mias${qs ? `?${qs}` : ''}`, {
    method: 'GET',
    signal,
  });
}

export async function listarVentasMiCajaActual(
  limite?: number,
  signal?: AbortSignal
): Promise<VentaItem[]> {
  const qs = limite ? `?limite=${encodeURIComponent(String(limite))}` : '';
  return apiRequest<VentaItem[]>(`/ventas/mi-caja-actual${qs}`, {
    method: 'GET',
    signal,
  });
}

export async function listarVentasPorSesion(
  sesionCajaId: number,
  limite?: number,
  signal?: AbortSignal
): Promise<VentaItem[]> {
  const qs = limite ? `?limite=${encodeURIComponent(String(limite))}` : '';
  return apiRequest<VentaItem[]>(`/ventas/sesion/${sesionCajaId}${qs}`, {
    method: 'GET',
    signal,
  });
}

export async function listarVentasSupervision(
  params?: VentasSupervisionQueryParams,
  signal?: AbortSignal
): Promise<VentaItem[]> {
  const search = new URLSearchParams();
  if (params?.sesionCajaId) {
    search.set('sesionCajaId', String(params.sesionCajaId));
  }
  if (params?.usuarioId) {
    search.set('usuarioId', String(params.usuarioId));
  }
  if (params?.limite) {
    search.set('limite', String(params.limite));
  }
  const qs = search.toString();
  return apiRequest<VentaItem[]>(`/ventas${qs ? `?${qs}` : ''}`, {
    method: 'GET',
    signal,
  });
}

export async function obtenerVentaPorId(
  id: number,
  signal?: AbortSignal
): Promise<VentaItem> {
  return apiRequest<VentaItem>(`/ventas/${id}`, {
    method: 'GET',
    signal,
  });
}

