import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ApiError } from '../services/apiClient';
import {
  entregarPlanSepare,
  formatPlanSepareError,
  listarAbonosPlanSepare,
  obtenerPlanSeparePorId,
  registrarAbonoPlanSepare,
} from '../services/planSepareService';
import type {
  AbonoPlanSepareItem,
  PlanSepareItem,
} from '../types/planSepare';
import type { MedioPago } from '../types/venta';
import {
  buildAbonoFingerprint,
  canDeliverPlan,
  canRegisterAbono,
  executeAbonoSubmission,
  generatePlanSepareIdempotencyKey,
  getEstadoPlanLabel,
  getEstadoPlanPillClass,
  validateAbonoFormInput,
} from '../utils/planSepareFlow';
import {
  MEDIOS_PAGO_OPCIONES,
  getPaymentMethodLabel,
  getPaymentMethodPillClass,
} from '../utils/paymentMethods';
import { formatUsd, isAtributoEstandar } from '../utils/productPresentation';

interface PlanSepareDetallePanelProps {
  plan: PlanSepareItem;
  cajaAbierta: boolean;
  cajaId: number | null;
  onPlanUpdated: (updated: PlanSepareItem) => void;
  onAfterAbono: () => void;
  onAfterEntrega: () => void;
  onBackToList: () => void;
}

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

