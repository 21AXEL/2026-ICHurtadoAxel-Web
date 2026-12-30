import { ApiError, apiRequest } from './apiClient';
import type {
  GuardarMetaMensualPayload,
  ProgresoMetaMensual,
} from '../types/analiticas';

export function formatMetaError(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.status) {
      case 0:
        return 'No se pudo conectar con el servidor para gestionar las metas mensuales.';
      case 400:
        return err.message || 'Verifica el año, mes y monto objetivo ingresados.';
      case 401:
        return 'Tu sesión ha expirado o no es válida. Inicia sesión nuevamente.';
      case 403:
        return err.message || 'Solo el Gerente / Dueño puede configurar metas mensuales.';
      default:
        return err.message || 'No se pudo procesar la meta mensual.';
    }
  }
  return 'Ocurrió un error inesperado al procesar la meta mensual.';
}

export async function listarMetasMensuales(
  anio?: number,
  signal?: AbortSignal
): Promise<ProgresoMetaMensual[]> {
  const qs = anio !== undefined ? `?anio=${encodeURIComponent(String(anio))}` : '';
  return apiRequest<ProgresoMetaMensual[]>(`/metas${qs}`, {
    method: 'GET',
    signal,
  });
}

export async function obtenerMetaMensual(
  anio: number,
  mes: number,
  signal?: AbortSignal
): Promise<ProgresoMetaMensual> {
  return apiRequest<ProgresoMetaMensual>(`/metas/${anio}/${mes}`, {
    method: 'GET',
    signal,
  });
}

export async function guardarMetaMensual(
  anio: number,
  mes: number,
  payload: GuardarMetaMensualPayload
): Promise<ProgresoMetaMensual> {
  return apiRequest<ProgresoMetaMensual>(`/metas/${anio}/${mes}`, {
    method: 'PUT',
    body: payload,
  });
}

