import { ApiError, apiRequest } from './apiClient';
import type {
  DashboardAnaliticasQueryParams,
  DashboardAnaliticasResponse,
} from '../types/analiticas';

export function formatAnaliticasError(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.status) {
      case 0:
        return 'No se pudo conectar con el servidor para cargar las analíticas. Verifica la conexión e intenta nuevamente.';
      case 400:
        return err.message || 'Los filtros o fechas seleccionados no son válidos.';
      case 401:
        return 'Tu sesión ha expirado o no es válida. Inicia sesión nuevamente.';
      case 403:
        return err.message || 'No tienes permisos para acceder al panel gerencial de analíticas.';
      default:
        return err.message || 'No se pudo cargar el dashboard de analíticas.';
    }
  }
  return 'Ocurrió un error inesperado al cargar las analíticas.';
}

export async function obtenerDashboardAnaliticas(
  params?: DashboardAnaliticasQueryParams,
  signal?: AbortSignal
): Promise<DashboardAnaliticasResponse> {
  const search = new URLSearchParams();
  if (params?.anio !== undefined && params?.mes !== undefined) {
    search.set('anio', String(params.anio));
    search.set('mes', String(params.mes));
  } else if (params?.fechaInicio && params?.fechaFin) {
    search.set('fechaInicio', params.fechaInicio);
    search.set('fechaFin', params.fechaFin);
  }
  if (params?.mesesEvolucion !== undefined) {
    search.set('mesesEvolucion', String(params.mesesEvolucion));
  }
  if (params?.topLimite !== undefined) {
    search.set('topLimite', String(params.topLimite));
  }
  const qs = search.toString();
  return apiRequest<DashboardAnaliticasResponse>(
    `/analiticas/dashboard${qs ? `?${qs}` : ''}`,
    {
      method: 'GET',
      signal,
    }
  );
}

