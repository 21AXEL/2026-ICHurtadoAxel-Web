import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../services/apiClient';
import { listarProductos } from '../services/catalogoService';
import type { ProductoItem } from '../types/catalogo';

const DEFAULT_POLL_INTERVAL_MS = 5000;
const FOCUS_DEBOUNCE_MS = 350;

function formatProductosError(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.status) {
      case 401:
        return 'Tu sesión ha expirado o no es válida. Inicia sesión nuevamente.';
      case 403:
        return err.message || 'No tienes permisos para consultar el catálogo de productos.';
      default:
        return err.message || 'No se pudo cargar el catálogo de productos.';
    }
  }
  return 'No se pudo cargar el catálogo de productos. Intenta nuevamente.';
}

interface UseProductosLiveOptions {
  categoriaId?: number;
  soloActivos?: boolean;
  q?: string;
  pollIntervalMs?: number;
}

export function useProductosLive(options: UseProductosLiveOptions = {}) {
  const {
    categoriaId,
    soloActivos = true,
    q = '',
    pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  } = options;
  const navigate = useNavigate();

  const [productos, setProductos] = useState<ProductoItem[]>([]);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);

  // Control estricto de secuencia y cancelacion para impedir que respuestas antiguas sobrescriban datos recientes
  const requestSeqRef = useRef(0);
  const activeAbortRef = useRef<AbortController | null>(null);
  const lastFocusRefreshRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);

  const fetchProductos = useCallback(
    async (background = false) => {
      activeAbortRef.current?.abort();
      const controller = new AbortController();
      activeAbortRef.current = controller;

      const seq = ++requestSeqRef.current;

      if (!background && !hasLoadedOnceRef.current) {
        setIsInitialLoading(true);
      } else {
        setIsRefreshing(true);
      }

      try {
        const data = await listarProductos({ categoriaId, soloActivos, q }, controller.signal);
        if (seq !== requestSeqRef.current) {
          return;
        }
        hasLoadedOnceRef.current = true;
        setProductos(data);
        setError(null);
        setLastUpdatedAt(new Date());
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        if (seq !== requestSeqRef.current) {
          return;
        }
        if (err instanceof ApiError && err.status === 401) {
          navigate('/login', { replace: true });
          return;
        }
        setError(formatProductosError(err));
      } finally {
        if (seq === requestSeqRef.current) {
          setIsInitialLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [categoriaId, navigate, q, soloActivos]
  );

  useEffect(() => {
    void fetchProductos(false);
    return () => {
      activeAbortRef.current?.abort();
    };
  }, [fetchProductos]);

  useEffect(() => {
    const triggerVisibleRefresh = () => {
      if (document.visibilityState !== 'visible') {
        return;
      }
      const now = Date.now();
      if (now - lastFocusRefreshRef.current < FOCUS_DEBOUNCE_MS) {
        return;
      }
      lastFocusRefreshRef.current = now;
      void fetchProductos(true);
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchProductos(true);
      }
    }, pollIntervalMs);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        triggerVisibleRefresh();
      }
    };

    const handleWindowFocus = () => {
      triggerVisibleRefresh();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleWindowFocus);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleWindowFocus);
    };
  }, [fetchProductos, pollIntervalMs]);

  const refreshNow = useCallback(async () => {
    await fetchProductos(true);
  }, [fetchProductos]);

  return {
    productos,
    isInitialLoading,
    isRefreshing,
    error,
    lastUpdatedAt,
    refreshNow,
  };
}

