import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { InfoHelp } from '../components/InfoHelp';
import {
  DailyStackedBarChart,
  GoalProgressBar,
  HorizontalRankingBarChart,
  MonthlyComparisonChart,
  PaymentDistributionChart,
  PlanSepareStatusBars,
} from '../components/charts/AnalyticsCharts';
import { ApiError } from '../services/apiClient';
import {
  formatAnaliticasError,
  obtenerDashboardAnaliticas,
} from '../services/analiticasService';
import type {
  DashboardAnaliticasQueryParams,
  DashboardAnaliticasResponse,
} from '../types/analiticas';
import {
  ANIO_MAXIMO_COMERCIAL,
  ANIO_MINIMO_COMERCIAL,
  MESES_ES,
  formatVariationBadge,
  getCurrentEcuadorIsoDate,
  getCurrentEcuadorYearMonth,
  getFirstDayOfEcuadorMonth,
  validateDashboardFilters,
  type DashboardFilterFormState,
} from '../utils/analiticasHelpers';
import { formatUsd, isAtributoEstandar } from '../utils/productPresentation';
import {
  formatUnidades,
  formatUnidadesComercializadas,
} from '../utils/quantityFormat';

const FOCUS_REFRESH_COOLDOWN_MS = 15_000;

function formatTime(date: Date | null): string {
  if (!date) return '—';
  return new Intl.DateTimeFormat('es-EC', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'America/Guayaquil',
  }).format(date);
}

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('es-EC', {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone: 'America/Guayaquil',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function AnaliticasPage() {
  const navigate = useNavigate();
  const initialYm = useMemo(() => getCurrentEcuadorYearMonth(), []);
  const initialToday = useMemo(() => getCurrentEcuadorIsoDate(), []);

  const [filterForm, setFilterForm] = useState<DashboardFilterFormState>({
    mode: 'mes',
    anio: initialYm.anio,
    mes: initialYm.mes,
    fechaInicio: getFirstDayOfEcuadorMonth(initialYm.anio, initialYm.mes),
    fechaFin: initialToday,
    mesesEvolucion: 6,
    topLimite: 10,
  });

  const [appliedParams, setAppliedParams] = useState<DashboardAnaliticasQueryParams>({
    anio: initialYm.anio,
    mes: initialYm.mes,
    mesesEvolucion: 6,
    topLimite: 10,
  });

  const [filterError, setFilterError] = useState<string | null>(null);
  const [dashboard, setDashboard] = useState<DashboardAnaliticasResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);

  // Alternadores de visualizacion para rankings
  const [rankingMetric, setRankingMetric] = useState<'unidades' | 'valor'>('unidades');
  const [rankingScope, setRankingScope] = useState<'productos' | 'variantes'>('productos');

  const requestSeqRef = useRef(0);
  const activeAbortRef = useRef<AbortController | null>(null);
  const lastFocusRefreshRef = useRef(0);

  const fetchDashboard = useCallback(
    async (params: DashboardAnaliticasQueryParams, background = false) => {
      activeAbortRef.current?.abort();
      const controller = new AbortController();
      activeAbortRef.current = controller;
      const seq = ++requestSeqRef.current;

      if (!background) {
        setIsLoading(true);
      } else {
        setIsRefreshing(true);
      }

      try {
        const data = await obtenerDashboardAnaliticas(params, controller.signal);
        if (seq !== requestSeqRef.current) return;
        setDashboard(data);
        setLoadError(null);
        setLastUpdatedAt(new Date());
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (seq !== requestSeqRef.current) return;
        if (err instanceof ApiError && err.status === 401) {
          navigate('/login', { replace: true });
          return;
        }
        setLoadError(formatAnaliticasError(err));
      } finally {
        if (seq === requestSeqRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [navigate]
  );

  useEffect(() => {
    void fetchDashboard(appliedParams, dashboard !== null);
    return () => {
      activeAbortRef.current?.abort();
    };
  }, [appliedParams, fetchDashboard]);

  // Refresco al recuperar foco de ventana con cooldown para no saturar graficos pesados
  useEffect(() => {
    const handleFocus = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastFocusRefreshRef.current < FOCUS_REFRESH_COOLDOWN_MS) return;
      lastFocusRefreshRef.current = now;
      void fetchDashboard(appliedParams, true);
    };
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [appliedParams, fetchDashboard]);

  const handleApplyFilters = (e: FormEvent) => {
    e.preventDefault();
    const validation = validateDashboardFilters(filterForm);
    if (validation.error || !validation.params) {
      setFilterError(validation.error);
      return;
    }
    setFilterError(null);
    setAppliedParams(validation.params);
  };

  const yearOptions = useMemo(() => {
    const maxY = Math.max(initialYm.anio + 1, 2027);
    const list: number[] = [];
    for (let y = maxY; y >= ANIO_MINIMO_COMERCIAL; y -= 1) {
      list.push(y);
    }
    return list;
  }, [initialYm.anio]);

  const productRankingItems = useMemo(() => {
    if (!dashboard) return [];
    const list = [...dashboard.rankingProductos.porProducto];
    list.sort((a, b) =>
      rankingMetric === 'valor'
        ? b.valorTotal - a.valorTotal || b.unidadesTotales - a.unidadesTotales
        : b.unidadesTotales - a.unidadesTotales || b.valorTotal - a.valorTotal
    );
    return list.map((p) => ({
      id: `prod-${p.productoId}`,
      label: p.productoNombre,
      sublabel: p.categoriaNombre,
      directaValue: rankingMetric === 'valor' ? p.valorVentaDirecta : p.unidadesVentaDirecta,
      planSepareValue:
        rankingMetric === 'valor' ? p.valorPlanSepareEntregado : p.unidadesPlanSepareEntregado,
      totalValue: rankingMetric === 'valor' ? p.valorTotal : p.unidadesTotales,
      secondaryText:
        rankingMetric === 'valor'
          ? formatUnidadesComercializadas(p.unidadesTotales)
          : formatUsd(p.valorTotal),
    }));
  }, [dashboard, rankingMetric]);

  const variantRankingItems = useMemo(() => {
    if (!dashboard) return [];
    const list = [...dashboard.rankingProductos.porVariante];
    list.sort((a, b) =>
      rankingMetric === 'valor'
        ? b.valorTotal - a.valorTotal || b.unidadesTotales - a.unidadesTotales
        : b.unidadesTotales - a.unidadesTotales || b.valorTotal - a.valorTotal
    );
    return list.map((v) => ({
      id: `var-${v.varianteId}`,
      label: `${v.productoNombre}${!isAtributoEstandar(v.atributo) ? ` · ${v.atributo}` : ''}`,
      sublabel: `SKU: ${v.sku} · ${v.categoriaNombre}`,
      directaValue: rankingMetric === 'valor' ? v.valorVentaDirecta : v.unidadesVentaDirecta,
      planSepareValue:
        rankingMetric === 'valor' ? v.valorPlanSepareEntregado : v.unidadesPlanSepareEntregado,
      totalValue: rankingMetric === 'valor' ? v.valorTotal : v.unidadesTotales,
      secondaryText:
        rankingMetric === 'valor'
          ? formatUnidadesComercializadas(v.unidadesTotales)
          : formatUsd(v.valorTotal),
    }));
  }, [dashboard, rankingMetric]);

  const actVar = dashboard
    ? formatVariationBadge(
        dashboard.comparacionPeriodoAnterior.variacionActividadPorcentaje,
        dashboard.comparacionPeriodoAnterior.variacionActividadMonto
      )
    : null;
  const recVar = dashboard
    ? formatVariationBadge(
        dashboard.comparacionPeriodoAnterior.variacionRecaudacionPorcentaje,
        dashboard.comparacionPeriodoAnterior.variacionRecaudacionMonto
      )
    : null;

  return (
    <div className="panel-page">
      <div className="page-header-row">
        <div className="page-header">
          <h2>Analíticas</h2>
          <p className="welcome-subtitle">
            Ventas presenciales y Plan Separe entregados, separados de la recaudación en caja.
          </p>
        </div>

        <div className="live-status-bar">
          {dashboard && (
            <span className="pill pill-info">
              Período: {dashboard.periodo.etiqueta} ({dashboard.periodo.fechaInicio} a{' '}
              {dashboard.periodo.fechaFin})
            </span>
          )}
          <span className="live-indicator" title="Horario de Ecuador">
            <span className={`live-dot ${isRefreshing ? 'is-syncing' : ''}`} aria-hidden="true" />
            <span>Actualizado: {formatTime(lastUpdatedAt)}</span>
          </span>
          <button
            type="button"
            className="secondary-btn"
            onClick={() => void fetchDashboard(appliedParams, true)}
            disabled={isRefreshing || isLoading}
          >
            {isRefreshing ? 'Actualizando...' : 'Actualizar'}
          </button>
        </div>
      </div>

      {/* Barra de filtros */}
      <form className="panel-card analytics-filter-card" onSubmit={handleApplyFilters} noValidate>
        <div className="analytics-filter-grid">
          <div className="form-group">
            <label>Tipo de período</label>
            <div className="ps-filter-pills" role="group" aria-label="Modo de período">
              <button
                type="button"
                className={`ps-filter-pill ${filterForm.mode === 'mes' ? 'is-selected' : ''}`}
                onClick={() => setFilterForm((prev) => ({ ...prev, mode: 'mes' }))}
              >
                Mes y año
              </button>
              <button
                type="button"
                className={`ps-filter-pill ${filterForm.mode === 'rango' ? 'is-selected' : ''}`}
                onClick={() => setFilterForm((prev) => ({ ...prev, mode: 'rango' }))}
              >
                Rango personalizado
              </button>
            </div>
          </div>

          {filterForm.mode === 'mes' ? (
            <>
              <div className="form-group">
                <label htmlFor="an-mes">Mes</label>
                <select
                  id="an-mes"
                  value={filterForm.mes}
                  onChange={(e) =>
                    setFilterForm((prev) => ({ ...prev, mes: Number(e.target.value) }))
                  }
                >
                  {MESES_ES.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label htmlFor="an-anio">Año</label>
                <select
                  id="an-anio"
                  value={filterForm.anio}
                  onChange={(e) =>
                    setFilterForm((prev) => ({ ...prev, anio: Number(e.target.value) }))
                  }
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : (
            <>
              <div className="form-group">
                <label htmlFor="an-inicio">Fecha inicio</label>
                <input
                  id="an-inicio"
                  type="date"
                  min={`${ANIO_MINIMO_COMERCIAL}-01-01`}
                  max={`${ANIO_MAXIMO_COMERCIAL}-12-31`}
                  value={filterForm.fechaInicio}
                  onChange={(e) =>
                    setFilterForm((prev) => ({ ...prev, fechaInicio: e.target.value }))
                  }
                />
              </div>
              <div className="form-group">
                <label htmlFor="an-fin">Fecha fin</label>
                <input
                  id="an-fin"
                  type="date"
                  min={`${ANIO_MINIMO_COMERCIAL}-01-01`}
                  max={`${ANIO_MAXIMO_COMERCIAL}-12-31`}
                  value={filterForm.fechaFin}
                  onChange={(e) =>
                    setFilterForm((prev) => ({ ...prev, fechaFin: e.target.value }))
                  }
                />
              </div>
            </>
          )}

          <div className="form-group">
            <label htmlFor="an-meses-ev">Evolución mensual</label>
            <select
              id="an-meses-ev"
              value={filterForm.mesesEvolucion}
              onChange={(e) =>
                setFilterForm((prev) => ({ ...prev, mesesEvolucion: Number(e.target.value) }))
              }
            >
              {[3, 6, 9, 12].map((n) => (
                <option key={n} value={n}>
                  Últimos {n} meses
                </option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label htmlFor="an-top">Top rankings</label>
            <select
              id="an-top"
              value={filterForm.topLimite}
              onChange={(e) =>
                setFilterForm((prev) => ({ ...prev, topLimite: Number(e.target.value) }))
              }
            >
              {[5, 10, 20, 30].map((n) => (
                <option key={n} value={n}>
                  Top {n} artículos
                </option>
              ))}
            </select>
          </div>

          <div className="form-group analytics-filter-submit">
            <button type="submit" className="primary-btn" disabled={isLoading}>
              Aplicar filtros
            </button>
          </div>
        </div>

        {filterError && (
          <div className="alert alert-error" role="alert" style={{ marginTop: '0.65rem' }}>
            {filterError}
          </div>
        )}
      </form>

      {loadError && (
        <div className="alert alert-error" role="alert">
          {loadError}
        </div>
      )}

      {isLoading && !dashboard ? (
        <div className="panel-card">
          <p className="empty-state-inline">Cargando analíticas...</p>
        </div>
      ) : dashboard ? (
        <>
          {/* =================================================================
              SECCION 1: TARJETAS KPI PRINCIPALES
             ================================================================= */}
          <div className="kpi-grid">
            <div className="kpi-card kpi-card-accent-indigo">
              <div className="kpi-label">Actividad comercial completada</div>
              <div className="kpi-value">
                {formatUsd(dashboard.actividadComercial.actividadComercialCompletada)}
              </div>
              <div className="kpi-meta-row">
                {actVar && (
                  <span className={`variation-badge tone-${actVar.tone}`}>{actVar.label}</span>
                )}
                <span className="cell-subtext-inline">
                  vs {dashboard.comparacionPeriodoAnterior.periodoAnteriorEtiqueta} (
                  {formatUsd(dashboard.comparacionPeriodoAnterior.actividadComercialAnterior)})
                </span>
              </div>
              <div className="kpi-footnote">
                Ventas directas + Plan Separe entregados (no es utilidad neta).{' '}
                <InfoHelp label="¿Cómo se calcula?" title="Actividad comercial completada">
                  Suma las ventas presenciales y el valor total de los apartados de Plan Separe que
                  ya fueron entregados en el período. No incluye reservas pendientes ni representa
                  ganancia neta.
                </InfoHelp>
              </div>
            </div>

            <div className="kpi-card kpi-card-accent-blue">
              <div className="kpi-label">Ventas presenciales</div>
              <div className="kpi-value">
                {formatUsd(dashboard.actividadComercial.ventasPresencialesTotal)}
              </div>
              <div className="kpi-meta-row">
                <span className="pill pill-info">
                  {dashboard.actividadComercial.cantidadVentasPresenciales}{' '}
                  {dashboard.actividadComercial.cantidadVentasPresenciales === 1
                    ? 'venta'
                    : 'ventas'}
                </span>
                <span className="cell-subtext-inline">
                  Anterior: {formatUsd(dashboard.comparacionPeriodoAnterior.ventasPresencialesAnterior)}
                </span>
              </div>
            </div>

            <div className="kpi-card kpi-card-accent-emerald">
              <div className="kpi-label">Plan Separe entregados</div>
              <div className="kpi-value">
                {formatUsd(dashboard.actividadComercial.planSepareEntregadosTotal)}
              </div>
              <div className="kpi-meta-row">
                <span className="pill pill-success">
                  {dashboard.actividadComercial.cantidadPlanesSepareEntregados}{' '}
                  {dashboard.actividadComercial.cantidadPlanesSepareEntregados === 1
                    ? 'entrega'
                    : 'entregas'}
                </span>
                <span className="cell-subtext-inline">
                  Apartados ya entregados en el período
                </span>
              </div>
            </div>

            <div className="kpi-card kpi-card-accent-teal">
              <div className="kpi-label">Recaudación total (caja real)</div>
              <div className="kpi-value">{formatUsd(dashboard.recaudacion.totalCobrado)}</div>
              <div className="kpi-meta-row">
                {recVar && (
                  <span className={`variation-badge tone-${recVar.tone}`}>{recVar.label}</span>
                )}
                <span className="cell-subtext-inline">
                  {dashboard.recaudacion.totalOperacionesCobro} cobros · sin fondo inicial
                </span>
              </div>
              <div className="kpi-footnote">
                Ventas cobradas ({formatUsd(dashboard.recaudacion.cobrosVentasPresenciales)}) +
                Abonos PS ({formatUsd(dashboard.recaudacion.abonosPlanSepare)})
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Ticket promedio y operaciones</div>
              <div className="kpi-value">
                {formatUsd(dashboard.actividadComercial.ticketPromedioCompletado)}
              </div>
              <div className="kpi-meta-row">
                <span className="pill pill-muted">
                  {dashboard.actividadComercial.totalOperacionesCompletadas} operaciones completadas
                </span>
              </div>
              <div className="kpi-footnote">
                Promedio por operación completada.
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-head-inline">
                <div className="kpi-label">
                  Meta mensual ({dashboard.metaMensual.periodoEtiqueta})
                </div>
                <Link to="/admin/metas" className="kpi-inline-link">
                  Configurar →
                </Link>
              </div>
              <GoalProgressBar meta={dashboard.metaMensual} />
            </div>
          </div>

          {/* =================================================================
              SECCION 2: GRAFICOS DE EVOLUCION DIARIA Y MENSUAL
             ================================================================= */}
          <div className="analytics-two-col">
            <div className="panel-card">
              <div className="card-header-row">
                <div>
                  <h3>Evolución diaria</h3>
                  <p className="card-subtitle">
                    Ventas directas y Plan Separe entregados ({dashboard.periodo.etiqueta}).
                  </p>
                </div>
              </div>
              <DailyStackedBarChart puntos={dashboard.evolucionDiaria} />
            </div>

            <div className="panel-card">
              <div className="card-header-row">
                <div>
                  <h3>Evolución mensual: actividad vs recaudación</h3>
                  <p className="card-subtitle">
                    Actividad comercial frente a dinero cobrado en los últimos{' '}
                    {dashboard.evolucionMensual.length} meses.
                  </p>
                </div>
              </div>
              <MonthlyComparisonChart puntos={dashboard.evolucionMensual} />
            </div>
          </div>

          {/* =================================================================
              SECCION 3: RECAUDACION Y MEDIOS DE PAGO
             ================================================================= */}
          <div className="panel-card">
            <div className="card-header-row">
              <div>
                <h3>Recaudación y medios de pago</h3>
                <div className="card-subtitle-row">
                  <p className="card-subtitle">
                    Dinero recibido por ventas y abonos de Plan Separe.
                  </p>
                  <InfoHelp label="¿Cómo se calcula?" title="Recaudación real en caja">
                    Suma los cobros registrados por ventas presenciales y abonos de Plan Separe en
                    caja (efectivo, transferencia y tarjeta). No incluye fondos iniciales de caja ni
                    genera cobro adicional al entregar un apartado; los egresos manuales se muestran
                    por separado.
                  </InfoHelp>
                </div>
              </div>
              <span className="pill pill-success">
                Total cobrado: {formatUsd(dashboard.recaudacion.totalCobrado)}
              </span>
            </div>

            <div className="analytics-two-col" style={{ marginTop: '0.85rem' }}>
              <PaymentDistributionChart
                distribucion={dashboard.recaudacion.distribucionMediosPago}
                totalCobrado={dashboard.recaudacion.totalCobrado}
              />

              <dl className="caja-detail-grid">
                <div className="caja-detail-item">
                  <dt>Cobros de ventas presenciales</dt>
                  <dd>{formatUsd(dashboard.recaudacion.cobrosVentasPresenciales)}</dd>
                  <span className="cell-subtext-inline">
                    {dashboard.recaudacion.cantidadCobrosVentas} ingresos en caja
                  </span>
                </div>
                <div className="caja-detail-item">
                  <dt>Abonos de Plan Separe</dt>
                  <dd>{formatUsd(dashboard.recaudacion.abonosPlanSepare)}</dd>
                  <span className="cell-subtext-inline">
                    {dashboard.recaudacion.cantidadAbonosPlanSepare} abonos recibidos
                  </span>
                </div>
                <div className="caja-detail-item">
                  <dt>Efectivo cobrado</dt>
                  <dd style={{ color: '#166534' }}>
                    {formatUsd(dashboard.recaudacion.totalEfectivo)}
                  </dd>
                  <span className="cell-subtext-inline">
                    {dashboard.recaudacion.cantidadEfectivo} ops (sin fondo inicial)
                  </span>
                </div>
                <div className="caja-detail-item">
                  <dt>Transferencias + Tarjetas</dt>
                  <dd>
                    {formatUsd(
                      dashboard.recaudacion.totalTransferencias +
                        dashboard.recaudacion.totalTarjetas
                    )}
                  </dd>
                  <span className="cell-subtext-inline">
                    Transf: {formatUsd(dashboard.recaudacion.totalTransferencias)} · Tarj:{' '}
                    {formatUsd(dashboard.recaudacion.totalTarjetas)}
                  </span>
                </div>
                <div className="caja-detail-item">
                  <dt>Egresos manuales (separados)</dt>
                  <dd style={{ color: '#991b1b' }}>
                    {formatUsd(dashboard.recaudacion.egresosManualesEfectivo)}
                  </dd>
                  <span className="cell-subtext-inline">No descontados de la recaudación bruta</span>
                </div>
              </dl>
            </div>
          </div>

          {/* =================================================================
              SECCION 4: RANKING DE PRODUCTOS Y VARIANTES / SKU
             ================================================================= */}
          <div className="panel-card">
            <div className="card-header-row">
              <div>
                <h3>Productos más vendidos</h3>
                <div className="card-subtitle-row">
                  <p className="card-subtitle">
                    <strong>
                      {formatUnidadesComercializadas(
                        dashboard.rankingProductos.unidadesComercializadasTotal
                      )}
                    </strong>
                  </p>
                  <InfoHelp label="¿Cómo se calcula?" title="Criterio del ranking">
                    Incluye únicamente mercancía vendida directamente o entregada al completar un
                    Plan Separe. No cuenta unidades que siguen reservadas en apartados activos.
                  </InfoHelp>
                </div>
                <p className="table-subtext" style={{ marginTop: '0.15rem' }}>
                  Ventas directas: {dashboard.rankingProductos.unidadesVentaDirectaTotal} · Plan
                  Separe entregados: {dashboard.rankingProductos.unidadesPlanSepareEntregadoTotal}
                </p>
              </div>

              <div className="analytics-toggle-group">
                <div className="ps-filter-pills" role="group" aria-label="Nivel de ranking">
                  <button
                    type="button"
                    className={`ps-filter-pill ${rankingScope === 'productos' ? 'is-selected' : ''}`}
                    onClick={() => setRankingScope('productos')}
                  >
                    Por producto
                  </button>
                  <button
                    type="button"
                    className={`ps-filter-pill ${rankingScope === 'variantes' ? 'is-selected' : ''}`}
                    onClick={() => setRankingScope('variantes')}
                  >
                    Por variante / SKU
                  </button>
                </div>

                <div className="ps-filter-pills" role="group" aria-label="Métrica del ranking">
                  <button
                    type="button"
                    className={`ps-filter-pill ${rankingMetric === 'unidades' ? 'is-selected' : ''}`}
                    onClick={() => setRankingMetric('unidades')}
                  >
                    Unidades
                  </button>
                  <button
                    type="button"
                    className={`ps-filter-pill ${rankingMetric === 'valor' ? 'is-selected' : ''}`}
                    onClick={() => setRankingMetric('valor')}
                  >
                    Valor (USD)
                  </button>
                </div>
              </div>
            </div>

            <div style={{ marginTop: '0.85rem' }}>
              <HorizontalRankingBarChart
                items={rankingScope === 'productos' ? productRankingItems : variantRankingItems}
                metric={rankingMetric}
                emptyMessage="Sin productos ni variantes comercializadas en este período."
              />
            </div>
          </div>

          {/* =================================================================
              SECCION 5: PLAN SEPARE PROFESIONAL (PERIODO VS SNAPSHOT ACTUAL)
             ================================================================= */}
          <div className="analytics-two-col">
            <div className="panel-card">
              <div className="card-header-row">
                <div>
                  <span className="pill pill-info">Métricas del período ({dashboard.periodo.etiqueta})</span>
                  <h3 style={{ marginTop: '0.4rem' }}>Movimiento de Plan Separe en el período</h3>
                </div>
              </div>

              <dl className="caja-detail-grid" style={{ marginTop: '0.75rem' }}>
                <div className="caja-detail-item">
                  <dt>Apartados creados</dt>
                  <dd>{dashboard.planSepare.apartadosCreadosPeriodo}</dd>
                  <span className="cell-subtext-inline">
                    Valor: {formatUsd(dashboard.planSepare.valorApartadosCreadosPeriodo)}
                  </span>
                </div>
                <div className="caja-detail-item">
                  <dt>Apartados entregados</dt>
                  <dd style={{ color: '#166534' }}>
                    {dashboard.planSepare.apartadosEntregadosPeriodo}
                  </dd>
                  <span className="cell-subtext-inline">
                    Mercancía entregada:{' '}
                    {formatUsd(dashboard.planSepare.valorMercanciaEntregadaPeriodo)}
                  </span>
                </div>
                <div className="caja-detail-item">
                  <dt>Abonos recibidos en el período</dt>
                  <dd>{formatUsd(dashboard.planSepare.abonosRecibidosPeriodo)}</dd>
                  <span className="cell-subtext-inline">
                    {dashboard.planSepare.cantidadAbonosPeriodo} pagos recibidos
                  </span>
                </div>
              </dl>

              <h4 style={{ marginTop: '1rem', marginBottom: '0.5rem' }}>
                Antigüedad de apartados activos (estado actual, sin vencimiento)
              </h4>
              <div className="aging-grid">
                <div className="aging-pill">
                  <span>0–7 días</span>
                  <strong>{dashboard.planSepare.snapshotActual.antiguedadActivosActual.rango0a7Dias}</strong>
                </div>
                <div className="aging-pill">
                  <span>8–15 días</span>
                  <strong>{dashboard.planSepare.snapshotActual.antiguedadActivosActual.rango8a15Dias}</strong>
                </div>
                <div className="aging-pill">
                  <span>16–30 días</span>
                  <strong>{dashboard.planSepare.snapshotActual.antiguedadActivosActual.rango16a30Dias}</strong>
                </div>
                <div className="aging-pill aging-pill-warn">
                  <span>&gt; 30 días</span>
                  <strong>
                    {dashboard.planSepare.snapshotActual.antiguedadActivosActual.rangoMasDe30Dias}
                  </strong>
                </div>
              </div>
              <p className="field-hint" style={{ marginTop: '0.5rem' }}>
                {dashboard.planSepare.snapshotActual.antiguedadActivosActual
                  .promedioDiasAntiguedad !== null
                  ? `Promedio actual: ${dashboard.planSepare.snapshotActual.antiguedadActivosActual.promedioDiasAntiguedad} días · Máximo: ${dashboard.planSepare.snapshotActual.antiguedadActivosActual.maxDiasAntiguedad} días.`
                  : 'No hay apartados activos actualmente.'}
              </p>
            </div>

            <div className="panel-card ps-snapshot-card">
              <div className="card-header-row">
                <div>
                  <span className="pill pill-warning">Estado actual</span>
                  <h3 style={{ marginTop: '0.4rem' }}>Cartera y reservas actuales</h3>
                  <p className="card-subtitle">
                    Al corte del {formatDateTime(dashboard.planSepare.snapshotActual.fechaCorte)}{' '}
                    (no depende del período seleccionado)
                  </p>
                </div>
              </div>

              <dl className="caja-detail-grid" style={{ marginTop: '0.75rem' }}>
                <div className="caja-detail-item">
                  <dt>Planes activos actuales</dt>
                  <dd>{dashboard.planSepare.snapshotActual.apartadosActivosActuales}</dd>
                  <span className="cell-subtext-inline">
                    Saldo pendiente:{' '}
                    {formatUsd(dashboard.planSepare.snapshotActual.saldoPendienteActivoActual)}
                  </span>
                </div>
                <div className="caja-detail-item">
                  <dt>Pagados pendientes de entrega</dt>
                  <dd style={{ color: '#0369a1' }}>
                    {dashboard.planSepare.snapshotActual.apartadosPagadosPendientesEntregaActuales}
                  </dd>
                  <span className="cell-subtext-inline">
                    Valor:{' '}
                    {formatUsd(
                      dashboard.planSepare.snapshotActual.valorPagadosPendientesEntregaActual
                    )}
                  </span>
                </div>
                <div className="caja-detail-item">
                  <dt>Unidades reservadas actuales</dt>
                  <dd>
                    {formatUnidades(dashboard.planSepare.snapshotActual.unidadesReservadasActuales)}
                  </dd>
                  <span className="cell-subtext-inline">En stock reservado</span>
                </div>
              </dl>

              <div style={{ marginTop: '0.85rem' }}>
                <PlanSepareStatusBars
                  estados={dashboard.planSepare.snapshotActual.distribucionEstadosActuales}
                />
              </div>
            </div>
          </div>

          {/* =================================================================
              SECCION 6: DESEMPENO DE EMPLEADOS (CAJEROS)
             ================================================================= */}
          <div className="panel-card">
            <div className="card-header-row">
              <div>
                <h3>Desempeño por empleado</h3>
                <p className="card-subtitle">
                  Operaciones atribuidas al responsable que las registró.
                </p>
              </div>
            </div>

            {dashboard.desempenoCajeros.length === 0 ? (
              <p className="empty-state-inline" style={{ marginTop: '0.75rem' }}>
                Sin operaciones registradas por empleados en este período.
              </p>
            ) : (
              <div className="table-scroll" style={{ marginTop: '0.75rem' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Empleado</th>
                      <th>Ventas presenciales</th>
                      <th>Valor vendido</th>
                      <th>Abonos cobrados</th>
                      <th>Apartados creados</th>
                      <th>Entregas realizadas</th>
                      <th>Recaudación atribuida</th>
                      <th>Actividad completada</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dashboard.desempenoCajeros.map((c) => (
                      <tr key={c.usuarioId}>
                        <td>
                          <strong>{c.usuarioNombre}</strong>
                          <div className="cell-subtext-inline">@{c.usuarioUsername}</div>
                        </td>
                        <td>{c.ventasPresencialesRegistradas}</td>
                        <td>{formatUsd(c.valorVentasRegistradas)}</td>
                        <td>
                          {formatUsd(c.valorAbonosCobrados)}{' '}
                          <span className="cell-subtext-inline">({c.cantidadAbonosCobrados})</span>
                        </td>
                        <td>
                          {c.apartadosCreados}{' '}
                          <span className="cell-subtext-inline">
                            ({formatUsd(c.valorApartadosCreados)})
                          </span>
                        </td>
                        <td>
                          {c.entregasRealizadas}{' '}
                          <span className="cell-subtext-inline">
                            ({formatUsd(c.valorEntregasRealizadas)})
                          </span>
                        </td>
                        <td>
                          <strong>{formatUsd(c.totalRecaudadoCajero)}</strong>
                        </td>
                        <td>
                          <strong style={{ color: '#4338ca' }}>
                            {formatUsd(c.actividadComercialAtribuida)}
                          </strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* =================================================================
              SECCION 7: PERDIDAS DE INVENTARIO POR DANOS (PD-07)
             ================================================================= */}
          <div className="panel-card">
            <div className="card-header-row">
              <div>
                <h3>Pérdidas de inventario por daños</h3>
                <div className="card-subtitle-row">
                  <p className="card-subtitle">Unidades dadas de baja por daño o defecto.</p>
                  <InfoHelp label="¿Cómo se calcula?" title="Registro de pérdidas por daños">
                    Muestra únicamente las unidades físicas retiradas por daño o defecto en el
                    período, sin asignar un valor monetario estimado a precio de venta ni registrarlas
                    como ventas.
                  </InfoHelp>
                </div>
              </div>
              <span className="pill pill-muted">
                {formatUnidades(dashboard.perdidasDanos.totalUnidadesDanadas)} dadas de baja (
                {dashboard.perdidasDanos.totalRegistrosBaja}{' '}
                {dashboard.perdidasDanos.totalRegistrosBaja === 1 ? 'registro' : 'registros'})
              </span>
            </div>

            {dashboard.perdidasDanos.porVariante.length === 0 ? (
              <p className="empty-state-inline" style={{ marginTop: '0.65rem' }}>
                Sin bajas por daños registradas en este período.
              </p>
            ) : (
              <div className="table-scroll" style={{ marginTop: '0.75rem' }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>SKU</th>
                      <th>Producto / Opción</th>
                      <th>Categoría</th>
                      <th>Registros</th>
                      <th>Unidades dañadas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {dashboard.perdidasDanos.porVariante.map((d) => (
                      <tr key={d.varianteId}>
                        <td>
                          <code>{d.sku}</code>
                        </td>
                        <td>
                          <strong>{d.productoNombre}</strong>
                          {!isAtributoEstandar(d.atributo) && (
                            <div className="cell-subtext-inline">{d.atributo}</div>
                          )}
                        </td>
                        <td>{d.categoriaNombre}</td>
                        <td>{d.registros}</td>
                        <td>
                          <strong>{formatUnidades(d.unidadesDanadas)}</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}

