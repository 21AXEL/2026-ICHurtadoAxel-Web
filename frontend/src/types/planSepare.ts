import type {
  ItemVentaPayload,
  MedioPago,
  ModoTarifaVenta,
  TarifaAplicada,
} from './venta';

export type EstadoPlanSepare =
  | 'ACTIVO'
  | 'PAGADO'
  | 'ENTREGADO'
  | 'CANCELADO'
  | 'VENCIDO';

export interface CrearPlanSeparePayload {
  clienteId: number;
  items: ItemVentaPayload[];
  tarifa?: ModoTarifaVenta;
  totalEsperado?: number;
  observacion?: string | null;
}

export interface RegistrarAbonoPlanSeparePayload {
  monto: number;
  medioPago: MedioPago;
  montoRecibido?: number | null;
  referenciaPago?: string | null;
}

export interface DetallePlanSepareItem {
  id: number;
  varianteId: number;
  sku: string;
  productoId: number;
  productoNombre: string;
  categoriaNombre: string;
  atributo: string;
  cantidad: number;
  tarifaAplicada: TarifaAplicada;
  precioUnitario: number;
  subtotal: number;
}

export interface AbonoPlanSepareItem {
  id: number;
  numeroComprobante: string;
  planSepareId: number;
  sesionCajaId: number;
  usuarioId: number;
  usuarioUsername: string;
  usuarioNombre: string;
  monto: number;
  medioPago: MedioPago;
  montoRecibido: number | null;
  vuelto: number | null;
  referenciaPago: string | null;
  fecha: string;
  movimientoCajaId: number | null;
}

export interface PlanSepareItem {
  id: number;
  numeroComprobante: string;
  clienteId: number;
  clienteIdentificacion: string;
  clienteNombre: string;
  clienteTelefono: string | null;
  usuarioCreacionId: number;
  usuarioCreacionUsername: string;
  usuarioCreacionNombre: string;
  usuarioEntregaId: number | null;
  usuarioEntregaUsername: string | null;
  usuarioEntregaNombre: string | null;
  fechaCreacion: string;
  fechaVencimiento: string | null;
  fechaEntrega: string | null;
  total: number;
  totalAbonado: number;
  saldoPendiente: number;
  estado: EstadoPlanSepare;
  completamentePagado: boolean;
  listoParaEntrega: boolean;
  cantidadAbonos: number;
  observacion: string | null;
  detalles: DetallePlanSepareItem[];
  abonos: AbonoPlanSepareItem[];
}

export interface RegistrarAbonoPlanSepareResponse {
  abono: AbonoPlanSepareItem;
  plan: PlanSepareItem;
}

export interface PlanesSepareQueryParams {
  q?: string;
  estado?: EstadoPlanSepare | '';
  clienteId?: number;
  limite?: number;
}

