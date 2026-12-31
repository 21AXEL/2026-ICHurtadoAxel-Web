import type { NavIconName } from '../components/NavIcons';
import type { RolUsuario } from '../types/auth';

export interface NavItem {
  label: string;
  to: string;
  description: string;
  icon: NavIconName;
  implemented?: boolean;
  end?: boolean;
}

export const ROLE_NAV_ITEMS: Record<RolUsuario, NavItem[]> = {
  ADMINISTRADOR: [
    {
      label: 'Inicio',
      to: '/admin',
      description: 'Resumen general y accesos directos del negocio.',
      icon: 'home',
      implemented: true,
      end: true,
    },
    {
      label: 'Catálogo y precios',
      to: '/admin/catalogo',
      description: 'Productos, variantes y precios.',
      icon: 'catalog',
      implemented: true,
    },
    {
      label: 'Inventario',
      to: '/admin/inventario',
      description: 'Existencias, entradas, correcciones y bajas.',
      icon: 'boxes',
      implemented: true,
    },
    {
      label: 'Gestión de empleados',
      to: '/admin/empleados',
      description: 'Cuentas, roles y accesos del personal.',
      icon: 'users',
      implemented: true,
    },
    {
      label: 'Ventas y caja',
      to: '/admin/ventas-caja',
      description: 'Turnos de caja y ventas registradas.',
      icon: 'cashRegister',
      implemented: true,
    },
    {
      label: 'Analíticas',
      to: '/admin/analiticas',
      description: 'Ventas, recaudación, Plan Separe y cajeros.',
      icon: 'chart',
      implemented: true,
    },
    {
      label: 'Metas',
      to: '/admin/metas',
      description: 'Objetivos mensuales y cumplimiento.',
      icon: 'target',
      implemented: true,
    },
    {
      label: 'Cierre mensual e informes',
      to: '/admin/cierre-mensual',
      description: 'Consolidación mensual e informes PDF.',
      icon: 'fileReport',
      implemented: true,
    },
  ],
  CAJERO: [
    {
      label: 'Inicio',
      to: '/cajero',
      description: 'Accesos rápidos del punto de venta.',
      icon: 'home',
      implemented: true,
      end: true,
    },
    {
      label: 'Nueva venta',
      to: '/cajero/nueva-venta',
      description: 'Cobros en efectivo, transferencia o tarjeta.',
      icon: 'cartPlus',
      implemented: true,
    },
    {
      label: 'Productos',
      to: '/cajero/productos',
      description: 'Precios vigentes y stock disponible.',
      icon: 'catalog',
      implemented: true,
    },
    {
      label: 'Clientes',
      to: '/cajero/clientes',
      description: 'Registro y búsqueda de clientes.',
      icon: 'users',
      implemented: true,
    },
    {
      label: 'Plan Separe',
      to: '/cajero/plan-separe',
      description: 'Apartados, abonos y entregas.',
      icon: 'bookmark',
      implemented: true,
    },
    {
      label: 'Mi caja',
      to: '/cajero/mi-caja',
      description: 'Apertura, arqueo y cierre de turno.',
      icon: 'cashRegister',
      implemented: true,
    },
    {
      label: 'Historial',
      to: '/cajero/historial',
      description: 'Ventas y comprobantes del turno.',
      icon: 'history',
      implemented: true,
    },
  ],
  ENCARGADO_INVENTARIO: [
    {
      label: 'Inicio',
      to: '/inventario',
      description: 'Accesos rápidos de inventario.',
      icon: 'home',
      implemented: true,
      end: true,
    },
    {
      label: 'Productos',
      to: '/inventario/productos',
      description: 'Consulta de catálogo y precios.',
      icon: 'catalog',
      implemented: true,
    },
    {
      label: 'Existencias',
      to: '/inventario/existencias',
      description: 'Stock físico, reservado y disponible.',
      icon: 'boxes',
      implemented: true,
    },
    {
      label: 'Entradas',
      to: '/inventario/entradas',
      description: 'Ingresos de nueva mercancía.',
      icon: 'arrowIn',
      implemented: true,
    },
    {
      label: 'Correcciones',
      to: '/inventario/correcciones',
      description: 'Ajustes por conteo físico.',
      icon: 'sliders',
      implemented: true,
    },
    {
      label: 'Bajas por daños',
      to: '/inventario/bajas',
      description: 'Unidades dañadas o defectuosas.',
      icon: 'alertTriangle',
      implemented: true,
    },
  ],
};

export const ROLE_WELCOME_DESCRIPTIONS: Record<RolUsuario, string> = {
  ADMINISTRADOR: 'Supervisión general del negocio, catálogo, personal y cierres.',
  CAJERO: 'Operación diaria de ventas, clientes, Plan Separe y caja.',
  ENCARGADO_INVENTARIO: 'Control de existencias, ingresos, correcciones y bajas.',
};

