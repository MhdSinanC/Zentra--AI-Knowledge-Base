const rawBaseUrl = (import.meta.env.VITE_API_URL as string | undefined) ?? '';
const apiBaseUrl = rawBaseUrl.trim().replace(/\/+$/, '');

/**
 * Resolves relative /api paths against VITE_API_URL in production deployments,
 * or keeps them relative in local dev so the Vite /api proxy handles them.
 */
export function apiUrl(path: string): string {
  if (!apiBaseUrl) {
    return path;
  }
  return `${apiBaseUrl}${path.startsWith('/') ? path : `/${path}`}`;
}
