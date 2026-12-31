import { CONSUMIDOR_FINAL_IDENTIFICACION } from '../services/clienteService';
import type { VentaItem } from '../types/venta';
import { getPaymentMethodLabel, getPaymentMethodPillClass } from '../utils/paymentMethods';
import { formatUsd, isAtributoEstandar } from '../utils/productPresentation';

interface VentaDetalleCardProps {
  venta: VentaItem;
  title?: string;
  isConfirmation?: boolean;
  embedded?: boolean;
  onClose?: () => void;
  closeLabel?: string;
}

function formatDateTime(iso: string): string {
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

export function VentaDetalleCard({
  venta,
  title,
  isConfirmation = false,
  embedded = false,
  onClose,
  closeLabel = 'Cerrar detalle',
}: VentaDetalleCardProps) {
  const esConsumidorFinal =
    venta.clienteEsConsumidorFinal ||
    venta.clienteIdentificacion === CONSUMIDOR_FINAL_IDENTIFICACION;

  return (
    <section
      className={
        embedded
          ? 'mc-embedded-detail'
          : `panel-card ${isConfirmation ? 'venta-confirm-card' : ''}`
      }
      aria-labelledby={`venta-detalle-${venta.id}`}
    >
      {!embedded && (
        <div className="panel-header-row">
          <div>
            <div className="modal-meta-row" style={{ marginBottom: '0.35rem' }}>
              <span className="pill pill-success">{venta.numeroComprobante}</span>
              <span className="pill pill-muted">
                Comprobante interno · Sin validez tributaria SRI
              </span>
            </div>
            <h2 id={`venta-detalle-${venta.id}`}>
              {title ?? `Venta ${venta.numeroComprobante}`}
            </h2>
          </div>
          {onClose && (
            <button type="button" className="btn btn-outline btn-sm" onClick={onClose}>
              {closeLabel}
            </button>
          )}
        </div>
      )}

      <dl className="caja-detail-grid">
        <div className="caja-detail-item">
          <dt>Comprobante interno</dt>
          <dd>{venta.numeroComprobante}</dd>
        </div>
        <div className="caja-detail-item">
          <dt>Fecha y hora</dt>
          <dd>{formatDateTime(venta.fecha)}</dd>
        </div>
        <div className="caja-detail-item">
          <dt>Cajero responsable</dt>
          <dd>
            {venta.usuarioNombre}{' '}
            <span className="cell-subtext-inline">(@{venta.usuarioUsername})</span>
          </dd>
        </div>
        <div className="caja-detail-item">
          <dt>Sesión de caja</dt>
          <dd>#{venta.sesionCajaId}</dd>
        </div>
        <div className="caja-detail-item">
          <dt>Cliente</dt>
          <dd>
            {venta.clienteNombre}
            {esConsumidorFinal ? (
              <div className="cell-subtext">Sin identificación específica</div>
            ) : (
              <div className="cell-subtext">
                ID: <code>{venta.clienteIdentificacion}</code>
                {venta.clienteTelefono ? ` · Tel: ${venta.clienteTelefono}` : ''}
              </div>
            )}
          </dd>
        </div>
        <div className="caja-detail-item">
          <dt>Medio de pago</dt>
          <dd>
            <span className={getPaymentMethodPillClass(venta.medioPago)}>
              {getPaymentMethodLabel(venta.medioPago)}
            </span>
          </dd>
        </div>
        {venta.referenciaPago && (
          <div className="caja-detail-item">
            <dt>
              {venta.medioPago === 'TRANSFERENCIA'
                ? 'N.º de comprobante / referencia bancaria'
                : 'Referencia / autorización del datáfono'}
            </dt>
            <dd>
              <code>{venta.referenciaPago}</code>
            </dd>
          </div>
        )}
      </dl>

      <div className="table-responsive">
        <table className="data-table">
          <thead>
            <tr>
              <th>Producto / Presentación</th>
              <th>SKU</th>
              <th>Tarifa</th>
              <th>Cantidad</th>
              <th>Precio unit.</th>
              <th>Subtotal</th>
            </tr>
          </thead>
          <tbody>
            {venta.detalles.map((d) => (
              <tr key={d.id}>
                <td>
                  <strong>{d.productoNombre}</strong>
                  <div className="cell-subtext">
                    {d.categoriaNombre} ·{' '}
                    {isAtributoEstandar(d.atributo) ? 'Estándar' : d.atributo}
                  </div>
                </td>
                <td>
                  <code>{d.sku}</code>
                </td>
                <td>
                  <span
                    className={`pill ${
                      d.tarifaAplicada === 'MAYORISTA' ? 'pill-info' : 'pill-muted'
                    }`}
                  >
                    {d.tarifaAplicada}
                  </span>
                </td>
                <td>
                  <strong>{d.cantidad}</strong>
                </td>
                <td>{formatUsd(d.precioUnitario)}</td>
                <td>
                  <strong>{formatUsd(d.subtotal)}</strong>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="venta-totals-summary">
        <div className="venta-total-box">
          <small>
            {venta.medioPago === 'EFECTIVO'
              ? 'Total venta (efectivo en caja)'
              : venta.medioPago === 'TRANSFERENCIA'
                ? 'Total venta (transferencia · fuera de gaveta)'
                : 'Total venta (tarjeta · fuera de gaveta)'}
          </small>
          <strong className="caja-amount-highlight">{formatUsd(venta.total)}</strong>
        </div>
        {venta.medioPago === 'EFECTIVO' && venta.montoRecibido !== null && (
          <div className="venta-total-box">
            <small>Efectivo recibido</small>
            <strong>{formatUsd(venta.montoRecibido)}</strong>
          </div>
        )}
        {venta.medioPago === 'EFECTIVO' && venta.vuelto !== null && (
          <div className="venta-total-box">
            <small>Vuelto entregado</small>
            <strong>{formatUsd(venta.vuelto)}</strong>
          </div>
        )}
        {venta.medioPago !== 'EFECTIVO' && venta.referenciaPago && (
          <div className="venta-total-box">
            <small>
              {venta.medioPago === 'TRANSFERENCIA'
                ? 'N.º comprobante / ref. bancaria'
                : 'Referencia registrada'}
            </small>
            <strong>
              <code>{venta.referenciaPago}</code>
            </strong>
          </div>
        )}
      </div>
    </section>
  );
}

