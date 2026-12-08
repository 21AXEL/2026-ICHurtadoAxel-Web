import type { ApiErrorResponse } from '../types/auth';

export class ApiError extends Error {
  public readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

// Almacenamiento estrictamente en memoria (no se usa localStorage ni sessionStorage).
// Al recargar el navegador, la sesion en memoria se limpia y se solicita iniciar sesion nuevamente.
let inMemoryAccessToken: string | null = null;
let unauthorizedHandler: ((reason?: string) => void) | null = null;

export function setInMemoryToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export function getInMemoryToken(): string | null {
  return inMemoryAccessToken;
}

export function registerUnauthorizedHandler(handler: ((reason?: string) => void) | null): void {
  unauthorizedHandler = handler;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  requiresAuth?: boolean;
}

export async function apiRequest<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, requiresAuth = true } = options;

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (requiresAuth && inMemoryAccessToken) {
    headers['Authorization'] = `Bearer ${inMemoryAccessToken}`;
  }

  let response: Response;
  try {
    response = await fetch(`/api${endpoint}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'No se pudo conectar con el servidor de ComercialPOS.');
  }

  if (response.status === 401) {
    let errorMessage = 'Credenciales inválidas o sesión expirada.';
    try {
      const errorData = (await response.json()) as Partial<ApiErrorResponse>;
      if (errorData.message) {
        errorMessage = errorData.message;
      }
    } catch {
      // Ignorar si el cuerpo no es JSON
    }

    if (requiresAuth) {
      setInMemoryToken(null);
      unauthorizedHandler?.('Tu sesión ha expirado o dejó de ser válida. Inicia sesión nuevamente.');
    }
    throw new ApiError(401, errorMessage);
  }

  if (!response.ok) {
    let errorMessage = 'Ocurrió un error al procesar la solicitud.';
    try {
      const errorData = (await response.json()) as Partial<ApiErrorResponse>;
      if (errorData.message) {
        errorMessage = errorData.message;
      }
    } catch {
      // Ignorar si el cuerpo no es JSON
    }
    throw new ApiError(response.status, errorMessage);
  }

  return (await response.json()) as T;
}