export function PlanSepareDetallePanel({
  plan,
  cajaAbierta,
  cajaId,
  onPlanUpdated,
  onAfterAbono,
  onAfterEntrega,
  onBackToList,
}: PlanSepareDetallePanelProps) {
  const navigate = useNavigate();

  // Estado del formulario de abono (preservado entre refrescos en vivo)
  const [montoText, setMontoText] = useState('');
  const [medioPago, setMedioPago] = useState<MedioPago>('EFECTIVO');
  const [montoRecibidoText, setMontoRecibidoText] = useState('');
  const [referenciaPagoText, setReferenciaPagoText] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [showAbonoConfirmModal, setShowAbonoConfirmModal] = useState(false);
  const [isSubmittingAbono, setIsSubmittingAbono] = useState(false);
  const [lastConfirmedAbono, setLastConfirmedAbono] = useState<AbonoPlanSepareItem | null>(null);
  const [uncertainAbonoWarning, setUncertainAbonoWarning] = useState<string | null>(null);
  const [isRefreshingHistory, setIsRefreshingHistory] = useState(false);

  // Estado de entrega de mercancia
  const [showEntregaConfirmModal, setShowEntregaConfirmModal] = useState(false);
  const [isSubmittingEntrega, setIsSubmittingEntrega] = useState(false);
  const [entregaError, setEntregaError] = useState<string | null>(null);
  const [entregaSuccessMsg, setEntregaSuccessMsg] = useState<string | null>(null);

  // Idempotency-Key por intento de abono + candado sincronico contra doble clic
  const abonoKeyRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const abonoLockRef = useRef(false);
  const entregaLockRef = useRef(false);
  const previousPlanIdRef = useRef<number>(plan.id);

  // Limpiar formulario solo cuando cambia el plan seleccionado (NUNCA durante refrescos en vivo del mismo plan)
  useEffect(() => {
    if (previousPlanIdRef.current !== plan.id) {
      previousPlanIdRef.current = plan.id;
      setMontoText('');
      setMedioPago('EFECTIVO');
      setMontoRecibidoText('');
      setReferenciaPagoText('');
      setFormError(null);
      setShowAbonoConfirmModal(false);
      setLastConfirmedAbono(null);
      setUncertainAbonoWarning(null);
      setShowEntregaConfirmModal(false);
      setEntregaError(null);
      setEntregaSuccessMsg(null);
      abonoKeyRef.current = null;
    }
  }, [plan.id]);

  const abonoValidation = useMemo(
    () =>
      validateAbonoFormInput({
        montoText,
        saldoPendiente: plan.saldoPendiente,
        medioPago,
        montoRecibidoText,
        referenciaPagoText,
      }),
    [medioPago, montoRecibidoText, montoText, plan.saldoPendiente, referenciaPagoText]
  );

  const allowAbono = canRegisterAbono(plan, cajaAbierta);
  const allowDelivery = canDeliverPlan(plan);

  const handleSelectMedioPago = (nextMedio: MedioPago) => {
    setMedioPago(nextMedio);
    setFormError(null);
    setUncertainAbonoWarning(null);
    if (nextMedio === 'EFECTIVO') {
      setReferenciaPagoText('');
    } else {
      setMontoRecibidoText('');
    }
  };

  const handleFillSaldoCompleto = () => {
    const exact = plan.saldoPendiente.toFixed(2);
    setMontoText(exact);
    if (medioPago === 'EFECTIVO') {
      setMontoRecibidoText(exact);
    }
    setFormError(null);
  };

  const handleRefreshPlanAndHistory = async () => {
    setIsRefreshingHistory(true);
    try {
      const [freshPlan, freshAbonos] = await Promise.all([
        obtenerPlanSeparePorId(plan.id),
        listarAbonosPlanSepare(plan.id),
      ]);
      onPlanUpdated({
        ...freshPlan,
        abonos: freshAbonos,
        cantidadAbonos: freshAbonos.length,
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/login', { replace: true });
        return;
      }
      setFormError(formatPlanSepareError(err));
    } finally {
      setIsRefreshingHistory(false);
    }
  };

  const handleOpenAbonoConfirm = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setEntregaError(null);

    if (!cajaAbierta) {
      setFormError('Debes abrir tu caja antes de registrar un abono de Plan Separe.');
      return;
    }
    if (plan.estado !== 'ACTIVO' || plan.saldoPendiente <= 0) {
      setFormError('Este Plan Separe ya no admite nuevos abonos.');
      return;
    }
    if (abonoValidation.error || !abonoValidation.payload) {
      setFormError(abonoValidation.error ?? 'Revisa los datos del abono.');
      return;
    }

    setShowAbonoConfirmModal(true);
  };

  const handleConfirmAbono = async () => {
    if (abonoLockRef.current || isSubmittingAbono) {
      return;
    }
    if (!abonoValidation.payload) {
      setShowAbonoConfirmModal(false);
      setFormError(abonoValidation.error ?? 'Revisa los datos del abono.');
      return;
    }

    abonoLockRef.current = true;
    setIsSubmittingAbono(true);
    setFormError(null);
    setUncertainAbonoWarning(null);
    setLastConfirmedAbono(null);

    const fingerprint = buildAbonoFingerprint({
      planId: plan.id,
      montoText,
      medioPago,
      montoRecibidoText,
      referenciaPagoText,
    });
    if (!abonoKeyRef.current || abonoKeyRef.current.fingerprint !== fingerprint) {
      abonoKeyRef.current = {
        fingerprint,
        key: generatePlanSepareIdempotencyKey('abn'),
      };
    }
    const idempotencyKey = abonoKeyRef.current.key;

    try {
      const result = await executeAbonoSubmission(
        {
          planId: plan.id,
          payload: abonoValidation.payload,
          idempotencyKey,
        },
        registrarAbonoPlanSepare
      );

      if (result.ok) {
        abonoKeyRef.current = null;
        setShowAbonoConfirmModal(false);
        setLastConfirmedAbono(result.response.abono);
        setMontoText('');
        setMontoRecibidoText('');
        setReferenciaPagoText('');
        onPlanUpdated(result.response.plan);
        onAfterAbono();
        return;
      }

      if (result.error instanceof ApiError && result.error.status === 401) {
        navigate('/login', { replace: true });
        return;
      }

      setShowAbonoConfirmModal(false);
      if (result.uncertainOutcome) {
        // Nunca reintentar automaticamente: consultar historial real antes de permitir otro intento
        setUncertainAbonoWarning(
          'No se recibió confirmación definitiva del abono por un error de red o servidor. Revisa el historial de pagos actualizado abajo antes de volver a enviar (se conserva la misma clave de protección).'
        );
        await handleRefreshPlanAndHistory();
      } else {
        setFormError(formatPlanSepareError(result.error));
        if (result.error instanceof ApiError && result.error.status === 409) {
          abonoKeyRef.current = null;
          await handleRefreshPlanAndHistory();
        }
      }
    } finally {
      abonoLockRef.current = false;
      setIsSubmittingAbono(false);
    }
  };

  const handleConfirmEntrega = async () => {
    if (entregaLockRef.current || isSubmittingEntrega) {
      return;
    }
    if (!allowDelivery) {
      setShowEntregaConfirmModal(false);
      setEntregaError('El apartado todavía no está completamente pagado o listo para entrega.');
      return;
    }

    entregaLockRef.current = true;
    setIsSubmittingEntrega(true);
    setEntregaError(null);
    setEntregaSuccessMsg(null);

    try {
      const deliveredPlan = await entregarPlanSepare(plan.id);
      setShowEntregaConfirmModal(false);
      setEntregaSuccessMsg(
        `Entrega confirmada para ${deliveredPlan.numeroComprobante}. Se descontó el stock físico y reservado sin generar nueva venta ni ingreso de caja.`
      );
      onPlanUpdated(deliveredPlan);
      onAfterEntrega();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/login', { replace: true });
        return;
      }
      setShowEntregaConfirmModal(false);
      setEntregaError(formatPlanSepareError(err));
      await handleRefreshPlanAndHistory();
    } finally {
      entregaLockRef.current = false;
      setIsSubmittingEntrega(false);
    }
  };

  const progressPct =
    plan.total > 0
      ? Math.min(100, Math.round((plan.totalAbonado / plan.total) * 100))
      : 0;

  return (
    <div className="ps-detail-stack">
      <div className="panel-card">
        <div className="card-header-row">
          <div>
            <div className="ps-title-inline">
              <h3>Apartado {plan.numeroComprobante}</h3>
              <span className={getEstadoPlanPillClass(plan.estado)}>
                {getEstadoPlanLabel(plan.estado)}
              </span>
            </div>
            <p className="card-subtitle">
              Comprobante interno de Plan Separe · No constituye factura electrónica del SRI.
            </p>
          </div>
          <div className="action-row">
            <button
              type="button"
              className="secondary-btn"
              onClick={() => void handleRefreshPlanAndHistory()}
              disabled={isRefreshingHistory}
            >
              {isRefreshingHistory ? 'Actualizando...' : 'Actualizar detalle'}
            </button>
            <button type="button" className="secondary-btn" onClick={onBackToList}>
              Volver al listado
            </button>
          </div>
        </div>

        <dl className="caja-detail-grid" style={{ marginTop: '0.75rem' }}>
          <div className="caja-detail-item">
            <dt>Cliente registrado</dt>
            <dd>{plan.clienteNombre}</dd>
            <span className="cell-subtext-inline">
              ID: {plan.clienteIdentificacion}
              {plan.clienteTelefono ? ` · Tel: ${plan.clienteTelefono}` : ''}
            </span>
          </div>
          <div className="caja-detail-item">
            <dt>Total acordado</dt>
            <dd>{formatUsd(plan.total)}</dd>
            <span className="cell-subtext-inline">
              Creado: {formatDateTime(plan.fechaCreacion)} ({plan.usuarioCreacionNombre})
            </span>
          </div>
          <div className="caja-detail-item">
            <dt>Total abonado</dt>
            <dd className="caja-amount-highlight">{formatUsd(plan.totalAbonado)}</dd>
            <span className="cell-subtext-inline">
              {plan.cantidadAbonos} {plan.cantidadAbonos === 1 ? 'abono registrado' : 'abonos registrados'} ({progressPct}%)
            </span>
          </div>
          <div className="caja-detail-item">
            <dt>Saldo pendiente</dt>
            <dd style={{ color: plan.saldoPendiente > 0 ? '#b45309' : '#166534' }}>
              {formatUsd(plan.saldoPendiente)}
            </dd>
            <span className="cell-subtext-inline">
              {plan.completamentePagado ? 'Pago completado' : 'Pendiente por abonar'}
            </span>
          </div>
        </dl>

        {plan.observacion && (
          <p className="field-hint" style={{ marginTop: '0.75rem' }}>
            <strong>Observación:</strong> {plan.observacion}
          </p>
        )}

        {/* Articulos reservados */}
        <h4 style={{ marginTop: '1.1rem', marginBottom: '0.5rem' }}>
          Artículos reservados ({plan.detalles.length})
        </h4>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>SKU</th>
                <th>Producto / Opción</th>
                <th>Tarifa</th>
                <th>Cant.</th>
                <th>Precio unit.</th>
                <th>Subtotal</th>
              </tr>
            </thead>
            <tbody>
              {plan.detalles.map((d) => (
                <tr key={d.id}>
                  <td>
                    <code>{d.sku}</code>
                  </td>
                  <td>
                    <strong>{d.productoNombre}</strong>
                    {!isAtributoEstandar(d.atributo) && (
                      <div className="cell-subtext-inline">{d.atributo}</div>
                    )}
                    <div className="cell-subtext-inline">{d.categoriaNombre}</div>
                  </td>
                  <td>
                    <span
                      className={
                        d.tarifaAplicada === 'MAYORISTA'
                          ? 'pill pill-info'
                          : 'pill pill-muted'
                      }
                    >
                      {d.tarifaAplicada}
                    </span>
                  </td>
                  <td>{d.cantidad}</td>
                  <td>{formatUsd(d.precioUnitario)}</td>
                  <td>
                    <strong>{formatUsd(d.subtotal)}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Banners de estado del ciclo: PAGADO o ENTREGADO */}
      {plan.estado === 'PAGADO' && plan.listoParaEntrega && (
        <div className="panel-card ps-ready-delivery-card">
          <div className="card-header-row">
            <div>
              <span className="pill pill-success">Pago completado</span>
              <h3 style={{ marginTop: '0.45rem' }}>Listo para entrega de mercancía</h3>
              <p className="card-subtitle">
                El saldo pendiente es <strong>$0.00</strong>. Los artículos siguen{' '}
                <strong>reservados en bodega</strong> hasta que confirmes la entrega física al
                cliente. No se aceptan más abonos.
              </p>
            </div>
            <button
              type="button"
              className="primary-btn"
              onClick={() => {
                setEntregaError(null);
                setShowEntregaConfirmModal(true);
              }}
              disabled={isSubmittingEntrega}
            >
              Entregar mercancía
            </button>
          </div>
          {entregaError && (
            <div className="alert alert-error" role="alert" style={{ marginTop: '0.75rem' }}>
              {entregaError}
            </div>
          )}
        </div>
      )}

      {plan.estado === 'ENTREGADO' && (
        <div className="panel-card ps-delivered-card">
          <span className="pill pill-success">Mercancía entregada</span>
          <h3 style={{ marginTop: '0.45rem' }}>Apartado completado y entregado</h3>
          <p className="card-subtitle">
            Entregado por{' '}
            <strong>
              {plan.usuarioEntregaNombre ?? '—'}
              {plan.usuarioEntregaUsername ? ` (@${plan.usuarioEntregaUsername})` : ''}
            </strong>{' '}
            el <strong>{formatDateTime(plan.fechaEntrega)}</strong>. El stock físico y reservado ya
            fueron descontados; no se permiten más abonos ni entregas adicionales.
          </p>
          {entregaSuccessMsg && (
            <div className="alert alert-success" role="status" style={{ marginTop: '0.75rem' }}>
              {entregaSuccessMsg}
            </div>
          )}
        </div>
      )}

      {/* Seccion de registro de abonos (solo si ACTIVO) */}
      {plan.estado === 'ACTIVO' && (
        <div className="panel-card">
          <div className="card-header-row">
            <div>
              <h3>Registrar abono</h3>
              <p className="card-subtitle">
                Cada abono ingresa únicamente a tu caja abierta por su medio de pago real. El
                inventario reservado permanece intacto hasta confirmar la entrega final.
              </p>
            </div>
            <span className="pill pill-warning">
              Saldo pendiente: {formatUsd(plan.saldoPendiente)}
            </span>
          </div>

          {!cajaAbierta && (
            <div className="alert alert-warning" role="alert" style={{ marginTop: '0.75rem' }}>
              <strong>Caja cerrada:</strong> necesitas tener una sesión de caja ABIERTA para recibir
              abonos.{' '}
              <Link to="/cajero/mi-caja" style={{ fontWeight: 600 }}>
                Ir a Mi caja
              </Link>
            </div>
          )}

          {lastConfirmedAbono && (
            <div className="alert alert-success" role="status" style={{ marginTop: '0.75rem' }}>
              <strong>Abono {lastConfirmedAbono.numeroComprobante} registrado:</strong>{' '}
              {formatUsd(lastConfirmedAbono.monto)} por{' '}
              {getPaymentMethodLabel(lastConfirmedAbono.medioPago)}
              {lastConfirmedAbono.vuelto !== null
                ? ` · Vuelto: ${formatUsd(lastConfirmedAbono.vuelto)}`
                : ''}
              {lastConfirmedAbono.referenciaPago
                ? ` · Ref: ${lastConfirmedAbono.referenciaPago}`
                : ''}
              . Saldo pendiente actualizado por el servidor: {formatUsd(plan.saldoPendiente)}.
            </div>
          )}

          {uncertainAbonoWarning && (
            <div className="alert alert-warning" role="alert" style={{ marginTop: '0.75rem' }}>
              <strong>Resultado incierto:</strong> {uncertainAbonoWarning}
            </div>
          )}

          {formError && (
            <div className="alert alert-error" role="alert" style={{ marginTop: '0.75rem' }}>
              {formError}
            </div>
          )}

          {allowAbono && (
            <form onSubmit={handleOpenAbonoConfirm} className="ps-abono-form" noValidate>
              <div className="form-grid-two">
                <div className="form-group">
                  <label htmlFor="ps-abono-monto">Monto del abono (USD) *</label>
                  <div className="ps-inline-input-action">
                    <input
                      id="ps-abono-monto"
                      type="text"
                      inputMode="decimal"
                      value={montoText}
                      onChange={(e) => {
                        setMontoText(e.target.value);
                        setFormError(null);
                      }}
                      placeholder={`Hasta ${plan.saldoPendiente.toFixed(2)}`}
                      disabled={isSubmittingAbono}
                    />
                    <button
                      type="button"
                      className="secondary-btn"
                      onClick={handleFillSaldoCompleto}
                      disabled={isSubmittingAbono}
                    >
                      Saldo completo ({formatUsd(plan.saldoPendiente)})
                    </button>
                  </div>
                </div>

                <div className="form-group">
                  <label>Medio de pago *</label>
                  <div className="payment-methods-grid" role="radiogroup" aria-label="Medio de pago del abono">
                    {MEDIOS_PAGO_OPCIONES.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={medioPago === opt.value}
                        className={`payment-method-btn ${medioPago === opt.value ? 'is-selected' : ''}`}
                        onClick={() => handleSelectMedioPago(opt.value)}
                        disabled={isSubmittingAbono}
                      >
                        <strong>{opt.label}</strong>
                        <span>{opt.shortDesc}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {medioPago === 'EFECTIVO' ? (
                <div className="form-grid-two">
                  <div className="form-group">
                    <label htmlFor="ps-abono-recibido">Efectivo recibido (USD) *</label>
                    <input
                      id="ps-abono-recibido"
                      type="text"
                      inputMode="decimal"
                      value={montoRecibidoText}
                      onChange={(e) => {
                        setMontoRecibidoText(e.target.value);
                        setFormError(null);
                      }}
                      placeholder="Ej. 20.00"
                      disabled={isSubmittingAbono}
                    />
                  </div>
                  <div className="form-group">
                    <label>Vuelto estimado</label>
                    <div className="vuelto-preview-box">
                      {abonoValidation.vueltoEstimado !== null
                        ? formatUsd(abonoValidation.vueltoEstimado)
                        : '—'}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="form-group">
                  <label htmlFor="ps-abono-referencia">
                    {medioPago === 'TRANSFERENCIA'
                      ? 'Número de comprobante / referencia bancaria *'
                      : 'Número de autorización / voucher de datáfono *'}
                  </label>
                  <input
                    id="ps-abono-referencia"
                    type="text"
                    maxLength={80}
                    value={referenciaPagoText}
                    onChange={(e) => {
                      setReferenciaPagoText(e.target.value);
                      setFormError(null);
                    }}
                    placeholder={
                      medioPago === 'TRANSFERENCIA'
                        ? 'Ej. Comprobante 00451289 (Banco Pichincha / Guayaquil / Pacífico)'
                        : 'Ej. AUTH-884412'
                    }
                    disabled={isSubmittingAbono}
                  />
                  <span className="field-hint">
                    {medioPago === 'TRANSFERENCIA'
                      ? 'Los abonos por transferencia se registran por separado y no suman al efectivo físico de gaveta.'
                      : 'Los abonos con tarjeta se registran por separado y no suman al efectivo físico de gaveta.'}
                  </span>
                </div>
              )}

              <div className="action-row" style={{ marginTop: '0.5rem' }}>
                <button
                  type="submit"
                  className="primary-btn"
                  disabled={isSubmittingAbono || Boolean(abonoValidation.error)}
                >
                  Revisar y registrar abono
                </button>
                {cajaId !== null && (
                  <span className="field-hint">Se registrará en tu Caja #{cajaId}</span>
                )}
              </div>
            </form>
          )}
        </div>
      )}

      {/* Historial de pagos (abonos) */}
      <div className="panel-card">
        <div className="card-header-row">
          <div>
            <h3>Historial de pagos ({plan.abonos.length})</h3>
            <p className="card-subtitle">
              Abonos registrados contra el apartado {plan.numeroComprobante}. Cada registro genera un
              único movimiento de caja con origen Plan Separe.
            </p>
          </div>
          {lastConfirmedAbono && plan.estado === 'PAGADO' && (
            <span className="pill pill-success">
              Último abono: {lastConfirmedAbono.numeroComprobante}
            </span>
          )}
        </div>

        {plan.abonos.length === 0 ? (
          <p className="empty-state-inline" style={{ marginTop: '0.75rem' }}>
            Este apartado todavía no registra abonos. El saldo pendiente es{' '}
            <strong>{formatUsd(plan.saldoPendiente)}</strong>.
          </p>
        ) : (
          <div className="table-scroll" style={{ marginTop: '0.75rem' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Comprobante</th>
                  <th>Fecha</th>
                  <th>Cajero</th>
                  <th>Caja</th>
                  <th>Medio de pago</th>
                  <th>Detalle cobro</th>
                  <th>Monto</th>
                </tr>
              </thead>
              <tbody>
                {plan.abonos.map((abono) => (
                  <tr key={abono.id}>
                    <td>
                      <code>{abono.numeroComprobante}</code>
                    </td>
                    <td className="nowrap-cell">{formatDateTime(abono.fecha)}</td>
                    <td>{abono.usuarioNombre}</td>
                    <td>#{abono.sesionCajaId}</td>
                    <td>
                      <span className={getPaymentMethodPillClass(abono.medioPago)}>
                        {getPaymentMethodLabel(abono.medioPago)}
                      </span>
                    </td>
                    <td>
                      {abono.medioPago === 'EFECTIVO'
                        ? `Recibido: ${formatUsd(abono.montoRecibido ?? abono.monto)} · Vuelto: ${formatUsd(abono.vuelto ?? 0)}`
                        : `Ref: ${abono.referenciaPago ?? '—'}`}
                    </td>
                    <td>
                      <strong>{formatUsd(abono.monto)}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal de confirmacion de abono */}
      {showAbonoConfirmModal && abonoValidation.payload && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ps-abono-confirm-title">
          <div className="modal-card modal-card-sm">
            <div className="modal-header">
              <div>
                <h3 id="ps-abono-confirm-title">Confirmar abono de Plan Separe</h3>
                <p className="card-subtitle">
                  Verifica el monto y medio de pago antes de ingresar el movimiento en tu caja.
                </p>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setShowAbonoConfirmModal(false)}
                disabled={isSubmittingAbono}
                aria-label="Cerrar confirmación de abono"
              >
                ×
              </button>
            </div>

            <div className="confirm-action-box">
              <div>
                <strong>Apartado:</strong> {plan.numeroComprobante} · {plan.clienteNombre}
              </div>
              <div>
                <strong>Monto a abonar:</strong> {formatUsd(abonoValidation.payload.monto)}
              </div>
              <div>
                <strong>Medio de pago:</strong> {getPaymentMethodLabel(abonoValidation.payload.medioPago)}
              </div>
              {abonoValidation.payload.medioPago === 'EFECTIVO' ? (
                <div>
                  <strong>Efectivo recibido:</strong>{' '}
                  {formatUsd(abonoValidation.payload.montoRecibido ?? abonoValidation.payload.monto)} ·{' '}
                  <strong>Vuelto:</strong> {formatUsd(abonoValidation.vueltoEstimado ?? 0)}
                </div>
              ) : (
                <div>
                  <strong>Referencia:</strong> {abonoValidation.payload.referenciaPago}
                </div>
              )}
              <div>
                <strong>Saldo pendiente estimado tras abono:</strong>{' '}
                {formatUsd(Math.max(0, plan.saldoPendiente - abonoValidation.payload.monto))}
              </div>
              <div className="confirm-action-motivo">
                Este abono NO genera una nueva venta ni entrega la mercancía automáticamente.
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setShowAbonoConfirmModal(false)}
                disabled={isSubmittingAbono}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="primary-btn"
                onClick={() => void handleConfirmAbono()}
                disabled={isSubmittingAbono}
              >
                {isSubmittingAbono ? 'Registrando abono...' : 'Confirmar abono'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de confirmacion de entrega fisica */}
      {showEntregaConfirmModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ps-entrega-confirm-title">
          <div className="modal-card modal-card-sm">
            <div className="modal-header">
              <div>
                <h3 id="ps-entrega-confirm-title">Confirmar entrega de mercancía</h3>
                <p className="card-subtitle">
                  Esta acción finaliza el Plan Separe y actualiza el inventario físico y reservado.
                </p>
              </div>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setShowEntregaConfirmModal(false)}
                disabled={isSubmittingEntrega}
                aria-label="Cerrar confirmación de entrega"
              >
                ×
              </button>
            </div>

            <div className="confirm-action-box">
              <div>
                <strong>Apartado:</strong> {plan.numeroComprobante}
              </div>
              <div>
                <strong>Cliente:</strong> {plan.clienteNombre} ({plan.clienteIdentificacion})
              </div>
              <div>
                <strong>Saldo pendiente:</strong> {formatUsd(plan.saldoPendiente)} (Pago completado)
              </div>
              <div>
                <strong>Artículos a entregar:</strong>
                <ul className="ps-delivery-items-list">
                  {plan.detalles.map((d) => (
                    <li key={d.id}>
                      {d.cantidad} × {d.productoNombre}
                      {!isAtributoEstandar(d.atributo) ? ` (${d.atributo})` : ''} — <code>{d.sku}</code>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="confirm-action-motivo">
                <strong>Aviso importante:</strong> al confirmar la entrega se descontará el{' '}
                <strong>stock físico</strong> y el <strong>stock reservado</strong> de estos
                artículos. No se registrará otra venta ni otro ingreso en caja (los abonos ya fueron
                contabilizados).
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                className="secondary-btn"
                onClick={() => setShowEntregaConfirmModal(false)}
                disabled={isSubmittingEntrega}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="primary-btn"
                onClick={() => void handleConfirmEntrega()}
                disabled={isSubmittingEntrega}
              >
                {isSubmittingEntrega ? 'Confirmando entrega...' : 'Confirmar entrega'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

