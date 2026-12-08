import type { LoginRequest, LoginResponse, UsuarioProfile } from '../types/auth';
import { apiRequest } from './apiClient';

export function loginWithCredentials(credentials: LoginRequest): Promise<LoginResponse> {
  return apiRequest<LoginResponse>('/auth/login', {
    method: 'POST',
    body: credentials,
    requiresAuth: false,
  });
}

export function fetchAuthenticatedProfile(): Promise<UsuarioProfile> {
  return apiRequest<UsuarioProfile>('/auth/me', {
    method: 'GET',
    requiresAuth: true,
  });
}

