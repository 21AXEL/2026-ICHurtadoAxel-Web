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
import type { AbonoPlanSepareItem, PlanSepareItem } from '../types/planSepare';
import type { MedioPago } from '../types/venta';
import {
  buildAbonoFingerprint,
  canDeliverPlan,
  canRegisterAbono,
  executeAbonoSubmission,
  generatePlanSepareIdempotencyKey,
  getEstadoPlanPillClass,
  getEstadoPlanShortLabel,
  validateAbonoFormInput,
} from '../utils/planSepareFlow';
import {
  MEDIOS_PAGO_OPCIONES,
  getPaymentMethodLabel,
  getPaymentMethodPillClass,
} from '../utils/paymentMethods';
import { formatUsd, isAtributoEstandar } from '../utils/productPresentation';
import {
  formatReferenciasYUnidades,
  formatUnidades,
} from '../utils/quantityFormat';

interface PlanSepareDetallePanelProps {
  plan: PlanSepareItem;
  cajaAbierta: boolean;
  cajaId: number | null;
  onPlanUpdated: (updated: PlanSepareItem) => void;
  onAfterAbono: () => void;
  onAfterEntrega: () => void;
  onBackToList: () => void;
}

type DetalleSectionTab = 'resumen' | 'abonos' | 'entrega';

