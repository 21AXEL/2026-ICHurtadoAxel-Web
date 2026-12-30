import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../services/apiClient';
import {
  formatPlanSepareError,
  listarPlanesSepare,
} from '../services/planSepareService';
import type { EstadoPlanSepare, PlanSepareItem } from '../types/planSepare';

const DEFAULT_POLL_INTERVAL_MS = 5000;
const FOCUS_DEBOUNCE_MS = 350;

interface UsePlanesSepareLiveOptions {
  q?: string;
  estado?: EstadoPlanSepare | '';
  clienteId?: number;
  limite?: number;
  enabled?: boolean;
  pollIntervalMs?: number;
}

export function usePlanesSepareLive(options: UsePlanesSepareLiveOptions = {}) {
  const {
    q = '',
    estado = '',
    clienteId,
    limite = 50,
    enabled = true,
    pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  } = options;
  const navigate = useNavigate();

  const [planes, setPlanes] = useState<PlanSepareItem[]>([]);
  const [isInitialLoading, setIsInitialLoading] = useState(enabled);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);

  const requestSeqRef = useRef(0);
  const activeAbortRef = useRef<AbortController | null>(null);
  const lastFocusRefreshRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);

  const fetchPlanes = useCallback(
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
        const data = await listarPlanesSepare(
          {
            q: q.trim() || undefined,
            estado: estado || undefined,
            clienteId,
            limite,
          },
          controller.signal
        );
        if (seq !== requestSeqRef.current) {
          return;
        }
        hasLoadedOnceRef.current = true;
        setPlanes(data);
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
        setError(formatPlanSepareError(err));
      } finally {
        if (seq === requestSeqRef.current) {
          setIsInitialLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [clienteId, enabled, estado, limite, navigate, q]
  );

  useEffect(() => {
    if (!enabled) {
      activeAbortRef.current?.abort();
      return;
    }
    void fetchPlanes(false);
    return () => {
      activeAbortRef.current?.abort();
    };
  }, [enabled, fetchPlanes]);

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
      void fetchPlanes(true);
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchPlanes(true);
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
  }, [enabled, fetchPlanes, pollIntervalMs]);

  const refreshNow = useCallback(async () => {
    await fetchPlanes(true);
  }, [fetchPlanes]);

  return {
    planes,
    isInitialLoading,
    isRefreshing,
    error,
    lastUpdatedAt,
    refreshNow,
  };
}

