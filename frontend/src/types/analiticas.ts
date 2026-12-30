import type { RolUsuario } from './auth';
import type { EstadoPlanSepare } from './planSepare';
import type { MedioPago } from './venta';

export interface PeriodoAnaliticas {
  fechaInicio: string;
  fechaFin: string;
  etiqueta: string;
  diasPeriodo: number;
  esMesCalendario: boolean;
  anioReferencia: number;
  mesReferencia: number;
}

export interface ActividadComercial {
  ventasPresencialesTotal: number;
  cantidadVentasPresenciales: number;
  planSepareEntregadosTotal: number;
  cantidadPlanesSepareEntregados: number;
  actividadComercialCompletada: number;
  totalOperacionesCompletadas: number;
  ticketPromedioCompletado: number;
  notaMetodologica: string;
}

export interface ComparacionPeriodo {
  periodoAnteriorInicio: string;
  periodoAnteriorFin: string;
  periodoAnteriorEtiqueta: string;
  ventasPresencialesAnterior: number;
  planSepareEntregadosAnterior: number;
  actividadComercialAnterior: number;
  variacionActividadMonto: number;
  variacionActividadPorcentaje: number | null;
  recaudacionAnterior: number;
  variacionRecaudacionMonto: number;
  variacionRecaudacionPorcentaje: number | null;
}

export interface DistribucionMedioPago {
  medioPago: MedioPago;
  etiqueta: string;
  montoTotal: number;
  cantidadOperaciones: number;
  porcentajeParticipacion: number;
}

export interface RecaudacionReal {
  cobrosVentasPresenciales: number;
  cantidadCobrosVentas: number;
  abonosPlanSepare: number;
  cantidadAbonosPlanSepare: number;
  totalCobrado: number;
  totalOperacionesCobro: number;
  totalEfectivo: number;
  cantidadEfectivo: number;
  totalTransferencias: number;
  cantidadTransferencias: number;
  totalTarjetas: number;
  cantidadTarjetas: number;
  egresosManualesEfectivo: number;
  distribucionMediosPago: DistribucionMedioPago[];
  notaMetodologica: string;
}

export interface PlanActivoAntiguedadItem {
  planId: number;
  numeroComprobante: string;
  clienteNombre: string;
  clienteIdentificacion: string;
  fechaCreacion: string;
  diasAntiguedad: number;
  total: number;
  totalAbonado: number;
  saldoPendiente: number;
}

export interface AntiguedadActivos {
  promedioDiasAntiguedad: number | null;
  maxDiasAntiguedad: number | null;
  rango0a7Dias: number;
  rango8a15Dias: number;
  rango16a30Dias: number;
  rangoMasDe30Dias: number;
  masAntiguos: PlanActivoAntiguedadItem[];
}

export interface EstadoPlanResumen {
  estado: EstadoPlanSepare;
  etiqueta: string;
  cantidad: number;
  valorTotal: number;
  saldoPendiente: number;
}

export interface SnapshotActualPlanSepare {
  esEstadoActual: boolean;
  fechaCorte: string;
  etiquetaAlcance: string;
  apartadosActivosActuales: number;
  apartadosPagadosPendientesEntregaActuales: number;
  valorPagadosPendientesEntregaActual: number;
  saldoPendienteActivoActual: number;
  unidadesReservadasActuales: number;
  antiguedadActivosActual: AntiguedadActivos;
  distribucionEstadosActuales: EstadoPlanResumen[];
}

export interface PlanSepareAnaliticas {
  apartadosCreadosPeriodo: number;
  valorApartadosCreadosPeriodo: number;
  apartadosEntregadosPeriodo: number;
  valorMercanciaEntregadaPeriodo: number;
  cantidadAbonosPeriodo: number;
  abonosRecibidosPeriodo: number;
  snapshotActual: SnapshotActualPlanSepare;
}

export interface ProductoRankingItem {
  productoId: number;
  productoNombre: string;
  categoriaNombre: string;
  unidadesVentaDirecta: number;
  valorVentaDirecta: number;
  unidadesPlanSepareEntregado: number;
  valorPlanSepareEntregado: number;
  unidadesTotales: number;
  valorTotal: number;
}

export interface VarianteRankingItem {
  varianteId: number;
  sku: string;
  productoId: number;
  productoNombre: string;
  categoriaNombre: string;
  atributo: string;
  unidadesVentaDirecta: number;
  valorVentaDirecta: number;
  unidadesPlanSepareEntregado: number;
  valorPlanSepareEntregado: number;
  unidadesTotales: number;
  valorTotal: number;
}

export interface RankingProductosAnaliticas {
  unidadesVentaDirectaTotal: number;
  unidadesPlanSepareEntregadoTotal: number;
  unidadesComercializadasTotal: number;
  porProducto: ProductoRankingItem[];
  porVariante: VarianteRankingItem[];
}

export interface DesempenoCajero {
  usuarioId: number;
  usuarioUsername: string;
  usuarioNombre: string;
  rol: RolUsuario;
  ventasPresencialesRegistradas: number;
  valorVentasRegistradas: number;
  cantidadAbonosCobrados: number;
  valorAbonosCobrados: number;
  apartadosCreados: number;
  valorApartadosCreados: number;
  entregasRealizadas: number;
  valorEntregasRealizadas: number;
  totalRecaudadoCajero: number;
  actividadComercialAtribuida: number;
}

export interface PuntoEvolucionPeriodo {
  clave: string;
  etiqueta: string;
  ventasPresenciales: number;
  planSepareEntregados: number;
  actividadComercialCompletada: number;
  cobrosVentas: number;
  abonosPlanSepare: number;
  totalRecaudado: number;
}

export interface DanoVarianteResumen {
  varianteId: number;
  sku: string;
  productoNombre: string;
  categoriaNombre: string;
  atributo: string;
  unidadesDanadas: number;
  registros: number;
}

export interface PerdidasDanosAnaliticas {
  totalRegistrosBaja: number;
  totalUnidadesDanadas: number;
  notaMetodologica: string;
  porVariante: DanoVarianteResumen[];
}

export interface ProgresoMetaMensual {
  id: number | null;
  anio: number;
  mes: number;
  periodoEtiqueta: string;
  metaConfigurada: boolean;
  montoObjetivo: number | null;
  ventasPresencialesMes: number;
  planSepareEntregadosMes: number;
  actividadComercialCompletada: number;
  porcentajeCumplimiento: number | null;
  montoRestante: number | null;
  metaCumplida: boolean;
  estadoTexto: string;
  usuarioResponsableId: number | null;
  usuarioResponsableNombre: string | null;
  actualizadoEn: string | null;
}

export interface GuardarMetaMensualPayload {
  montoObjetivo: number;
}

export interface DashboardAnaliticasResponse {
  periodo: PeriodoAnaliticas;
  actividadComercial: ActividadComercial;
  comparacionPeriodoAnterior: ComparacionPeriodo;
  recaudacion: RecaudacionReal;
  planSepare: PlanSepareAnaliticas;
  metaMensual: ProgresoMetaMensual;
  evolucionDiaria: PuntoEvolucionPeriodo[];
  evolucionMensual: PuntoEvolucionPeriodo[];
  rankingProductos: RankingProductosAnaliticas;
  desempenoCajeros: DesempenoCajero[];
  perdidasDanos: PerdidasDanosAnaliticas;
}

export interface DashboardAnaliticasQueryParams {
  anio?: number;
  mes?: number;
  fechaInicio?: string;
  fechaFin?: string;
  mesesEvolucion?: number;
  topLimite?: number;
}

