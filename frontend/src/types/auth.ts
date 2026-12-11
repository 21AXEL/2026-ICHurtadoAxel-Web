export type RolUsuario = 'ADMINISTRADOR' | 'ENCARGADO_INVENTARIO' | 'CAJERO';

export function getRolLabel(rol: RolUsuario): string {
  switch (rol) {
    case 'ADMINISTRADOR':
      return 'Gerente / Dueño';
    case 'ENCARGADO_INVENTARIO':
      return 'Encargado de inventario';
    case 'CAJERO':
      return 'Cajero';
  }
}

export function getHomeRouteForRole(rol: RolUsuario): string {
  switch (rol) {
    case 'ADMINISTRADOR':
      return '/admin';
    case 'CAJERO':
      return '/cajero';
    case 'ENCARGADO_INVENTARIO':
      return '/inventario';
  }
}

export function getRolePanelTitle(rol: RolUsuario): string {
  switch (rol) {
    case 'ADMINISTRADOR':
      return 'Panel del Gerente';
    case 'CAJERO':
      return 'Panel del Cajero';
    case 'ENCARGADO_INVENTARIO':
      return 'Panel de Inventario';
  }
}

export function getRolePillClass(rol: RolUsuario): string {
  switch (rol) {
    case 'ADMINISTRADOR':
      return 'pill pill-admin';
    case 'ENCARGADO_INVENTARIO':
      return 'pill pill-inventory';
    case 'CAJERO':
      return 'pill pill-cashier';
  }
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
  token: string | null;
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

