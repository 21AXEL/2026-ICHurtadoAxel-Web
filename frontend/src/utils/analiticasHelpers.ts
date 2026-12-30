import type {
  DashboardAnaliticasQueryParams,
  ProgresoMetaMensual,
} from '../types/analiticas';

export const ANIO_MINIMO_COMERCIAL = 2024;
export const ANIO_MAXIMO_COMERCIAL = 2100;
export const MAX_DIAS_RANGO_ANALITICAS = 366;
const MONTO_USD_PATTERN = /^\d{1,10}(\.\d{1,2})?$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const MESES_ES: ReadonlyArray<{ value: number; label: string }> = [
  { value: 1, label: 'Enero' },
  { value: 2, label: 'Febrero' },
  { value: 3, label: 'Marzo' },
  { value: 4, label: 'Abril' },
  { value: 5, label: 'Mayo' },
  { value: 6, label: 'Junio' },
  { value: 7, label: 'Julio' },
  { value: 8, label: 'Agosto' },
  { value: 9, label: 'Septiembre' },
  { value: 10, label: 'Octubre' },
  { value: 11, label: 'Noviembre' },
  { value: 12, label: 'Diciembre' },
];

export function getCurrentEcuadorYearMonth(now = new Date()): { anio: number; mes: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Guayaquil',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now);

  const yearPart = parts.find((p) => p.type === 'year')?.value;
  const monthPart = parts.find((p) => p.type === 'month')?.value;
  const anio = yearPart ? Number(yearPart) : now.getFullYear();
  const mes = monthPart ? Number(monthPart) : now.getMonth() + 1;
  return { anio, mes };
}

export function getCurrentEcuadorIsoDate(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Guayaquil',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function getFirstDayOfEcuadorMonth(anio: number, mes: number): string {
  return `${String(anio).padStart(4, '0')}-${String(mes).padStart(2, '0')}-01`;
}

export type FilterMode = 'mes' | 'rango';

export interface DashboardFilterFormState {
  mode: FilterMode;
  anio: number;
  mes: number;
  fechaInicio: string;
  fechaFin: string;
  mesesEvolucion: number;
  topLimite: number;
}

