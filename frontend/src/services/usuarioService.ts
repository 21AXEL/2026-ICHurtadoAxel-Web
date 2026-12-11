import type { CreateUsuarioPayload, UsuarioItem } from '../types/usuario';
import { apiRequest } from './apiClient';

export function listarUsuarios(): Promise<UsuarioItem[]> {
  return apiRequest<UsuarioItem[]>('/usuarios', {
    method: 'GET',
    requiresAuth: true,
  });
}

export function crearEmpleado(payload: CreateUsuarioPayload): Promise<UsuarioItem> {
  return apiRequest<UsuarioItem>('/usuarios', {
    method: 'POST',
    body: payload,
    requiresAuth: true,
  });
}

