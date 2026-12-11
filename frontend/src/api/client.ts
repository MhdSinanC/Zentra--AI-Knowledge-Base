import type { ApiErrorResponse } from '../types/api';
import { apiUrl } from './baseUrl';

const TOKEN_STORAGE_KEY = 'zentra_token';

export interface ApiAuthFailureEvent {
  status: number;
  code: string;
  path: string;
}

type ApiAuthFailureHandler = (event: ApiAuthFailureEvent) => void;

let authFailureHandler: ApiAuthFailureHandler | null = null;

export function setApiAuthFailureHandler(
  handler: ApiAuthFailureHandler | null,
): void {
  authFailureHandler = handler;
}

export function notifyApiAuthFailure(
  status: number,
  code: string,
  path: string,
): void {
  if (status === 401 || status === 403) {
    authFailureHandler?.({ status, code, path });
  }
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

/**
 * Typed HTTP client wrapper that attaches JWT Bearer auth and normalizes API errors.
 */
export async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers);

  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  if (
    options.body &&
    !(options.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(apiUrl(path), {
    ...options,
    headers,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      // Ignore non-JSON payloads
    }
  }

  if (!response.ok) {
    const errBody = parsed as ApiErrorResponse | null;
    const code = errBody?.error?.code ?? 'HTTP_ERROR';
    let message =
      errBody?.error?.message ?? `Request failed with status ${response.status}`;

    const details = errBody?.error?.details;
    if (details && typeof details === 'object') {
      const firstFieldErrors = Object.values(details).find(
        (val): val is string[] => Array.isArray(val) && val.length > 0,
      );
      if (firstFieldErrors?.[0]) {
        message = firstFieldErrors[0];
      }
    }

    notifyApiAuthFailure(response.status, code, path);
    throw new ApiClientError(response.status, code, message);
  }

  return parsed as T;
}
