export type EstadoPeriodoCierre = 'EN_CURSO' | 'DISPONIBLE' | 'BLOQUEADO' | 'CERRADO';

export type EstadoValidacionCierre = 'APROBADO' | 'BLOQUEADO' | 'ADVERTENCIA';

export interface PeriodoCierreDisponible {
  anio: number;
  mes: number;
  etiqueta: string;
  estadoCierre: EstadoPeriodoCierre;
  mesFinalizado: boolean;
  cerrable: boolean;
  cierreId: number | null;
  numeroInforme: string | null;
  fechaCierre: string | null;
  sesionesAbiertasPendientes: number;
  tieneOperaciones: boolean;
}

export interface ValidacionCierreItem {
  codigo: string;
  titulo: string;
  estado: EstadoValidacionCierre;
  bloqueante: boolean;
  mensaje: string;
}

export interface SesionAbiertaBloqueante {
  sesionId: number;
  usuarioId: number;
  usuarioUsername: string;
  usuarioNombre: string;
  fechaApertura: string;
  montoInicial: number;
}

export interface CajeroSnapshot {
  usuarioId: number;
  usuarioUsername: string;
  usuarioNombre: string;
  rol: string;
  ventasPresencialesRegistradas: number;
  valorVentasRegistradas: number;
  ventasEfectivo: number;
  ventasTransferencia: number;
  ventasTarjeta: number;
  cantidadAbonosCobrados: number;
  valorAbonosCobrados: number;
  apartadosCreados: number;
  entregasRealizadas: number;
  valorEntregasRealizadas: number;
  totalRecaudadoCajero: number;
  actividadComercialAtribuida: number;
}

export interface ProductoSnapshot {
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

export interface VarianteSnapshot {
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

export interface BajaDanoSnapshot {
  ajusteId: number;
  fecha: string;
  sku: string;
  productoNombre: string;
  categoriaNombre: string;
  atributo: string;
  unidades: number;
  motivo: string;
  responsableNombre: string;
  responsableUsername: string;
}

export interface SesionCajaSnapshot {
  sesionId: number;
  usuarioNombre: string;
  usuarioUsername: string;
  fechaApertura: string;
  fechaCierre: string;
  montoInicial: number;
  totalEfectivoEsperado: number;
  totalContadoEfectivo: number;
  diferenciaEfectivo: number;
  totalTransferencias: number;
  totalTarjetas: number;
}

export interface CierreMensualDetalleSnapshot {
  leyendaDocumentoInterno: string;
  notaActividadComercial: string;
  notaRecaudacion: string;
  notaDanos: string;
  estadoMetaTexto: string;
  cajeros: CajeroSnapshot[];
  rankingProductos: ProductoSnapshot[];
  rankingVariantes: VarianteSnapshot[];
  detalleBajasDanos: BajaDanoSnapshot[];
  sesionesCajaCerradas: SesionCajaSnapshot[];
}

export interface CierreMensual {
  id: number | null;
  numeroInforme: string | null;
  anio: number;
  mes: number;
  periodoEtiqueta: string;
  zonaHoraria: string;
  usuarioCierreId: number | null;
  usuarioCierreUsername: string | null;
  usuarioCierreNombre: string | null;
  fechaCierre: string | null;
  // 1. Actividad comercial completada
  cantidadVentas: number;
  totalVentas: number;
  cantidadPlanesEntregados: number;
  totalPlanesEntregados: number;
  actividadComercialCompletada: number;
  totalOperacionesCompletadas: number;
  // 2. Recaudacion real (3 medios de pago)
  totalVentasEfectivo: number;
  totalVentasTransferencia: number;
  totalVentasTarjeta: number;
  cantidadAbonos: number;
  totalAbonos: number;
  totalAbonosEfectivo: number;
  totalAbonosTransferencia: number;
  totalAbonosTarjeta: number;
  totalRecaudado: number;
  totalRecaudadoEfectivo: number;
  totalRecaudadoTransferencia: number;
  totalRecaudadoTarjeta: number;
  totalEgresosEfectivo: number;
  // 3. Plan Separe del periodo
  planesCreadosPeriodo: number;
  valorPlanesCreadosPeriodo: number;
  // 4. Unidades comercializadas
  unidadesVentaDirecta: number;
  unidadesPlanSepareEntregado: number;
  unidadesComercializadasTotal: number;
  // 5. Sesiones de caja cerradas
  sesionesCajaCerradas: number;
  diferenciaArqueosAcumulada: number;
  // 6. Inventario y bajas por danos (PD-07)
  unidadesEntradasInventario: number;
  unidadesCorreccionesNetas: number;
  unidadesBajasDano: number;
  // 7. Meta mensual congelada (PD-09)
  metaConfigurada: boolean;
  metaMensualObjetivo: number | null;
  porcentajeCumplimientoMeta: number | null;
  // 8. Observacion y detalle inmutable
  observacion: string | null;
  detalleSnapshot: CierreMensualDetalleSnapshot;
}

export interface CierreMensualResumen {
  id: number;
  numeroInforme: string;
  anio: number;
  mes: number;
  periodoEtiqueta: string;
  usuarioCierreNombre: string;
  fechaCierre: string;
  cantidadVentas: number;
  totalVentas: number;
  cantidadPlanesEntregados: number;
  totalPlanesEntregados: number;
  actividadComercialCompletada: number;
  totalAbonos: number;
  totalRecaudado: number;
  sesionesCajaCerradas: number;
  diferenciaArqueosAcumulada: number;
  unidadesBajasDano: number;
  metaConfigurada: boolean;
  metaMensualObjetivo: number | null;
  porcentajeCumplimientoMeta: number | null;
}

export interface PrevisualizacionCierreMensual {
  anio: number;
  mes: number;
  periodoEtiqueta: string;
  zonaHoraria: string;
  yaCerrado: boolean;
  cierreExistenteId: number | null;
  numeroInformeExistente: string | null;
  puedeCerrar: boolean;
  validaciones: ValidacionCierreItem[];
  sesionesAbiertasBloqueantes: SesionAbiertaBloqueante[];
  resumenConsolidado: CierreMensual;
}

export interface ConfirmarCierreMensualPayload {
  anio: number;
  mes: number;
  confirmado: true;
  observacion?: string;
}

export interface PdfDownloadResult {
  blob: Blob;
  filename: string;
  contentType: string;
}

