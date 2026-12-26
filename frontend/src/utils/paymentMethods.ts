import type { MedioPago } from '../types/venta';

export const MEDIOS_PAGO_OPCIONES: ReadonlyArray<{
  value: MedioPago;
  label: string;
  shortDesc: string;
}> = [
  {
    value: 'EFECTIVO',
    label: 'Efectivo',
    shortDesc: 'Ingresa a gaveta y calcula vuelto',
  },
  {
    value: 'TRANSFERENCIA',
    label: 'Transferencia',
    shortDesc: 'N.º de comprobante o referencia',
  },
  {
    value: 'TARJETA',
    label: 'Tarjeta',
    shortDesc: 'Requiere autorización del datáfono',
  },
];

export function getPaymentMethodLabel(medio: MedioPago): string {
  switch (medio) {
    case 'EFECTIVO':
      return 'Efectivo';
    case 'TRANSFERENCIA':
      return 'Transferencia';
    case 'TARJETA':
      return 'Tarjeta';
  }
}

export function getPaymentMethodPillClass(medio: MedioPago): string {
  switch (medio) {
    case 'EFECTIVO':
      return 'pill pill-success';
    case 'TRANSFERENCIA':
      return 'pill pill-info';
    case 'TARJETA':
      return 'pill pill-simple';
  }
}

export function containsControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

