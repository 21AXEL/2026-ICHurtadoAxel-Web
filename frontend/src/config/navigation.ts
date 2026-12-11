import type { RolUsuario } from '../types/auth';

export interface NavItem {
  label: string;
  to: string;
  description: string;
  implemented?: boolean;
  end?: boolean;
}

export const ROLE_NAV_ITEMS: Record<RolUsuario, NavItem[]> = {
  ADMINISTRADOR: [
    {
      label: 'Inicio',
      to: '/admin',
      description: 'Resumen general y accesos directos del negocio.',
      implemented: true,
      end: true,
    },
    {
      label: 'Catálogo y precios',
      to: '/admin/catalogo',
      description: 'Administración de productos, variantes y precios minoristas y mayoristas.',
      implemented: true,
    },
    {
      label: 'Inventario',
      to: '/admin/inventario',
      description: 'Supervisión de existencias, entradas de mercancía y ajustes registrados.',
    },
    {
      label: 'Gestión de empleados',
      to: '/admin/empleados',
      description: 'Registro de cuentas de personal y asignación de roles operativos.',
      implemented: true,
    },
    {
      label: 'Ventas y caja',
      to: '/admin/ventas-caja',
      description: 'Seguimiento de ventas, cobros y cierres de caja por turno.',
    },
    {
      label: 'Analíticas',
      to: '/admin/analiticas',
      description: 'Indicadores de ventas por período, por cajero y productos destacados.',
    },
    {
      label: 'Metas',
      to: '/admin/metas',
      description: 'Configuración y seguimiento de metas mensuales de ventas.',
    },
    {
      label: 'Cierre mensual e informes',
      to: '/admin/cierre-mensual',
      description: 'Consolidación mensual del negocio y emisión de informes internos en PDF.',
    },
  ],
  CAJERO: [
    {
      label: 'Inicio',
      to: '/cajero',
      description: 'Accesos rápidos para la operación diaria en punto de venta.',
      implemented: true,
      end: true,
    },
    {
      label: 'Nueva venta',
      to: '/cajero/nueva-venta',
      description: 'Registro de ventas presenciales, cobros y emisión de comprobantes.',
    },
    {
      label: 'Productos',
      to: '/cajero/productos',
      description: 'Consulta de catálogo, variantes, precios vigentes y stock disponible.',
    },
    {
      label: 'Clientes',
      to: '/cajero/clientes',
      description: 'Registro y búsqueda de clientes para ventas y Plan Separe.',
    },
    {
      label: 'Plan Separe',
      to: '/cajero/plan-separe',
      description: 'Creación de apartados, registro de abonos y entrega de mercadería.',
    },
    {
      label: 'Mi caja',
      to: '/cajero/mi-caja',
      description: 'Apertura, control de movimientos y arqueo de cierre de tu turno.',
    },
    {
      label: 'Historial',
      to: '/cajero/historial',
      description: 'Consulta de ventas y abonos registrados en tu operación.',
    },
  ],
  ENCARGADO_INVENTARIO: [
    {
      label: 'Inicio',
      to: '/inventario',
      description: 'Accesos directos para el control de mercancía y existencias.',
      implemented: true,
      end: true,
    },
    {
      label: 'Productos',
      to: '/inventario/productos',
      description: 'Consulta del catálogo de productos, variantes y precios establecidos.',
    },
    {
      label: 'Existencias',
      to: '/inventario/existencias',
      description: 'Revisión de stock físico, reservado en Plan Separe y disponible.',
    },
    {
      label: 'Entradas',
      to: '/inventario/entradas',
      description: 'Registro de ingresos de nueva mercancía al inventario físico.',
    },
    {
      label: 'Correcciones',
      to: '/inventario/correcciones',
      description: 'Ajustes justificados por conteo físico con responsable y motivo.',
    },
    {
      label: 'Bajas por daños',
      to: '/inventario/bajas-danos',
      description: 'Registro de unidades dañadas o defectuosas fuera de venta.',
    },
  ],
};

export const ROLE_WELCOME_DESCRIPTIONS: Record<RolUsuario, string> = {
  ADMINISTRADOR:
    'Desde este panel puedes gestionar las cuentas del equipo y acceder a la supervisión general del catálogo, inventario, ventas y cierres del negocio.',
  CAJERO:
    'Desde este panel accederás a las herramientas de punto de venta para atender clientes, consultar productos, gestionar Plan Separe y operar tu caja.',
  ENCARGADO_INVENTARIO:
    'Desde este panel accederás al control de existencias, ingresos de mercancía, correcciones de inventario y registro de bajas por daños.',
};

