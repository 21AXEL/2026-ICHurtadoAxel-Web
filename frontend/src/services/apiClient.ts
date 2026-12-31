import type { ApiErrorResponse } from '../types/auth';
import { getCurrentTabId } from './tabSession';

export class ApiError extends Error {
  public readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const CSRF_COOKIE_NAME = 'XSRF-TOKEN';
const CSRF_HEADER_NAME = 'X-XSRF-TOKEN';
const TAB_ID_HEADER_NAME = 'X-Tab-Id';

let unauthorizedHandler: ((reason?: string) => void) | null = null;

export function registerUnauthorizedHandler(handler: ((reason?: string) => void) | null): void {
  unauthorizedHandler = handler;
}

function readCookie(name: string): string | null {
  if (typeof document === 'undefined' || !document.cookie) {
    return null;
  }
  const cookies = document.cookie.split(';');
  const prefix = `${name}=`;
  for (const raw of cookies) {
    const trimmed = raw.trim();
    if (trimmed.startsWith(prefix)) {
      return decodeURIComponent(trimmed.substring(prefix.length));
    }
  }
  return null;
}

async function ensureCsrfToken(tabId: string): Promise<string | null> {
  const existing = readCookie(CSRF_COOKIE_NAME);
  if (existing) {
    return existing;
  }
  try {
    await fetch('/api/auth/csrf', {
      method: 'GET',
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        [TAB_ID_HEADER_NAME]: tabId,
      },
    });
  } catch {
    return null;
  }
  return readCookie(CSRF_COOKIE_NAME);
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  requiresAuth?: boolean;
  notifyOnUnauthorized?: boolean;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

export async function apiRequest<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const {
    method = 'GET',
    body,
    requiresAuth = true,
    notifyOnUnauthorized = true,
    signal,
    headers: customHeaders,
  } = options;

  const tabId = getCurrentTabId();
  const headers: Record<string, string> = {
    ...(customHeaders ?? {}),
    Accept: 'application/json',
    [TAB_ID_HEADER_NAME]: tabId,
  };

  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  if (MUTATING_METHODS.has(method)) {
    const csrfToken = await ensureCsrfToken(tabId);
    if (csrfToken) {
      headers[CSRF_HEADER_NAME] = csrfToken;
    }
  }

  let response: Response;
  try {
    response = await fetch(`/api${endpoint}`, {
      method,
      credentials: 'include',
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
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

    if (requiresAuth && notifyOnUnauthorized) {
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

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export interface BinaryDownloadResponse {
  blob: Blob;
  filename: string | null;
  contentType: string;
}

interface BinaryRequestOptions {
  requiresAuth?: boolean;
  notifyOnUnauthorized?: boolean;
  signal?: AbortSignal;
  accept?: string;
}

export function extractFilenameFromContentDisposition(headerValue: string | null): string | null {
  if (!headerValue) {
    return null;
  }
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(headerValue);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim().replace(/^["']|["']$/g, ''));
    } catch {
      return utf8Match[1].trim().replace(/^["']|["']$/g, '');
    }
  }
  const asciiMatch = /filename="?([^";]+)"?/i.exec(headerValue);
  if (asciiMatch?.[1]) {
    return asciiMatch[1].trim();
  }
  return null;
}

async function parseErrorMessageFromResponse(response: Response, fallback: string): Promise<string> {
  try {
    const errorBlob = await response.blob();
    const rawText = await errorBlob.text();
    if (!rawText.trim()) {
      return fallback;
    }
    const parsed = JSON.parse(rawText) as Partial<ApiErrorResponse>;
    if (parsed.message && typeof parsed.message === 'string') {
      return parsed.message;
    }
  } catch {
    // Ignorar si el cuerpo no es JSON valido
  }
  return fallback;
}

/**
 * Descarga un archivo binario autenticado conservando cookies HttpOnly y X-Tab-Id
 * para las sesiones independientes por pestana. Maneja errores JSON recibidos como Blob.
 */
export async function apiDownloadBlob(
  endpoint: string,
  options: BinaryRequestOptions = {}
): Promise<BinaryDownloadResponse> {
  const {
    requiresAuth = true,
    notifyOnUnauthorized = true,
    signal,
    accept = 'application/pdf, application/json',
  } = options;

  const tabId = getCurrentTabId();
  let response: Response;
  try {
    response = await fetch(`/api${endpoint}`, {
      method: 'GET',
      credentials: 'include',
      headers: {
        Accept: accept,
        [TAB_ID_HEADER_NAME]: tabId,
      },
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new ApiError(0, 'No se pudo conectar con el servidor de ComercialPOS.');
  }

  if (response.status === 401) {
    const errorMessage = await parseErrorMessageFromResponse(
      response,
      'Credenciales inválidas o sesión expirada.'
    );
    if (requiresAuth && notifyOnUnauthorized) {
      unauthorizedHandler?.('Tu sesión ha expirado o dejó de ser válida. Inicia sesión nuevamente.');
    }
    throw new ApiError(401, errorMessage);
  }

  if (!response.ok) {
    const errorMessage = await parseErrorMessageFromResponse(
      response,
      'Ocurrió un error al descargar el archivo solicitado.'
    );
    throw new ApiError(response.status, errorMessage);
  }

  const blob = await response.blob();
  const contentType = response.headers.get('Content-Type') ?? blob.type ?? 'application/octet-stream';
  const filename = extractFilenameFromContentDisposition(
    response.headers.get('Content-Disposition')
  );

  return { blob, filename, contentType };
}
