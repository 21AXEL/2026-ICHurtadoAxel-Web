import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { registerUnauthorizedHandler } from '../services/apiClient';
import {
  fetchAuthenticatedProfile,
  loginWithCredentials,
  logoutSession,
} from '../services/authService';
import { initializeTabSession } from '../services/tabSession';
import type { LoginRequest, RolUsuario, UsuarioProfile } from '../types/auth';

interface AuthContextValue {
  user: UsuarioProfile | null;
  isAuthenticated: boolean;
  isInitializing: boolean;
  isVerifying: boolean;
  sessionNotice: string | null;
  login: (credentials: LoginRequest) => Promise<UsuarioProfile>;
  refreshProfile: () => Promise<UsuarioProfile>;
  logout: (notice?: string) => Promise<void>;
  clearSessionNotice: () => void;
  hasRole: (...roles: RolUsuario[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UsuarioProfile | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const [isVerifying, setIsVerifying] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  // Epoca monotonica por pestaña para descartar respuestas obsoletas al cambiar de sesion
  const sessionEpochRef = useRef(0);
  const activeAbortRef = useRef<AbortController | null>(null);

  const advanceEpoch = useCallback((): number => {
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    sessionEpochRef.current += 1;
    return sessionEpochRef.current;
  }, []);

  const logout = useCallback(
    async (notice?: string): Promise<void> => {
      const epoch = advanceEpoch();
      try {
        await initializeTabSession();
        await logoutSession();
      } catch {
        // Incluso si la sesion ya expiro en el servidor, limpiar estado local
      } finally {
        if (sessionEpochRef.current === epoch) {
          setUser(null);
          setSessionNotice(notice ?? null);
        }
      }
    },
    [advanceEpoch]
  );

  useEffect(() => {
    registerUnauthorizedHandler((reason) => {
      advanceEpoch();
      setUser(null);
      setSessionNotice(reason ?? 'Tu sesión expiró o dejó de ser válida. Inicia sesión nuevamente.');
    });
    return () => registerUnauthorizedHandler(null);
  }, [advanceEpoch]);

  // 1) Resuelve identidad y colisiones de pestaña duplicada ANTES de consultar GET /api/auth/me
  // 2) Recupera sesion al recargar (F5) descartando respuestas de epocas obsoletas
  useEffect(() => {
    let mounted = true;
    const controller = new AbortController();
    activeAbortRef.current = controller;
    const startEpoch = sessionEpochRef.current;

    const bootstrapSession = async () => {
      try {
        await initializeTabSession();
        if (!mounted || sessionEpochRef.current !== startEpoch) {
          return;
        }
        const profile = await fetchAuthenticatedProfile({
          silent: true,
          signal: controller.signal,
        });
        if (mounted && sessionEpochRef.current === startEpoch) {
          setUser(profile);
        }
      } catch {
        if (mounted && sessionEpochRef.current === startEpoch) {
          setUser(null);
        }
      } finally {
        if (mounted && sessionEpochRef.current === startEpoch) {
          setIsInitializing(false);
        }
      }
    };

    void bootstrapSession();
    return () => {
      mounted = false;
      controller.abort();
    };
  }, []);

  const refreshProfile = useCallback(async (): Promise<UsuarioProfile> => {
    const epoch = sessionEpochRef.current;
    setIsVerifying(true);
    try {
      await initializeTabSession();
      const profile = await fetchAuthenticatedProfile();
      if (sessionEpochRef.current === epoch) {
        setUser(profile);
      }
      return profile;
    } finally {
      if (sessionEpochRef.current === epoch) {
        setIsVerifying(false);
      }
    }
  }, []);

  const login = useCallback(
    async (credentials: LoginRequest): Promise<UsuarioProfile> => {
      const epoch = advanceEpoch();
      setSessionNotice(null);

      await initializeTabSession();
      await loginWithCredentials(credentials);

      try {
        // Confirma la sesion autenticada directamente con GET /api/auth/me usando la cookie HttpOnly de esta pestaña
        const verifiedProfile = await fetchAuthenticatedProfile({ silent: true });
        if (sessionEpochRef.current !== epoch) {
          throw new Error('La sesión cambió durante el inicio de sesión.');
        }
        setUser(verifiedProfile);
        return verifiedProfile;
      } catch (err) {
        if (sessionEpochRef.current === epoch) {
          setUser(null);
        }
        throw err;
      }
    },
    [advanceEpoch]
  );

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null);
  }, []);

  const hasRole = useCallback(
    (...roles: RolUsuario[]): boolean => {
      if (!user) return false;
      return roles.includes(user.rol);
    },
    [user]
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: Boolean(user),
      isInitializing,
      isVerifying,
      sessionNotice,
      login,
      refreshProfile,
      logout,
      clearSessionNotice,
      hasRole,
    }),
    [
      user,
      isInitializing,
      isVerifying,
      sessionNotice,
      login,
      refreshProfile,
      logout,
      clearSessionNotice,
      hasRole,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe utilizarse dentro de AuthProvider');
  }
  return ctx;
}
