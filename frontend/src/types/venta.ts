export type MedioPago = 'EFECTIVO' | 'TRANSFERENCIA' | 'TARJETA';
export type TarifaAplicada = 'MINORISTA' | 'MAYORISTA';
export type ModoTarifaVenta = 'AUTO' | 'MINORISTA';

export interface ItemVentaPayload {
  varianteId: number;
  cantidad: number;
}

export interface CotizarVentaPayload {
  items: ItemVentaPayload[];
}

export interface LineaCotizacionVenta {
  varianteId: number;
  productoId: number;
  sku: string;
  productoNombre: string;
  categoriaNombre: string;
  atributo: string;
  cantidad: number;
  cantidadMinimaMayorista: number | null;
  cantidadTotalProducto: number;
  tarifaAplicada: TarifaAplicada;
  precioMinorista: number;
  precioMayorista: number;
  precioUnitario: number;
  subtotal: number;
  ahorroMayorista: number;
}

export interface CotizacionVentaResponse {
  total: number;
  totalMinorista: number;
  ahorroMayoristaTotal: number;
  contieneTarifaMayorista: boolean;
  lineas: LineaCotizacionVenta[];
}

export interface CrearVentaPayload {
  items: ItemVentaPayload[];
  medioPago: MedioPago;
  tarifa: ModoTarifaVenta;
  montoRecibido?: number;
  referenciaPago?: string;
  clienteId?: number | null;
  totalEsperado?: number;
}

export interface DetalleVentaItem {
  id: number;
  varianteId: number;
  sku: string;
  productoNombre: string;
  categoriaNombre: string;
  atributo: string;
  cantidad: number;
  tarifaAplicada: TarifaAplicada;
  precioUnitario: number;
  subtotal: number;
}

export interface VentaItem {
  id: number;
  numeroComprobante: string;
  sesionCajaId: number;
  usuarioId: number;
  usuarioUsername: string;
  usuarioNombre: string;
  clienteId: number;
  clienteIdentificacion: string;
  clienteNombre: string;
  clienteTelefono: string | null;
  clienteEsConsumidorFinal: boolean;
  fecha: string;
  total: number;
  medioPago: MedioPago;
  montoRecibido: number | null;
  vuelto: number | null;
  referenciaPago: string | null;
  movimientoCajaId: number | null;
  detalles: DetalleVentaItem[];
}

export interface VentasSupervisionQueryParams {
  sesionCajaId?: number;
  usuarioId?: number;
  limite?: number;
}
