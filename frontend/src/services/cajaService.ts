import { apiRequest } from './apiClient';
import type {
  AbrirCajaPayload,
  CerrarCajaPayload,
  DetalleSesionCaja,
  EstadoCajaActual,
  SesionCajaItem,
  SesionesSupervisionQueryParams,
} from '../types/caja';

export async function abrirCaja(payload: AbrirCajaPayload): Promise<SesionCajaItem> {
  return apiRequest<SesionCajaItem>('/caja/abrir', {
    method: 'POST',
    body: payload,
  });
}

export async function obtenerCajaActual(signal?: AbortSignal): Promise<EstadoCajaActual> {
  return apiRequest<EstadoCajaActual>('/caja/actual', {
    method: 'GET',
    signal,
  });
}

export async function obtenerResumenCajaActual(signal?: AbortSignal): Promise<DetalleSesionCaja> {
  return apiRequest<DetalleSesionCaja>('/caja/actual/resumen', {
    method: 'GET',
    signal,
  });
}

export async function cerrarCaja(payload: CerrarCajaPayload): Promise<DetalleSesionCaja> {
  return apiRequest<DetalleSesionCaja>('/caja/cerrar', {
    method: 'POST',
    body: payload,
  });
}

export async function listarMisSesionesCaja(
  limite?: number,
  signal?: AbortSignal
): Promise<SesionCajaItem[]> {
  const query = limite ? `?limite=${encodeURIComponent(String(limite))}` : '';
  return apiRequest<SesionCajaItem[]>(`/caja/mis-sesiones${query}`, {
    method: 'GET',
    signal,
  });
}

export async function obtenerDetalleMiSesionCaja(
  id: number,
  signal?: AbortSignal
): Promise<DetalleSesionCaja> {
  return apiRequest<DetalleSesionCaja>(`/caja/mis-sesiones/${id}/detalle`, {
    method: 'GET',
    signal,
  });
}

export async function listarSesionesCajaSupervision(
  params?: SesionesSupervisionQueryParams,
  signal?: AbortSignal
): Promise<SesionCajaItem[]> {
  const search = new URLSearchParams();
  if (params?.estado) {
    search.set('estado', params.estado);
  }
  if (params?.usuarioId) {
    search.set('usuarioId', String(params.usuarioId));
  }
  if (params?.limite) {
    search.set('limite', String(params.limite));
  }
  const qs = search.toString();
  return apiRequest<SesionCajaItem[]>(`/caja/sesiones${qs ? `?${qs}` : ''}`, {
    method: 'GET',
    signal,
  });
}

export async function obtenerSesionCajaDetalle(
  id: number,
  signal?: AbortSignal
): Promise<SesionCajaItem> {
  return apiRequest<SesionCajaItem>(`/caja/sesiones/${id}`, {
    method: 'GET',
    signal,
  });
}

export async function obtenerDetalleSesionSupervision(
  id: number,
  signal?: AbortSignal
): Promise<DetalleSesionCaja> {
  return apiRequest<DetalleSesionCaja>(`/caja/sesiones/${id}/detalle`, {
    method: 'GET',
    signal,
  });
}
