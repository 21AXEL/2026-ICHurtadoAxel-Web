import type { VariantePayload } from '../types/catalogo';

export interface VarianteFormInput {
  atributo: string;
  precioMinorista: string;
  precioMayorista: string;
}

export interface VarianteValidationResult {
  payload: VariantePayload | null;
  error: string | null;
}

/**
 * Construye el cuerpo exacto de VarianteRequest para POST y PUT garantizando
 * que el campo `sku` nunca se incluya en la solicitud al backend.
 */
export function buildVarianteRequestBody(payload: VariantePayload): VariantePayload {
  const body: VariantePayload = {
    precioMinorista: Number(payload.precioMinorista.toFixed(2)),
    precioMayorista: Number(payload.precioMayorista.toFixed(2)),
  };

  if (payload.atributo !== undefined) {
    const trimmed = payload.atributo.trim();
    if (trimmed.length > 0) {
      body.atributo = trimmed;
    }
  }

  if (payload.activo !== undefined) {
    body.activo = payload.activo;
  }

  return body;
}

/**
 * Valida presentación y precios de una variante sin exigir SKU manual.
 */
export function validateVarianteFormFields(
  input: VarianteFormInput,
  activo?: boolean
): VarianteValidationResult {
  const minorista = Number(input.precioMinorista);
  const mayorista = Number(input.precioMayorista);

  if (!Number.isFinite(minorista) || minorista <= 0) {
    return {
      payload: null,
      error: 'El precio minorista debe ser un monto mayor a 0.',
    };
  }
  if (!Number.isFinite(mayorista) || mayorista <= 0) {
    return {
      payload: null,
      error: 'El precio mayorista debe ser un monto mayor a 0.',
    };
  }

  const minoristaRedondeado = Number(minorista.toFixed(2));
  const mayoristaRedondeado = Number(mayorista.toFixed(2));

  if (mayoristaRedondeado > minoristaRedondeado) {
    return {
      payload: null,
      error: 'El precio mayorista no puede ser superior al precio minorista.',
    };
  }

  const atributo = input.atributo.trim();
  if (atributo.length > 120) {
    return {
      payload: null,
      error: 'La opción o presentación no puede superar 120 caracteres.',
    };
  }

  return {
    payload: buildVarianteRequestBody({
      atributo: atributo || undefined,
      precioMinorista: minoristaRedondeado,
      precioMayorista: mayoristaRedondeado,
      activo,
    }),
    error: null,
  };
}

/**
 * Etiqueta discreta para creación de variantes antes de guardar.
 * No adelanta ningún número consecutivo porque lo asigna PostgreSQL al confirmar.
 */
export function formatAutoSkuBadge(prefijoSku?: string | null): string {
  const limpio = prefijoSku?.trim().toUpperCase();
  return limpio ? `SKU automático · ${limpio}` : 'SKU automático';
}

export function formatProductoVarianteCreatedMessage(
  productName: string,
  skuGenerado: string
): string {
  return `Producto "${productName}" guardado. Código generado: ${skuGenerado}.`;
}

export function formatVarianteCreatedMessage(
  skuGenerado: string,
  atributo: string
): string {
  return `Variante guardada (${atributo}). Código generado: ${skuGenerado}.`;
}

