import type { ApiErrorResponse, HealthResponse } from '../types/api';
import { apiUrl } from './baseUrl';

/**
 * Fetches backend and database health metadata via the Vite /api proxy or VITE_API_URL.
 * Also parses structured 503 degraded payloads so DB outage details surface cleanly.
 */
export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const response = await fetch(apiUrl('/api/health'), { signal });
  const text = await response.text();

  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      // Non-JSON payload (e.g., Vite proxy 502 when backend is offline)
    }
  }

  if (
    parsed &&
    typeof parsed === 'object' &&
    'status' in parsed &&
    ((parsed as HealthResponse).status === 'ok' ||
      (parsed as HealthResponse).status === 'degraded')
  ) {
    return parsed as HealthResponse;
  }

  if (!response.ok) {
    const errBody = parsed as ApiErrorResponse | null;
    throw new Error(
      errBody?.error?.message ?? `Request failed with status ${response.status}`,
    );
  }

  throw new Error('Unexpected health check response format');
}
