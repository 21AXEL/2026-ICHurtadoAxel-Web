import { useState } from 'react';
import type { CierreMensual } from '../types/cierreMensual';
import { formatEcuadorDateTime, formatSignedUsd } from '../utils/cierreMensualHelpers';
import { formatUsd } from '../utils/productPresentation';
import { formatUnidades } from '../utils/quantityFormat';
import { InfoHelp } from './InfoHelp';

interface CierreMensualSnapshotDetailProps {
  cierre: CierreMensual;
  isFrozen: boolean;
}

type DetailSubTab = 'cajeros' | 'productos' | 'cajas' | 'inventario';

export function CierreMensualSnapshotDetail({
  cierre,
  isFrozen,
}: CierreMensualSnapshotDetailProps) {
  const [activeSubTab, setActiveSubTab] = useState<DetailSubTab>('cajeros');
  const snapshot = cierre.detalleSnapshot;

  const pctEfectivo =
    cierre.totalRecaudado > 0
      ? ((cierre.totalRecaudadoEfectivo / cierre.totalRecaudado) * 100).toFixed(1)
      : '0.0';
  const pctTransferencia =
    cierre.totalRecaudado > 0
      ? ((cierre.totalRecaudadoTransferencia / cierre.totalRecaudado) * 100).toFixed(1)
      : '0.0';
  const pctTarjeta =
    cierre.totalRecaudado > 0
      ? ((cierre.totalRecaudadoTarjeta / cierre.totalRecaudado) * 100).toFixed(1)
      : '0.0';

  const brechaMeta =
    cierre.metaConfigurada && cierre.metaMensualObjetivo !== null
      ? Number((cierre.actividadComercialCompletada - cierre.metaMensualObjetivo).toFixed(2))
      : null;

  return (
    <div className="cierre-detail-stack">
      {/* KPIs principales: separacion explicita entre Actividad Comercial y Recaudacion */}
      <div className="kpi-grid">
        <div className="kpi-card kpi-card-accent-indigo">
          <span className="kpi-label">Actividad comercial completada</span>
          <strong className="kpi-value">{formatUsd(cierre.actividadComercialCompletada)}</strong>
          <div className="kpi-meta-row">
            <span>
              {cierre.totalOperacionesCompletadas}{' '}
              {cierre.totalOperacionesCompletadas === 1 ? 'operación' : 'operaciones'} ·{' '}
              {formatUnidades(cierre.unidadesComercializadasTotal)}
            </span>
          </div>
          <span className="kpi-footnote">
            Ventas presenciales + Plan Separe entregados (no es utilidad neta).
          </span>
        </div>

        <div className="kpi-card kpi-card-accent-blue">
          <span className="kpi-label">Ventas presenciales</span>
          <strong className="kpi-value">{formatUsd(cierre.totalVentas)}</strong>
          <div className="kpi-meta-row">
            <span>
              {cierre.cantidadVentas} {cierre.cantidadVentas === 1 ? 'venta' : 'ventas'} ·{' '}
              {formatUnidades(cierre.unidadesVentaDirecta)}
            </span>
          </div>
          <span className="kpi-footnote">
            Ef. {formatUsd(cierre.totalVentasEfectivo)} · Trf. {formatUsd(cierre.totalVentasTransferencia)} · Tarj.{' '}
            {formatUsd(cierre.totalVentasTarjeta)}
          </span>
        </div>

        <div className="kpi-card kpi-card-accent-emerald">
          <span className="kpi-label">Plan Separe entregados</span>
          <strong className="kpi-value">{formatUsd(cierre.totalPlanesEntregados)}</strong>
          <div className="kpi-meta-row">
            <span>
              {cierre.cantidadPlanesEntregados}{' '}
              {cierre.cantidadPlanesEntregados === 1 ? 'entrega' : 'entregas'} ·{' '}
              {formatUnidades(cierre.unidadesPlanSepareEntregado)}
            </span>
          </div>
          <span className="kpi-footnote">
            Apartados creados en el mes: {cierre.planesCreadosPeriodo} ({formatUsd(cierre.valorPlanesCreadosPeriodo)}) — no duplicados.
          </span>
        </div>

        <div className="kpi-card kpi-card-accent-teal">
          <span className="kpi-label">Recaudación financiera real</span>
          <strong className="kpi-value">{formatUsd(cierre.totalRecaudado)}</strong>
          <div className="kpi-meta-row">
            <span>
              Ventas {formatUsd(cierre.totalVentas)} + Abonos {formatUsd(cierre.totalAbonos)} ({cierre.cantidadAbonos})
            </span>
          </div>
          <span className="kpi-footnote">
            Ventas cobradas y abonos de Plan Separe recibidos en el mes.
          </span>
        </div>
      </div>

      {/* Dos columnas: Recaudacion por medio de pago + Meta mensual e Inventario resumen */}
      <div className="analytics-two-col">
        <section className="panel-card cierre-subcard">
          <div className="panel-header-row">
            <div>
              <h3>Recaudación por medio de pago</h3>
              <div className="card-subtitle-row">
                <p className="panel-description">
                  Dinero recibido por ventas y abonos de Plan Separe.
                </p>
                <InfoHelp label="¿Cómo se calcula?" title="Recaudación del período">
                  Suma los cobros registrados por ventas presenciales y abonos de Plan Separe
                  separados por medio de pago. No incluye fondos iniciales de caja ni duplica cobros
                  al entregar un apartado.
                </InfoHelp>
              </div>
            </div>
            <span className="pill pill-info">{isFrozen ? 'Registro definitivo' : 'Vista previa'}</span>
          </div>

          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Concepto</th>
                  <th className="text-right">Efectivo</th>
                  <th className="text-right">Transferencia</th>
                  <th className="text-right">Tarjeta</th>
                  <th className="text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <strong>Ventas presenciales</strong>
                    <div className="table-subtext">{cierre.cantidadVentas} ops.</div>
                  </td>
                  <td className="text-right">{formatUsd(cierre.totalVentasEfectivo)}</td>
                  <td className="text-right">{formatUsd(cierre.totalVentasTransferencia)}</td>
                  <td className="text-right">{formatUsd(cierre.totalVentasTarjeta)}</td>
                  <td className="text-right">
                    <strong>{formatUsd(cierre.totalVentas)}</strong>
                  </td>
                </tr>
                <tr>
                  <td>
                    <strong>Abonos Plan Separe</strong>
                    <div className="table-subtext">{cierre.cantidadAbonos} abonos (separados)</div>
                  </td>
                  <td className="text-right">{formatUsd(cierre.totalAbonosEfectivo)}</td>
                  <td className="text-right">{formatUsd(cierre.totalAbonosTransferencia)}</td>
                  <td className="text-right">{formatUsd(cierre.totalAbonosTarjeta)}</td>
                  <td className="text-right">
                    <strong>{formatUsd(cierre.totalAbonos)}</strong>
                  </td>
                </tr>
                <tr className="cierre-total-row">
                  <td>
                    <strong>Total recaudado</strong>
                  </td>
                  <td className="text-right">
                    <strong>{formatUsd(cierre.totalRecaudadoEfectivo)}</strong>
                    <div className="table-subtext">{pctEfectivo}%</div>
                  </td>
                  <td className="text-right">
                    <strong>{formatUsd(cierre.totalRecaudadoTransferencia)}</strong>
                    <div className="table-subtext">{pctTransferencia}%</div>
                  </td>
                  <td className="text-right">
                    <strong>{formatUsd(cierre.totalRecaudadoTarjeta)}</strong>
                    <div className="table-subtext">{pctTarjeta}%</div>
                  </td>
                  <td className="text-right">
                    <strong>{formatUsd(cierre.totalRecaudado)}</strong>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="cierre-inline-meta">
            <span>
              Egresos manuales en efectivo: <strong>{formatUsd(cierre.totalEgresosEfectivo)}</strong>
            </span>
          </div>
        </section>

        <section className="panel-card cierre-subcard">
          <div className="panel-header-row">
            <div>
              <h3>Meta mensual, caja e inventario</h3>
              <div className="card-subtitle-row">
                <InfoHelp label="¿Cómo se calcula?" title="Consolidación del cierre">
                  La meta se evalúa sobre ventas presenciales y Plan Separe entregados (ingreso
                  bruto, no utilidad neta). Las bajas por daños se reportan únicamente en unidades
                  físicas.
                </InfoHelp>
              </div>
            </div>
          </div>

          {/* Bloque Meta mensual (PD-09) */}
          <div className="cierre-meta-box">
            <div className="cierre-meta-box-head">
              <strong>Meta mensual</strong>
              {cierre.metaConfigurada && cierre.porcentajeCumplimientoMeta !== null ? (
                <span
                  className={
                    cierre.porcentajeCumplimientoMeta >= 100
                      ? 'pill pill-success'
                      : 'pill pill-info'
                  }
                >
                  {snapshot?.estadoMetaTexto ||
                    (cierre.porcentajeCumplimientoMeta >= 100 ? 'Meta cumplida' : 'En progreso')}
                </span>
              ) : (
                <span className="pill pill-muted">Sin meta configurada</span>
              )}
            </div>

            {cierre.metaConfigurada && cierre.metaMensualObjetivo !== null ? (
              <div className="cierre-mini-grid">
                <div>
                  <span className="table-subtext">Objetivo</span>
                  <strong>{formatUsd(cierre.metaMensualObjetivo)}</strong>
                </div>
                <div>
                  <span className="table-subtext">Cumplimiento</span>
                  <strong>
                    {cierre.porcentajeCumplimientoMeta !== null
                      ? `${cierre.porcentajeCumplimientoMeta.toFixed(2)}%`
                      : 'N/A'}
                  </strong>
                </div>
                <div>
                  <span className="table-subtext">Brecha / Excedente</span>
                  <strong className={brechaMeta !== null && brechaMeta < 0 ? 'text-danger' : 'text-success'}>
                    {brechaMeta !== null ? formatSignedUsd(brechaMeta) : '—'}
                  </strong>
                </div>
              </div>
            ) : (
              <p className="cierre-method-note">
                Sin meta configurada. Cumplimiento: <strong>N/A</strong>.
              </p>
            )}
          </div>

          {/* Resumen de cajas e inventario */}
          <div className="cierre-summary-grid">
            <div className="cierre-summary-tile">
              <span className="table-subtext">Sesiones de caja cerradas</span>
              <strong>{cierre.sesionesCajaCerradas}</strong>
            </div>
            <div className="cierre-summary-tile">
              <span className="table-subtext">Diferencia acumulada arqueos</span>
              <strong
                className={
                  cierre.diferenciaArqueosAcumulada === 0
                    ? 'text-success'
                    : cierre.diferenciaArqueosAcumulada < 0
                      ? 'text-danger'
                      : ''
                }
              >
                {formatSignedUsd(cierre.diferenciaArqueosAcumulada)}
              </strong>
            </div>
            <div className="cierre-summary-tile">
              <span className="table-subtext">Entradas inventario</span>
              <strong>+{formatUnidades(cierre.unidadesEntradasInventario)}</strong>
            </div>
            <div className="cierre-summary-tile">
              <span className="table-subtext">Correcciones netas</span>
              <strong>
                {cierre.unidadesCorreccionesNetas > 0
                  ? `+${formatUnidades(cierre.unidadesCorreccionesNetas)}`
                  : cierre.unidadesCorreccionesNetas < 0
                    ? `-${formatUnidades(Math.abs(cierre.unidadesCorreccionesNetas))}`
                    : '0 unidades'}
              </strong>
            </div>
            <div className="cierre-summary-tile cierre-summary-tile-wide">
              <span className="table-subtext">Bajas por productos dañados</span>
              <strong className={cierre.unidadesBajasDano > 0 ? 'text-danger' : ''}>
                {formatUnidades(cierre.unidadesBajasDano)}
              </strong>
            </div>
          </div>
        </section>
      </div>

      {/* Sub-pestanas compactas para tablas detalladas sin alargar excesivamente la pantalla */}
      <section className="panel-card cierre-subcard">
        <div className="tab-bar cierre-subtab-bar" role="tablist" aria-label="Desglose detallado del cierre">
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'cajeros'}
            className={`tab-btn${activeSubTab === 'cajeros' ? ' is-active' : ''}`}
            onClick={() => setActiveSubTab('cajeros')}
          >
            Cajeros ({snapshot?.cajeros?.length ?? 0})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'productos'}
            className={`tab-btn${activeSubTab === 'productos' ? ' is-active' : ''}`}
            onClick={() => setActiveSubTab('productos')}
          >
            Productos y SKU ({snapshot?.rankingProductos?.length ?? 0})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'cajas'}
            className={`tab-btn${activeSubTab === 'cajas' ? ' is-active' : ''}`}
            onClick={() => setActiveSubTab('cajas')}
          >
            Sesiones de caja ({snapshot?.sesionesCajaCerradas?.length ?? 0})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSubTab === 'inventario'}
            className={`tab-btn${activeSubTab === 'inventario' ? ' is-active' : ''}`}
            onClick={() => setActiveSubTab('inventario')}
          >
            Bajas por daños ({snapshot?.detalleBajasDanos?.length ?? 0})
          </button>
        </div>

        {activeSubTab === 'cajeros' && (
          <div>
            {!snapshot?.cajeros?.length ? (
              <p className="empty-state-note">
                No se registraron operaciones atribuidas a cajeros en este período.
              </p>
            ) : (
              <div className="table-responsive">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Cajero</th>
                      <th className="text-right">Ventas (# / USD)</th>
                      <th className="text-right">Abonos (# / USD)</th>
                      <th className="text-right">Plan Separe (Cr. / Entr.)</th>
                      <th className="text-right">Total recaudado</th>
                      <th className="text-right">Actividad atribuida</th>
                    </tr>
                  </thead>
                  <tbody>
                    {snapshot.cajeros.map((c) => (
                      <tr key={c.usuarioId}>
                        <td>
                          <strong>{c.usuarioNombre}</strong>
                          <div className="table-subtext">@{c.usuarioUsername}</div>
                        </td>
                        <td className="text-right">
                          {c.ventasPresencialesRegistradas} · {formatUsd(c.valorVentasRegistradas)}
                          <div className="table-subtext">
                            Ef {formatUsd(c.ventasEfectivo)} / Trf {formatUsd(c.ventasTransferencia)} / Tarj{' '}
                            {formatUsd(c.ventasTarjeta)}
                          </div>
                        </td>
                        <td className="text-right">
                          {c.cantidadAbonosCobrados} · {formatUsd(c.valorAbonosCobrados)}
                        </td>
                        <td className="text-right">
                          {c.apartadosCreados} cr. / {c.entregasRealizadas} entr.
                          <div className="table-subtext">{formatUsd(c.valorEntregasRealizadas)}</div>
                        </td>
                        <td className="text-right">
                          <strong>{formatUsd(c.totalRecaudadoCajero)}</strong>
                        </td>
                        <td className="text-right">
                          <strong>{formatUsd(c.actividadComercialAtribuida)}</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeSubTab === 'productos' && (
          <div className="cierre-detail-stack">
            {!snapshot?.rankingProductos?.length ? (
              <p className="empty-state-note">
                No se registraron productos ni variantes comercializadas en este período.
              </p>
            ) : (
              <>
                <div className="table-responsive">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Producto</th>
                        <th>Categoría</th>
                        <th className="text-right">Venta directa</th>
                        <th className="text-right">Plan Separe entr.</th>
                        <th className="text-right">Total unidades</th>
                        <th className="text-right">Valor bruto</th>
                      </tr>
                    </thead>
                    <tbody>
                      {snapshot.rankingProductos.map((p) => (
                        <tr key={p.productoId}>
                          <td>
                            <strong>{p.productoNombre}</strong>
                          </td>
                          <td>{p.categoriaNombre}</td>
                          <td className="text-right">
                            {formatUnidades(p.unidadesVentaDirecta)} · {formatUsd(p.valorVentaDirecta)}
                          </td>
                          <td className="text-right">
                            {formatUnidades(p.unidadesPlanSepareEntregado)} · {formatUsd(p.valorPlanSepareEntregado)}
                          </td>
                          <td className="text-right">
                            <strong>{p.unidadesTotales}</strong>
                          </td>
                          <td className="text-right">
                            <strong>{formatUsd(p.valorTotal)}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {snapshot.rankingVariantes.length > 0 && (
                  <div className="table-responsive">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>SKU</th>
                          <th>Producto / Opción</th>
                          <th className="text-right">Directa</th>
                          <th className="text-right">Separe entr.</th>
                          <th className="text-right">Total unidades</th>
                          <th className="text-right">Valor USD</th>
                        </tr>
                      </thead>
                      <tbody>
                        {snapshot.rankingVariantes.map((v) => (
                          <tr key={v.varianteId}>
                            <td>
                              <code>{v.sku}</code>
                            </td>
                            <td>
                              <strong>{v.productoNombre}</strong>
                              {v.atributo ? <div className="table-subtext">{v.atributo}</div> : null}
                            </td>
                            <td className="text-right">
                              {formatUnidades(v.unidadesVentaDirecta)} · {formatUsd(v.valorVentaDirecta)}
                            </td>
                            <td className="text-right">
                              {formatUnidades(v.unidadesPlanSepareEntregado)} · {formatUsd(v.valorPlanSepareEntregado)}
                            </td>
                            <td className="text-right">
                              <strong>{v.unidadesTotales}</strong>
                            </td>
                            <td className="text-right">
                              <strong>{formatUsd(v.valorTotal)}</strong>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {activeSubTab === 'cajas' && (
          <div>
            {!snapshot?.sesionesCajaCerradas?.length ? (
              <p className="empty-state-note">
                No se registraron sesiones de caja cerradas dentro de este período.
              </p>
            ) : (
              <div className="table-responsive">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Sesión</th>
                      <th>Cajero</th>
                      <th>Apertura / Cierre (ECT)</th>
                      <th className="text-right">Fondo ini.</th>
                      <th className="text-right">Esperado</th>
                      <th className="text-right">Contado</th>
                      <th className="text-right">Diferencia</th>
                      <th className="text-right">Trf. / Tarj.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {snapshot.sesionesCajaCerradas.map((s) => (
                      <tr key={s.sesionId}>
                        <td>
                          <strong>#{s.sesionId}</strong>
                        </td>
                        <td>
                          <strong>{s.usuarioNombre}</strong>
                          <div className="table-subtext">@{s.usuarioUsername}</div>
                        </td>
                        <td>
                          <div>Ap: {formatEcuadorDateTime(s.fechaApertura)}</div>
                          <div className="table-subtext">Ci: {formatEcuadorDateTime(s.fechaCierre)}</div>
                        </td>
                        <td className="text-right">{formatUsd(s.montoInicial)}</td>
                        <td className="text-right">{formatUsd(s.totalEfectivoEsperado)}</td>
                        <td className="text-right">
                          <strong>{formatUsd(s.totalContadoEfectivo)}</strong>
                        </td>
                        <td
                          className={`text-right ${
                            s.diferenciaEfectivo === 0
                              ? 'text-success'
                              : s.diferenciaEfectivo < 0
                                ? 'text-danger'
                                : ''
                          }`}
                        >
                          <strong>{formatSignedUsd(s.diferenciaEfectivo)}</strong>
                        </td>
                        <td className="text-right">
                          <div>Trf: {formatUsd(s.totalTransferencias)}</div>
                          <div className="table-subtext">Tarj: {formatUsd(s.totalTarjetas)}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeSubTab === 'inventario' && (
          <div>
            {!snapshot?.detalleBajasDanos?.length ? (
              <p className="empty-state-note">
                No se registraron bajas por productos dañados en este período.
              </p>
            ) : (
              <div className="table-responsive">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Fecha (ECT)</th>
                      <th>SKU</th>
                      <th>Producto / Opción</th>
                      <th className="text-right">Unidades</th>
                      <th>Motivo</th>
                      <th>Responsable</th>
                    </tr>
                  </thead>
                  <tbody>
                    {snapshot.detalleBajasDanos.map((b) => (
                      <tr key={b.ajusteId}>
                        <td>{formatEcuadorDateTime(b.fecha)}</td>
                        <td>
                          <code>{b.sku}</code>
                        </td>
                        <td>
                          <strong>{b.productoNombre}</strong>
                          {b.atributo ? <div className="table-subtext">{b.atributo}</div> : null}
                        </td>
                        <td className="text-right text-danger">
                          <strong>{formatUnidades(b.unidades)}</strong>
                        </td>
                        <td>{b.motivo}</td>
                        <td>
                          {b.responsableNombre}
                          <div className="table-subtext">@{b.responsableUsername}</div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div style={{ marginTop: '0.6rem' }}>
              <InfoHelp label="¿Cómo se calcula?" title="Bajas por daños">
                Muestra únicamente unidades físicas dadas de baja por daño o defecto durante el mes,
                sin asignarles un valor monetario a precio de venta.
              </InfoHelp>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

