import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatInventarioError } from '../hooks/useExistenciasLive';
import { ApiError } from '../services/apiClient';
import { registrarBajaDanoInventario } from '../services/inventarioService';
import type { ExistenciaVarianteItem, MovimientoInventarioItem } from '../types/inventario';
import { isAtributoEstandar } from '../utils/productPresentation';

interface BajaDanoInventarioFormProps {
  variantes: ExistenciaVarianteItem[];
  selectedVarianteId: number | null;
  onSelectVariante: (varianteId: number | null) => void;
  onBajaRegistered: (result: MovimientoInventarioItem) => Promise<void>;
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

export function BajaDanoInventarioForm({
  variantes,
  selectedVarianteId,
  onSelectVariante,
  onBajaRegistered,
}: BajaDanoInventarioFormProps) {
  const navigate = useNavigate();

  const [variantSearch, setVariantSearch] = useState('');
  const [cantidad, setCantidad] = useState('');
  const [motivo, setMotivo] = useState('');
  const [awaitingConfirm, setAwaitingConfirm] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<MovimientoInventarioItem | null>(null);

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

  useEffect(() => {
    setAwaitingConfirm(false);
  }, [selectedVarianteId]);

  const hasValidQty = cantidad.trim() !== '' && /^\d+$/.test(cantidad.trim());
  const parsedQty = hasValidQty ? Number(cantidad.trim()) : null;
  const noAvailableStock = selectedVariante !== null && selectedVariante.stockDisponible <= 0;
  const exceedsAvailable =
    selectedVariante !== null &&
    parsedQty !== null &&
    parsedQty > selectedVariante.stockDisponible;

  const validateFields = (): { qty: number; motivoTrimmed: string } | null => {
    if (!selectedVariante) {
      setFormError('Selecciona una variante activa para registrar la baja por daño.');
      return null;
    }
    if (selectedVariante.stockDisponible <= 0) {
      setFormError(
        `La variante ${selectedVariante.sku} no tiene unidades disponibles para dar de baja (las ${selectedVariante.stockReservado} unidades reservadas están protegidas).`
      );
      return null;
    }
    if (parsedQty === null || !Number.isInteger(parsedQty) || parsedQty < 1) {
      setFormError('Ingresa una cantidad entera mayor a 0.');
      return null;
    }
    if (parsedQty > selectedVariante.stockDisponible) {
      setFormError(
        `La cantidad a dar de baja (${parsedQty}) supera el stock disponible actual (${selectedVariante.stockDisponible}). Nunca se descuentan unidades reservadas.`
      );
      return null;
    }
    const motivoTrimmed = motivo.trim();
    if (motivoTrimmed.length < 3 || motivoTrimmed.length > 250) {
      setFormError('El motivo de la baja por daño es obligatorio (entre 3 y 250 caracteres).');
      return null;
    }
    return { qty: parsedQty, motivoTrimmed };
  };

  const handleRequestConfirm = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;
    setFormError(null);

    if (!validateFields()) return;
    setAwaitingConfirm(true);
  };

