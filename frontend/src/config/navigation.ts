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
      description: 'Administración de productos, variantes y precios minoristas y mayoristas.',
      icon: 'catalog',
      implemented: true,
    },
    {
      label: 'Inventario',
      to: '/admin/inventario',
      description:
        'Supervisión en tiempo real de existencias, historial de movimientos, entradas, correcciones y bajas por daños.',
      icon: 'boxes',
      implemented: true,
    },
    {
      label: 'Gestión de empleados',
      to: '/admin/empleados',
      description: 'Registro de cuentas de personal y asignación de roles operativos.',
      icon: 'users',
      implemented: true,
    },
    {
      label: 'Ventas y caja',
      to: '/admin/ventas-caja',
      description: 'Supervisión en vivo de sesiones de caja y ventas presenciales.',
      icon: 'cashRegister',
      implemented: true,
    },
    {
      label: 'Analíticas',
      to: '/admin/analiticas',
      description: 'Dashboard gerencial de actividad comercial, recaudación real, Plan Separe, rankings y cajeros.',
      icon: 'chart',
      implemented: true,
    },
    {
      label: 'Metas',
      to: '/admin/metas',
      description: 'Configuración y seguimiento real de metas mensuales de actividad comercial completada.',
      icon: 'target',
      implemented: true,
    },
    {
      label: 'Cierre mensual e informes',
      to: '/admin/cierre-mensual',
      description: 'Consolidación mensual del negocio y emisión de informes internos en PDF.',
      icon: 'fileReport',
      implemented: true,
    },
  ],
  CAJERO: [
    {
      label: 'Inicio',
      to: '/cajero',
      description: 'Accesos rápidos para la operación diaria en punto de venta.',
      icon: 'home',
      implemented: true,
      end: true,
    },
    {
      label: 'Nueva venta',
      to: '/cajero/nueva-venta',
      description: 'Registro de ventas presenciales, cobros, vuelto y descuento automático de stock.',
      icon: 'cartPlus',
      implemented: true,
    },
    {
      label: 'Productos',
      to: '/cajero/productos',
      description: 'Consulta en vivo de catálogo, variantes, precios vigentes y stock disponible.',
      icon: 'catalog',
      implemented: true,
    },
    {
      label: 'Clientes',
      to: '/cajero/clientes',
      description: 'Registro y búsqueda de clientes para ventas y Plan Separe.',
      icon: 'users',
      implemented: true,
    },
    {
      label: 'Plan Separe',
      to: '/cajero/plan-separe',
      description: 'Creación de apartados con reserva de stock, registro de abonos y entrega al completar pago.',
      icon: 'bookmark',
      implemented: true,
    },
    {
      label: 'Mi caja',
      to: '/cajero/mi-caja',
      description: 'Apertura de turno con fondo inicial USD, arqueo por denominaciones y cierre de caja.',
      icon: 'cashRegister',
      implemented: true,
    },
    {
      label: 'Historial',
      to: '/cajero/historial',
      description: 'Consulta en vivo de tus ventas registradas, detalles y comprobantes internos.',
      icon: 'history',
      implemented: true,
    },
  ],
  ENCARGADO_INVENTARIO: [
    {
      label: 'Inicio',
      to: '/inventario',
      description: 'Accesos directos para el control de mercancía y existencias.',
      icon: 'home',
      implemented: true,
      end: true,
    },
    {
      label: 'Productos',
      to: '/inventario/productos',
      description: 'Consulta del catálogo de productos, variantes y precios establecidos.',
      icon: 'catalog',
      implemented: true,
    },
    {
      label: 'Existencias',
      to: '/inventario/existencias',
      description: 'Revisión en vivo de stock físico, reservado en Plan Separe y disponible.',
      icon: 'boxes',
      implemented: true,
    },
    {
      label: 'Entradas',
      to: '/inventario/entradas',
      description: 'Registro de ingresos de nueva mercancía al inventario físico.',
      icon: 'arrowIn',
      implemented: true,
    },
    {
      label: 'Correcciones',
      to: '/inventario/correcciones',
      description: 'Ajustes justificados por conteo físico con responsable y motivo.',
      icon: 'sliders',
      implemented: true,
    },
    {
      label: 'Bajas por daños',
      to: '/inventario/bajas',
      description: 'Registro de unidades dañadas o defectuosas fuera de venta.',
      icon: 'alertTriangle',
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

