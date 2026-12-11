import type { LoginRequest, LoginResponse, UsuarioProfile } from '../types/auth';
import { apiRequest } from './apiClient';

export function loginWithCredentials(credentials: LoginRequest): Promise<LoginResponse> {
  return apiRequest<LoginResponse>('/auth/login', {
    method: 'POST',
    body: credentials,
    requiresAuth: false,
    notifyOnUnauthorized: false,
  });
}

export function fetchAuthenticatedProfile(options?: {
  silent?: boolean;
  signal?: AbortSignal;
}): Promise<UsuarioProfile> {
  return apiRequest<UsuarioProfile>('/auth/me', {
    method: 'GET',
    requiresAuth: true,
    notifyOnUnauthorized: !options?.silent,
    signal: options?.signal,
  });
}

export function logoutSession(): Promise<{ message: string }> {
  return apiRequest<{ message: string }>('/auth/logout', {
    method: 'POST',
    requiresAuth: false,
    notifyOnUnauthorized: false,
  });
}
