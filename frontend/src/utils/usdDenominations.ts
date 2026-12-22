import type { EstadoCuadreCaja, TipoMonedaArqueo } from '../types/caja';
import { formatUsd } from './productPresentation';

export interface UsdDenominationDef {
  key: string;
  tipoMoneda: TipoMonedaArqueo;
  valorDenominacion: number;
  valorCentavos: number;
  label: string;
}

export const CANTIDAD_MAX_DENOMINACION = 100000;

/**
 * Combinaciones oficiales USD aceptadas por CajaService.java y chk_arqueo_combinacion_usd (V1).
 * Todos los calculos locales se realizan en centavos enteros para evitar errores de punto flotante.
 */
export const USD_DENOMINATIONS: readonly UsdDenominationDef[] = [
  { key: 'BILLETE:100.00', tipoMoneda: 'BILLETE', valorDenominacion: 100.0, valorCentavos: 10000, label: 'Billete $100.00' },
  { key: 'BILLETE:50.00',  tipoMoneda: 'BILLETE', valorDenominacion: 50.0,  valorCentavos: 5000,  label: 'Billete $50.00' },
  { key: 'BILLETE:20.00',  tipoMoneda: 'BILLETE', valorDenominacion: 20.0,  valorCentavos: 2000,  label: 'Billete $20.00' },
  { key: 'BILLETE:10.00',  tipoMoneda: 'BILLETE', valorDenominacion: 10.0,  valorCentavos: 1000,  label: 'Billete $10.00' },
  { key: 'BILLETE:5.00',   tipoMoneda: 'BILLETE', valorDenominacion: 5.0,   valorCentavos: 500,   label: 'Billete $5.00' },
  { key: 'BILLETE:1.00',   tipoMoneda: 'BILLETE', valorDenominacion: 1.0,   valorCentavos: 100,   label: 'Billete $1.00' },
  { key: 'MONEDA:1.00',    tipoMoneda: 'MONEDA',  valorDenominacion: 1.0,   valorCentavos: 100,   label: 'Moneda $1.00' },
  { key: 'MONEDA:0.50',    tipoMoneda: 'MONEDA',  valorDenominacion: 0.5,   valorCentavos: 50,    label: 'Moneda $0.50' },
  { key: 'MONEDA:0.25',    tipoMoneda: 'MONEDA',  valorDenominacion: 0.25,  valorCentavos: 25,    label: 'Moneda $0.25' },
  { key: 'MONEDA:0.10',    tipoMoneda: 'MONEDA',  valorDenominacion: 0.1,   valorCentavos: 10,    label: 'Moneda $0.10' },
  { key: 'MONEDA:0.05',    tipoMoneda: 'MONEDA',  valorDenominacion: 0.05,  valorCentavos: 5,     label: 'Moneda $0.05' },
  { key: 'MONEDA:0.01',    tipoMoneda: 'MONEDA',  valorDenominacion: 0.01,  valorCentavos: 1,     label: 'Moneda $0.01' },
];

export const USD_BILLETES = USD_DENOMINATIONS.filter((d) => d.tipoMoneda === 'BILLETE');
export const USD_MONEDAS = USD_DENOMINATIONS.filter((d) => d.tipoMoneda === 'MONEDA');

export function createEmptyDenominationInputs(): Record<string, string> {
  const initial: Record<string, string> = {};
  for (const d of USD_DENOMINATIONS) {
    initial[d.key] = '0';
  }
  return initial;
}

export function usdToCents(amount: number): number {
  return Math.round(amount * 100);
}

export function centsToUsd(cents: number): number {
  return Number((cents / 100).toFixed(2));
}

export function formatCentsUsd(cents: number): string {
  return formatUsd(cents / 100);
}

export function formatSignedUsd(amount: number): string {
  const cents = usdToCents(amount);
  if (cents === 0) {
    return formatUsd(0);
  }
  const absFormatted = formatUsd(Math.abs(cents) / 100);
  return cents > 0 ? `+${absFormatted}` : `-${absFormatted}`;
}

export function estadoCuadreFromCents(diferenciaCentavos: number): EstadoCuadreCaja {
  if (diferenciaCentavos === 0) return 'CUADRADA';
  return diferenciaCentavos < 0 ? 'FALTANTE' : 'SOBRANTE';
}

export function getCuadrePillClass(cuadre: EstadoCuadreCaja | null): string {
  switch (cuadre) {
    case 'CUADRADA':
      return 'pill pill-success';
    case 'FALTANTE':
      return 'pill pill-danger';
    case 'SOBRANTE':
      return 'pill pill-info';
    default:
      return 'pill pill-muted';
  }
}

export function getCuadreLabel(cuadre: EstadoCuadreCaja | null): string {
  switch (cuadre) {
    case 'CUADRADA':
      return 'CUADRADA';
    case 'FALTANTE':
      return 'FALTANTE';
    case 'SOBRANTE':
      return 'SOBRANTE';
    default:
      return '—';
  }
}

export function parseNonNegativeInteger(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return 0;
  }
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > CANTIDAD_MAX_DENOMINACION) {
    return null;
  }
  return parsed;
}

