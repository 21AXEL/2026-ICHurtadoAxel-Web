import type {
  ActualizarUsuarioPayload,
  CambiarEstadoUsuarioPayload,
  CreateUsuarioPayload,
  RestablecerPasswordPayload,
  UsuarioItem,
} from '../types/usuario';
import { ApiError, apiRequest } from './apiClient';

export const PASSWORD_MIN_LENGTH = 8;
export const BCRYPT_MAX_UTF8_BYTES = 72;

export function getUtf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

export function validatePasswordForBCrypt(password: string): string | null {
  if (!password || password.trim().length === 0) {
    return 'La contraseña es obligatoria.';
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `La contraseña debe tener al menos ${PASSWORD_MIN_LENGTH} caracteres.`;
  }
  if (getUtf8ByteLength(password) > BCRYPT_MAX_UTF8_BYTES) {
    return `La contraseña excede el límite máximo de ${BCRYPT_MAX_UTF8_BYTES} bytes UTF-8 soportado por BCrypt.`;
  }
  return null;
}

export function formatUsuarioError(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.status) {
      case 400:
        return err.message || 'Verifica los datos ingresados en el formulario.';
      case 401:
        return 'Tu sesión ha expirado o no es válida. Inicia sesión nuevamente.';
      case 403:
        return err.message || 'No tienes permisos de Gerente / Dueño para gestionar empleados.';
      case 404:
        return err.message || 'El empleado solicitado no existe.';
      case 409:
        return err.message || 'No se pudo completar la operación por un conflicto de estado o datos duplicados.';
      default:
        return err.message || 'No se pudo completar la operación.';
    }
  }
  return 'No se pudo completar la operación. Intenta nuevamente.';
}

export function listarUsuarios(signal?: AbortSignal): Promise<UsuarioItem[]> {
  return apiRequest<UsuarioItem[]>('/usuarios', {
    method: 'GET',
    requiresAuth: true,
    signal,
  });
}

export function obtenerUsuarioPorId(id: number, signal?: AbortSignal): Promise<UsuarioItem> {
  return apiRequest<UsuarioItem>(`/usuarios/${id}`, {
    method: 'GET',
    requiresAuth: true,
    signal,
  });
}

export function crearEmpleado(payload: CreateUsuarioPayload): Promise<UsuarioItem> {
  return apiRequest<UsuarioItem>('/usuarios', {
    method: 'POST',
    body: payload,
    requiresAuth: true,
  });
}

export function actualizarEmpleado(
  id: number,
  payload: ActualizarUsuarioPayload
): Promise<UsuarioItem> {
  return apiRequest<UsuarioItem>(`/usuarios/${id}`, {
    method: 'PUT',
    body: payload,
    requiresAuth: true,
  });
}

export function cambiarEstadoEmpleado(
  id: number,
  payload: CambiarEstadoUsuarioPayload
): Promise<UsuarioItem> {
  return apiRequest<UsuarioItem>(`/usuarios/${id}/estado`, {
    method: 'PATCH',
    body: payload,
    requiresAuth: true,
  });
}

export function restablecerPasswordEmpleado(
  id: number,
  payload: RestablecerPasswordPayload
): Promise<UsuarioItem> {
  return apiRequest<UsuarioItem>(`/usuarios/${id}/password`, {
    method: 'PATCH',
    body: payload,
    requiresAuth: true,
  });
}
