import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  getInMemoryToken,
  registerUnauthorizedHandler,
  setInMemoryToken,
} from '../services/apiClient';
import { fetchAuthenticatedProfile, loginWithCredentials } from '../services/authService';
import type { LoginRequest, RolUsuario, UsuarioProfile } from '../types/auth';

interface AuthContextValue {
  user: UsuarioProfile | null;
  isAuthenticated: boolean;
  isVerifying: boolean;
  sessionNotice: string | null;
  login: (credentials: LoginRequest) => Promise<UsuarioProfile>;
  refreshProfile: () => Promise<UsuarioProfile>;
  logout: (notice?: string) => void;
  clearSessionNotice: () => void;
  hasRole: (...roles: RolUsuario[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UsuarioProfile | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const logout = useCallback((notice?: string) => {
    setInMemoryToken(null);
    setUser(null);
    setSessionNotice(notice ?? null);
  }, []);

  useEffect(() => {
    registerUnauthorizedHandler((reason) => {
      setUser(null);
      setSessionNotice(reason ?? 'Tu sesión expiró o dejó de ser válida. Inicia sesión nuevamente.');
    });
    return () => registerUnauthorizedHandler(null);
  }, []);

  const refreshProfile = useCallback(async (): Promise<UsuarioProfile> => {
    setIsVerifying(true);
    try {
      const profile = await fetchAuthenticatedProfile();
      setUser(profile);
      return profile;
    } finally {
      setIsVerifying(false);
    }
  }, []);

  const login = useCallback(async (credentials: LoginRequest): Promise<UsuarioProfile> => {
    setSessionNotice(null);
    const loginResult = await loginWithCredentials(credentials);
    setInMemoryToken(loginResult.token);

    try {
      // Confirma la sesion autenticada directamente con GET /api/auth/me
      const verifiedProfile = await fetchAuthenticatedProfile();
      setUser(verifiedProfile);
      return verifiedProfile;
    } catch (err) {
      setInMemoryToken(null);
      setUser(null);
      throw err;
    }
  }, []);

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
      isAuthenticated: Boolean(user && getInMemoryToken()),
      isVerifying,
      sessionNotice,
      login,
      refreshProfile,
      logout,
      clearSessionNotice,
      hasRole,
    }),
    [user, isVerifying, sessionNotice, login, refreshProfile, logout, clearSessionNotice, hasRole]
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

