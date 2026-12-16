import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../services/apiClient';
import { listarMovimientosInventario } from '../services/inventarioService';
import type {
  MovimientoInventarioItem,
  MovimientosQueryParams,
  TipoAjusteInventario,
} from '../types/inventario';
import { formatInventarioError } from './useExistenciasLive';

const DEFAULT_POLL_INTERVAL_MS = 5000;
const FOCUS_DEBOUNCE_MS = 350;
const DEFAULT_LIMIT = 25;

interface UseMovimientosLiveOptions {
  varianteId?: number;
  tipoAjuste?: TipoAjusteInventario;
  q?: string;
  limite?: number;
  pollIntervalMs?: number;
}

export function useMovimientosLive(options: UseMovimientosLiveOptions = {}) {
  const {
    varianteId,
    tipoAjuste,
    q = '',
    limite = DEFAULT_LIMIT,
    pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  } = options;

  const navigate = useNavigate();

  const [movimientos, setMovimientos] = useState<MovimientoInventarioItem[]>([]);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);

  const requestSeqRef = useRef(0);
  const activeAbortRef = useRef<AbortController | null>(null);
  const lastFocusRefreshRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);

  const fetchMovimientos = useCallback(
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

      const params: MovimientosQueryParams = {
        varianteId,
        tipoAjuste,
        q,
        limite,
      };

      try {
        const data = await listarMovimientosInventario(params, controller.signal);
        if (seq !== requestSeqRef.current) {
          return;
        }
        hasLoadedOnceRef.current = true;
        setMovimientos(data);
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
    [limite, navigate, q, tipoAjuste, varianteId]
  );

  useEffect(() => {
    void fetchMovimientos(false);
    return () => {
      activeAbortRef.current?.abort();
    };
  }, [fetchMovimientos]);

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
      void fetchMovimientos(true);
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchMovimientos(true);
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
  }, [fetchMovimientos, pollIntervalMs]);

  const refreshNow = useCallback(async () => {
    await fetchMovimientos(true);
  }, [fetchMovimientos]);

  return {
    movimientos,
    isInitialLoading,
    isRefreshing,
    error,
    lastUpdatedAt,
    refreshNow,
  };
}

