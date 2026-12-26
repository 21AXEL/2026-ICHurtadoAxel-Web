import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../services/apiClient';
import {
  listarMisVentas,
  listarVentasMiCajaActual,
  listarVentasSupervision,
} from '../services/ventaService';
import type { VentaItem } from '../types/venta';

const DEFAULT_POLL_INTERVAL_MS = 5000;
const FOCUS_DEBOUNCE_MS = 350;
const DEFAULT_LIMIT = 50;

export type VentasLiveMode = 'mias' | 'mi-caja-actual' | 'supervision';

export function formatVentaError(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.status) {
      case 0:
        return 'No se recibió respuesta del servidor. Verifica el historial de ventas antes de reintentar para evitar duplicados.';
      case 400:
        return err.message || 'Verifica los artículos, cantidades, medio de pago y datos de cobro.';
      case 401:
        return 'Tu sesión ha expirado o no es válida. Inicia sesión nuevamente.';
      case 403:
        return err.message || 'No tienes permisos para acceder a esta operación de ventas.';
      case 404:
        return err.message || 'La venta, variante o sesión de caja solicitada no existe.';
      case 409:
        return err.message || 'Existe una solicitud duplicada o en proceso para esta venta.';
      default:
        return err.message || 'Ocurrió un error al procesar la operación de venta.';
    }
  }
  return 'Ocurrió un error al procesar la operación de venta. Intenta nuevamente.';
}

interface UseVentasLiveOptions {
  mode: VentasLiveMode;
  sesionCajaId?: number;
  usuarioId?: number;
  limite?: number;
  pollIntervalMs?: number;
}

export function useVentasLive(options: UseVentasLiveOptions) {
  const {
    mode,
    sesionCajaId,
    usuarioId,
    limite = DEFAULT_LIMIT,
    pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  } = options;

  const navigate = useNavigate();

  const [ventas, setVentas] = useState<VentaItem[]>([]);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);

  const requestSeqRef = useRef(0);
  const activeAbortRef = useRef<AbortController | null>(null);
  const lastFocusRefreshRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);

  const fetchVentas = useCallback(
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
        let data: VentaItem[];
        if (mode === 'mi-caja-actual') {
          data = await listarVentasMiCajaActual(limite, controller.signal);
        } else if (mode === 'supervision') {
          data = await listarVentasSupervision(
            { sesionCajaId, usuarioId, limite },
            controller.signal
          );
        } else {
          data = await listarMisVentas({ sesionCajaId, limite }, controller.signal);
        }

        if (seq !== requestSeqRef.current) {
          return;
        }
        hasLoadedOnceRef.current = true;
        setVentas(data);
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
        setError(formatVentaError(err));
      } finally {
        if (seq === requestSeqRef.current) {
          setIsInitialLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [limite, mode, navigate, sesionCajaId, usuarioId]
  );

  useEffect(() => {
    void fetchVentas(false);
    return () => {
      activeAbortRef.current?.abort();
    };
  }, [fetchVentas]);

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
      void fetchVentas(true);
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchVentas(true);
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
  }, [fetchVentas, pollIntervalMs]);

  const refreshNow = useCallback(async () => {
    await fetchVentas(true);
  }, [fetchVentas]);

  return {
    ventas,
    isInitialLoading,
    isRefreshing,
    error,
    lastUpdatedAt,
    refreshNow,
  };
}

