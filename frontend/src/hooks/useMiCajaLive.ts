import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ApiError } from '../services/apiClient';
import {
  listarMisSesionesCaja,
  obtenerCajaActual,
  obtenerResumenCajaActual,
} from '../services/cajaService';
import type { DetalleSesionCaja, EstadoCajaActual, SesionCajaItem } from '../types/caja';

const DEFAULT_POLL_INTERVAL_MS = 5000;
const FOCUS_DEBOUNCE_MS = 350;
const DEFAULT_MIS_SESIONES_LIMITE = 20;

export function formatCajaError(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.status) {
      case 0:
        return 'No se recibió respuesta del servidor. Verifica el estado real de tu caja antes de volver a intentar.';
      case 400:
        return err.message || 'Verifica los valores ingresados para la operación de caja.';
      case 401:
        return 'Tu sesión ha expirado o no es válida. Inicia sesión nuevamente.';
      case 403:
        return err.message || 'No tienes permisos para acceder a esta operación de caja.';
      case 404:
        return err.message || 'La sesión de caja solicitada no existe o ya no está abierta.';
      case 409:
        return err.message || 'Conflicto con el estado actual de tu sesión de caja.';
      default:
        return err.message || 'No se pudo completar la operación de caja.';
    }
  }
  return 'No se pudo completar la operación de caja. Intenta nuevamente.';
}

export function useMiCajaLive(
  limite = DEFAULT_MIS_SESIONES_LIMITE,
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS
) {
  const navigate = useNavigate();

  const [estadoActual, setEstadoActual] = useState<EstadoCajaActual | null>(null);
  const [resumenActual, setResumenActual] = useState<DetalleSesionCaja | null>(null);
  const [misSesiones, setMisSesiones] = useState<SesionCajaItem[]>([]);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);

  const requestSeqRef = useRef(0);
  const activeAbortRef = useRef<AbortController | null>(null);
  const lastFocusRefreshRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);

  const fetchMiCaja = useCallback(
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
        const [actual, sesiones] = await Promise.all([
          obtenerCajaActual(controller.signal),
          listarMisSesionesCaja(limite, controller.signal),
        ]);

        let resumen: DetalleSesionCaja | null = null;
        if (actual.tieneCajaAbierta) {
          try {
            resumen = await obtenerResumenCajaActual(controller.signal);
          } catch (resumenErr) {
            if (resumenErr instanceof DOMException && resumenErr.name === 'AbortError') {
              return;
            }
            if (resumenErr instanceof ApiError && resumenErr.status === 404) {
              resumen = null;
            } else {
              throw resumenErr;
            }
          }
        }

        if (seq !== requestSeqRef.current) {
          return;
        }
        hasLoadedOnceRef.current = true;
        setEstadoActual(actual);
        setResumenActual(resumen);
        setMisSesiones(sesiones);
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
    [limite, navigate]
  );

  useEffect(() => {
    void fetchMiCaja(false);
    return () => {
      activeAbortRef.current?.abort();
    };
  }, [fetchMiCaja]);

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
      void fetchMiCaja(true);
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void fetchMiCaja(true);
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
  }, [fetchMiCaja, pollIntervalMs]);

  const refreshNow = useCallback(async () => {
    await fetchMiCaja(true);
  }, [fetchMiCaja]);

  return {
    estadoActual,
    resumenActual,
    misSesiones,
    isInitialLoading,
    isRefreshing,
    error,
    lastUpdatedAt,
    refreshNow,
  };
}
