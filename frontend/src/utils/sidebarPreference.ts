export const SIDEBAR_COLLAPSED_STORAGE_KEY = 'comercialpos.ui.sidebarCollapsed';
export const MOBILE_BREAKPOINT_PX = 768;
export const TABLET_MAX_BREAKPOINT_PX = 1100;

/**
 * Determina si el ancho actual corresponde a movil (sidebar tipo drawer).
 */
export function isMobileViewport(width: number): boolean {
  return width < MOBILE_BREAKPOINT_PX;
}

/**
 * Determina si el ancho actual corresponde a tablet donde conviene iniciar compacta
 * cuando el usuario todavia no ha guardado una preferencia explicita.
 */
export function isTabletViewport(width: number): boolean {
  return width >= MOBILE_BREAKPOINT_PX && width <= TABLET_MAX_BREAKPOINT_PX;
}

/**
 * Lee exclusivamente la preferencia visual expandida/contraida desde localStorage.
 * Nunca almacena tokens, credenciales ni afecta las sesiones independientes por pestana.
 */
export function readSidebarCollapsedPreference(
  viewportWidth?: number,
  storage?: Pick<Storage, 'getItem'> | null
): boolean {
  const targetStorage =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? safeGetLocalStorage()
        : null;

  if (targetStorage) {
    try {
      const saved = targetStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY);
      if (saved === 'true') return true;
      if (saved === 'false') return false;
    } catch {
      // Ignorar si localStorage no esta disponible
    }
  }

  const width =
    viewportWidth !== undefined
      ? viewportWidth
      : typeof window !== 'undefined'
        ? window.innerWidth
        : 1280;

  return isTabletViewport(width);
}

/**
 * Guarda exclusivamente la preferencia visual de la barra lateral.
 */
export function writeSidebarCollapsedPreference(
  collapsed: boolean,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  const targetStorage =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? safeGetLocalStorage()
        : null;

  if (!targetStorage) return;
  try {
    targetStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, collapsed ? 'true' : 'false');
  } catch {
    // Ignorar si el navegador bloquea escritura en localStorage
  }
}

export function getUserInitials(nombreCompleto: string): string {
  const parts = nombreCompleto
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'CP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function safeGetLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

