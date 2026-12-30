import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { GoalProgressBar } from '../components/charts/AnalyticsCharts';
import { ApiError } from '../services/apiClient';
import {
  formatMetaError,
  guardarMetaMensual,
  listarMetasMensuales,
  obtenerMetaMensual,
} from '../services/metaService';
import type { ProgresoMetaMensual } from '../types/analiticas';
import {
  ANIO_MINIMO_COMERCIAL,
  MESES_ES,
  getCurrentEcuadorYearMonth,
  getGoalStatusDisplay,
  validateMetaObjetivoInput,
} from '../utils/analiticasHelpers';
import { formatUsd } from '../utils/productPresentation';

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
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

export function MetasPage() {
  const navigate = useNavigate();
  const initialYm = useMemo(() => getCurrentEcuadorYearMonth(), []);

  const [selectedAnio, setSelectedAnio] = useState(initialYm.anio);
  const [selectedMes, setSelectedMes] = useState(initialYm.mes);
  const [metaActual, setMetaActual] = useState<ProgresoMetaMensual | null>(null);
  const [isLoadingMeta, setIsLoadingMeta] = useState(true);
  const [metaError, setMetaError] = useState<string | null>(null);

  const [montoInput, setMontoInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Listado historico de metas configuradas
  const [filterListAnio, setFilterListAnio] = useState<string>('');
  const [metasList, setMetasList] = useState<ProgresoMetaMensual[]>([]);
  const [isLoadingList, setIsLoadingList] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  const detailSeqRef = useRef(0);
  const detailAbortRef = useRef<AbortController | null>(null);
  const listSeqRef = useRef(0);
  const listAbortRef = useRef<AbortController | null>(null);
  const saveLockRef = useRef(false);

  const yearOptions = useMemo(() => {
    const maxY = Math.max(initialYm.anio + 2, 2028);
    const list: number[] = [];
    for (let y = maxY; y >= ANIO_MINIMO_COMERCIAL; y -= 1) {
      list.push(y);
    }
    return list;
  }, [initialYm.anio]);

  const fetchSelectedMeta = useCallback(
    async (anio: number, mes: number, syncInput = true) => {
      detailAbortRef.current?.abort();
      const controller = new AbortController();
      detailAbortRef.current = controller;
      const seq = ++detailSeqRef.current;

      setIsLoadingMeta(true);
      setMetaError(null);
      try {
        const data = await obtenerMetaMensual(anio, mes, controller.signal);
        if (seq !== detailSeqRef.current) return;
        setMetaActual(data);
        if (syncInput) {
          setMontoInput(
            data.metaConfigurada && data.montoObjetivo !== null
              ? data.montoObjetivo.toFixed(2)
              : ''
          );
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (seq !== detailSeqRef.current) return;
        if (err instanceof ApiError && err.status === 401) {
          navigate('/login', { replace: true });
          return;
        }
        setMetaError(formatMetaError(err));
      } finally {
        if (seq === detailSeqRef.current) {
          setIsLoadingMeta(false);
        }
      }
    },
    [navigate]
  );

  const fetchMetasList = useCallback(
    async (anioFilter: string) => {
      listAbortRef.current?.abort();
      const controller = new AbortController();
      listAbortRef.current = controller;
      const seq = ++listSeqRef.current;

      setIsLoadingList(true);
      setListError(null);
      try {
        const data = await listarMetasMensuales(
          anioFilter ? Number(anioFilter) : undefined,
          controller.signal
        );
        if (seq !== listSeqRef.current) return;
        setMetasList(data);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (seq !== listSeqRef.current) return;
        if (err instanceof ApiError && err.status === 401) {
          navigate('/login', { replace: true });
          return;
        }
        setListError(formatMetaError(err));
      } finally {
        if (seq === listSeqRef.current) {
          setIsLoadingList(false);
        }
      }
    },
    [navigate]
  );

  useEffect(() => {
    setSaveSuccess(null);
    setFormError(null);
    void fetchSelectedMeta(selectedAnio, selectedMes, true);
    return () => detailAbortRef.current?.abort();
  }, [fetchSelectedMeta, selectedAnio, selectedMes]);

  useEffect(() => {
    void fetchMetasList(filterListAnio);
    return () => listAbortRef.current?.abort();
  }, [fetchMetasList, filterListAnio]);

  const handleSaveMeta = async (e: FormEvent) => {
    e.preventDefault();
    if (saveLockRef.current || isSaving) return;

    setFormError(null);
    setSaveSuccess(null);

    const validation = validateMetaObjetivoInput(montoInput);
    if (validation.error || validation.value === null) {
      setFormError(validation.error);
      return;
    }

    saveLockRef.current = true;
    setIsSaving(true);
    try {
      const updated = await guardarMetaMensual(selectedAnio, selectedMes, {
        montoObjetivo: validation.value,
      });
      setMetaActual(updated);
      setMontoInput((updated.montoObjetivo ?? validation.value).toFixed(2));
      setSaveSuccess(
        `Meta mensual para ${updated.periodoEtiqueta} guardada en ${formatUsd(updated.montoObjetivo ?? validation.value)}.`
      );
      void fetchMetasList(filterListAnio);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/login', { replace: true });
        return;
      }
      setFormError(formatMetaError(err));
    } finally {
      saveLockRef.current = false;
      setIsSaving(false);
    }
  };

  const display = metaActual ? getGoalStatusDisplay(metaActual) : null;

  return (
    <div className="panel-page">
      <div className="page-header-row">
        <div className="page-header">
          <span className="pill pill-admin">Gerente / Dueño · Metas</span>
          <h2>Metas mensuales de actividad comercial</h2>
          <p className="welcome-subtitle">
            Define y supervisa objetivos mensuales comparados contra la actividad comercial
            completada (ventas presenciales + Plan Separe entregados, sin sumar abonos dos veces).
          </p>
        </div>

        <div className="live-status-bar">
          <Link to="/admin/analiticas" className="secondary-btn" style={{ textDecoration: 'none' }}>
            Ver dashboard de Analíticas
          </Link>
          <button
            type="button"
            className="secondary-btn"
            onClick={() => {
              void fetchSelectedMeta(selectedAnio, selectedMes, false);
              void fetchMetasList(filterListAnio);
            }}
          >
            Actualizar
          </button>
        </div>
      </div>

      {/* Selector de mes/anio + Progreso + Formulario */}
      <div className="analytics-two-col">
        <div className="panel-card">
          <div className="card-header-row">
            <div>
              <h3>Configurar o actualizar meta</h3>
              <p className="card-subtitle">
                Selecciona el período comercial (calendario America/Guayaquil).
              </p>
            </div>
          </div>

          <div className="form-grid-two" style={{ marginTop: '0.85rem' }}>
            <div className="form-group">
              <label htmlFor="meta-mes">Mes</label>
              <select
                id="meta-mes"
                value={selectedMes}
                onChange={(e) => setSelectedMes(Number(e.target.value))}
                disabled={isSaving}
              >
                {MESES_ES.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label htmlFor="meta-anio">Año</label>
              <select
                id="meta-anio"
                value={selectedAnio}
                onChange={(e) => setSelectedAnio(Number(e.target.value))}
                disabled={isSaving}
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <form onSubmit={handleSaveMeta} style={{ marginTop: '0.85rem' }} noValidate>
            <div className="form-group">
              <label htmlFor="meta-monto">Monto objetivo mensual (USD) *</label>
              <input
                id="meta-monto"
                type="text"
                inputMode="decimal"
                value={montoInput}
                onChange={(e) => {
                  setMontoInput(e.target.value);
                  setFormError(null);
                  setSaveSuccess(null);
                }}
                placeholder="Ej. 2500.00"
                disabled={isSaving || isLoadingMeta}
              />
              <span className="field-hint">
                {metaActual?.metaConfigurada
                  ? `Meta actual configurada: ${formatUsd(metaActual.montoObjetivo ?? 0)}. Al guardar se actualizará para ${metaActual.periodoEtiqueta}.`
                  : 'Este mes aún no tiene meta configurada.'}
              </span>
            </div>

            {formError && (
              <div className="alert alert-error" role="alert" style={{ marginTop: '0.65rem' }}>
                {formError}
              </div>
            )}

            {saveSuccess && (
              <div className="alert alert-success" role="status" style={{ marginTop: '0.65rem' }}>
                {saveSuccess}
              </div>
            )}

            <div className="action-row" style={{ marginTop: '0.85rem' }}>
              <button
                type="submit"
                className="primary-btn"
                disabled={isSaving || isLoadingMeta}
              >
                {isSaving
                  ? 'Guardando meta...'
                  : metaActual?.metaConfigurada
                    ? 'Actualizar meta mensual'
                    : 'Guardar meta mensual'}
              </button>
            </div>
          </form>
        </div>

        {/* Tarjeta de progreso real del mes seleccionado */}
        <div className="panel-card">
          <div className="card-header-row">
            <div>
              <h3>
                Progreso real{metaActual ? ` · ${metaActual.periodoEtiqueta}` : ''}
              </h3>
              <p className="card-subtitle">
                Base: ventas presenciales del mes + valor de Plan Separe entregados en el mes.
              </p>
            </div>
            {display && <span className={display.pillClass}>{display.badgeText}</span>}
          </div>

          {metaError && (
            <div className="alert alert-error" role="alert" style={{ marginTop: '0.75rem' }}>
              {metaError}
            </div>
          )}

          {isLoadingMeta && !metaActual ? (
            <p className="empty-state-inline" style={{ marginTop: '0.85rem' }}>
              Calculando avance mensual...
            </p>
          ) : metaActual ? (
            <div style={{ marginTop: '0.85rem', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
              <GoalProgressBar meta={metaActual} />

              <dl className="caja-detail-grid">
                <div className="caja-detail-item">
                  <dt>Actividad comercial completada</dt>
                  <dd className="caja-amount-highlight">
                    {formatUsd(metaActual.actividadComercialCompletada)}
                  </dd>
                  <span className="cell-subtext-inline">Indicador principal de cumplimiento</span>
                </div>
                <div className="caja-detail-item">
                  <dt>Desglose por canal</dt>
                  <dd>{formatUsd(metaActual.ventasPresencialesMes)}</dd>
                  <span className="cell-subtext-inline">
                    Ventas directas + PS entregados ({formatUsd(metaActual.planSepareEntregadosMes)})
                  </span>
                </div>
                <div className="caja-detail-item">
                  <dt>Monto objetivo</dt>
                  <dd>
                    {metaActual.metaConfigurada && metaActual.montoObjetivo !== null
                      ? formatUsd(metaActual.montoObjetivo)
                      : 'Sin meta configurada'}
                  </dd>
                  <span className="cell-subtext-inline">
                    {metaActual.metaConfigurada && metaActual.montoRestante !== null
                      ? metaActual.metaCumplida
                        ? 'Objetivo alcanzado'
                        : `Faltan ${formatUsd(metaActual.montoRestante)}`
                      : 'Configura un objetivo en el formulario'}
                  </span>
                </div>
                <div className="caja-detail-item">
                  <dt>Cumplimiento real</dt>
                  <dd>{display?.percentText ?? '—'}</dd>
                  <span className="cell-subtext-inline">
                    {metaActual.actualizadoEn
                      ? `Actualizado: ${formatDateTime(metaActual.actualizadoEn)} (${metaActual.usuarioResponsableNombre ?? 'Gerente'})`
                      : 'Sin registro guardado'}
                  </span>
                </div>
              </dl>
            </div>
          ) : null}
        </div>
      </div>

      {/* Historial de metas configuradas */}
      <div className="panel-card">
        <div className="card-header-row">
          <div>
            <h3>Metas configuradas de otros meses</h3>
            <p className="card-subtitle">
              Consulta el cumplimiento histórico y selecciona cualquier mes para editar su objetivo.
            </p>
          </div>
          <select
            className="filter-select-compact"
            value={filterListAnio}
            onChange={(e) => setFilterListAnio(e.target.value)}
            aria-label="Filtrar metas por año"
          >
            <option value="">Todos los años</option>
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                Año {y}
              </option>
            ))}
          </select>
        </div>

        {listError && (
          <div className="alert alert-error" role="alert" style={{ marginTop: '0.75rem' }}>
            {listError}
          </div>
        )}

        {isLoadingList ? (
          <p className="empty-state-inline" style={{ marginTop: '0.85rem' }}>
            Cargando metas configuradas...
          </p>
        ) : metasList.length === 0 ? (
          <p className="empty-state-inline" style={{ marginTop: '0.85rem' }}>
            Todavía no hay metas mensuales configuradas{filterListAnio ? ` para ${filterListAnio}` : ''}.
          </p>
        ) : (
          <div className="table-scroll" style={{ marginTop: '0.85rem' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Período</th>
                  <th>Meta objetivo</th>
                  <th>Ventas presenciales</th>
                  <th>Plan Separe entregado</th>
                  <th>Actividad completada</th>
                  <th>Cumplimiento</th>
                  <th>Estado</th>
                  <th>Acción</th>
                </tr>
              </thead>
              <tbody>
                {metasList.map((m) => {
                  const rowDisplay = getGoalStatusDisplay(m);
                  return (
                    <tr key={`${m.anio}-${m.mes}`}>
                      <td>
                        <strong>{m.periodoEtiqueta}</strong>
                      </td>
                      <td>{formatUsd(m.montoObjetivo ?? 0)}</td>
                      <td>{formatUsd(m.ventasPresencialesMes)}</td>
                      <td>{formatUsd(m.planSepareEntregadosMes)}</td>
                      <td>
                        <strong>{formatUsd(m.actividadComercialCompletada)}</strong>
                      </td>
                      <td>
                        <div className="table-mini-progress">
                          <strong>{rowDisplay.percentText}</strong>
                          <div className="hbar-track" aria-hidden="true">
                            <div
                              className="hbar-fill"
                              style={{
                                width: `${rowDisplay.barWidthPct}%`,
                                background: m.metaCumplida ? '#16a34a' : '#2563eb',
                              }}
                            />
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className={rowDisplay.pillClass}>{rowDisplay.badgeText}</span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="secondary-btn"
                          onClick={() => {
                            setSelectedAnio(m.anio);
                            setSelectedMes(m.mes);
                          }}
                        >
                          Editar
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

