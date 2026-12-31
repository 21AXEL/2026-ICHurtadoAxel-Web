import type {
  CierreMensual,
  ConfirmarCierreMensualPayload,
  EstadoPeriodoCierre,
  EstadoValidacionCierre,
  PrevisualizacionCierreMensual,
} from '../types/cierreMensual';
import { ApiError } from '../services/apiClient';

export const MAX_OBSERVACION_CIERRE_LENGTH = 1000;

export interface EstadoPeriodoMeta {
  label: string;
  pillClass: string;
  description: string;
}

export function getEstadoPeriodoMeta(estado: EstadoPeriodoCierre): EstadoPeriodoMeta {
  switch (estado) {
    case 'CERRADO':
      return {
        label: 'Cerrado',
        pillClass: 'pill pill-success',
        description: 'Período consolidado en snapshot histórico inmutable. Informe PDF disponible.',
      };
    case 'DISPONIBLE':
      return {
        label: 'Disponible para cierre',
        pillClass: 'pill pill-info',
        description: 'Mes finalizado y sin sesiones de caja abiertas bloqueantes.',
      };
    case 'BLOQUEADO':
      return {
        label: 'Bloqueado',
        pillClass: 'pill pill-danger',
        description: 'Existen bloqueos pendientes (ej. sesiones de caja abiertas) que impiden cerrar.',
      };
    case 'EN_CURSO':
    default:
      return {
        label: 'En curso',
        pillClass: 'pill pill-warning',
        description: 'El mes calendario aún no ha finalizado en America/Guayaquil; no puede cerrarse.',
      };
  }
}

export function getValidacionBadgeMeta(estado: EstadoValidacionCierre): {
  label: string;
  pillClass: string;
  rowClass: string;
} {
  switch (estado) {
    case 'APROBADO':
      return {
        label: 'Aprobado',
        pillClass: 'pill pill-success',
        rowClass: 'cierre-val-item is-approved',
      };
    case 'ADVERTENCIA':
      return {
        label: 'Advertencia',
        pillClass: 'pill pill-warning',
        rowClass: 'cierre-val-item is-warning',
      };
    case 'BLOQUEADO':
    default:
      return {
        label: 'Bloqueado',
        pillClass: 'pill pill-danger',
        rowClass: 'cierre-val-item is-blocked',
      };
  }
}

/**
 * Verifica que la previsualizacion cargada corresponda exactamente al anio y mes seleccionados.
 */
export function isPreviewSyncedWithSelection(
  preview: PrevisualizacionCierreMensual | null,
  selectedAnio: number,
  selectedMes: number
): boolean {
  return preview !== null && preview.anio === selectedAnio && preview.mes === selectedMes;
}

/**
 * Determina si el boton de confirmar cierre puede habilitarse en interfaz.
 * Confia estrictamente en el veredicto del backend, exige coincidencia exacta con el periodo
 * seleccionado (cuando se informa) y nunca habilita un mes en curso o ya cerrado.
 */
export function isPeriodoConfirmable(
  preview: PrevisualizacionCierreMensual | null,
  selectedAnio?: number,
  selectedMes?: number
): boolean {
  if (!preview) return false;
  if (
    selectedAnio !== undefined &&
    selectedMes !== undefined &&
    !isPreviewSyncedWithSelection(preview, selectedAnio, selectedMes)
  ) {
    return false;
  }
  if (preview.yaCerrado) return false;
  if (!preview.puedeCerrar) return false;
  if (preview.sesionesAbiertasBloqueantes.length > 0) return false;
  const hasBlockingFailure = preview.validaciones.some(
    (v) => v.bloqueante && v.estado === 'BLOQUEADO'
  );
  return !hasBlockingFailure;
}

/**
 * Construye el payload exacto de confirmacion garantizando que nunca se envie
 * un periodo distinto del que aparece previsualizado y aprobado en pantalla.
 */
export function buildConfirmCierrePayload(
  preview: PrevisualizacionCierreMensual | null,
  selectedAnio: number,
  selectedMes: number,
  observacionRaw: string
): { payload: ConfirmarCierreMensualPayload | null; error: string | null } {
  if (!isPreviewSyncedWithSelection(preview, selectedAnio, selectedMes) || !preview) {
    return {
      payload: null,
      error:
        'La vista previa no coincide con el período seleccionado. Actualiza la previsualización antes de confirmar.',
    };
  }
  if (!isPeriodoConfirmable(preview, selectedAnio, selectedMes)) {
    return {
      payload: null,
      error: 'Este período no cumple las validaciones obligatorias para confirmarse.',
    };
  }
  const obsCheck = validateObservacionCierre(observacionRaw);
  if (obsCheck.error) {
    return { payload: null, error: obsCheck.error };
  }
  return {
    payload: {
      anio: preview.anio,
      mes: preview.mes,
      confirmado: true,
      observacion: obsCheck.value,
    },
    error: null,
  };
}

