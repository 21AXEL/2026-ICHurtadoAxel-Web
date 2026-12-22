export type MedioPago = 'EFECTIVO' | 'TRANSFERENCIA';
export type TarifaAplicada = 'MINORISTA' | 'MAYORISTA';

export interface ItemVentaPayload {
  varianteId: number;
  cantidad: number;
}

export interface CrearVentaPayload {
  items: ItemVentaPayload[];
  montoRecibido: number;
  medioPago: 'EFECTIVO';
  tarifa: 'MINORISTA';
  clienteId?: number | null;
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
  movimientoCajaId: number | null;
  detalles: DetalleVentaItem[];
}

export interface VentasSupervisionQueryParams {
  sesionCajaId?: number;
  usuarioId?: number;
  limite?: number;
}
