import { apiRequest } from './apiClient';
import type {
  BajaDanoInventarioPayload,
  CorreccionInventarioPayload,
  EntradaInventarioPayload,
  EntradaInventarioResult,
  ExistenciasQueryParams,
  ExistenciaVarianteItem,
  MovimientoInventarioItem,
  MovimientosQueryParams,
} from '../types/inventario';

export async function listarExistencias(
  params?: ExistenciasQueryParams,
  signal?: AbortSignal
): Promise<ExistenciaVarianteItem[]> {
  const search = new URLSearchParams();
  if (params?.categoriaId) {
    search.set('categoriaId', String(params.categoriaId));
  }
  if (params?.soloActivas) {
    search.set('soloActivas', 'true');
  }
  if (params?.soloConStock) {
    search.set('soloConStock', 'true');
  }
  if (params?.q && params.q.trim()) {
    search.set('q', params.q.trim());
  }
  const qs = search.toString();
  return apiRequest<ExistenciaVarianteItem[]>(`/inventario/existencias${qs ? `?${qs}` : ''}`, {
    method: 'GET',
    signal,
  });
}

export async function registrarEntradaInventario(
  payload: EntradaInventarioPayload
): Promise<EntradaInventarioResult> {
  return apiRequest<EntradaInventarioResult>('/inventario/entradas', {
    method: 'POST',
    body: payload,
  });
}

export async function registrarCorreccionInventario(
  payload: CorreccionInventarioPayload
): Promise<MovimientoInventarioItem> {
  return apiRequest<MovimientoInventarioItem>('/inventario/correcciones', {
    method: 'POST',
    body: payload,
  });
}

export async function registrarBajaDanoInventario(
  payload: BajaDanoInventarioPayload
): Promise<MovimientoInventarioItem> {
  return apiRequest<MovimientoInventarioItem>('/inventario/bajas-danos', {
    method: 'POST',
    body: payload,
  });
}

export async function listarMovimientosInventario(
  params?: MovimientosQueryParams,
  signal?: AbortSignal
): Promise<MovimientoInventarioItem[]> {
  const search = new URLSearchParams();
  if (params?.varianteId) {
    search.set('varianteId', String(params.varianteId));
  }
  if (params?.tipoAjuste) {
    search.set('tipoAjuste', params.tipoAjuste);
  }
  if (params?.q && params.q.trim()) {
    search.set('q', params.q.trim());
  }
  if (params?.limite) {
    search.set('limite', String(params.limite));
  }
  const qs = search.toString();
  return apiRequest<MovimientoInventarioItem[]>(
    `/inventario/movimientos${qs ? `?${qs}` : ''}`,
    {
      method: 'GET',
      signal,
    }
  );
}
