export interface CategoriaItem {
  id: number;
  nombre: string;
  activa: boolean;
}

export interface CategoriaPayload {
  nombre: string;
  activa?: boolean;
}

export interface VarianteItem {
  id: number;
  productoId: number;
  productoNombre: string;
  categoriaNombre: string;
  sku: string;
  atributo: string;
  precioMinorista: number;
  precioMayorista: number;
  productoCantidadMinimaMayorista: number | null;
  stockFisico: number;
  stockReservado: number;
  stockDisponible: number;
  activo: boolean;
}

export interface VariantePayload {
  sku: string;
  atributo?: string;
  precioMinorista: number;
  precioMayorista: number;
  activo?: boolean;
}

export interface ProductoItem {
  id: number;
  categoriaId: number;
  categoriaNombre: string;
  nombre: string;
  descripcion: string | null;
  activo: boolean;
  cantidadMinimaMayorista: number | null;
  creadoEn: string;
  variantes: VarianteItem[];
}

export interface ProductoPayload {
  categoriaId: number;
  nombre: string;
  descripcion?: string | null;
  activo?: boolean;
  cantidadMinimaMayorista?: number | null;
}

