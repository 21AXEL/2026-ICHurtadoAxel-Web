import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatInventarioError } from '../hooks/useExistenciasLive';
import { ApiError } from '../services/apiClient';
import { registrarEntradaInventario } from '../services/inventarioService';
import type { EntradaInventarioResult, ExistenciaVarianteItem } from '../types/inventario';

interface EntradaInventarioFormProps {
  variantes: ExistenciaVarianteItem[];
  selectedVarianteId: number | null;
  onSelectVariante: (varianteId: number | null) => void;
  onEntryRegistered: (result: EntradaInventarioResult) => Promise<void>;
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

export function EntradaInventarioForm({
  variantes,
  selectedVarianteId,
  onSelectVariante,
  onEntryRegistered,
}: EntradaInventarioFormProps) {
  const navigate = useNavigate();

  const [variantSearch, setVariantSearch] = useState('');
  const [cantidad, setCantidad] = useState('');
  const [observacion, setObservacion] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<EntradaInventarioResult | null>(null);

  const variantesActivas = useMemo(
    () => variantes.filter((v) => v.varianteActiva && v.productoActivo),
    [variantes]
  );

  const filteredVariantes = useMemo(() => {
    const q = variantSearch.trim().toLowerCase();
    if (!q) return variantesActivas;
    return variantesActivas.filter(
      (v) =>
        v.sku.toLowerCase().includes(q) ||
        v.productoNombre.toLowerCase().includes(q) ||
        v.atributo.toLowerCase().includes(q) ||
        v.categoriaNombre.toLowerCase().includes(q)
    );
  }, [variantSearch, variantesActivas]);

  const selectedVariante = useMemo(
    () => variantesActivas.find((v) => v.varianteId === selectedVarianteId) ?? null,
    [variantesActivas, selectedVarianteId]
  );

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    setFormError(null);

    if (!selectedVariante) {
      setFormError('Selecciona una variante activa para registrar la entrada.');
      return;
    }

    const parsedQty = Number(cantidad);
    if (!Number.isInteger(parsedQty) || parsedQty < 1) {
      setFormError('Ingresa una cantidad entera mayor a 0.');
      return;
    }

    const trimmedObs = observacion.trim();
    if (trimmedObs.length > 250) {
      setFormError('La observación no puede superar 250 caracteres.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await registrarEntradaInventario({
        varianteId: selectedVariante.varianteId,
        cantidad: parsedQty,
        observacion: trimmedObs || undefined,
      });

      setLastResult(result);
      setCantidad('');
      setObservacion('');
      await onEntryRegistered(result);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/login', { replace: true });
        return;
      }
      setFormError(formatInventarioError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className="panel-card" aria-labelledby="form-entrada-titulo">
      <h2 id="form-entrada-titulo">Registrar entrada de mercancía</h2>
      <p className="panel-description">
        Incrementa el stock físico de una variante activa. El movimiento queda auditado con tu
        usuario autenticado.
      </p>

      {formError && (
        <div className="alert alert-error" role="alert">
          {formError}
        </div>
      )}

      {lastResult && (
        <div className="alert alert-success entry-confirm-box" role="status">
          <strong>Entrada registrada correctamente (#{lastResult.movimientoId})</strong>
          <div className="entry-confirm-meta">
            <span>
              {lastResult.productoNombre} — <code>{lastResult.sku}</code> ({lastResult.atributo})
            </span>
            <span>{formatDateTime(lastResult.fecha)}</span>
          </div>
          <div className="entry-confirm-metrics">
            <div>
              <small>Stock anterior</small>
              <strong>{lastResult.stockAnterior}</strong>
            </div>
            <div>
              <small>Ingresado</small>
              <strong className="metric-added">+{lastResult.cantidad}</strong>
            </div>
            <div>
              <small>Stock nuevo</small>
              <strong>{lastResult.stockNuevo}</strong>
            </div>
            <div>
              <small>Disponible</small>
              <strong>{lastResult.stockDisponible}</strong>
            </div>
          </div>
          <div className="entry-confirm-footer">
            Motivo: {lastResult.observacion} · Responsable: {lastResult.usuarioNombre}
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="login-form" noValidate>
        <div className="field-group">
          <label htmlFor="entrada-buscar-variante">Buscar variante</label>
          <input
            id="entrada-buscar-variante"
            type="search"
            placeholder="Filtrar por producto, SKU, atributo o categoría..."
            value={variantSearch}
            onChange={(e) => setVariantSearch(e.target.value)}
            disabled={isSubmitting}
          />
        </div>

        <div className="field-group">
          <label htmlFor="entrada-variante-select">Variante a reabastecer</label>
          <select
            id="entrada-variante-select"
            className="select-input"
            value={selectedVarianteId ?? ''}
            onChange={(e) => {
              const val = e.target.value;
              onSelectVariante(val ? Number(val) : null);
            }}
            disabled={isSubmitting || variantesActivas.length === 0}
            required
          >
            <option value="">
              {variantesActivas.length === 0
                ? 'No hay variantes activas registradas'
                : `Selecciona una variante (${filteredVariantes.length} disponibles)`}
            </option>
            {filteredVariantes.map((v) => (
              <option key={v.varianteId} value={v.varianteId}>
                {v.sku} — {v.productoNombre} ({v.atributo}) [Físico: {v.stockFisico}]
              </option>
            ))}
          </select>
        </div>

        {selectedVariante && (
          <div className="selected-variant-box" aria-live="polite">
            <div className="selected-variant-header">
              <strong>{selectedVariante.productoNombre}</strong>
              <code>{selectedVariante.sku}</code>
            </div>
            <p className="selected-variant-sub">
              {selectedVariante.categoriaNombre} · {selectedVariante.atributo}
            </p>
            <div className="selected-variant-stocks">
              <span>
                Físico: <strong>{selectedVariante.stockFisico}</strong>
              </span>
              <span>
                Reservado: <strong>{selectedVariante.stockReservado}</strong>
              </span>
              <span>
                Disponible:{' '}
                <strong className="stock-available-inline">{selectedVariante.stockDisponible}</strong>
              </span>
            </div>
          </div>
        )}

        <div className="field-group">
          <label htmlFor="entrada-cantidad">Cantidad que ingresa</label>
          <input
            id="entrada-cantidad"
            type="number"
            min="1"
            step="1"
            inputMode="numeric"
            placeholder="Ej. 12"
            value={cantidad}
            onChange={(e) => setCantidad(e.target.value)}
            disabled={isSubmitting}
            required
          />
        </div>

        <div className="field-group">
          <label htmlFor="entrada-observacion">Observación (opcional)</label>
          <textarea
            id="entrada-observacion"
            className="textarea-input"
            rows={2}
            maxLength={250}
            placeholder="Ej. Reposición proveedor, factura interna #45..."
            value={observacion}
            onChange={(e) => setObservacion(e.target.value)}
            disabled={isSubmitting}
          />
          <span className="field-hint">
            Si se deja vacía, se registrará como «Entrada de mercancía».
          </span>
        </div>

        <button
          type="submit"
          className="btn btn-primary btn-full"
          disabled={isSubmitting || !selectedVariante}
        >
          {isSubmitting ? (
            <>
              <span className="spinner" aria-hidden="true" />
              <span>Registrando entrada...</span>
            </>
          ) : (
            'Registrar entrada'
          )}
        </button>
      </form>
    </section>
  );
}

