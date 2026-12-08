export type RolUsuario = 'ADMINISTRADOR' | 'CAJERO';

export function getRolLabel(rol: RolUsuario): string {
  return rol === 'ADMINISTRADOR' ? 'Encargado de tienda' : 'Cajero';
}

export interface UsuarioProfile {
  id: number;
  username: string;
  nombreCompleto: string;
  rol: RolUsuario;
  activo: boolean;
}

export interface LoginRequest {
  username: string;
  password: string;
}

export interface LoginResponse {
  token: string;
  tokenType: string;
  expiresInSeconds: number;
  usuario: UsuarioProfile;
}

export interface ApiErrorResponse {
  timestamp?: string;
  status: number;
  error?: string;
  message: string;
  path?: string;
}

