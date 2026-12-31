/**
 * Utilidades de presentación legible para cantidades, unidades físicas y referencias/SKU.
 * Evita abreviaturas confusas como «u.» o «uds.» y distingue referencias de unidades totales.
 */

export function formatUnidades(count: number): string {
  return count === 1 ? '1 unidad' : `${count} unidades`;
}

export function formatUnidadesComercializadas(count: number): string {
  return count === 1 ? '1 unidad comercializada' : `${count} unidades comercializadas`;
}

export function formatReferencias(count: number): string {
  return count === 1 ? '1 referencia' : `${count} referencias`;
}

export function formatReferenciasYUnidades(referencias: number, unidades: number): string {
  return `${formatReferencias(referencias)} · ${formatUnidades(unidades)}`;
}

/**
 * Resumen breve para encabezados de artículos/carrito:
 * - 1 referencia -> «Artículos · N unidades» (o «1 unidad»)
 * - Varias referencias -> «K referencias · N unidades»
 */
export function formatArticulosResumen(referencias: number, unidades: number): string {
  if (referencias <= 0) {
    return 'Artículos';
  }
  if (referencias === 1) {
    return `Artículos · ${formatUnidades(unidades)}`;
  }
  return formatReferenciasYUnidades(referencias, unidades);
}

export function formatMayoristaDesde(minimo: number): string {
  return `Mayorista desde ${formatUnidades(minimo)}`;
}

