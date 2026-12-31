import { useState } from 'react';
import type {
  DistribucionMedioPago,
  EstadoPlanResumen,
  ProgresoMetaMensual,
  PuntoEvolucionPeriodo,
} from '../../types/analiticas';
import {
  computeRankingBarSegments,
  getGoalStatusDisplay,
} from '../../utils/analiticasHelpers';
import { formatUsd } from '../../utils/productPresentation';
import { formatUnidades } from '../../utils/quantityFormat';

// =============================================================================
// 1. GRAFICO DE EVOLUCION DIARIA (BARRAS APILADAS: VENTAS + PLAN SEPARE ENTREGADO)
// =============================================================================
interface DailyStackedBarChartProps {
  puntos: PuntoEvolucionPeriodo[];
}

export function DailyStackedBarChart({ puntos }: DailyStackedBarChartProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const hasData = puntos.some((p) => p.actividadComercialCompletada > 0);
  if (puntos.length === 0 || !hasData) {
    return (
      <div className="chart-empty-state">
        Sin actividad comercial completada registrada en los días de este período.
      </div>
    );
  }

  const maxVal = Math.max(...puntos.map((p) => p.actividadComercialCompletada), 1);
  const width = 680;
  const height = 240;
  const padL = 56;
  const padR = 14;
  const padT = 16;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const slotW = plotW / Math.max(puntos.length, 1);
  const barW = Math.max(5, Math.min(24, slotW * 0.68));
  const labelEvery = Math.max(1, Math.ceil(puntos.length / 8));
  const gridTicks = [0, 0.25, 0.5, 0.75, 1];

  const hovered = activeIndex !== null ? puntos[activeIndex] ?? null : null;

  return (
    <div className="chart-wrapper">
      <div className="chart-legend" aria-label="Leyenda evolución diaria">
        <span className="chart-legend-item">
          <span className="legend-swatch swatch-blue" aria-hidden="true" />
          Ventas presenciales
        </span>
        <span className="chart-legend-item">
          <span className="legend-swatch swatch-emerald" aria-hidden="true" />
          Plan Separe entregados
        </span>
        <span className="chart-legend-item chart-legend-note">
          Altura total = Actividad comercial completada
        </span>
      </div>

      <div className="chart-svg-scroll">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="chart-svg"
          role="img"
          aria-label="Gráfico de barras de evolución diaria de ventas presenciales y Plan Separe entregados"
        >
          {gridTicks.map((ratio) => {
            const y = padT + plotH - ratio * plotH;
            const val = maxVal * ratio;
            return (
              <g key={ratio}>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={y}
                  y2={y}
                  stroke="#e2e8f0"
                  strokeDasharray={ratio === 0 ? undefined : '3 3'}
                />
                <text
                  x={padL - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="10"
                  fill="#64748b"
                >
                  ${Math.round(val)}
                </text>
              </g>
            );
          })}

          {puntos.map((p, idx) => {
            const xCenter = padL + idx * slotW + slotW / 2;
            const xBar = xCenter - barW / 2;
            const hVenta = (p.ventasPresenciales / maxVal) * plotH;
            const hPlan = (p.planSepareEntregados / maxVal) * plotH;
            const yVenta = padT + plotH - hVenta;
            const yPlan = yVenta - hPlan;
            const isActive = activeIndex === idx;

            return (
              <g
                key={p.clave}
                tabIndex={0}
                role="button"
                aria-label={`${p.etiqueta}: Ventas ${formatUsd(p.ventasPresenciales)}, Plan Separe entregados ${formatUsd(p.planSepareEntregados)}, Actividad ${formatUsd(p.actividadComercialCompletada)}`}
                onMouseEnter={() => setActiveIndex(idx)}
                onMouseLeave={() => setActiveIndex(null)}
                onFocus={() => setActiveIndex(idx)}
                onBlur={() => setActiveIndex(null)}
                style={{ cursor: 'pointer', outline: 'none' }}
              >
                {isActive && (
                  <rect
                    x={padL + idx * slotW}
                    y={padT}
                    width={slotW}
                    height={plotH}
                    fill="rgba(37, 99, 235, 0.07)"
                    rx="4"
                  />
                )}
                {hVenta > 0 && (
                  <rect
                    x={xBar}
                    y={yVenta}
                    width={barW}
                    height={hVenta}
                    fill="#2563eb"
                    rx={hPlan > 0 ? 0 : 3}
                  />
                )}
                {hPlan > 0 && (
                  <rect
                    x={xBar}
                    y={yPlan}
                    width={barW}
                    height={hPlan}
                    fill="#10b981"
                    rx="3"
                  />
                )}
                {(idx % labelEvery === 0 || idx === puntos.length - 1) && (
                  <text
                    x={xCenter}
                    y={height - 10}
                    textAnchor="middle"
                    fontSize="10"
                    fill="#475569"
                  >
                    {p.etiqueta}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      <div className="chart-tooltip-bar" role="status" aria-live="polite">
        {hovered ? (
          <>
            <strong>{hovered.etiqueta} ({hovered.clave}):</strong>{' '}
            <span>Actividad completada: <strong>{formatUsd(hovered.actividadComercialCompletada)}</strong></span>
            <span> · Ventas: {formatUsd(hovered.ventasPresenciales)}</span>
            <span> · Plan Separe entregado: {formatUsd(hovered.planSepareEntregados)}</span>
            <span> · Recaudado ese día: {formatUsd(hovered.totalRecaudado)}</span>
          </>
        ) : (
          <span>Pasa el cursor o enfoca una barra para ver el detalle exacto del día.</span>
        )}
      </div>
    </div>
  );
}

// =============================================================================
// 2. GRAFICO DE EVOLUCION MENSUAL (BARRAS AGRUPADAS: ACTIVIDAD VS RECAUDACION)
// =============================================================================
interface MonthlyComparisonChartProps {
  puntos: PuntoEvolucionPeriodo[];
}

export function MonthlyComparisonChart({ puntos }: MonthlyComparisonChartProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const hasData = puntos.some(
    (p) => p.actividadComercialCompletada > 0 || p.totalRecaudado > 0
  );
  if (puntos.length === 0 || !hasData) {
    return (
      <div className="chart-empty-state">
        Sin actividad comercial ni recaudación registrada en los últimos meses consultados.
      </div>
    );
  }

  const maxVal = Math.max(
    ...puntos.flatMap((p) => [p.actividadComercialCompletada, p.totalRecaudado]),
    1
  );
  const width = 680;
  const height = 240;
  const padL = 56;
  const padR = 14;
  const padT = 16;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;
  const slotW = plotW / Math.max(puntos.length, 1);
  const pairGap = 4;
  const barW = Math.max(8, Math.min(24, (slotW * 0.7 - pairGap) / 2));
  const gridTicks = [0, 0.25, 0.5, 0.75, 1];

  const hovered = activeIndex !== null ? puntos[activeIndex] ?? null : null;

  return (
    <div className="chart-wrapper">
      <div className="chart-legend" aria-label="Leyenda evolución mensual">
        <span className="chart-legend-item">
          <span className="legend-swatch swatch-indigo" aria-hidden="true" />
          Actividad comercial completada
        </span>
        <span className="chart-legend-item">
          <span className="legend-swatch swatch-teal" aria-hidden="true" />
          Recaudación real (cobros)
        </span>
      </div>

      <div className="chart-svg-scroll">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="chart-svg"
          role="img"
          aria-label="Gráfico de barras agrupadas de evolución mensual comparando actividad comercial completada y recaudación real"
        >
          {gridTicks.map((ratio) => {
            const y = padT + plotH - ratio * plotH;
            const val = maxVal * ratio;
            return (
              <g key={ratio}>
                <line
                  x1={padL}
                  x2={width - padR}
                  y1={y}
                  y2={y}
                  stroke="#e2e8f0"
                  strokeDasharray={ratio === 0 ? undefined : '3 3'}
                />
                <text
                  x={padL - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="10"
                  fill="#64748b"
                >
                  ${Math.round(val)}
                </text>
              </g>
            );
          })}

          {puntos.map((p, idx) => {
            const xCenter = padL + idx * slotW + slotW / 2;
            const xLeft = xCenter - barW - pairGap / 2;
            const xRight = xCenter + pairGap / 2;
            const hAct = (p.actividadComercialCompletada / maxVal) * plotH;
            const hRec = (p.totalRecaudado / maxVal) * plotH;
            const isActive = activeIndex === idx;

            return (
              <g
                key={p.clave}
                tabIndex={0}
                role="button"
                aria-label={`${p.etiqueta}: Actividad ${formatUsd(p.actividadComercialCompletada)}, Recaudación ${formatUsd(p.totalRecaudado)}`}
                onMouseEnter={() => setActiveIndex(idx)}
                onMouseLeave={() => setActiveIndex(null)}
                onFocus={() => setActiveIndex(idx)}
                onBlur={() => setActiveIndex(null)}
                style={{ cursor: 'pointer', outline: 'none' }}
              >
                {isActive && (
                  <rect
                    x={padL + idx * slotW + 2}
                    y={padT}
                    width={slotW - 4}
                    height={plotH}
                    fill="rgba(79, 70, 229, 0.07)"
                    rx="6"
                  />
                )}
                {hAct > 0 && (
                  <rect
                    x={xLeft}
                    y={padT + plotH - hAct}
                    width={barW}
                    height={hAct}
                    fill="#4f46e5"
                    rx="3"
                  />
                )}
                {hRec > 0 && (
                  <rect
                    x={xRight}
                    y={padT + plotH - hRec}
                    width={barW}
                    height={hRec}
                    fill="#0d9488"
                    rx="3"
                  />
                )}
                <text
                  x={xCenter}
                  y={height - 10}
                  textAnchor="middle"
                  fontSize="10"
                  fill="#475569"
                >
                  {p.etiqueta}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="chart-tooltip-bar" role="status" aria-live="polite">
        {hovered ? (
          <>
            <strong>{hovered.etiqueta}:</strong>{' '}
            <span>
              Actividad: <strong>{formatUsd(hovered.actividadComercialCompletada)}</strong> (Ventas{' '}
              {formatUsd(hovered.ventasPresenciales)} + PS entregado{' '}
              {formatUsd(hovered.planSepareEntregados)})
            </span>
            <span>
              {' '}
              · Recaudado: <strong>{formatUsd(hovered.totalRecaudado)}</strong> (Ventas{' '}
              {formatUsd(hovered.cobrosVentas)} + Abonos {formatUsd(hovered.abonosPlanSepare)})
            </span>
          </>
        ) : (
          <span>
            Pasa el cursor o enfoca un mes para comparar actividad comercial completada vs dinero
            recaudado.
          </span>
        )}
      </div>
    </div>
  );
}

// =============================================================================
// 3. GRAFICO DE DISTRIBUCION POR MEDIO DE PAGO (DONUT SVG + BARRAS)
// =============================================================================
const PAYMENT_COLORS: Record<string, string> = {
  EFECTIVO: '#16a34a',
  TRANSFERENCIA: '#2563eb',
  TARJETA: '#7c3aed',
};

interface PaymentDistributionChartProps {
  distribucion: DistribucionMedioPago[];
  totalCobrado: number;
}

export function PaymentDistributionChart({
  distribucion,
  totalCobrado,
}: PaymentDistributionChartProps) {
  if (totalCobrado <= 0) {
    return (
      <div className="chart-empty-state">
        Sin cobros registrados en caja durante el período consultado.
      </div>
    );
  }

  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  let cumulativePct = 0;

  return (
    <div className="payment-chart-layout">
      <div className="donut-box">
        <svg
          viewBox="0 0 160 160"
          className="donut-svg"
          role="img"
          aria-label={`Distribución de cobros por medio de pago sobre un total de ${formatUsd(totalCobrado)}`}
        >
          <circle
            cx="80"
            cy="80"
            r={radius}
            fill="none"
            stroke="#e2e8f0"
            strokeWidth="22"
          />
          {distribucion.map((item) => {
            if (item.porcentajeParticipacion <= 0) return null;
            const dash = (item.porcentajeParticipacion / 100) * circumference;
            const offset = -(cumulativePct / 100) * circumference;
            cumulativePct += item.porcentajeParticipacion;
            return (
              <circle
                key={item.medioPago}
                cx="80"
                cy="80"
                r={radius}
                fill="none"
                stroke={PAYMENT_COLORS[item.medioPago] ?? '#64748b'}
                strokeWidth="22"
                strokeDasharray={`${dash} ${circumference}`}
                strokeDashoffset={offset}
                transform="rotate(-90 80 80)"
              />
            );
          })}
          <text x="80" y="74" textAnchor="middle" fontSize="10" fill="#64748b">
            Cobrado
          </text>
          <text x="80" y="92" textAnchor="middle" fontSize="14" fontWeight="700" fill="#0f172a">
            {formatUsd(totalCobrado)}
          </text>
        </svg>
      </div>

      <div className="payment-bars-list">
        {distribucion.map((item) => {
          const color = PAYMENT_COLORS[item.medioPago] ?? '#64748b';
          return (
            <div key={item.medioPago} className="payment-bar-row">
              <div className="payment-bar-head">
                <span className="chart-legend-item">
                  <span
                    className="legend-swatch"
                    style={{ background: color }}
                    aria-hidden="true"
                  />
                  <strong>{item.etiqueta}</strong>
                  <span className="cell-subtext-inline">
                    ({item.cantidadOperaciones}{' '}
                    {item.cantidadOperaciones === 1 ? 'operación' : 'operaciones'})
                  </span>
                </span>
                <strong>
                  {formatUsd(item.montoTotal)} ({item.porcentajeParticipacion.toFixed(1)}%)
                </strong>
              </div>
              <div className="hbar-track" aria-hidden="true">
                <div
                  className="hbar-fill"
                  style={{
                    width: `${Math.min(100, item.porcentajeParticipacion)}%`,
                    background: color,
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// =============================================================================
// 4. GRAFICO DE BARRAS HORIZONTALES PARA RANKING DE PRODUCTOS / VARIANTES
// =============================================================================
interface HorizontalRankingBarChartProps {
  items: ReadonlyArray<{
    id: string;
    label: string;
    sublabel: string;
    directaValue: number;
    planSepareValue: number;
    totalValue: number;
    secondaryText: string;
  }>;
  metric: 'unidades' | 'valor';
  emptyMessage: string;
}

export function HorizontalRankingBarChart({
  items,
  metric,
  emptyMessage,
}: HorizontalRankingBarChartProps) {
  if (items.length === 0) {
    return <div className="chart-empty-state">{emptyMessage}</div>;
  }

  const segments = computeRankingBarSegments(items);
  const formatPrimary = (val: number) =>
    metric === 'valor' ? formatUsd(val) : formatUnidades(val);

  return (
    <div className="chart-wrapper">
      <div className="chart-legend" aria-label="Leyenda canales del ranking">
        <span className="chart-legend-item">
          <span className="legend-swatch swatch-blue" aria-hidden="true" />
          Venta directa
        </span>
        <span className="chart-legend-item">
          <span className="legend-swatch swatch-emerald" aria-hidden="true" />
          Plan Separe entregado
        </span>
      </div>

      <div className="ranking-bars-stack">
        {segments.map((seg, idx) => {
          const original = items[idx];
          return (
            <div key={seg.id} className="ranking-bar-item">
              <div className="ranking-bar-head">
                <div className="ranking-bar-title">
                  <span className="ranking-rank-badge">#{idx + 1}</span>
                  <div>
                    <strong>{seg.label}</strong>
                    <div className="cell-subtext-inline">{seg.sublabel}</div>
                  </div>
                </div>
                <div className="ranking-bar-values">
                  <strong>{formatPrimary(seg.totalValue)}</strong>
                  <div className="cell-subtext-inline">{original.secondaryText}</div>
                </div>
              </div>

              <div
                className="hbar-track hbar-track-lg"
                role="img"
                aria-label={`${seg.label}: total ${formatPrimary(seg.totalValue)} (venta directa ${formatPrimary(seg.directaValue)}, Plan Separe entregado ${formatPrimary(seg.planSepareValue)})`}
              >
                {seg.directaPctOfMax > 0 && (
                  <div
                    className="hbar-segment swatch-blue"
                    style={{ width: `${seg.directaPctOfMax}%` }}
                    title={`Venta directa: ${formatPrimary(seg.directaValue)}`}
                  />
                )}
                {seg.planSeparePctOfMax > 0 && (
                  <div
                    className="hbar-segment swatch-emerald"
                    style={{ width: `${seg.planSeparePctOfMax}%` }}
                    title={`Plan Separe entregado: ${formatPrimary(seg.planSepareValue)}`}
                  />
                )}
              </div>

              <div className="ranking-channel-breakdown">
                <span>Directa: {formatPrimary(seg.directaValue)}</span>
                <span>Plan Separe entregado: {formatPrimary(seg.planSepareValue)}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// =============================================================================
// 5. DISTRIBUCION POR ESTADO DE PLAN SEPARE (SNAPSHOT ACTUAL)
// =============================================================================
const PLAN_STATE_COLORS: Record<string, string> = {
  ACTIVO: '#f59e0b',
  PAGADO: '#0284c7',
  ENTREGADO: '#10b981',
};

export function PlanSepareStatusBars({ estados }: { estados: EstadoPlanResumen[] }) {
  const totalPlanes = estados.reduce((acc, e) => acc + e.cantidad, 0);
  if (totalPlanes === 0) {
    return (
      <div className="chart-empty-state">
        Aún no existen apartados registrados en el sistema.
      </div>
    );
  }

  return (
    <div className="payment-bars-list">
      {estados.map((e) => {
        const pct = totalPlanes > 0 ? (e.cantidad / totalPlanes) * 100 : 0;
        const color = PLAN_STATE_COLORS[e.estado] ?? '#64748b';
        return (
          <div key={e.estado} className="payment-bar-row">
            <div className="payment-bar-head">
              <span className="chart-legend-item">
                <span className="legend-swatch" style={{ background: color }} aria-hidden="true" />
                <strong>{e.etiqueta}</strong>
              </span>
              <strong>
                {e.cantidad} ({pct.toFixed(0)}%) · {formatUsd(e.valorTotal)}
              </strong>
            </div>
            <div className="hbar-track" aria-hidden="true">
              <div
                className="hbar-fill"
                style={{ width: `${Math.min(100, pct)}%`, background: color }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

// =============================================================================
// 6. BARRA DE PROGRESO DINAMICA DE META MENSUAL
// =============================================================================
export function GoalProgressBar({ meta }: { meta: ProgresoMetaMensual }) {
  const display = getGoalStatusDisplay(meta);

  if (!meta.metaConfigurada) {
    return (
      <div className="goal-bar-unconfigured">
        <span className="pill pill-muted">Sin meta configurada</span>
        <span className="cell-subtext-inline">
          Actividad comercial completada del mes: <strong>{formatUsd(meta.actividadComercialCompletada)}</strong>
        </span>
      </div>
    );
  }

  return (
    <div className="goal-progress-wrap">
      <div className="payment-bar-head">
        <span className={display.pillClass}>{display.badgeText}</span>
        <strong>{display.percentText}</strong>
      </div>
      <div
        className="goal-bar-track"
        role="progressbar"
        aria-valuenow={Math.round(meta.porcentajeCumplimiento ?? 0)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`Cumplimiento de meta mensual: ${display.percentText}`}
      >
        <div
          className={`goal-bar-fill ${meta.metaCumplida ? 'is-complete' : ''}`}
          style={{ width: `${display.barWidthPct}%` }}
        />
      </div>
      <div className="ranking-channel-breakdown">
        <span>
          Completado: <strong>{formatUsd(meta.actividadComercialCompletada)}</strong>
        </span>
        <span>
          Objetivo: <strong>{formatUsd(meta.montoObjetivo ?? 0)}</strong>
        </span>
        <span>
          Pendiente: <strong>{formatUsd(meta.montoRestante ?? 0)}</strong>
        </span>
      </div>
    </div>
  );
}

