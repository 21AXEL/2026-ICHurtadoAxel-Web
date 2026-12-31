import { useEffect, useId, useRef, useState } from 'react';

interface InfoHelpProps {
  label?: string;
  title?: string;
  children: string;
}

/**
 * Elemento discreto de ayuda metodológica contextual accesible por clic y teclado.
 * Uso exclusivo para explicaciones de cálculo; nunca ocultar advertencias críticas aquí.
 */
export function InfoHelp({
  label = '¿Cómo se calcula?',
  title,
  children,
}: InfoHelpProps) {
  const [open, setOpen] = useState(false);
  const contentId = useId();
  const containerRef = useRef<HTMLSpanElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };

    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [open]);

  return (
    <span ref={containerRef} className="info-help-wrap">
      <button
        ref={buttonRef}
        type="button"
        className={`info-help-trigger ${open ? 'is-open' : ''}`}
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => setOpen((prev) => !prev)}
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="16" x2="12" y2="12" />
          <line x1="12" y1="8" x2="12.01" y2="8" />
        </svg>
        <span>{label}</span>
      </button>

      {open && (
        <div
          id={contentId}
          role="region"
          aria-label={title ?? label}
          className="info-help-popover"
        >
          {title && <strong className="info-help-title">{title}</strong>}
          <p className="info-help-body">{children}</p>
        </div>
      )}
    </span>
  );
}

