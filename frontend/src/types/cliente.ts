export interface ClienteItem {
  id: number;
  identificacion: string;
  nombreCompleto: string;
  telefono: string | null;
  esConsumidorFinal: boolean;
  creadoEn: string;
}

export interface CrearClientePayload {
  identificacion: string;
  nombreCompleto: string;
  telefono?: string | null;
}

export interface ClientesQueryParams {
  q?: string;
  incluirConsumidorFinal?: boolean;
  limite?: number;
}

