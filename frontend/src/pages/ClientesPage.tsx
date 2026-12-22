import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useClientesLive } from '../hooks/useClientesLive';
import { ApiError } from '../services/apiClient';
import {
  formatClienteError,
  registrarCliente,
  validateClienteInput,
} from '../services/clienteService';
import type { ClienteItem } from '../types/cliente';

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

function formatTime(date: Date | null): string {
  if (!date) return '—';
  return new Intl.DateTimeFormat('es-EC', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'America/Guayaquil',
  }).format(date);
}

export function ClientesPage() {
  const navigate = useNavigate();

  // Busqueda con debounce para consultar PostgreSQL sin sobrecargar mientras se escribe
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [limite, setLimite] = useState<number>(50);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const {
    clientes,
    isInitialLoading,
    isRefreshing,
    error: listError,
    lastUpdatedAt,
    refreshNow,
  } = useClientesLive({
    q: debouncedQuery,
    incluirConsumidorFinal: false,
    limite,
  });

  // Formulario de registro de cliente
  const [identificacion, setIdentificacion] = useState('');
  const [nombreCompleto, setNombreCompleto] = useState('');
  const [telefono, setTelefono] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [createdCliente, setCreatedCliente] = useState<ClienteItem | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    setFormError(null);
    setCreatedCliente(null);

    const { error, payload } = validateClienteInput({
      identificacion,
      nombreCompleto,
      telefono,
    });
    if (error || !payload) {
      setFormError(error ?? 'Verifica los datos ingresados.');
      return;
    }

    setIsSubmitting(true);
    try {
      const nuevo = await registrarCliente(payload);
      setCreatedCliente(nuevo);
      setIdentificacion('');
      setNombreCompleto('');
      setTelefono('');
      await refreshNow();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/login', { replace: true });
        return;
      }
      setFormError(formatClienteError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="panel-page">
      <div className="page-header-row">
        <div className="page-header">
          <span className="pill pill-cashier">Cajero · Directorio comercial</span>
          <h2>Clientes</h2>
          <p className="welcome-subtitle">
            Registra y busca compradores para asociarlos a tus ventas presenciales. Las ventas sin
            cliente específico continúan operando como Consumidor Final.
          </p>
        </div>

        <div className="live-status-bar">
          <span
            className="live-indicator"
            title="Actualización automática cada 5 segundos cuando esta pestaña está visible"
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
          <Link to="/cajero/nueva-venta" className="btn btn-primary btn-sm">
            Ir a Nueva venta
          </Link>
        </div>
      </div>

      <div className="clientes-layout">
        {/* Formulario de registro */}
        <section className="panel-card" aria-labelledby="nuevo-cliente-titulo">
          <div className="panel-header-row">
            <div>
              <h2 id="nuevo-cliente-titulo">Registrar nuevo cliente</h2>
              <p className="panel-description">
                Guarda los datos básicos del comprador en PostgreSQL para reutilizarlos en ventas.
              </p>
            </div>
          </div>

          {createdCliente && (
            <div className="alert alert-success" role="status">
              <strong>Cliente registrado correctamente:</strong> {createdCliente.nombreCompleto}{' '}
              (<code>{createdCliente.identificacion}</code>). Ya puedes seleccionarlo en{' '}
              <Link to="/cajero/nueva-venta" className="inline-link-btn">
                Nueva venta
              </Link>
              .
            </div>
          )}

          {formError && (
            <div className="alert alert-error" role="alert">
              {formError}
            </div>
          )}

          <form onSubmit={handleSubmit} className="login-form" noValidate>
            <div className="field-group">
              <label htmlFor="cliente-identificacion">Identificación (cédula, RUC o pasaporte)</label>
              <input
                id="cliente-identificacion"
                type="text"
                maxLength={20}
                placeholder="Ej. 0801234567"
                value={identificacion}
                onChange={(e) => setIdentificacion(e.target.value)}
                disabled={isSubmitting}
                autoComplete="off"
                required
              />
              <span className="field-hint">
                5 a 20 caracteres alfanuméricos o guiones, sin espacios. No se permiten duplicados.
              </span>
            </div>

            <div className="field-group">
              <label htmlFor="cliente-nombre">Nombre completo</label>
              <input
                id="cliente-nombre"
                type="text"
                maxLength={150}
                placeholder="Ej. María Elena Quintero"
                value={nombreCompleto}
                onChange={(e) => setNombreCompleto(e.target.value)}
                disabled={isSubmitting}
                autoComplete="off"
                required
              />
            </div>

            <div className="field-group">
              <label htmlFor="cliente-telefono">Teléfono (opcional)</label>
              <input
                id="cliente-telefono"
                type="tel"
                maxLength={25}
                placeholder="Ej. 0991234567"
                value={telefono}
                onChange={(e) => setTelefono(e.target.value)}
                disabled={isSubmitting}
                autoComplete="off"
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-full"
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  <span>Registrando cliente...</span>
                </>
              ) : (
                'Registrar cliente'
              )}
            </button>
          </form>
        </section>

        {/* Listado y busqueda de clientes */}
        <section className="panel-card" aria-labelledby="directorio-clientes-titulo">
          <div className="panel-header-row">
            <div>
              <h2 id="directorio-clientes-titulo">Clientes registrados</h2>
              <p className="panel-description">
                {clientes.length}{' '}
                {clientes.length === 1 ? 'cliente encontrado' : 'clientes encontrados'} ·
                Consumidor Final permanece disponible automáticamente al cobrar.
              </p>
            </div>
          </div>

          {listError && (
            <div className="alert alert-error" role="alert">
              {listError}
            </div>
          )}

          <div className="filter-bar">
            <input
              type="search"
              className="filter-input"
              placeholder="Buscar por nombre, identificación o teléfono..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              aria-label="Buscar clientes registrados"
            />
            <select
              className="select-input filter-select-compact"
              value={limite}
              onChange={(e) => setLimite(Number(e.target.value))}
              aria-label="Cantidad de clientes a mostrar"
            >
              <option value={25}>Hasta 25</option>
              <option value={50}>Hasta 50</option>
              <option value={100}>Hasta 100</option>
            </select>
          </div>

          {isInitialLoading ? (
            <p className="empty-state">Cargando directorio de clientes...</p>
          ) : clientes.length === 0 ? (
            <p className="empty-state">
              {debouncedQuery
                ? `No se encontraron clientes que coincidan con "${debouncedQuery}".`
                : 'Todavía no hay clientes registrados. Puedes crear el primero usando el formulario.'}
            </p>
          ) : (
            <div className="table-responsive">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Nombre completo</th>
                    <th>Identificación</th>
                    <th>Teléfono</th>
                    <th>Registrado</th>
                  </tr>
                </thead>
                <tbody>
                  {clientes.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <strong>{c.nombreCompleto}</strong>
                      </td>
                      <td>
                        <code>{c.identificacion}</code>
                      </td>
                      <td>{c.telefono || <span className="cell-subtext-inline">—</span>}</td>
                      <td className="nowrap-cell">{formatDateTime(c.creadoEn)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

