import { useEffect, useId, useRef } from 'react';

export interface ConfirmDiscardChangesModalProps {
  isOpen: boolean;
  title?: string;
  description?: string;
  keepEditingLabel?: string;
  discardLabel?: string;
  onKeepEditing: () => void;
  onConfirmDiscard: () => void;
}

/**
 * Modal accesible y compacto para confirmar el descarte de cambios sin guardar
 * en formularios internos de ComercialPOS (sin usar window.confirm nativo).
 */
export function ConfirmDiscardChangesModal({
  isOpen,
  title = '¿Descartar los cambios?',
  description = 'Tienes información sin guardar. Si sales, perderás esos cambios.',
  keepEditingLabel = 'Seguir editando',
  discardLabel = 'Descartar cambios',
  onKeepEditing,
  onConfirmDiscard,
}: ConfirmDiscardChangesModalProps) {
  const titleId = useId();
  const descId = useId();

  const keepEditingRef = useRef<HTMLButtonElement | null>(null);
  const discardRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const actionLockRef = useRef(false);
  const restoreFocusOnCloseRef = useRef(true);

  useEffect(() => {
    if (!isOpen) return;

    actionLockRef.current = false;
    restoreFocusOnCloseRef.current = true;
    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const focusTimer = window.setTimeout(() => {
      keepEditingRef.current?.focus();
    }, 0);

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (actionLockRef.current) return;
        actionLockRef.current = true;
        restoreFocusOnCloseRef.current = true;
        onKeepEditing();
        return;
      }

      if (event.key === 'Tab') {
        const focusables = [keepEditingRef.current, discardRef.current].filter(
          (el): el is HTMLButtonElement => el !== null && !el.disabled
        );
        if (focusables.length === 0) return;

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;

        if (event.shiftKey) {
          if (active === first || !focusables.includes(active as HTMLButtonElement)) {
            event.preventDefault();
            last.focus();
          }
        } else if (active === last || !focusables.includes(active as HTMLButtonElement)) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    // Fase de captura para interceptar Escape antes que modales padre (ej. VariantesModal)
    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', handleKeyDown, true);
      if (restoreFocusOnCloseRef.current) {
        const prev = previousFocusRef.current;
        if (prev && prev.isConnected) {
          prev.focus();
        }
      }
    };
  }, [isOpen, onKeepEditing]);

  if (!isOpen) {
    return null;
  }

  const handleKeepEditingClick = () => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    restoreFocusOnCloseRef.current = true;
    onKeepEditing();
  };

  const handleConfirmDiscardClick = () => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    restoreFocusOnCloseRef.current = false;
    onConfirmDiscard();
  };

  return (
    <div
      className="confirm-discard-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleKeepEditingClick();
        }
      }}
    >
      <div
        className="confirm-discard-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
      >
        <div className="confirm-discard-body">
          <div className="confirm-discard-icon" aria-hidden="true">
            <svg
              viewBox="0 0 24 24"
              width="20"
              height="20"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
          </div>
          <div className="confirm-discard-copy">
            <h3 id={titleId} className="confirm-discard-title">
              {title}
            </h3>
            <p id={descId} className="confirm-discard-desc">
              {description}
            </p>
          </div>
        </div>

        <div className="confirm-discard-actions">
          <button
            ref={keepEditingRef}
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleKeepEditingClick}
          >
            {keepEditingLabel}
          </button>
          <button
            ref={discardRef}
            type="button"
            className="btn btn-danger-outline btn-sm"
            onClick={handleConfirmDiscardClick}
          >
            {discardLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

