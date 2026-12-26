export type EstadoSesionCaja = 'ABIERTA' | 'CERRADA';
export type TipoMonedaArqueo = 'BILLETE' | 'MONEDA';
export type EstadoCuadreCaja = 'CUADRADA' | 'FALTANTE' | 'SOBRANTE';

export interface AbrirCajaPayload {
  montoInicial: number;
}

export interface DenominacionArqueoPayload {
  tipoMoneda: TipoMonedaArqueo;
  valorDenominacion: number;
  cantidad: number;
}

export interface CerrarCajaPayload {
  denominaciones: DenominacionArqueoPayload[];
  observacionCierre?: string | null;
}

export interface SesionCajaItem {
  id: number;
  usuarioId: number;
  usuarioUsername: string;
  usuarioNombre: string;
  fechaApertura: string;
  fechaCierre: string | null;
  montoInicial: number;
  estado: EstadoSesionCaja;
  totalEfectivoEsperado: number | null;
  totalContadoEfectivo: number | null;
  diferenciaEfectivo: number | null;
  resultadoCuadre: EstadoCuadreCaja | null;
  totalTransferencias: number | null;
  totalTarjetas: number | null;
  observacionCierre: string | null;
}

export interface EstadoCajaActual {
  tieneCajaAbierta: boolean;
  sesion: SesionCajaItem | null;
}

export interface ArqueoDenominacionItem {
  id: number;
  tipoMoneda: TipoMonedaArqueo;
  valorDenominacion: number;
  cantidad: number;
  subtotal: number;
}

export interface ResumenFinancieroCaja {
  montoInicial: number;
  totalVentasEfectivo: number;
  cantidadVentasEfectivo: number;
  totalVentasTransferencia: number;
  cantidadVentasTransferencia: number;
  totalVentasTarjeta: number;
  cantidadVentasTarjeta: number;
  totalAbonosEfectivo: number;
  cantidadAbonosEfectivo: number;
  totalAbonosTransferencia: number;
  cantidadAbonosTransferencia: number;
  totalAbonosTarjeta: number;
  cantidadAbonosTarjeta: number;
  totalEgresosEfectivo: number;
  cantidadEgresosEfectivo: number;
  totalIngresosEfectivo: number;
  totalEfectivoEsperado: number;
  totalTransferencias: number;
  totalTarjetas: number;
  cantidadMovimientos: number;
}

export interface DetalleSesionCaja {
  sesion: SesionCajaItem;
  resumenFinanciero: ResumenFinancieroCaja;
  resultadoCuadre: EstadoCuadreCaja | null;
  arqueoDenominaciones: ArqueoDenominacionItem[];
}

export interface SesionesSupervisionQueryParams {
  estado?: EstadoSesionCaja;
  usuarioId?: number;
  limite?: number;
}
