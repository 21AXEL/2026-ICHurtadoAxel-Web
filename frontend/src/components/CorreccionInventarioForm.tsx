import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatInventarioError } from '../hooks/useExistenciasLive';
import { ApiError } from '../services/apiClient';
import { registrarCorreccionInventario } from '../services/inventarioService';
import type { ExistenciaVarianteItem, MovimientoInventarioItem } from '../types/inventario';
import { isAtributoEstandar } from '../utils/productPresentation';

interface CorreccionInventarioFormProps {
  variantes: ExistenciaVarianteItem[];
  selectedVarianteId: number | null;
  onSelectVariante: (varianteId: number | null) => void;
  onCorreccionRegistered: (result: MovimientoInventarioItem) => Promise<void>;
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

export function CorreccionInventarioForm({
  variantes,
  selectedVarianteId,
  onSelectVariante,
  onCorreccionRegistered,
}: CorreccionInventarioFormProps) {
  const navigate = useNavigate();

  const [variantSearch, setVariantSearch] = useState('');
  const [stockContado, setStockContado] = useState('');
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

  // Cancelar paso de confirmacion si cambia la variante seleccionada
  useEffect(() => {
    setAwaitingConfirm(false);
  }, [selectedVarianteId]);

  const hasValidContado = stockContado.trim() !== '' && /^\d+$/.test(stockContado.trim());
  const parsedContado = hasValidContado ? Number(stockContado.trim()) : null;
  const diferencia =
    selectedVariante && parsedContado !== null ? parsedContado - selectedVariante.stockFisico : null;
  const belowReserved =
    selectedVariante !== null &&
    parsedContado !== null &&
    parsedContado < selectedVariante.stockReservado;
  const noChange = diferencia !== null && diferencia === 0;

  const validateFields = (): { contado: number; motivoTrimmed: string } | null => {
    if (!selectedVariante) {
      setFormError('Selecciona una variante activa para registrar la corrección.');
      return null;
    }
    if (parsedContado === null || !Number.isInteger(parsedContado) || parsedContado < 0) {
      setFormError('Ingresa el stock físico contado como un número entero mayor o igual a 0.');
      return null;
    }
    if (parsedContado === selectedVariante.stockFisico) {
      setFormError(
        `El stock contado (${parsedContado}) coincide con el stock físico actual; no existe diferencia para corregir.`
      );
      return null;
    }
    if (parsedContado < selectedVariante.stockReservado) {
      setFormError(
        `El stock contado (${parsedContado}) no puede ser inferior al stock reservado actual (${selectedVariante.stockReservado}).`
      );
      return null;
    }
    const motivoTrimmed = motivo.trim();
    if (motivoTrimmed.length < 3 || motivoTrimmed.length > 250) {
      setFormError('El motivo de la corrección es obligatorio (entre 3 y 250 caracteres).');
      return null;
    }
    return { contado: parsedContado, motivoTrimmed };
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
      const result = await registrarCorreccionInventario({
        varianteId: selectedVariante.varianteId,
        stockFisicoContado: validated.contado,
        motivo: validated.motivoTrimmed,
      });

      setLastResult(result);
      setStockContado('');
      setMotivo('');
      setAwaitingConfirm(false);
      await onCorreccionRegistered(result);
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
    <section className="panel-card" aria-labelledby="form-correccion-titulo">
      <h2 id="form-correccion-titulo">Registrar corrección por conteo físico</h2>
      <p className="panel-description">
        Ingresa el stock físico realmente contado en tienda o bodega. El servidor calculará la
        diferencia y registrará el ajuste con tu usuario autenticado.
      </p>

      {formError && (
        <div className="alert alert-error" role="alert">
          {formError}
        </div>
      )}

      {lastResult && (
        <div className="alert alert-success entry-confirm-box" role="status">
          <strong>Corrección registrada correctamente (#{lastResult.movimientoId})</strong>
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
              <small>Diferencia</small>
              <strong className={lastResult.cantidadAjuste > 0 ? 'metric-added' : 'metric-deducted'}>
                {lastResult.cantidadAjuste > 0
                  ? `+${lastResult.cantidadAjuste}`
                  : lastResult.cantidadAjuste}
              </strong>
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
          <label htmlFor="correccion-buscar-variante">Buscar variante</label>
          <input
            id="correccion-buscar-variante"
            type="search"
            placeholder="Filtrar por producto, SKU, presentación o categoría..."
            value={variantSearch}
            onChange={(e) => setVariantSearch(e.target.value)}
            disabled={isSubmitting}
          />
        </div>

        <div className="field-group">
          <label htmlFor="correccion-variante-select">Variante a corregir</label>
          <select
            id="correccion-variante-select"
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
                {v.sku} — {v.productoNombre} ({v.atributo}) [Físico: {v.stockFisico} · Res:{' '}
                {v.stockReservado}]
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
                Físico actual: <strong>{selectedVariante.stockFisico}</strong>
              </span>
              <span>
                Reservado: <strong>{selectedVariante.stockReservado}</strong>
              </span>
              <span>
                Disponible:{' '}
                <strong className="stock-available-inline">
                  {selectedVariante.stockDisponible}
                </strong>
              </span>
            </div>
          </div>
        )}

        <div className="field-group">
          <label htmlFor="correccion-stock-contado">Stock físico real contado</label>
          <input
            id="correccion-stock-contado"
            type="number"
            min={selectedVariante ? selectedVariante.stockReservado : 0}
            step="1"
            inputMode="numeric"
            placeholder="Ej. 18"
            value={stockContado}
            onChange={(e) => {
              setStockContado(e.target.value);
              setAwaitingConfirm(false);
            }}
            disabled={isSubmitting || !selectedVariante}
            required
          />
          {selectedVariante && (
            <span className="field-hint">
              Mínimo permitido: {selectedVariante.stockReservado} (unidades reservadas protegidas).
            </span>
          )}
        </div>

        {selectedVariante && diferencia !== null && (
          <div
            className={`diff-preview-box ${
              belowReserved
                ? 'diff-preview-danger'
                : noChange
                  ? 'diff-preview-neutral'
                  : diferencia > 0
                    ? 'diff-preview-positive'
                    : 'diff-preview-negative'
            }`}
            aria-live="polite"
          >
            {belowReserved ? (
              <p>
                <strong>Advertencia:</strong> El stock contado ({parsedContado}) es inferior a las{' '}
                <strong>{selectedVariante.stockReservado}</strong> unidades reservadas. No se puede
                reducir por debajo del stock reservado.
              </p>
            ) : noChange ? (
              <p>
                <strong>Sin diferencia (0):</strong> El valor ingresado coincide con el stock físico
                actual ({selectedVariante.stockFisico}).
              </p>
            ) : (
              <div className="diff-preview-row">
                <span>
                  Diferencia estimada:{' '}
                  <strong>{diferencia > 0 ? `+${diferencia}` : diferencia} unidades</strong>
                </span>
                <span>
                  Nuevo disponible:{' '}
                  <strong>{(parsedContado ?? 0) - selectedVariante.stockReservado}</strong>
                </span>
              </div>
            )}
          </div>
        )}

        <div className="field-group">
          <label htmlFor="correccion-motivo">Motivo de la corrección (obligatorio)</label>
          <textarea
            id="correccion-motivo"
            className="textarea-input"
            rows={2}
            maxLength={250}
            placeholder="Ej. Conteo físico semanal, diferencia por error de registro previo..."
            value={motivo}
            onChange={(e) => {
              setMotivo(e.target.value);
              setAwaitingConfirm(false);
            }}
            disabled={isSubmitting}
            required
          />
        </div>

        {awaitingConfirm && selectedVariante && parsedContado !== null && diferencia !== null ? (
          <div className="confirm-action-box" role="region" aria-label="Confirmar corrección">
            <strong>Confirmar corrección de inventario</strong>
            <p>
              Se ajustará <strong>{selectedVariante.productoNombre}</strong> (
              <code>{selectedVariante.sku}</code>) de{' '}
              <strong>{selectedVariante.stockFisico}</strong> a <strong>{parsedContado}</strong>{' '}
              unidades (diferencia:{' '}
              <strong>{diferencia > 0 ? `+${diferencia}` : diferencia}</strong>).
            </p>
            <p className="confirm-action-motivo">Motivo: {motivo.trim()}</p>
            <div className="action-row">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleConfirmSubmit()}
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <>
                    <span className="spinner" aria-hidden="true" />
                    <span>Guardando corrección...</span>
                  </>
                ) : (
                  'Confirmar y guardar'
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
            disabled={isSubmitting || !selectedVariante || belowReserved || noChange}
          >
            Revisar y confirmar corrección
          </button>
        )}
      </form>
    </section>
  );
}

