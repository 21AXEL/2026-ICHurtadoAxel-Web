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
      description:
        'Supervisión en tiempo real de existencias, historial de movimientos, entradas, correcciones y bajas por daños.',
      implemented: true,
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
      description: 'Supervisión en vivo de sesiones de caja y ventas presenciales (cierres pendientes).',
      implemented: true,
    },
    {
      label: 'Analíticas',
      to: '/admin/analiticas',
      description: 'Dashboard gerencial de actividad comercial, recaudación real, Plan Separe, rankings y cajeros.',
      implemented: true,
    },
    {
      label: 'Metas',
      to: '/admin/metas',
      description: 'Configuración y seguimiento real de metas mensuales de actividad comercial completada.',
      implemented: true,
    },
    {
      label: 'Cierre mensual e informes',
      to: '/admin/cierre-mensual',
      description: 'Consolidación mensual del negocio y emisión de informes internos en PDF.',
      implemented: true,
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
      description: 'Registro de ventas presenciales en efectivo (tarifa minorista), vuelto y descuento de stock.',
      implemented: true,
    },
    {
      label: 'Productos',
      to: '/cajero/productos',
      description: 'Consulta en vivo de catálogo, variantes, precios vigentes y stock disponible.',
      implemented: true,
    },
    {
      label: 'Clientes',
      to: '/cajero/clientes',
      description: 'Registro y búsqueda de clientes para ventas y Plan Separe.',
      implemented: true,
    },
    {
      label: 'Plan Separe',
      to: '/cajero/plan-separe',
      description: 'Creación de apartados con reserva de stock, registro de abonos y entrega al completar pago.',
      implemented: true,
    },
    {
      label: 'Mi caja',
      to: '/cajero/mi-caja',
      description: 'Apertura de turno con fondo inicial USD, estado de tu caja actual e historial propio.',
      implemented: true,
    },
    {
      label: 'Historial',
      to: '/cajero/historial',
      description: 'Consulta en vivo de tus ventas registradas, detalles y comprobantes internos.',
      implemented: true,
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
      implemented: true,
    },
    {
      label: 'Existencias',
      to: '/inventario/existencias',
      description: 'Revisión en vivo de stock físico, reservado en Plan Separe y disponible.',
      implemented: true,
    },
    {
      label: 'Entradas',
      to: '/inventario/entradas',
      description: 'Registro de ingresos de nueva mercancía al inventario físico.',
      implemented: true,
    },
    {
      label: 'Correcciones',
      to: '/inventario/correcciones',
      description: 'Ajustes justificados por conteo físico con responsable y motivo.',
      implemented: true,
    },
    {
      label: 'Bajas por daños',
      to: '/inventario/bajas',
      description: 'Registro de unidades dañadas o defectuosas fuera de venta.',
      implemented: true,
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