export function validateObservacionCierre(raw: string): {
  value: string | undefined;
  error: string | null;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { value: undefined, error: null };
  }
  if (trimmed.length > MAX_OBSERVACION_CIERRE_LENGTH) {
    return {
      value: undefined,
      error: `La observación no puede superar ${MAX_OBSERVACION_CIERRE_LENGTH} caracteres (actual: ${trimmed.length}).`,
    };
  }
  return { value: trimmed, error: null };
}

export function sanitizePdfFilename(
  rawFilename: string | null | undefined,
  fallbackNumeroInforme?: string | null
): string {
  const fallbackBase = (fallbackNumeroInforme ?? 'CM-INFORME')
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, '');
  const fallbackName = `ComercialPOS-${fallbackBase || 'CM-INFORME'}.pdf`;

  if (!rawFilename || !rawFilename.trim()) {
    return fallbackName;
  }

  // Tomar solo el nombre base y eliminar caracteres peligrosos
  const baseOnly = rawFilename.split(/[\\/]/).pop() ?? '';
  const cleaned = baseOnly
    .trim()
    .replace(/\.\.+/g, '.')
    .replace(/[^A-Za-z0-9._-]/g, '');

  if (!cleaned || cleaned === '.pdf') {
    return fallbackName;
  }
  return cleaned.toLowerCase().endsWith('.pdf') ? cleaned : `${cleaned}.pdf`;
}

export async function parseErrorMessageFromBlob(
  blob: Blob,
  fallback: string
): Promise<string> {
  try {
    const text = await blob.text();
    if (!text.trim()) return fallback;
    const parsed = JSON.parse(text) as { message?: unknown };
    if (typeof parsed.message === 'string' && parsed.message.trim()) {
      return parsed.message;
    }
  } catch {
    // Cuerpo no JSON
  }
  return fallback;
}

export function formatEcuadorDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('es-EC', {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone: 'America/Guayaquil',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatSignedUsd(amount: number): string {
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(amount));
  if (amount > 0) return `+$${formatted}`;
  if (amount < 0) return `-$${formatted}`;
  return '$0.00';
}

export type PostConfirmRecoveryResult =
  | {
      outcome: 'VERIFIED_CLOSED';
      cierre: CierreMensual;
      notice: string;
    }
  | {
      outcome: 'NOT_CLOSED';
      status: number;
      message: string;
    }
  | {
      outcome: 'UNCERTAIN';
      status: number;
      message: string;
    };

/**
 * Ante un 409 Conflict o un resultado ambiguo (error de red status 0 o 5xx) al confirmar un cierre:
 * - Nunca reintenta el POST automaticamente.
 * - Nunca asume que el 409 significa cierre exitoso sin comprobar el estado real.
 * - Consulta primero GET /api/cierres-mensuales/periodo/{anio}/{mes} para verificar si existe cierre persistido.
 */
export async function resolvePostConfirmFailure(
  err: unknown,
  consultarPeriodoReal: () => Promise<CierreMensual>,
  formatError: (e: unknown) => string
): Promise<PostConfirmRecoveryResult> {
  const status = err instanceof ApiError ? err.status : 0;
  const originalMessage = formatError(err);

  // Errores claramente deterministas donde no se genero un cierre (400, 401, 403, 404)
  if (status === 400 || status === 401 || status === 403 || status === 404) {
    return {
      outcome: 'NOT_CLOSED',
      status,
      message: originalMessage,
    };
  }

  // Para 409 Conflict, fallo de red (0) o 5xx: verificar primero el estado real en servidor via GET
  try {
    const existing = await consultarPeriodoReal();
    const notice =
      status === 409
        ? `El servidor reportó un conflicto (409) y al consultar el período se confirmó que ya existe el cierre ${existing.numeroInforme ?? ''}. No se creó ningún duplicado.`
        : `La respuesta de confirmación fue interrumpida, pero al consultar el servidor se verificó que el cierre ${existing.numeroInforme ?? ''} quedó confirmado correctamente.`;
    return {
      outcome: 'VERIFIED_CLOSED',
      cierre: existing,
      notice: notice.trim(),
    };
  } catch (checkErr) {
    if (checkErr instanceof ApiError && checkErr.status === 404) {
      // Confirmado en servidor que el periodo NO esta cerrado (ej. 409 fue por caja abierta o fallo antes de guardar)
      const detail =
        status === 0
          ? `${originalMessage} Se consultó el período y sigue sin cerrarse. Revisa la previsualización antes de volver a intentar.`
          : originalMessage;
      return {
        outcome: 'NOT_CLOSED',
        status,
        message: detail,
      };
    }

    // No se pudo verificar el estado real -> advertir explicitamente sin reintentar POST
    return {
      outcome: 'UNCERTAIN',
      status,
      message:
        'No se recibió confirmación del servidor y tampoco fue posible verificar si el cierre quedó guardado. ' +
        'No reintentes confirmar de inmediato: actualiza el historial e informes cuando vuelva la conexión para verificar el estado real del período.',
    };
  }
}

