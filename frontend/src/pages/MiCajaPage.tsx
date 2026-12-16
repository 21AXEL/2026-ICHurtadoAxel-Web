import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { formatCajaError, useMiCajaLive } from '../hooks/useMiCajaLive';
import { ApiError } from '../services/apiClient';
import { abrirCaja } from '../services/cajaService';
import type { SesionCajaItem } from '../types/caja';
import { formatUsd } from '../utils/productPresentation';

const MONTO_USD_PATTERN = /^\d{1,10}(\.\d{1,2})?$/;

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

function formatTime(date: Date | null): string {
  if (!date) return '—';
  return new Intl.DateTimeFormat('es-EC', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'America/Guayaquil',
  }).format(date);
}

export function MiCajaPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const {
    estadoActual,
    misSesiones,
    isInitialLoading,
    isRefreshing,
    error: loadError,
    lastUpdatedAt,
    refreshNow,
  } = useMiCajaLive(20);

  const [montoInicialInput, setMontoInicialInput] = useState('');
  const [awaitingConfirm, setAwaitingConfirm] = useState(false);
  const [isOpening, setIsOpening] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [openedSession, setOpenedSession] = useState<SesionCajaItem | null>(null);

  const parseAndValidateMonto = (): number | null => {
    const normalized = montoInicialInput.trim().replace(',', '.');
    if (!normalized) {
      setFormError('Ingresa el fondo inicial en USD (puede ser 0.00).');
      return null;
    }
    if (normalized.startsWith('-')) {
      setFormError('El fondo inicial no puede ser negativo.');
      return null;
    }
    if (!MONTO_USD_PATTERN.test(normalized)) {
      setFormError(
        'Formato inválido. Ingresa un monto numérico no negativo con máximo 2 decimales (ej. 0.00 o 50.00).'
      );
      return null;
    }
    const parsed = Number(normalized);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setFormError('El fondo inicial debe ser un número válido mayor o igual a 0.');
      return null;
    }
    return Number(parsed.toFixed(2));
  };

  const handleRequestConfirm = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isOpening) return;
    setFormError(null);
    setOpenedSession(null);

    if (parseAndValidateMonto() === null) return;
    setAwaitingConfirm(true);
  };

  const handleConfirmOpen = async () => {
    if (isOpening) return;
    setFormError(null);

    const monto = parseAndValidateMonto();
    if (monto === null) {
      setAwaitingConfirm(false);
      return;
    }

    setIsOpening(true);
    try {
      const created = await abrirCaja({ montoInicial: monto });
      setOpenedSession(created);
      setMontoInicialInput('');
      setAwaitingConfirm(false);
      await refreshNow();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/login', { replace: true });
        return;
      }
      setAwaitingConfirm(false);
      setFormError(formatCajaError(err));
      if (err instanceof ApiError && err.status === 409) {
        await refreshNow();
      }
    } finally {
      setIsOpening(false);
    }
  };

  const sesionAbierta = estadoActual?.tieneCajaAbierta ? estadoActual.sesion : null;
  const parsedPreviewMonto = MONTO_USD_PATTERN.test(montoInicialInput.trim().replace(',', '.'))
    ? Number(montoInicialInput.trim().replace(',', '.'))
    : null;

  return (
    <div className="panel-page">
      <div className="page-header-row">
        <div className="page-header">
          <span className="pill pill-cashier">Cajero · Turno de caja</span>
          <h2>Mi caja</h2>
          <p className="welcome-subtitle">
            Abre tu turno registrando el fondo inicial en efectivo USD y consulta el estado real de
            tu sesión actual y tus turnos previos.
          </p>
        </div>

        <div className="live-status-bar">
          <span
            className="live-indicator"
            title="Se actualiza automáticamente cada 5 segundos cuando la pestaña está visible y al volver a ella"
          >
            <span className={`live-dot ${isRefreshing ? 'is-syncing' : ''}`} aria-hidden="true" />
            <span>En vivo · {formatTime(lastUpdatedAt)}</span>
          </span>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => void refreshNow()}
            disabled={isRefreshing}
          >
            {isRefreshing ? 'Actualizando...' : 'Actualizar'}
          </button>
          <Link to="/cajero" className="btn btn-outline btn-sm">
            ← Volver a inicio
          </Link>
        </div>
      </div>

      {loadError && (
        <div className="alert alert-error" role="alert">
          {loadError}
        </div>
      )}

      {openedSession && (
        <div className="alert alert-success" role="status">
          <strong>Turno de caja #{openedSession.id} abierto correctamente</strong> con fondo inicial{' '}
          <strong>{formatUsd(openedSession.montoInicial)}</strong>.
        </div>
      )}

      {isInitialLoading ? (
        <section className="panel-card">
          <p className="empty-state">Consultando el estado real de tu caja...</p>
        </section>
      ) : sesionAbierta ? (
        <section className="panel-card" aria-labelledby="caja-abierta-titulo">
          <div className="panel-header-row">
            <div>
              <span className="pill pill-success">ABIERTA</span>
              <h2 id="caja-abierta-titulo" style={{ marginTop: '0.45rem' }}>
                Sesión de caja #{sesionAbierta.id}
              </h2>
              <p className="panel-description">
                Tu turno se encuentra activo. No es posible abrir una segunda caja mientras esta
                sesión permanezca abierta.
              </p>
            </div>
          </div>

          <dl className="caja-detail-grid">
            <div className="caja-detail-item">
              <dt>Número de sesión</dt>
              <dd>#{sesionAbierta.id}</dd>
            </div>
            <div className="caja-detail-item">
              <dt>Estado</dt>
              <dd>
                <span className="pill pill-success">{sesionAbierta.estado}</span>
              </dd>
            </div>
            <div className="caja-detail-item">
              <dt>Responsable</dt>
              <dd>
                {sesionAbierta.usuarioNombre}{' '}
                <span className="cell-subtext-inline">(@{sesionAbierta.usuarioUsername})</span>
              </dd>
            </div>
            <div className="caja-detail-item">
              <dt>Fecha y hora de apertura</dt>
              <dd>{formatDateTime(sesionAbierta.fechaApertura)}</dd>
            </div>
            <div className="caja-detail-item">
              <dt>Fondo inicial (USD)</dt>
              <dd className="caja-amount-highlight">{formatUsd(sesionAbierta.montoInicial)}</dd>
            </div>
          </dl>

          <div className="alert alert-warning" role="status">
            <strong>Cierre de caja pendiente de implementación.</strong> En esta fase solo están
            habilitadas la apertura y consulta del turno; las ventas, movimientos de caja, arqueo y
            cierre se incorporarán en las siguientes fases.
          </div>
        </section>
      ) : (
        <section className="panel-card caja-open-card" aria-labelledby="abrir-caja-titulo">
          <span className="pill pill-muted">Sin caja abierta</span>
          <h2 id="abrir-caja-titulo">Abrir caja</h2>
          <p className="panel-description">
            Actualmente no tienes una sesión de caja abierta. Registra el fondo inicial en USD para
            iniciar tu turno como <strong>{user?.nombreCompleto}</strong>.
          </p>

          {formError && (
            <div className="alert alert-error" role="alert">
              {formError}
            </div>
          )}

          <form onSubmit={handleRequestConfirm} className="login-form" noValidate>
            <div className="field-group">
              <label htmlFor="caja-monto-inicial">Fondo inicial (USD)</label>
              <input
                id="caja-monto-inicial"
                type="text"
                inputMode="decimal"
                placeholder="Ej. 50.00"
                value={montoInicialInput}
                onChange={(e) => {
                  setMontoInicialInput(e.target.value);
                  setAwaitingConfirm(false);
                }}
                disabled={isOpening}
                required
              />
              <span className="field-hint">
                Ingresa un monto mayor o igual a 0.00 con máximo dos decimales (usa punto decimal).
              </span>
            </div>

            {awaitingConfirm && parsedPreviewMonto !== null ? (
              <div className="confirm-action-box" role="region" aria-label="Confirmar apertura de caja">
                <strong>Confirmar apertura de caja</strong>
                <p>
                  Se abrirá un turno de caja a nombre de{' '}
                  <strong>{user?.nombreCompleto}</strong> con un fondo inicial de{' '}
                  <strong>{formatUsd(parsedPreviewMonto)}</strong>.
                </p>
                <div className="action-row">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void handleConfirmOpen()}
                    disabled={isOpening}
                  >
                    {isOpening ? (
                      <>
                        <span className="spinner" aria-hidden="true" />
                        <span>Abriendo caja...</span>
                      </>
                    ) : (
                      'Confirmar y abrir turno'
                    )}
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setAwaitingConfirm(false)}
                    disabled={isOpening}
                  >
                    Volver a editar
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="submit"
                className="btn btn-primary btn-full"
                disabled={isOpening}
              >
                Abrir caja
              </button>
            )}
          </form>
        </section>
      )}

      <section className="panel-card" aria-labelledby="mis-sesiones-titulo">
        <div className="panel-header-row">
          <div>
            <h2 id="mis-sesiones-titulo">Historial de mis sesiones de caja</h2>
            <p className="panel-description">
              {misSesiones.length}{' '}
              {misSesiones.length === 1 ? 'sesión registrada' : 'sesiones registradas'} bajo tu
              usuario.
            </p>
          </div>
        </div>

        {isInitialLoading ? (
          <p className="empty-state">Cargando historial de tus sesiones...</p>
        ) : misSesiones.length === 0 ? (
          <p className="empty-state">
            Todavía no tienes sesiones de caja registradas en tu historial.
          </p>
        ) : (
          <div className="table-responsive">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Sesión</th>
                  <th>Estado</th>
                  <th>Fondo inicial</th>
                  <th>Fecha y hora de apertura</th>
                  <th>Fecha y hora de cierre</th>
                </tr>
              </thead>
              <tbody>
                {misSesiones.map((sesion) => (
                  <tr key={sesion.id}>
                    <td>
                      <strong>#{sesion.id}</strong>
                    </td>
                    <td>
                      <span
                        className={`pill ${
                          sesion.estado === 'ABIERTA' ? 'pill-success' : 'pill-muted'
                        }`}
                      >
                        {sesion.estado}
                      </span>
                    </td>
                    <td>
                      <strong>{formatUsd(sesion.montoInicial)}</strong>
                    </td>
                    <td className="nowrap-cell">{formatDateTime(sesion.fechaApertura)}</td>
                    <td className="nowrap-cell">
                      {sesion.fechaCierre ? (
                        formatDateTime(sesion.fechaCierre)
                      ) : (
                        <span className="cell-subtext-inline">En curso</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