export function validateDashboardFilters(state: DashboardFilterFormState): {
  error: string | null;
  params: DashboardAnaliticasQueryParams | null;
} {
  if (state.mesesEvolucion < 3 || state.mesesEvolucion > 12) {
    return { error: 'Los meses de evolución deben estar entre 3 y 12.', params: null };
  }
  if (state.topLimite < 5 || state.topLimite > 50) {
    return { error: 'La cantidad en rankings debe estar entre 5 y 50.', params: null };
  }

  if (state.mode === 'mes') {
    if (
      !Number.isInteger(state.anio) ||
      state.anio < ANIO_MINIMO_COMERCIAL ||
      state.anio > ANIO_MAXIMO_COMERCIAL
    ) {
      return {
        error: `El año debe estar entre ${ANIO_MINIMO_COMERCIAL} y ${ANIO_MAXIMO_COMERCIAL}.`,
        params: null,
      };
    }
    if (!Number.isInteger(state.mes) || state.mes < 1 || state.mes > 12) {
      return { error: 'Selecciona un mes válido (enero a diciembre).', params: null };
    }
    return {
      error: null,
      params: {
        anio: state.anio,
        mes: state.mes,
        mesesEvolucion: state.mesesEvolucion,
        topLimite: state.topLimite,
      },
    };
  }

  if (!ISO_DATE_PATTERN.test(state.fechaInicio) || !ISO_DATE_PATTERN.test(state.fechaFin)) {
    return { error: 'Selecciona fechas válidas de inicio y fin (AAAA-MM-DD).', params: null };
  }

  const startMs = Date.parse(`${state.fechaInicio}T00:00:00Z`);
  const endMs = Date.parse(`${state.fechaFin}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    return { error: 'Las fechas seleccionadas no son válidas.', params: null };
  }
  if (startMs > endMs) {
    return {
      error: 'La fecha de inicio no puede ser posterior a la fecha de fin.',
      params: null,
    };
  }
  const days = Math.floor((endMs - startMs) / 86_400_000) + 1;
  if (days > MAX_DIAS_RANGO_ANALITICAS) {
    return {
      error: `El rango personalizado no puede superar ${MAX_DIAS_RANGO_ANALITICAS} días.`,
      params: null,
    };
  }

  return {
    error: null,
    params: {
      fechaInicio: state.fechaInicio,
      fechaFin: state.fechaFin,
      mesesEvolucion: state.mesesEvolucion,
      topLimite: state.topLimite,
    },
  };
}

export function validateMetaObjetivoInput(raw: string): {
  value: number | null;
  error: string | null;
} {
  const norm = raw.trim().replace(',', '.');
  if (!norm) {
    return { value: null, error: 'Ingresa el monto objetivo mensual en USD.' };
  }
  if (!MONTO_USD_PATTERN.test(norm)) {
    return {
      value: null,
      error: 'El monto objetivo debe ser un número válido con máximo 2 decimales.',
    };
  }
  const parsed = Number(norm);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return { value: null, error: 'El monto objetivo debe ser mayor a $0.00.' };
  }
  if (parsed > 9999999999.99) {
    return { value: null, error: 'El monto objetivo excede el límite permitido.' };
  }
  return { value: Number(parsed.toFixed(2)), error: null };
}

export interface VariationDisplay {
  label: string;
  tone: 'positive' | 'negative' | 'neutral';
  hasBase: boolean;
}

export function formatVariationBadge(
  porcentaje: number | null,
  diferenciaMonto: number
): VariationDisplay {
  if (porcentaje === null || !Number.isFinite(porcentaje)) {
    return {
      label: 'Sin base comparable',
      tone: 'neutral',
      hasBase: false,
    };
  }
  const sign = porcentaje > 0 ? '+' : '';
  const tone: VariationDisplay['tone'] =
    diferenciaMonto > 0 ? 'positive' : diferenciaMonto < 0 ? 'negative' : 'neutral';
  return {
    label: `${sign}${porcentaje.toFixed(2)}%`,
    tone,
    hasBase: true,
  };
}

/**
 * Limita la longitud visual de la barra al rango [0, 100], conservando el porcentaje real para el texto.
 */
export function clampGoalBarPercent(porcentaje: number | null): number {
  if (porcentaje === null || !Number.isFinite(porcentaje) || porcentaje <= 0) {
    return 0;
  }
  return Math.min(100, Number(porcentaje.toFixed(2)));
}

export function getGoalStatusDisplay(meta: ProgresoMetaMensual): {
  badgeText: string;
  pillClass: string;
  percentText: string;
  barWidthPct: number;
} {
  if (!meta.metaConfigurada || meta.porcentajeCumplimiento === null) {
    return {
      badgeText: 'Sin meta configurada',
      pillClass: 'pill pill-muted',
      percentText: 'Sin meta configurada',
      barWidthPct: 0,
    };
  }
  const pct = meta.porcentajeCumplimiento;
  if (pct > 100) {
    return {
      badgeText: 'Meta superada',
      pillClass: 'pill pill-success',
      percentText: `${pct.toFixed(2)}%`,
      barWidthPct: 100,
    };
  }
  if (meta.metaCumplida || pct >= 100) {
    return {
      badgeText: 'Meta alcanzada',
      pillClass: 'pill pill-success',
      percentText: `${pct.toFixed(2)}%`,
      barWidthPct: 100,
    };
  }
  return {
    badgeText: 'En progreso',
    pillClass: 'pill pill-info',
    percentText: `${pct.toFixed(2)}%`,
    barWidthPct: clampGoalBarPercent(pct),
  };
}

export interface RankingBarSegment {
  id: string;
  label: string;
  sublabel: string;
  directaValue: number;
  planSepareValue: number;
  totalValue: number;
  directaPctOfMax: number;
  planSeparePctOfMax: number;
}

export function computeRankingBarSegments(
  items: ReadonlyArray<{
    id: string;
    label: string;
    sublabel: string;
    directaValue: number;
    planSepareValue: number;
    totalValue: number;
  }>
): RankingBarSegment[] {
  const maxVal = items.reduce((acc, it) => Math.max(acc, it.totalValue), 0);
  if (maxVal <= 0) {
    return items.map((it) => ({
      ...it,
      directaPctOfMax: 0,
      planSeparePctOfMax: 0,
    }));
  }
  return items.map((it) => ({
    ...it,
    directaPctOfMax: Number(((it.directaValue / maxVal) * 100).toFixed(2)),
    planSeparePctOfMax: Number(((it.planSepareValue / maxVal) * 100).toFixed(2)),
  }));
}