  const handleConfirmSubmit = async () => {
    if (isSubmitting) return;
    setFormError(null);

    const validated = validateFields();
    if (!validated || !selectedVariante) {
      setAwaitingConfirm(false);
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await registrarBajaDanoInventario({
        varianteId: selectedVariante.varianteId,
        cantidad: validated.qty,
        motivo: validated.motivoTrimmed,
      });

      setLastResult(result);
      setCantidad('');
      setMotivo('');
      setAwaitingConfirm(false);
      await onBajaRegistered(result);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        navigate('/login', { replace: true });
        return;
      }
      setAwaitingConfirm(false);
      setFormError(formatInventarioError(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section className="panel-card" aria-labelledby="form-baja-titulo">
      <h2 id="form-baja-titulo">Registrar baja por producto dañado</h2>
      <p className="panel-description">
        Descuenta únicamente unidades disponibles por daño o defecto sin contabilizarlas como ventas.
        Las unidades reservadas en Plan Separe permanecen protegidas.
      </p>

      {formError && (
        <div className="alert alert-error" role="alert">
          {formError}
        </div>
      )}

      {lastResult && (
        <div className="alert alert-success entry-confirm-box" role="status">
          <strong>Baja por daño registrada correctamente (#{lastResult.movimientoId})</strong>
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
              <small>Descontadas</small>
              <strong className="metric-deducted">{lastResult.cantidadAjuste}</strong>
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
            Motivo: {lastResult.motivo} · Responsable: {lastResult.usuarioNombre}
          </div>
        </div>
      )}

      <form onSubmit={handleRequestConfirm} className="login-form" noValidate>
        <div className="field-group">
          <label htmlFor="baja-buscar-variante">Buscar variante</label>
          <input
            id="baja-buscar-variante"
            type="search"
            placeholder="Filtrar por producto, SKU, presentación o categoría..."
            value={variantSearch}
            onChange={(e) => setVariantSearch(e.target.value)}
            disabled={isSubmitting}
          />
        </div>

        <div className="field-group">
          <label htmlFor="baja-variante-select">Variante con unidades dañadas</label>
          <select
            id="baja-variante-select"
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
                : `Selecciona una variante (${filteredVariantes.length} activas)`}
            </option>
            {filteredVariantes.map((v) => (
              <option key={v.varianteId} value={v.varianteId}>
                {v.sku} — {v.productoNombre} ({v.atributo}) [Disponible: {v.stockDisponible}]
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
              {selectedVariante.categoriaNombre} ·{' '}
              {isAtributoEstandar(selectedVariante.atributo)
                ? 'Presentación Estándar'
                : selectedVariante.atributo}
            </p>
            <div className="selected-variant-stocks">
              <span>
                Disponible para baja:{' '}
                <strong
                  className={
                    selectedVariante.stockDisponible > 0 ? 'stock-available-inline' : 'metric-deducted'
                  }
                >
                  {selectedVariante.stockDisponible}
                </strong>
              </span>
              <span>
                Físico: <strong>{selectedVariante.stockFisico}</strong>
              </span>
              <span>
                Reservado (protegido): <strong>{selectedVariante.stockReservado}</strong>
              </span>
            </div>
          </div>
        )}

        {noAvailableStock && selectedVariante && (
          <div className="alert alert-warning" role="status">
            Esta variante no tiene unidades disponibles para dar de baja (disponible: 0, reservado:{' '}
            {selectedVariante.stockReservado}).
          </div>
        )}

        <div className="field-group">
          <label htmlFor="baja-cantidad">Cantidad dañada a dar de baja</label>
          <input
            id="baja-cantidad"
            type="number"
            min="1"
            max={selectedVariante ? Math.max(1, selectedVariante.stockDisponible) : undefined}
            step="1"
            inputMode="numeric"
            placeholder="Ej. 1"
            value={cantidad}
            onChange={(e) => {
              setCantidad(e.target.value);
              setAwaitingConfirm(false);
            }}
            disabled={isSubmitting || !selectedVariante || noAvailableStock}
            required
          />
          {selectedVariante && !noAvailableStock && (
            <span className="field-hint">
              Máximo permitido: {selectedVariante.stockDisponible}{' '}
              {selectedVariante.stockDisponible === 1 ? 'unidad disponible' : 'unidades disponibles'}.
            </span>
          )}
        </div>

        {selectedVariante && parsedQty !== null && parsedQty >= 1 && (
          <div
            className={`diff-preview-box ${
              exceedsAvailable ? 'diff-preview-danger' : 'diff-preview-negative'
            }`}
            aria-live="polite"
          >
            {exceedsAvailable ? (
              <p>
                <strong>Excede el disponible:</strong> No puedes dar de baja {parsedQty} unidades
                porque solo hay <strong>{selectedVariante.stockDisponible}</strong> disponibles.
              </p>
            ) : (
              <div className="diff-preview-row">
                <span>
                  Stock físico:{' '}
                  <strong>
                    {selectedVariante.stockFisico} → {selectedVariante.stockFisico - parsedQty}
                  </strong>
                </span>
                <span>
                  Nuevo disponible:{' '}
                  <strong>{selectedVariante.stockDisponible - parsedQty}</strong>
                </span>
              </div>
            )}
          </div>
        )}

        <div className="field-group">
          <label htmlFor="baja-motivo">Motivo del daño (obligatorio)</label>
          <textarea
            id="baja-motivo"
            className="textarea-input"
            rows={2}
            maxLength={250}
            placeholder="Ej. Empaque roto, defecto de costura, golpe en exhibición, humedad..."
            value={motivo}
            onChange={(e) => {
              setMotivo(e.target.value);
              setAwaitingConfirm(false);
            }}
            disabled={isSubmitting || noAvailableStock}
            required
          />
        </div>

        {awaitingConfirm && selectedVariante && parsedQty !== null && !exceedsAvailable ? (
          <div className="confirm-action-box confirm-action-danger" role="region" aria-label="Confirmar baja por daño">
            <strong>Confirmar baja por producto dañado</strong>
            <p>
              Se descontarán <strong>{parsedQty}</strong>{' '}
              {parsedQty === 1 ? 'unidad' : 'unidades'} de{' '}
              <strong>{selectedVariante.productoNombre}</strong> (<code>{selectedVariante.sku}</code>
              ): stock físico <strong>{selectedVariante.stockFisico}</strong> →{' '}
              <strong>{selectedVariante.stockFisico - parsedQty}</strong> (reservado intacto en{' '}
              <strong>{selectedVariante.stockReservado}</strong>).
            </p>
            <p className="confirm-action-motivo">Motivo: {motivo.trim()}</p>
            <div className="action-row">
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => void handleConfirmSubmit()}
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <>
                    <span className="spinner" aria-hidden="true" />
                    <span>Registrando baja...</span>
                  </>
                ) : (
                  'Confirmar baja por daño'
                )}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setAwaitingConfirm(false)}
                disabled={isSubmitting}
              >
                Volver a editar
              </button>
            </div>
          </div>
        ) : (
          <button
            type="submit"
            className="btn btn-primary btn-full"
            disabled={isSubmitting || !selectedVariante || noAvailableStock || exceedsAvailable}
          >
            Revisar y confirmar baja
          </button>
        )}
      </form>
    </section>
  );
}

