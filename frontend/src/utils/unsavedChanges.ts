export interface VarianteFormDirtyState {
  atributo: string;
  precioMinorista: string;
  precioMayorista: string;
  activo: boolean;
}

export interface ProductoFormDirtyState {
  categoriaId: string;
  nombre: string;
  descripcion: string;
  minimoMayorista: string;
  activo: boolean;
  firstAtributo: string;
  firstPrecioMinorista: string;
  firstPrecioMayorista: string;
}

export interface CategoriaFormDirtyState {
  nombre: string;
  activa: boolean;
}

export const EMPTY_PRODUCTO_SNAPSHOT: ProductoFormDirtyState = {
  categoriaId: '',
  nombre: '',
  descripcion: '',
  minimoMayorista: '',
  activo: true,
  firstAtributo: '',
  firstPrecioMinorista: '',
  firstPrecioMayorista: '',
};

export const EMPTY_CATEGORIA_SNAPSHOT: CategoriaFormDirtyState = {
  nombre: '',
  activa: true,
};

export function hasVarianteFormChanges(
  current: VarianteFormDirtyState,
  initial: VarianteFormDirtyState
): boolean {
  return (
    current.atributo !== initial.atributo ||
    current.precioMinorista !== initial.precioMinorista ||
    current.precioMayorista !== initial.precioMayorista ||
    current.activo !== initial.activo
  );
}

export function hasProductoFormChanges(
  current: ProductoFormDirtyState,
  initial: ProductoFormDirtyState
): boolean {
  return (
    current.categoriaId !== initial.categoriaId ||
    current.nombre !== initial.nombre ||
    current.descripcion !== initial.descripcion ||
    current.minimoMayorista !== initial.minimoMayorista ||
    current.activo !== initial.activo ||
    current.firstAtributo !== initial.firstAtributo ||
    current.firstPrecioMinorista !== initial.firstPrecioMinorista ||
    current.firstPrecioMayorista !== initial.firstPrecioMayorista
  );
}

export function hasCategoriaFormChanges(
  current: CategoriaFormDirtyState,
  initial: CategoriaFormDirtyState
): boolean {
  return current.nombre !== initial.nombre || current.activa !== initial.activa;
}

/**
 * Orquestador puro para salidas internas con protección de cambios sin guardar:
 * - Si no hay cambios reales, ejecuta la salida inmediatamente.
 * - Si hay cambios y no existe ya una confirmación abierta, solicita confirmación.
 * - Evita doble confirmación si ya hay una solicitud pendiente.
 */
export function requestGuardedExit(params: {
  isDirty: boolean;
  isBusy: boolean;
  hasPendingConfirmation: boolean;
  onProceed: () => void;
  onPromptDiscard: () => void;
}): 'ignored' | 'proceeded' | 'prompted' {
  if (params.isBusy || params.hasPendingConfirmation) {
    return 'ignored';
  }
  if (!params.isDirty) {
    params.onProceed();
    return 'proceeded';
  }
  params.onPromptDiscard();
  return 'prompted';
}

