import type { RolUsuario } from './auth';

export type RolEmpleado = 'CAJERO' | 'ENCARGADO_INVENTARIO';

export interface CreateUsuarioPayload {
  nombreCompleto: string;
  username: string;
  password: string;
  rol: RolEmpleado;
}

export interface ActualizarUsuarioPayload {
  nombreCompleto: string;
}

export interface CambiarEstadoUsuarioPayload {
  activo: boolean;
}

export interface RestablecerPasswordPayload {
  nuevaPassword: string;
}

export interface UsuarioItem {
  id: number;
  username: string;
  nombreCompleto: string;
  rol: RolUsuario;
  activo: boolean;
  creadoEn: string;
}
