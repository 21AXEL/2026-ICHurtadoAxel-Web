import { ApiError, apiRequest } from './apiClient';
import type {
  ClienteItem,
  ClientesQueryParams,
  CrearClientePayload,
} from '../types/cliente';

export const CONSUMIDOR_FINAL_IDENTIFICACION = '9999999999999';
export const CLIENTES_BUSQUEDA_LIMITE_MAX = 200;
const IDENTIFICACION_PATTERN = /^[A-Z0-9-]{5,20}$/;
const TELEFONO_PATTERN = /^[0-9+()\s-]{7,25}$/;

export function normalizeIdentificacion(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isIdentificacionFormatoValido(normalized: string): boolean {
  return IDENTIFICACION_PATTERN.test(normalized);
}

export function formatClienteError(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.status) {
      case 0:
        return 'No se pudo conectar con el servidor para consultar o registrar el cliente. Verifica la conexión e intenta nuevamente.';
      case 400:
        return err.message || 'Verifica los datos ingresados del cliente.';
      case 401:
        return 'Tu sesión ha expirado o no es válida. Inicia sesión nuevamente.';
      case 403:
        return err.message || 'No tienes permisos para consultar o registrar clientes.';
      case 404:
        return err.message || 'El cliente solicitado no existe.';
      case 409:
        return err.message || 'Ya existe un cliente registrado con esa identificación.';
      default:
        return err.message || 'Ocurrió un error al operar con clientes.';
    }
  }
  return 'Ocurrió un error al operar con clientes. Intenta nuevamente.';
}

export interface ClienteValidationResult {
  error: string | null;
  payload: CrearClientePayload | null;
}

export function validateClienteInput(raw: {
  identificacion: string;
  nombreCompleto: string;
  telefono: string;
}): ClienteValidationResult {
  const identificacion = raw.identificacion.trim().toUpperCase();
  if (!identificacion) {
    return { error: 'La identificación del cliente es obligatoria.', payload: null };
  }
  if (!IDENTIFICACION_PATTERN.test(identificacion)) {
    return {
      error:
        'La identificación debe tener entre 5 y 20 caracteres alfanuméricos o guiones, sin espacios.',
      payload: null,
    };
  }
  if (identificacion === CONSUMIDOR_FINAL_IDENTIFICACION) {
    return {
      error: `La identificación ${CONSUMIDOR_FINAL_IDENTIFICACION} está reservada para Consumidor Final.`,
      payload: null,
    };
  }

  const nombreCompleto = raw.nombreCompleto.trim().replace(/\s+/g, ' ');
  if (nombreCompleto.length < 2 || nombreCompleto.length > 150) {
    return {
      error: 'El nombre completo debe tener entre 2 y 150 caracteres.',
      payload: null,
    };
  }

  const telefonoTrimmed = raw.telefono.trim().replace(/\s+/g, ' ');
  if (telefonoTrimmed.length > 0 && !TELEFONO_PATTERN.test(telefonoTrimmed)) {
    return {
      error:
        'El teléfono debe tener entre 7 y 25 caracteres válidos (dígitos, espacios, +, - o paréntesis).',
      payload: null,
    };
  }

  return {
    error: null,
    payload: {
      identificacion,
      nombreCompleto,
      telefono: telefonoTrimmed.length > 0 ? telefonoTrimmed : null,
    },
  };
}

export async function listarClientes(
  params?: ClientesQueryParams,
  signal?: AbortSignal
): Promise<ClienteItem[]> {
  const search = new URLSearchParams();
  if (params?.q && params.q.trim().length > 0) {
    search.set('q', params.q.trim());
  }
  if (params?.incluirConsumidorFinal !== undefined) {
    search.set('incluirConsumidorFinal', String(params.incluirConsumidorFinal));
  }
  if (params?.limite) {
    search.set('limite', String(params.limite));
  }
  const qs = search.toString();
  return apiRequest<ClienteItem[]>(`/clientes${qs ? `?${qs}` : ''}`, {
    method: 'GET',
    signal,
  });
}

export async function obtenerClientePorId(
  id: number,
  signal?: AbortSignal
): Promise<ClienteItem> {
  return apiRequest<ClienteItem>(`/clientes/${id}`, {
    method: 'GET',
    signal,
  });
}

export async function buscarClienteExactoPorIdentificacion(
  rawIdentificacion: string,
  signal?: AbortSignal
): Promise<{ cliente: ClienteItem | null; limiteAlcanzado: boolean }> {
  const normalized = normalizeIdentificacion(rawIdentificacion);
  const resultados = await listarClientes(
    {
      q: normalized,
      incluirConsumidorFinal: false,
      limite: CLIENTES_BUSQUEDA_LIMITE_MAX,
    },
    signal
  );
  const exacto =
    resultados.find(
      (c) => !c.esConsumidorFinal && normalizeIdentificacion(c.identificacion) === normalized
    ) ?? null;

  return {
    cliente: exacto,
    limiteAlcanzado: exacto === null && resultados.length >= CLIENTES_BUSQUEDA_LIMITE_MAX,
  };
}

export async function registrarCliente(
  payload: CrearClientePayload
): Promise<ClienteItem> {
  return apiRequest<ClienteItem>('/clientes', {
    method: 'POST',
    body: payload,
  });
}

