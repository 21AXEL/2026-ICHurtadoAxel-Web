import type { VarianteItem } from '../types/catalogo';

export type ProductPresentationKind =
  | 'sin_variantes'
  | 'simple'
  | 'unica_opcion'
  | 'multiple';

export function isAtributoEstandar(atributo: string | null | undefined): boolean {
  if (!atributo) return true;
  const normalized = atributo
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return normalized === '' || normalized === 'estandar';
}

export function classifyProduct(
  variantes: readonly Pick<VarianteItem, 'atributo'>[]
): ProductPresentationKind {
  if (variantes.length === 0) {
    return 'sin_variantes';
  }
  if (variantes.length === 1) {
    return isAtributoEstandar(variantes[0].atributo) ? 'simple' : 'unica_opcion';
  }
  return 'multiple';
}

export function formatUsd(value: number): string {
  return new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatPriceRange(values: number[]): string {
  if (values.length === 0) {
    return 'Sin precio configurado';
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (Math.abs(min - max) < 0.005) {
    return formatUsd(min);
  }
  return `${formatUsd(min)} – ${formatUsd(max)}`;
}