function defaultTabForEstado(estado: PlanSepareItem['estado']): DetalleSectionTab {
  if (estado === 'PAGADO') return 'entrega';
  if (estado === 'ENTREGADO') return 'resumen';
  return 'abonos';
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

  // Sub-pestana activa segun prioridad operativa del estado (conserva el formulario sin guardar al alternar)
  const [activeSection, setActiveSection] = useState<DetalleSectionTab>(() =>
    defaultTabForEstado(plan.estado)
  );

  // Estado del formulario de abono (preservado entre refrescos en vivo y cambios de pestana)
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

  // Reiniciar estado solo cuando cambia el ID del apartado (NUNCA en refrescos en vivo del mismo plan)
  useEffect(() => {
    if (previousPlanIdRef.current !== plan.id) {
      previousPlanIdRef.current = plan.id;
      setActiveSection(defaultTabForEstado(plan.estado));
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
  }, [plan.id, plan.estado]);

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
        if (result.response.plan.estado === 'PAGADO') {
          setActiveSection('entrega');
        }
        return;
      }

      if (result.error instanceof ApiError && result.error.status === 401) {
        navigate('/login', { replace: true });
        return;
      }

      setShowAbonoConfirmModal(false);
      if (result.uncertainOutcome) {
        setUncertainAbonoWarning(
          'No se recibió confirmación del servidor. Revisa el historial actualizado antes de reintentar para evitar duplicados.'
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
        `Entrega completada para ${deliveredPlan.numeroComprobante}. Stock físico y reservado actualizados.`
      );
      setActiveSection('resumen');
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

  const totalUnidades = useMemo(
    () => plan.detalles.reduce((acc, item) => acc + item.cantidad, 0),
    [plan.detalles]
  );

  const itemsCountLabel = formatReferenciasYUnidades(plan.detalles.length, totalUnidades);
  const itemsTabLabel = `Artículos · ${formatUnidades(totalUnidades)}`;

  return (
    <div className="ps-detail-stack">
      {/* Encabezado financiero compacto siempre visible al cambiar de seccion */}
      <section className="panel-card ps-compact-head-card">
        <div className="ps-compact-top-row">
          <div className="ps-compact-identity">
            <code className="ps-code-badge">{plan.numeroComprobante}</code>
            <span className="ps-sep" aria-hidden="true">·</span>
            <strong className="ps-client-title">{plan.clienteNombre}</strong>
            <span className="table-subtext">
              ({plan.clienteIdentificacion}
              {plan.clienteTelefono ? ` · ${plan.clienteTelefono}` : ''})
            </span>
            <span className="ps-sep" aria-hidden="true">·</span>
            <span className={getEstadoPlanPillClass(plan.estado)}>
              {getEstadoPlanShortLabel(plan.estado)}
            </span>
            <span className="ps-sri-tag">Sin validez tributaria SRI</span>
          </div>

          <div className="ps-compact-actions">
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => void handleRefreshPlanAndHistory()}
              disabled={isRefreshingHistory}
            >
              {isRefreshingHistory ? 'Actualizando...' : 'Actualizar'}
            </button>
            <button type="button" className="btn btn-outline btn-sm" onClick={onBackToList}>
              Volver
            </button>
          </div>
        </div>

        {/* 4 mini-tarjetas financieras en una sola fila (compactas para 1366x768) */}
        <div className="ps-compact-metrics">
          <div className="ps-metric-tile">
            <span className="ps-metric-label">Total</span>
            <strong className="ps-metric-value">{formatUsd(plan.total)}</strong>
          </div>
          <div className="ps-metric-tile">
            <span className="ps-metric-label">Abonado ({plan.cantidadAbonos})</span>
            <strong className="ps-metric-value ps-text-paid">{formatUsd(plan.totalAbonado)}</strong>
          </div>
          <div className="ps-metric-tile">
            <span className="ps-metric-label">Pendiente</span>
            <strong
              className={`ps-metric-value ${plan.saldoPendiente > 0 ? 'ps-text-pending' : 'ps-text-paid'}`}
            >
              {formatUsd(plan.saldoPendiente)}
            </strong>
          </div>
          <div className="ps-metric-tile ps-metric-progress">
            <div className="ps-metric-progress-head">
              <span className="ps-metric-label">Progreso</span>
              <strong className="ps-metric-pct">{progressPct}%</strong>
            </div>
            <div
              className="ps-progress-track ps-progress-track-sm"
              role="progressbar"
              aria-valuenow={progressPct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Progreso de pago del apartado"
            >
              <div
                className={`ps-progress-fill ${plan.completamentePagado ? 'is-complete' : ''}`}
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Franja operativa concisa de 1 linea segun estado */}
        {plan.estado === 'ENTREGADO' && (
          <div className="ps-state-strip is-delivered" role="status">
            <div>
              <strong>Entrega completada. Inventario actualizado.</strong>{' '}
              <span>
                Responsable: {plan.usuarioEntregaNombre ?? '—'} ·{' '}
                {formatDateTime(plan.fechaEntrega)}
              </span>
            </div>
          </div>
        )}

        {plan.estado === 'PAGADO' && plan.listoParaEntrega && (
          <div className="ps-state-strip is-ready">
            <div>
              <strong>Pago completado ($0,00 pendiente).</strong> Mercancía reservada y lista para
              entregar al cliente.
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => {
                setEntregaError(null);
                setActiveSection('entrega');
                setShowEntregaConfirmModal(true);
              }}
              disabled={isSubmittingEntrega}
            >
              Entregar
            </button>
          </div>
        )}

        {plan.estado === 'ACTIVO' && (
          <div className="ps-state-strip is-active">
            <span>
              <strong>Reserva activa:</strong> la mercancía no se entrega antes de completar el pago
              total (stock físico reservado en tienda).
            </span>
          </div>
        )}

        {entregaSuccessMsg && (
          <div className="alert alert-success ps-compact-alert" role="status">
            {entregaSuccessMsg}
          </div>
        )}

        {/* Pestanas compactas del detalle */}
        <div
          className="tab-bar ps-detail-tabs"
          role="tablist"
          aria-label="Secciones del detalle del apartado"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSection === 'resumen'}
            className={`tab-btn ${activeSection === 'resumen' ? 'is-active' : ''}`}
            onClick={() => setActiveSection('resumen')}
          >
            {itemsTabLabel}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSection === 'abonos'}
            className={`tab-btn ${activeSection === 'abonos' ? 'is-active' : ''}`}
            onClick={() => setActiveSection('abonos')}
          >
            Abonos ({plan.abonos.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSection === 'entrega'}
            className={`tab-btn ${activeSection === 'entrega' ? 'is-active' : ''}`}
            onClick={() => setActiveSection('entrega')}
          >
            Entrega
            {plan.estado === 'PAGADO' && <span className="ps-tab-dot is-ready" aria-hidden="true" />}
          </button>
        </div>
      </section>

      {/* =====================================================================
          SECCION 1: RESUMEN Y ARTICULOS (tabla compacta de 6 columnas)
         ===================================================================== */}
      {activeSection === 'resumen' && (
        <section className="panel-card ps-compact-body-card">
          <div className="ps-body-head-inline">
            <h3>{itemsCountLabel}</h3>
            <span className="table-subtext">
              Creado: {formatDateTime(plan.fechaCreacion)} · {plan.usuarioCreacionNombre}
            </span>
          </div>

          {plan.observacion && (
            <div className="ps-note-readonly">
              <strong>Observación:</strong> {plan.observacion}
            </div>
          )}

          <div className="table-responsive ps-items-scroll">
            <table className="data-table ps-compact-table">
              <thead>
                <tr>
                  <th>Producto</th>
                  <th>SKU</th>
                  <th>Presentación</th>
                  <th className="text-right">Cantidad</th>
                  <th className="text-right">Precio unitario</th>
                  <th className="text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {plan.detalles.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <strong>{d.productoNombre}</strong>{' '}
                      <span
                        className={
                          d.tarifaAplicada === 'MAYORISTA'
                            ? 'pill pill-info ps-pill-xs'
                            : 'pill pill-muted ps-pill-xs'
                        }
                      >
                        {d.tarifaAplicada}
                      </span>
                    </td>
                    <td>
                      <code>{d.sku}</code>
                    </td>
                    <td>{isAtributoEstandar(d.atributo) ? 'Estándar' : d.atributo}</td>
                    <td className="text-right">{d.cantidad}</td>
                    <td className="text-right">{formatUsd(d.precioUnitario)}</td>
                    <td className="text-right">
                      <strong>{formatUsd(d.subtotal)}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* =====================================================================
          SECCION 2: HISTORIAL DE ABONOS (+ formulario compacto solo si ACTIVO)
         ===================================================================== */}
      {activeSection === 'abonos' && (
        <div className="ps-detail-stack">
          {plan.estado === 'ACTIVO' && (
            <section className="panel-card ps-compact-body-card">
              <div className="ps-body-head-inline">
                <h3>Registrar abono</h3>
                {cajaId !== null && <span className="table-subtext">Caja #{cajaId}</span>}
              </div>

              {!cajaAbierta && (
                <div className="alert alert-warning ps-compact-alert" role="alert">
                  <strong>Caja cerrada:</strong> abre tu caja para recibir abonos.{' '}
                  <Link to="/cajero/mi-caja" style={{ fontWeight: 600 }}>
                    Ir a Mi caja
                  </Link>
                </div>
              )}

              {lastConfirmedAbono && (
                <div className="alert alert-success ps-compact-alert" role="status">
                  <strong>Abono {lastConfirmedAbono.numeroComprobante} registrado:</strong>{' '}
                  {formatUsd(lastConfirmedAbono.monto)} ({getPaymentMethodLabel(lastConfirmedAbono.medioPago)})
                  {lastConfirmedAbono.vuelto !== null
                    ? ` · Vuelto: ${formatUsd(lastConfirmedAbono.vuelto)}`
                    : ''}
                  {lastConfirmedAbono.referenciaPago
                    ? ` · Ref: ${lastConfirmedAbono.referenciaPago}`
                    : ''}
                  . Pendiente: <strong>{formatUsd(plan.saldoPendiente)}</strong>.
                </div>
              )}

              {uncertainAbonoWarning && (
                <div className="alert alert-warning ps-compact-alert" role="alert">
                  <strong>Resultado incierto:</strong> {uncertainAbonoWarning}
                </div>
              )}

              {formError && (
                <div className="alert alert-error ps-compact-alert" role="alert">
                  {formError}
                </div>
              )}

              {allowAbono && (
                <form onSubmit={handleOpenAbonoConfirm} className="ps-abono-form" noValidate>
                  <div className="ps-abono-top-grid">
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
                          className="btn btn-outline btn-sm"
                          onClick={handleFillSaldoCompleto}
                          disabled={isSubmittingAbono}
                        >
                          Saldo ({formatUsd(plan.saldoPendiente)})
                        </button>
                      </div>
                    </div>

                    <div className="form-group">
                      <label>Medio de pago *</label>
                      <div
                        className="ps-payment-methods-grid"
                        role="radiogroup"
                        aria-label="Medio de pago del abono"
                      >
                        {MEDIOS_PAGO_OPCIONES.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            role="radio"
                            aria-checked={medioPago === opt.value}
                            className={`ps-payment-card-btn ps-payment-card-compact ${
                              medioPago === opt.value ? 'is-selected' : ''
                            }`}
                            onClick={() => handleSelectMedioPago(opt.value)}
                            disabled={isSubmittingAbono}
                          >
                            <strong>{opt.label}</strong>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {medioPago === 'EFECTIVO' ? (
                    <div className="ps-form-two-col">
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
                          ? 'N.º de comprobante / referencia bancaria *'
                          : 'N.º de autorización / voucher de datáfono *'}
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
                            ? 'Ej. Comprobante 00451289 (Banco Pichincha / Guayaquil)'
                            : 'Ej. AUTH-884412'
                        }
                        disabled={isSubmittingAbono}
                      />
                    </div>
                  )}

                  <div className="ps-abono-submit-row">
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={isSubmittingAbono || Boolean(abonoValidation.error)}
                    >
                      Registrar abono
                    </button>
                  </div>
                </form>
              )}
            </section>
          )}

          {/* Tabla de historial de abonos */}
          <section className="panel-card ps-compact-body-card">
            <div className="ps-body-head-inline">
              <h3>Abonos ({plan.abonos.length})</h3>
              {lastConfirmedAbono && plan.estado === 'PAGADO' && (
                <span className="pill pill-success">
                  Último abono: {lastConfirmedAbono.numeroComprobante}
                </span>
              )}
            </div>

            {plan.abonos.length === 0 ? (
              <div className="empty-state ps-empty-compact">
                Sin abonos registrados todavía. Saldo pendiente:{' '}
                <strong>{formatUsd(plan.saldoPendiente)}</strong>.
              </div>
            ) : (
              <div className="table-responsive ps-items-scroll">
                <table className="data-table ps-compact-table">
                  <thead>
                    <tr>
                      <th>Comprobante</th>
                      <th>Fecha</th>
                      <th>Cajero</th>
                      <th>Caja</th>
                      <th>Medio</th>
                      <th>Detalle</th>
                      <th className="text-right">Monto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {plan.abonos.map((abono) => (
                      <tr key={abono.id}>
                        <td>
                          <code>{abono.numeroComprobante}</code>
                        </td>
                        <td className="date-cell">{formatDateTime(abono.fecha)}</td>
                        <td>{abono.usuarioNombre}</td>
                        <td>#{abono.sesionCajaId}</td>
                        <td>
                          <span className={getPaymentMethodPillClass(abono.medioPago)}>
                            {getPaymentMethodLabel(abono.medioPago)}
                          </span>
                        </td>
                        <td>
                          {abono.medioPago === 'EFECTIVO'
                            ? `Rec: ${formatUsd(abono.montoRecibido ?? abono.monto)} · Vuelto: ${formatUsd(abono.vuelto ?? 0)}`
                            : `Ref: ${abono.referenciaPago ?? '—'}`}
                        </td>
                        <td className="text-right">
                          <strong>{formatUsd(abono.monto)}</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* =====================================================================
          SECCION 3: ENTREGA DE MERCANCIA
         ===================================================================== */}
      {activeSection === 'entrega' && (
        <section className="panel-card ps-compact-body-card">
          {plan.estado === 'ACTIVO' && (
            <div className="ps-delivery-locked-box">
              <div className="ps-body-head-inline">
                <h3>Entrega bloqueada por saldo pendiente</h3>
                <span className="pill pill-warning">Pendiente: {formatUsd(plan.saldoPendiente)}</span>
              </div>
              <p className="panel-description">
                Plan Separe <strong>no es venta a crédito</strong>: los artículos permanecen en
                stock reservado hasta completar el 100% del pago.
              </p>
              <div className="action-row">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => setActiveSection('abonos')}
                >
                  Registrar abono
                </button>
              </div>
            </div>
          )}

          {plan.estado === 'PAGADO' && (
            <div className="ps-delivery-ready-box">
              <div className="panel-header-row">
                <div>
                  <h3>Entrega física al cliente</h3>
                  <p className="panel-description">
                    Pago completo ({formatUsd(plan.total)}). Al entregar se descuenta stock físico y
                    reservado sin duplicar ventas ni caja.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setEntregaError(null);
                    setShowEntregaConfirmModal(true);
                  }}
                  disabled={isSubmittingEntrega || !allowDelivery}
                >
                  {isSubmittingEntrega ? 'Confirmando...' : 'Entregar'}
                </button>
              </div>

              {entregaError && (
                <div className="alert alert-error ps-compact-alert" role="alert">
                  {entregaError}
                </div>
              )}

              <div className="ps-modal-summary-box">
                <strong>Artículos reservados ({itemsCountLabel}):</strong>
                <ul className="ps-delivery-items-list">
                  {plan.detalles.map((d) => (
                    <li key={d.id}>
                      {d.cantidad} × <strong>{d.productoNombre}</strong>
                      {!isAtributoEstandar(d.atributo) ? ` (${d.atributo})` : ''} —{' '}
                      <code>{d.sku}</code>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {plan.estado === 'ENTREGADO' && (
            <div className="ps-delivered-box">
              <div className="ps-body-head-inline">
                <h3>Entrega completada. Inventario actualizado.</h3>
                <span className="pill pill-success">ENTREGADO</span>
              </div>
              <p className="panel-description">
                Entregado por{' '}
                <strong>
                  {plan.usuarioEntregaNombre ?? '—'}
                  {plan.usuarioEntregaUsername ? ` (@${plan.usuarioEntregaUsername})` : ''}
                </strong>{' '}
                el <strong>{formatDateTime(plan.fechaEntrega)}</strong>.
              </p>
              <div className="ps-modal-summary-box">
                <strong>Artículos entregados ({itemsCountLabel}):</strong>
                <ul className="ps-delivery-items-list">
                  {plan.detalles.map((d) => (
                    <li key={d.id}>
                      {d.cantidad} × <strong>{d.productoNombre}</strong>
                      {!isAtributoEstandar(d.atributo) ? ` (${d.atributo})` : ''} —{' '}
                      <code>{d.sku}</code>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Modal de confirmacion de abono */}
      {showAbonoConfirmModal && abonoValidation.payload && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ps-abono-confirm-title"
          onClick={() => !isSubmittingAbono && setShowAbonoConfirmModal(false)}
        >
          <div className="modal-dialog ps-confirm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-title-group">
                <h2 id="ps-abono-confirm-title">Confirmar abono de Plan Separe</h2>
                <p className="modal-subtitle">
                  Verifica el cobro antes de ingresarlo en tu caja abierta.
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

            <div className="modal-body">
              <div className="ps-modal-summary-box">
                <div>
                  <strong>Apartado:</strong> {plan.numeroComprobante} · {plan.clienteNombre}
                </div>
                <div className="ps-modal-total-line">
                  <span>Monto a abonar:</span>
                  <strong>{formatUsd(abonoValidation.payload.monto)}</strong>
                </div>
                <div>
                  <strong>Medio de pago:</strong>{' '}
                  {getPaymentMethodLabel(abonoValidation.payload.medioPago)}
                </div>
                {abonoValidation.payload.medioPago === 'EFECTIVO' ? (
                  <div>
                    <strong>Efectivo recibido:</strong>{' '}
                    {formatUsd(abonoValidation.payload.montoRecibido ?? abonoValidation.payload.monto)}{' '}
                    · <strong>Vuelto:</strong> {formatUsd(abonoValidation.vueltoEstimado ?? 0)}
                  </div>
                ) : (
                  <div>
                    <strong>Referencia:</strong> {abonoValidation.payload.referenciaPago}
                  </div>
                )}
                <div>
                  <strong>Saldo pendiente tras abono:</strong>{' '}
                  <strong>
                    {formatUsd(Math.max(0, plan.saldoPendiente - abonoValidation.payload.monto))}
                  </strong>
                </div>
              </div>

              <div className="alert alert-warning ps-compact-alert" role="note">
                Este abono no genera una nueva venta ni entrega la mercancía automáticamente.
              </div>

              <div className="ps-modal-actions">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setShowAbonoConfirmModal(false)}
                  disabled={isSubmittingAbono}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void handleConfirmAbono()}
                  disabled={isSubmittingAbono}
                >
                  {isSubmittingAbono ? 'Registrando abono...' : 'Confirmar abono'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de confirmacion de entrega fisica */}
      {showEntregaConfirmModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ps-entrega-confirm-title"
          onClick={() => !isSubmittingEntrega && setShowEntregaConfirmModal(false)}
        >
          <div className="modal-dialog ps-confirm-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-title-group">
                <h2 id="ps-entrega-confirm-title">Confirmar entrega de mercancía</h2>
                <p className="modal-subtitle">
                  Esta acción finaliza el apartado y actualiza el inventario físico y reservado.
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

            <div className="modal-body">
              <div className="ps-modal-summary-box">
                <div>
                  <strong>Apartado:</strong> {plan.numeroComprobante} · {plan.clienteNombre} (
                  {plan.clienteIdentificacion})
                </div>
                <div>
                  <strong>Saldo pendiente:</strong>{' '}
                  <span className="ps-text-paid">{formatUsd(plan.saldoPendiente)} (Pagado)</span>
                </div>
                <div>
                  <strong>Artículos a entregar:</strong>
                  <ul className="ps-delivery-items-list">
                    {plan.detalles.map((d) => (
                      <li key={d.id}>
                        {d.cantidad} × {d.productoNombre}
                        {!isAtributoEstandar(d.atributo) ? ` (${d.atributo})` : ''} —{' '}
                        <code>{d.sku}</code>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="alert alert-warning ps-compact-alert" role="note">
                Al confirmar la entrega se descontará el <strong>stock físico</strong> y el{' '}
                <strong>stock reservado</strong> sin registrar otra venta ni otro ingreso en caja.
              </div>

              <div className="ps-modal-actions">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setShowEntregaConfirmModal(false)}
                  disabled={isSubmittingEntrega}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void handleConfirmEntrega()}
                  disabled={isSubmittingEntrega}
                >
                  {isSubmittingEntrega ? 'Confirmando entrega...' : 'Confirmar entrega'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
