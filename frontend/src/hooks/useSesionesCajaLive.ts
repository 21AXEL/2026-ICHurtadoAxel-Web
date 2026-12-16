import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../services/apiClient';
import { listarSesionesCajaSupervision } from '../services/cajaService';
import type {
  EstadoSesionCaja,
  SesionCajaItem,
  SesionesSupervisionQueryParams,
} from '../types/caja';
import { formatCajaError } from './useMiCajaLive';

const DEFAULT_POLL_INTERVAL_MS = 5000;
const FOCUS_DEBOUNCE_MS = 350;
const DEFAULT_LIMIT = 50;

interface UseSesionesCajaLiveOptions {
  estado?: EstadoSesionCaja;
  usuarioId?: number;
  limite?: number;
  pollIntervalMs?: number;
}

export function useSesionesCajaLive(options: UseSesionesCajaLiveOptions = {}) {
  const {
    estado,
    usuarioId,
    limite = DEFAULT_LIMIT,
    pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  } = options;

  const navigate = useNavigate();

  const [sesiones, setSesiones] = useState<SesionCajaItem[]>([]);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);

  const requestSeqRef = useRef(0);
  const activeAbortRef = useRef<AbortController | null>(null);
  const lastFocusRefreshRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);

  const fetchSesiones = useCallback(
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

      const params: SesionesSupervisionQueryParams = {
        estado,
        usuarioId,
        limite,
      };

      try {
        const data = await listarSesionesCajaSupervision(params, controller.signal);
        if (seq !== requestSeqRef.current) {
          return;
        }
        hasLoadedOnceRef.current = true;
        setSesiones(data);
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
        setError(formatCajaError(err));
      } finally {
        if (seq === requestSeqRef.current) {
          setIsInitialLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [estado, limite, navigate, usuarioId]
  );

  useEffect(() => {
    void fetchSesiones(false);
    return () => {
      activeAbortRef.current?.abort();
    };
  }, [fetchSesiones]);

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
      void fetchSesiones(true);
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchSesiones(true);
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
  }, [fetchSesiones, pollIntervalMs]);

  const refreshNow = useCallback(async () => {
    await fetchSesiones(true);
  }, [fetchSesiones]);

  return {
    sesiones,
    isInitialLoading,
    isRefreshing,
    error,
    lastUpdatedAt,
    refreshNow,
  };
}

