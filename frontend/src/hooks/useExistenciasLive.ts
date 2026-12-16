import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../services/apiClient';
import { listarExistencias } from '../services/inventarioService';
import type { ExistenciasQueryParams, ExistenciaVarianteItem } from '../types/inventario';

const DEFAULT_POLL_INTERVAL_MS = 5000;
const FOCUS_DEBOUNCE_MS = 350;

export function formatInventarioError(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.status) {
      case 400:
        return err.message || 'Verifica los datos ingresados en el formulario.';
      case 401:
        return 'Tu sesión ha expirado o no es válida. Inicia sesión nuevamente.';
      case 403:
        return err.message || 'No tienes permisos para realizar esta operación de inventario.';
      case 404:
        return err.message || 'La variante seleccionada no existe o ya no está disponible.';
      default:
        return err.message || 'No se pudo completar la operación.';
    }
  }
  return 'No se pudo completar la operación. Intenta nuevamente.';
}

interface UseExistenciasLiveOptions {
  categoriaId?: number;
  soloActivas?: boolean;
  soloConStock?: boolean;
  q?: string;
  pollIntervalMs?: number;
}

export function useExistenciasLive(options: UseExistenciasLiveOptions = {}) {
  const {
    categoriaId,
    soloActivas = false,
    soloConStock = false,
    q = '',
    pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  } = options;

  const navigate = useNavigate();

  const [existencias, setExistencias] = useState<ExistenciaVarianteItem[]>([]);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);

  // Control estricto de secuencia para evitar que respuestas HTTP antiguas sobrescriban datos recientes
  const requestSeqRef = useRef(0);
  const activeAbortRef = useRef<AbortController | null>(null);
  const lastFocusRefreshRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);

  const fetchExistencias = useCallback(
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

      const params: ExistenciasQueryParams = {
        categoriaId,
        soloActivas,
        soloConStock,
        q,
      };

      try {
        const data = await listarExistencias(params, controller.signal);
        if (seq !== requestSeqRef.current) {
          return;
        }
        hasLoadedOnceRef.current = true;
        setExistencias(data);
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
        setError(formatInventarioError(err));
      } finally {
        if (seq === requestSeqRef.current) {
          setIsInitialLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [categoriaId, navigate, q, soloActivas, soloConStock]
  );

  // Carga inicial y al cambiar filtros
  useEffect(() => {
    void fetchExistencias(false);
    return () => {
      activeAbortRef.current?.abort();
    };
  }, [fetchExistencias]);

  // Polling automatico cada ~5 s SOLO mientras la pestaña este visible + refresco al recuperar foco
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
      void fetchExistencias(true);
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchExistencias(true);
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
  }, [fetchExistencias, pollIntervalMs]);

  const refreshNow = useCallback(async () => {
    await fetchExistencias(true);
  }, [fetchExistencias]);

  return {
    existencias,
    isInitialLoading,
    isRefreshing,
    error,
    lastUpdatedAt,
    refreshNow,
  };
}

