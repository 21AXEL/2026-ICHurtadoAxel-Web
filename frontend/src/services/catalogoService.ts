import { apiRequest } from './apiClient';
import { buildVarianteRequestBody } from '../utils/catalogoSkuFlow';
import type {
  CategoriaItem,
  CategoriaPayload,
  ProductoItem,
  ProductoPayload,
  VarianteItem,
  VariantePayload,
} from '../types/catalogo';

export async function listarCategorias(
  soloActivas = false,
  signal?: AbortSignal
): Promise<CategoriaItem[]> {
  const query = soloActivas ? '?soloActivas=true' : '';
  return apiRequest<CategoriaItem[]>(`/categorias${query}`, { method: 'GET', signal });
}

export async function crearCategoria(payload: CategoriaPayload): Promise<CategoriaItem> {
  return apiRequest<CategoriaItem>('/categorias', {
    method: 'POST',
    body: payload,
  });
}

export async function actualizarCategoria(
  id: number,
  payload: CategoriaPayload
): Promise<CategoriaItem> {
  return apiRequest<CategoriaItem>(`/categorias/${id}`, {
    method: 'PUT',
    body: payload,
  });
}

export async function listarProductos(
  params?: {
    categoriaId?: number;
    soloActivos?: boolean;
    q?: string;
  },
  signal?: AbortSignal
): Promise<ProductoItem[]> {
  const search = new URLSearchParams();
  if (params?.categoriaId) {
    search.set('categoriaId', String(params.categoriaId));
  }
  if (params?.soloActivos) {
    search.set('soloActivos', 'true');
  }
  if (params?.q && params.q.trim()) {
    search.set('q', params.q.trim());
  }
  const qs = search.toString();
  return apiRequest<ProductoItem[]>(`/productos${qs ? `?${qs}` : ''}`, {
    method: 'GET',
    signal,
  });
}

export async function crearProducto(payload: ProductoPayload): Promise<ProductoItem> {
  return apiRequest<ProductoItem>('/productos', {
    method: 'POST',
    body: payload,
  });
}

export async function actualizarProducto(
  id: number,
  payload: ProductoPayload
): Promise<ProductoItem> {
  return apiRequest<ProductoItem>(`/productos/${id}`, {
    method: 'PUT',
    body: payload,
  });
}

export async function listarVariantesPorProducto(productoId: number): Promise<VarianteItem[]> {
  return apiRequest<VarianteItem[]>(`/productos/${productoId}/variantes`, { method: 'GET' });
}

export async function crearVariante(
  productoId: number,
  payload: VariantePayload
): Promise<VarianteItem> {
  return apiRequest<VarianteItem>(`/productos/${productoId}/variantes`, {
    method: 'POST',
    body: buildVarianteRequestBody(payload),
  });
}

export async function actualizarVariante(
  id: number,
  payload: VariantePayload
): Promise<VarianteItem> {
  return apiRequest<VarianteItem>(`/variantes/${id}`, {
    method: 'PUT',
    body: buildVarianteRequestBody(payload),
  });
}

