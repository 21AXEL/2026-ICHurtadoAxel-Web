export type EstadoSesionCaja = 'ABIERTA' | 'CERRADA';

export interface AbrirCajaPayload {
  montoInicial: number;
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
  totalTransferencias: number | null;
  observacionCierre: string | null;
}

export interface EstadoCajaActual {
  tieneCajaAbierta: boolean;
  sesion: SesionCajaItem | null;
}

export interface SesionesSupervisionQueryParams {
  estado?: EstadoSesionCaja;
  usuarioId?: number;
  limite?: number;
}

