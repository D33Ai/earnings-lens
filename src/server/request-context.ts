import { AppError } from '../domain/errors.ts';
import { json } from './http.ts';

export const API_VERSION = '2.0.0';
const ROUTES = new Set([
  '/api/health', '/api/ready', '/api/capabilities', '/api/valuate',
  '/api/analyze', '/api/transcribe', '/api/sec', '/api/runs',
  '/api/workspaces', '/api/members', '/api/governance', '/api/audit', '/api/jobs',
]);
export type RequestContext = { requestId: string; route: string; method: string; startedAt: number };
export type RequestEvent = {
  event: 'http_request'; requestId: string; route: string; method: string;
  status: number; durationMs: number; errorCode?: string;
};

export function createRequestContext(request: Request): RequestContext {
  const path = new URL(request.url).pathname.replace(/\/$/, '');
  return {
    // Do not trust a client-provided ID or include arbitrary path/query text in logs.
    requestId: crypto.randomUUID(),
    route: ROUTES.has(path) ? path : 'unmatched',
    method: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS'].includes(request.method) ? request.method : 'OTHER',
    startedAt: performance.now(),
  };
}

export function publicError(error: unknown, context: RequestContext): { response: Response; code: string } {
  const safe = error instanceof AppError
    ? error
    : new AppError(500, 'INTERNAL_ERROR', 'The request could not be completed. Use the request ID when contacting the operator.');
  const extended = safe as AppError & { jobId?: string; retryAfterSeconds?: number };
  const jobId = typeof extended.jobId === 'string' && /^job_[a-zA-Z0-9_-]{8,80}$/.test(extended.jobId) ? extended.jobId : undefined;
  const response = json({ error: { code: safe.code, message: safe.message, requestId: context.requestId, ...(jobId ? { jobId } : {}) } }, safe.status);
  if (Number.isFinite(extended.retryAfterSeconds) && Number(extended.retryAfterSeconds) > 0) {
    response.headers.set('Retry-After', String(Math.min(86400, Math.ceil(Number(extended.retryAfterSeconds)))));
  }
  return { response, code: safe.code };
}

export function finishRequest(response: Response, context: RequestContext, log: (event: RequestEvent) => void, errorCode?: string): Response {
  const durationMs = Math.max(0, Math.round((performance.now() - context.startedAt) * 10) / 10);
  response.headers.set('X-Request-ID', context.requestId);
  response.headers.set('X-API-Version', API_VERSION);
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'same-origin');
  response.headers.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  response.headers.set('Server-Timing', `app;dur=${durationMs}`);
  // The schema is an allowlist: no subjects, request bodies, filenames or errors.
  try { log({ event: 'http_request', requestId: context.requestId, route: context.route, method: context.method, status: response.status, durationMs, ...(errorCode ? { errorCode } : {}) }); }
  catch { /* Telemetry must not change the operation's result. */ }
  return response;
}
