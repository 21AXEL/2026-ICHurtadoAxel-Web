import type { DetalleSesionCaja } from '../types/caja';
import { formatUsd } from '../utils/productPresentation';
import {
  formatSignedUsd,
  getCuadreLabel,
  getCuadrePillClass,
} from '../utils/usdDenominations';

interface DetalleSesionCajaCardProps {
  detail: DetalleSesionCaja;
  title?: string;
  isCloseConfirmation?: boolean;
  onClose?: () => void;
  closeLabel?: string;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('es-EC', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'America/Guayaquil',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function DetalleSesionCajaCard({
  detail,
  title,
  isCloseConfirmation = false,
  onClose,
  closeLabel = 'Cerrar detalle',
}: DetalleSesionCajaCardProps) {
  const { sesion, resumenFinanciero: resumen, resultadoCuadre, arqueoDenominaciones } = detail;
  const esCerrada = sesion.estado === 'CERRADA';
  const cuadreFinal = resultadoCuadre ?? sesion.resultadoCuadre;

  const efectivoEsperado =
    esCerrada && sesion.totalEfectivoEsperado !== null
      ? sesion.totalEfectivoEsperado
      : resumen.totalEfectivoEsperado;

  const totalTransferencias =
    esCerrada && sesion.totalTransferencias !== null
      ? sesion.totalTransferencias
      : resumen.totalTransferencias;

  const isHistoricalNullTarjetas = esCerrada && sesion.totalTarjetas === null;
  const totalTarjetas =
    esCerrada && sesion.totalTarjetas !== null
      ? sesion.totalTarjetas
      : resumen.totalTarjetas;

  return (
    <section
      className={`panel-card ${isCloseConfirmation ? 'venta-confirm-card' : ''}`}
      aria-labelledby={`detalle-sesion-${sesion.id}`}
    >
      <div className="panel-header-row">
        <div>
          <div className="modal-meta-row" style={{ marginBottom: '0.35rem' }}>
            <span className={`pill ${esCerrada ? 'pill-muted' : 'pill-success'}`}>
              {sesion.estado}
            </span>
            {esCerrada && cuadreFinal && (
              <span className={getCuadrePillClass(cuadreFinal)}>
                {getCuadreLabel(cuadreFinal)}
              </span>
            )}
          </div>
          <h2 id={`detalle-sesion-${sesion.id}`}>
            {title ?? `Detalle de sesión de caja #${sesion.id}`}
          </h2>
          <p className="panel-description">
            Cifras verificadas desde PostgreSQL. Los montos de ventas provienen de una fuente
            única de movimientos financieros sin doble contabilización.
          </p>
        </div>
        {onClose && (
          <button type="button" className="btn btn-outline btn-sm" onClick={onClose}>
            {closeLabel}
          </button>
        )}
      </div>

      <dl className="caja-detail-grid">
        <div className="caja-detail-item">
          <dt>Sesión de caja</dt>
          <dd>#{sesion.id}</dd>
        </div>
        <div className="caja-detail-item">
          <dt>Responsable del turno</dt>
          <dd>
            {sesion.usuarioNombre}{' '}
            <span className="cell-subtext-inline">(@{sesion.usuarioUsername})</span>
          </dd>
        </div>
        <div className="caja-detail-item">
          <dt>Apertura</dt>
          <dd>{formatDateTime(sesion.fechaApertura)}</dd>
        </div>
        <div className="caja-detail-item">
          <dt>Cierre</dt>
          <dd>{sesion.fechaCierre ? formatDateTime(sesion.fechaCierre) : 'Turno en curso'}</dd>
        </div>
      </dl>

      <div className="caja-section-divider">
        <h3 className="subpanel-title">Resumen financiero del turno</h3>
        <dl className="caja-detail-grid">
          <div className="caja-detail-item">
            <dt>Fondo inicial (USD)</dt>
            <dd>{formatUsd(resumen.montoInicial)}</dd>
          </div>
          <div className="caja-detail-item">
            <dt>Ventas en efectivo</dt>
            <dd>
              {formatUsd(resumen.totalVentasEfectivo)}{' '}
              <span className="cell-subtext-inline">
                ({resumen.cantidadVentasEfectivo}{' '}
                {resumen.cantidadVentasEfectivo === 1 ? 'venta' : 'ventas'})
              </span>
            </dd>
          </div>
          <div className="caja-detail-item">
            <dt>Transferencias (fuera de gaveta)</dt>
            <dd>
              {formatUsd(totalTransferencias)}{' '}
              <span className="cell-subtext-inline">
                ({resumen.cantidadVentasTransferencia}{' '}
                {resumen.cantidadVentasTransferencia === 1 ? 'venta' : 'ventas'})
              </span>
            </dd>
          </div>
          <div className="caja-detail-item">
            <dt>Tarjetas (fuera de gaveta)</dt>
            <dd>
              {formatUsd(totalTarjetas)}{' '}
              <span className="cell-subtext-inline">
                {isHistoricalNullTarjetas
                  ? '(cierre histórico previo a V4)'
                  : `(${resumen.cantidadVentasTarjeta} ${
                      resumen.cantidadVentasTarjeta === 1 ? 'venta' : 'ventas'
                    })`}
              </span>
            </dd>
          </div>
          {(resumen.totalAbonosEfectivo > 0 || resumen.cantidadAbonosEfectivo > 0) && (
            <div className="caja-detail-item">
              <dt>Abonos Plan Separe (efectivo)</dt>
              <dd>
                {formatUsd(resumen.totalAbonosEfectivo)}{' '}
                <span className="cell-subtext-inline">({resumen.cantidadAbonosEfectivo})</span>
              </dd>
            </div>
          )}
          {(resumen.totalAbonosTransferencia > 0 || resumen.cantidadAbonosTransferencia > 0) && (
            <div className="caja-detail-item">
              <dt>Abonos Plan Separe (transf.)</dt>
              <dd>
                {formatUsd(resumen.totalAbonosTransferencia)}{' '}
                <span className="cell-subtext-inline">({resumen.cantidadAbonosTransferencia})</span>
              </dd>
            </div>
          )}
          {(resumen.totalAbonosTarjeta > 0 || resumen.cantidadAbonosTarjeta > 0) && (
            <div className="caja-detail-item">
              <dt>Abonos Plan Separe (tarjeta)</dt>
              <dd>
                {formatUsd(resumen.totalAbonosTarjeta)}{' '}
                <span className="cell-subtext-inline">({resumen.cantidadAbonosTarjeta})</span>
              </dd>
            </div>
          )}
          {(resumen.totalEgresosEfectivo > 0 || resumen.cantidadEgresosEfectivo > 0) && (
            <div className="caja-detail-item">
              <dt>Egresos manuales (efectivo)</dt>
              <dd className="metric-deducted">
                −{formatUsd(resumen.totalEgresosEfectivo)}{' '}
                <span className="cell-subtext-inline">({resumen.cantidadEgresosEfectivo})</span>
              </dd>
            </div>
          )}
          <div className="caja-detail-item">
            <dt>Efectivo físico esperado en caja</dt>
            <dd className="caja-amount-highlight">{formatUsd(efectivoEsperado)}</dd>
          </div>
        </dl>
      </div>

      {esCerrada && (
        <div className="caja-section-divider">
          <h3 className="subpanel-title">Resultado del arqueo y cierre</h3>
          <div className="venta-totals-summary">
            <div className="venta-total-box">
              <small>Efectivo esperado</small>
              <strong>{formatUsd(efectivoEsperado)}</strong>
            </div>
            <div className="venta-total-box">
              <small>Efectivo contado</small>
              <strong>
                {sesion.totalContadoEfectivo !== null
                  ? formatUsd(sesion.totalContadoEfectivo)
                  : '—'}
              </strong>
            </div>
            <div className="venta-total-box">
              <small>Diferencia</small>
              <strong
                className={
                  cuadreFinal === 'FALTANTE'
                    ? 'metric-deducted'
                    : cuadreFinal === 'CUADRADA'
                      ? 'caja-amount-highlight'
                      : ''
                }
              >
                {sesion.diferenciaEfectivo !== null
                  ? formatSignedUsd(sesion.diferenciaEfectivo)
                  : '—'}
              </strong>
            </div>
            <div className="venta-total-box">
              <small>Estado del cuadre</small>
              <div>
                <span className={getCuadrePillClass(cuadreFinal)}>
                  {getCuadreLabel(cuadreFinal)}
                </span>
              </div>
            </div>
          </div>

          {sesion.observacionCierre && (
            <div className="caja-obs-box">
              <strong>Observación de cierre:</strong> {sesion.observacionCierre}
            </div>
          )}

          {arqueoDenominaciones.length > 0 && (
            <div className="table-responsive" style={{ marginTop: '0.85rem' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Tipo</th>
                    <th>Denominación USD</th>
                    <th>Cantidad física</th>
                    <th>Subtotal</th>
                  </tr>
                </thead>
                <tbody>
                  {arqueoDenominaciones.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <span
                          className={`pill ${
                            item.tipoMoneda === 'BILLETE' ? 'pill-info' : 'pill-simple'
                          }`}
                        >
                          {item.tipoMoneda}
                        </span>
                      </td>
                      <td>
                        <strong>{formatUsd(item.valorDenominacion)}</strong>
                      </td>
                      <td>{item.cantidad}</td>
                      <td>
                        <strong>{formatUsd(item.subtotal)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

