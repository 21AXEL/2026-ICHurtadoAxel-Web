import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../services/apiClient';
import { formatClienteError, listarClientes } from '../services/clienteService';
import type { ClienteItem } from '../types/cliente';

const DEFAULT_POLL_INTERVAL_MS = 5000;
const FOCUS_DEBOUNCE_MS = 350;
const DEFAULT_LIMIT = 50;

interface UseClientesLiveOptions {
  q?: string;
  incluirConsumidorFinal?: boolean;
  limite?: number;
  enabled?: boolean;
  pollIntervalMs?: number;
}

export function useClientesLive(options: UseClientesLiveOptions = {}) {
  const {
    q = '',
    incluirConsumidorFinal = false,
    limite = DEFAULT_LIMIT,
    enabled = true,
    pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  } = options;

  const navigate = useNavigate();

  const [clientes, setClientes] = useState<ClienteItem[]>([]);
  const [isInitialLoading, setIsInitialLoading] = useState(enabled);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);

  const requestSeqRef = useRef(0);
  const activeAbortRef = useRef<AbortController | null>(null);
  const lastFocusRefreshRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);

  const fetchClientes = useCallback(
    async (background = false) => {
      if (!enabled) {
        return;
      }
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
        const data = await listarClientes(
          {
            q: q.trim() || undefined,
            incluirConsumidorFinal,
            limite,
          },
          controller.signal
        );

        if (seq !== requestSeqRef.current) {
          return;
        }
        hasLoadedOnceRef.current = true;
        setClientes(data);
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
        setError(formatClienteError(err));
      } finally {
        if (seq === requestSeqRef.current) {
          setIsInitialLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [enabled, incluirConsumidorFinal, limite, navigate, q]
  );

  useEffect(() => {
    if (!enabled) {
      setIsInitialLoading(false);
      return;
    }
    void fetchClientes(false);
    return () => {
      activeAbortRef.current?.abort();
    };
  }, [enabled, fetchClientes]);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    const triggerVisibleRefresh = () => {
      if (document.visibilityState !== 'visible') {
        return;
      }
      const now = Date.now();
      if (now - lastFocusRefreshRef.current < FOCUS_DEBOUNCE_MS) {
        return;
      }
      lastFocusRefreshRef.current = now;
      void fetchClientes(true);
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchClientes(true);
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
  }, [enabled, fetchClientes, pollIntervalMs]);

  const refreshNow = useCallback(async () => {
    await fetchClientes(true);
  }, [fetchClientes]);

  return {
    clientes,
    isInitialLoading,
    isRefreshing,
    error,
    lastUpdatedAt,
    refreshNow,
  };
}

