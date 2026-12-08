/** Same-origin browser transport. This module never receives provider credentials. */
export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly jobId?: string;
  readonly retryAfterSeconds?: number;

  constructor(message: string, details: { status?: number; code?: string; requestId?: string; jobId?: string; retryAfterSeconds?: number } = {}) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = details.status ?? 0;
    this.code = details.code ?? 'REQUEST_FAILED';
    this.requestId = details.requestId;
    this.jobId = details.jobId;
    this.retryAfterSeconds = details.retryAfterSeconds;
  }
}

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function safeId(value: unknown): string | undefined {
  return typeof value === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(value) ? value : undefined;
}

export function describeApiError(error: unknown): string {
  if (error instanceof ApiRequestError) return `${error.message}${error.requestId ? ` Request ID: ${error.requestId}.` : ''}`;
  return error instanceof Error ? error.message : 'The request could not be completed.';
}

export async function requestJson<T = Record<string, unknown>>(path: string, options: RequestInit = {}): Promise<T> {
  if (!/^\/api\/[a-z]+(?:\?[^#]*)?$/.test(path)) {
    throw new ApiRequestError('Only this application’s API routes are supported.', { code: 'INVALID_API_ROUTE' });
  }
  const headers = new Headers(options.headers);
  headers.set('Accept', 'application/json');
  if (typeof options.body === 'string' && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  let response: Response;
  try {
    response = await fetch(path, { ...options, headers, credentials: 'same-origin', cache: 'no-store', redirect: 'error' });
  } catch {
    throw new ApiRequestError(
      options.method && options.method.toUpperCase() !== 'GET'
        ? 'The response could not be confirmed. Check the saved records or execution history before starting another operation.'
        : 'The application could not be reached. Check your connection and sign-in session.',
      { code: options.signal?.aborted ? 'REQUEST_ABORTED' : 'NETWORK_ERROR' },
    );
  }
  let data: unknown;
  try { data = await response.json(); }
  catch {
    throw new ApiRequestError('The server returned an unreadable response. Check the execution history before repeating a paid operation.', {
      status: response.status, code: 'INVALID_API_RESPONSE', requestId: safeId(response.headers.get('X-Request-ID')),
    });
  }
  if (!response.ok) {
    const payload = object(data);
    const failure = object(payload?.error);
    const message = typeof failure?.message === 'string' ? failure.message.slice(0, 2000) : `The request failed (${response.status}).`;
    const retryAfter = Number(response.headers.get('Retry-After'));
    throw new ApiRequestError(message, {
      status: response.status,
      code: typeof failure?.code === 'string' && /^[A-Z][A-Z0-9_]{1,79}$/.test(failure.code) ? failure.code : 'REQUEST_FAILED',
      requestId: safeId(failure?.requestId) || safeId(response.headers.get('X-Request-ID')),
      jobId: typeof failure?.jobId === 'string' && /^job_[a-f0-9]{32}$/.test(failure.jobId) ? failure.jobId : undefined,
      retryAfterSeconds: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined,
    });
  }
  return data as T;
}
