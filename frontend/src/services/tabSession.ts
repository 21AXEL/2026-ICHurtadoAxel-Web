const TAB_ID_STORAGE_KEY = 'comercialpos_tab_id';
const TAB_CLAIM_STORAGE_KEY = 'comercialpos_tab_claim';
const TAB_HEX_PATTERN = /^[0-9a-f]{32}$/;
const LOCK_PREFIX = 'comercialpos_tab_claim_';
const CLAIM_CHANNEL_NAME = 'comercialpos_tab_claim_v1';

let activeTabId: string | null = null;
let activeClaimId: string | null = null;
let initPromise: Promise<string> | null = null;
let releaseCurrentLock: (() => void) | null = null;
let claimChannel: BroadcastChannel | null = null;

function generateRandom128BitHex(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function isValidHex128(value: string | null): value is string {
  return value !== null && TAB_HEX_PATTERN.test(value);
}

function readStoredValue(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStoredValue(key: string, value: string): void {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Si sessionStorage no esta disponible, se mantiene en memoria para la pestaña actual
  }
}

function tryAcquireWebLock(claimId: string): Promise<boolean> {
  return new Promise((resolve) => {
    const lockManager = navigator.locks;
    if (!lockManager) {
      resolve(false);
      return;
    }

    void lockManager.request(
      `${LOCK_PREFIX}${claimId}`,
      { ifAvailable: true },
      (lock) => {
        if (!lock) {
          resolve(false);
          return Promise.resolve();
        }
        return new Promise<void>((holdResolve) => {
          releaseCurrentLock = holdResolve;
          resolve(true);
        });
      }
    );
  });
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

/**
 * Respaldo cuando Web Locks API no esta disponible (p. ej. HTTP en IP LAN).
 * Transmite EXCLUSIVAMENTE claimId (independiente de tabId); nunca divulga tabId ni credenciales.
 */
function checkClaimCollisionViaChannel(claimId: string): Promise<boolean> {
  if (typeof BroadcastChannel === 'undefined') {
    return Promise.resolve(false);
  }

  return new Promise((resolve) => {
    let settled = false;
    const probe = new BroadcastChannel(CLAIM_CHANNEL_NAME);

    const finish = (collision: boolean) => {
      if (settled) return;
      settled = true;
      probe.close();
      resolve(collision);
    };

    probe.onmessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; claimId?: string } | null;
      if (data && data.type === 'CLAIM_HELD' && data.claimId === claimId) {
        finish(true);
      }
    };

    probe.postMessage({ type: 'CLAIM_CHECK', claimId });
    window.setTimeout(() => finish(false), 80);
  });
}

function registerClaimChannelResponder(claimId: string): void {
  if (typeof BroadcastChannel === 'undefined') {
    return;
  }
  if (claimChannel) {
    claimChannel.close();
  }
  claimChannel = new BroadcastChannel(CLAIM_CHANNEL_NAME);
  claimChannel.onmessage = (event: MessageEvent) => {
    const data = event.data as { type?: string; claimId?: string } | null;
    if (data && data.type === 'CLAIM_CHECK' && data.claimId === claimId) {
      claimChannel?.postMessage({ type: 'CLAIM_HELD', claimId });
    }
  };
}

function attachUnloadCleanup(): void {
  const release = () => {
    if (releaseCurrentLock) {
      releaseCurrentLock();
      releaseCurrentLock = null;
    }
    if (claimChannel) {
      claimChannel.close();
      claimChannel = null;
    }
  };
  window.addEventListener('pagehide', release, { once: true });
}

async function resolveAndLockTabSession(): Promise<string> {
  const storedTabId = readStoredValue(TAB_ID_STORAGE_KEY);
  const storedClaimId = readStoredValue(TAB_CLAIM_STORAGE_KEY);

  let tabId = isValidHex128(storedTabId) ? storedTabId : null;
  let claimId = isValidHex128(storedClaimId) ? storedClaimId : null;

  const hasExistingIdentity = tabId !== null && claimId !== null;
  const supportsWebLocks = typeof navigator !== 'undefined' && Boolean(navigator.locks);

  if (hasExistingIdentity && tabId && claimId) {
    let collision = false;

    if (supportsWebLocks) {
      let acquired = await tryAcquireWebLock(claimId);
      if (!acquired) {
        // Breve reintento por si Chrome aun esta liberando el bloqueo del documento anterior tras F5
        await delay(70);
        acquired = await tryAcquireWebLock(claimId);
      }
      collision = !acquired;
    } else {
      collision = await checkClaimCollisionViaChannel(claimId);
    }

    if (collision) {
      // Pestaña duplicada detectada: asignar nueva identidad limpia sin afectar a la pestaña original
      tabId = generateRandom128BitHex();
      claimId = generateRandom128BitHex();
      writeStoredValue(TAB_ID_STORAGE_KEY, tabId);
      writeStoredValue(TAB_CLAIM_STORAGE_KEY, claimId);
      if (supportsWebLocks) {
        await tryAcquireWebLock(claimId);
      }
    }
  } else {
    tabId = generateRandom128BitHex();
    claimId = generateRandom128BitHex();
    writeStoredValue(TAB_ID_STORAGE_KEY, tabId);
    writeStoredValue(TAB_CLAIM_STORAGE_KEY, claimId);
    if (supportsWebLocks) {
      await tryAcquireWebLock(claimId);
    }
  }

  activeTabId = tabId;
  activeClaimId = claimId;
  if (!supportsWebLocks && activeClaimId) {
    registerClaimChannelResponder(activeClaimId);
  }
  attachUnloadCleanup();
  return activeTabId;
}

/**
 * Inicializa la identidad de pestaña y resuelve colisiones de pestañas duplicadas
 * ANTES de ejecutar GET /api/auth/me. Idempotente por documento (seguro bajo React.StrictMode).
 */
export function initializeTabSession(): Promise<string> {
  if (!initPromise) {
    initPromise = resolveAndLockTabSession();
  }
  return initPromise;
}

/**
 * Devuelve el selector tabId (32 hex) de la pestaña actual para la cabecera X-Tab-Id.
 * Nunca se expone en URLs, logs ni BroadcastChannel.
 */
export function getCurrentTabId(): string {
  if (isValidHex128(activeTabId)) {
    return activeTabId;
  }
  const stored = readStoredValue(TAB_ID_STORAGE_KEY);
  if (isValidHex128(stored)) {
    activeTabId = stored;
    return stored;
  }
  const generated = generateRandom128BitHex();
  activeTabId = generated;
  writeStoredValue(TAB_ID_STORAGE_KEY, generated);
  return generated;
}

