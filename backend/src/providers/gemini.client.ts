import { AppError } from '../middleware/errorHandler';

const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const MAX_RETRIES = 5;
const INITIAL_BACKOFF_MS = 1000;
const MAX_RETRY_WAIT_MS = 75_000;

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      return;
    }

    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'));
    };

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function parseGeminiErrorMessage(rawBody: string, fallback: string): string {
  try {
    const parsed = JSON.parse(rawBody) as {
      error?: { message?: string };
    };
    return parsed?.error?.message || fallback;
  } catch {
    return rawBody || fallback;
  }
}

/**
 * Extracts Google's suggested cooldown from Retry-After header or error message.
 */
export function parseRetryDelayMs(
  response: Response,
  errorMessage: string,
  attempt: number,
): number | null {
  const retryAfter = response.headers.get('retry-after');
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds > 0) {
      const waitMs = Math.ceil(seconds * 1000) + 1500;
      return waitMs <= MAX_RETRY_WAIT_MS ? waitMs : null;
    }
  }

  const match = errorMessage.match(/retry in\s+([\d.]+)s/i);
  if (match) {
    const seconds = Number(match[1]);
    if (Number.isFinite(seconds) && seconds > 0) {
      const waitMs = Math.ceil(seconds * 1000) + 1500;
      return waitMs <= MAX_RETRY_WAIT_MS ? waitMs : null;
    }
  }

  return INITIAL_BACKOFF_MS * Math.pow(2, attempt);
}

/**
 * Sends a POST request to the Gemini REST API with API-key header auth and
 * rate-limit-aware retries for transient 429/503 responses.
 */
export async function postGeminiJson(params: {
  path: string;
  apiKey: string;
  body: unknown;
  timeoutMs: number;
  signal?: AbortSignal;
}): Promise<Response> {
  const url = `${GEMINI_BASE_URL}/${params.path.replace(/^\/+/, '')}`;

  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    const timeoutSignal = AbortSignal.timeout(params.timeoutMs);
    const combinedSignal = params.signal
      ? AbortSignal.any([params.signal, timeoutSignal])
      : timeoutSignal;

    let response: Response;

    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': params.apiKey,
        },
        body: JSON.stringify(params.body),
        signal: combinedSignal,
      });
    } catch (err) {
      if (params.signal?.aborted) {
        throw err;
      }
      throw new AppError(
        503,
        'AI_PROVIDER_UNAVAILABLE',
        'Could not reach Google Gemini API. Check your internet connection or try again.',
        err instanceof Error ? err.message : undefined,
      );
    }

    if (response.ok) {
      return response;
    }

    const errorText = await response.text().catch(() => '');
    const message = parseGeminiErrorMessage(errorText, response.statusText);
    const isRetryable = response.status === 429 || response.status === 503;

    if (isRetryable && attempt < MAX_RETRIES) {
      const waitMs = parseRetryDelayMs(response, message, attempt);
      if (waitMs !== null) {
        console.warn(
          `[gemini] ${response.status} on ${params.path}; waiting ${(waitMs / 1000).toFixed(1)}s before retry ${attempt + 1}/${MAX_RETRIES}`,
        );
        await sleep(waitMs, params.signal);
        continue;
      }
    }

    if (response.status === 429) {
      throw new AppError(
        429,
        'AI_RATE_LIMITED',
        `Gemini API rate limit reached: ${message}`,
      );
    }

    if (response.status === 401 || response.status === 403) {
      throw new AppError(
        502,
        'AI_AUTH_ERROR',
        `Gemini API authentication failed: ${message}`,
      );
    }

    throw new AppError(
      502,
      'AI_PROVIDER_ERROR',
      `Gemini API error (${response.status}): ${message}`,
    );
  }

  throw new AppError(502, 'AI_PROVIDER_ERROR', 'Gemini API request failed');
}
