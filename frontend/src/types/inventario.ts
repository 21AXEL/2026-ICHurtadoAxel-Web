export type TipoAjusteInventario = 'ENTRADA' | 'AJUSTE_CORRECCION' | 'BAJA_DANO';

export interface EntradaInventarioPayload {
  varianteId: number;
  cantidad: number;
  observacion?: string;
}

export interface EntradaInventarioResult {
  movimientoId: number;
  varianteId: number;
  sku: string;
  productoNombre: string;
  atributo: string;
  tipoAjuste: TipoAjusteInventario;
  cantidad: number;
  stockAnterior: number;
  stockNuevo: number;
  stockReservado: number;
  stockDisponible: number;
  observacion: string;
  usuarioId: number;
  usuarioUsername: string;
  usuarioNombre: string;
  fecha: string;
}

export interface CorreccionInventarioPayload {
  varianteId: number;
  stockFisicoContado: number;
  motivo: string;
}

export interface BajaDanoInventarioPayload {
  varianteId: number;
  cantidad: number;
  motivo: string;
}

export interface MovimientoInventarioItem {
  movimientoId: number;
  varianteId: number;
  sku: string;
  productoNombre: string;
  categoriaNombre: string;
  atributo: string;
  tipoAjuste: TipoAjusteInventario;
  cantidadAjuste: number;
  stockAnterior: number;
  stockNuevo: number;
  stockReservado: number;
  stockDisponible: number;
  motivo: string;
  usuarioId: number;
  usuarioUsername: string;
  usuarioNombre: string;
  fecha: string;
}

export interface MovimientosQueryParams {
  varianteId?: number;
  tipoAjuste?: TipoAjusteInventario;
  q?: string;
  limite?: number;
}

export interface ExistenciaVarianteItem {
  varianteId: number;
  productoId: number;
  productoNombre: string;
  categoriaId: number;
  categoriaNombre: string;
  sku: string;
  atributo: string;
  precioMinorista: number;
  precioMayorista: number;
  stockFisico: number;
  stockReservado: number;
  stockDisponible: number;
  varianteActiva: boolean;
  productoActivo: boolean;
}

export interface ExistenciasQueryParams {
  categoriaId?: number;
  soloActivas?: boolean;
  soloConStock?: boolean;
  q?: string;
}
