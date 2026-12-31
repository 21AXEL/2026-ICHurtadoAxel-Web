import type {
  CierreMensual,
  CierreMensualResumen,
  ConfirmarCierreMensualPayload,
  PdfDownloadResult,
  PeriodoCierreDisponible,
  PrevisualizacionCierreMensual,
} from '../types/cierreMensual';
import { sanitizePdfFilename } from '../utils/cierreMensualHelpers';
import { ApiError, apiDownloadBlob, apiRequest } from './apiClient';

export async function listarPeriodosDisponibles(
  anio?: number,
  signal?: AbortSignal
): Promise<PeriodoCierreDisponible[]> {
  const qs = anio !== undefined ? `?anio=${encodeURIComponent(String(anio))}` : '';
  return apiRequest<PeriodoCierreDisponible[]>(
    `/cierres-mensuales/periodos-disponibles${qs}`,
    { method: 'GET', signal }
  );
}

export async function previsualizarCierreMensual(
  anio: number,
  mes: number,
  signal?: AbortSignal
): Promise<PrevisualizacionCierreMensual> {
  const qs = new URLSearchParams({
    anio: String(anio),
    mes: String(mes),
  });
  return apiRequest<PrevisualizacionCierreMensual>(
    `/cierres-mensuales/previsualizar?${qs.toString()}`,
    { method: 'GET', signal }
  );
}

export async function confirmarCierreMensual(
  payload: ConfirmarCierreMensualPayload
): Promise<CierreMensual> {
  return apiRequest<CierreMensual>('/cierres-mensuales', {
    method: 'POST',
    body: payload,
  });
}

export async function listarCierresMensuales(
  anio?: number,
  signal?: AbortSignal
): Promise<CierreMensualResumen[]> {
  const qs = anio !== undefined ? `?anio=${encodeURIComponent(String(anio))}` : '';
  return apiRequest<CierreMensualResumen[]>(`/cierres-mensuales${qs}`, {
    method: 'GET',
    signal,
  });
}

export async function obtenerCierreMensualPorId(
  id: number,
  signal?: AbortSignal
): Promise<CierreMensual> {
  return apiRequest<CierreMensual>(`/cierres-mensuales/${id}`, {
    method: 'GET',
    signal,
  });
}

export async function obtenerCierreMensualPorPeriodo(
  anio: number,
  mes: number,
  signal?: AbortSignal
): Promise<CierreMensual> {
  return apiRequest<CierreMensual>(`/cierres-mensuales/periodo/${anio}/${mes}`, {
    method: 'GET',
    signal,
  });
}

export async function descargarInformePdfCierre(
  id: number,
  fallbackNumeroInforme?: string | null,
  signal?: AbortSignal
): Promise<PdfDownloadResult> {
  const res = await apiDownloadBlob(`/cierres-mensuales/${id}/pdf`, {
    signal,
    accept: 'application/pdf, application/json',
  });

  if (!res.blob || res.blob.size === 0) {
    throw new ApiError(500, 'El servidor devolvió un archivo PDF vacío.');
  }

  const filename = sanitizePdfFilename(res.filename, fallbackNumeroInforme);
  return {
    blob: res.blob,
    filename,
    contentType: res.contentType,
  };
}

export function triggerBrowserPdfDownload(result: PdfDownloadResult): void {
  const objectUrl = URL.createObjectURL(result.blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = result.filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    document.body.removeChild(link);
    // Revocar de forma diferida para no cortar descargas en navegadores que leen asincronamente
    window.setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
    }, 1000);
  }
}

export function formatCierreMensualError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 0) {
      return 'No se pudo conectar con el servidor de ComercialPOS. Verifica tu conexión.';
    }
    if (err.status === 400) {
      return err.message || 'Los datos del período o solicitud de cierre no son válidos.';
    }
    if (err.status === 401) {
      return err.message || 'Tu sesión ha expirado. Inicia sesión nuevamente.';
    }
    if (err.status === 403) {
      return err.message || 'Solo el Gerente / Dueño (ADMINISTRADOR) puede operar el cierre mensual.';
    }
    if (err.status === 404) {
      return err.message || 'El cierre mensual solicitado no existe.';
    }
    if (err.status === 409) {
      return err.message || 'Conflicto de negocio al procesar el cierre mensual.';
    }
    return err.message || 'Ocurrió un error al procesar la solicitud de cierre mensual.';
  }
  return 'Ocurrió un error inesperado en el módulo de cierre mensual.';
}

