import { readBoundedBytes } from '../infrastructure/http.ts';
export { readBoundedBytes } from '../infrastructure/http.ts';
import { AppError } from '../domain/errors.ts';
/** Compatibility name for existing adapters; application errors stay framework-free. */
export { AppError as ApiError };
const ApiError = AppError;

export const JSON_LIMIT = 1_000_000;

export function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
    },
  });
}

export function errorResponse(error: unknown): Response {
  if (error instanceof AppError) return json({ error: { code: error.code, message: error.message } }, error.status);
  // Never pass through upstream exception text, tokens, or submitted transcripts.
  return json({ error: { code: 'INTERNAL_ERROR', message: 'The request could not be completed. No result was published. Please try again.' } }, 500);
}

export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get('origin');
  if (!origin || origin !== new URL(request.url).origin) {
    throw new ApiError(403, 'ORIGIN_REJECTED', 'Use this application from its own origin. API clients must supply the matching Origin header.');
  }
}

export function requireUser(request: Request): string {
  // Sites dispatch owns these headers. A standalone reverse proxy MUST strip
  // client-supplied values and inject a verified identity; see OPERATIONS.md.
  const userId = request.headers.get('oai-authenticated-user-id');
  if (!userId || userId !== userId.trim() || userId.length > 250 || /[\u0000-\u001f\u007f]/.test(userId)) {
    throw new ApiError(401, 'SIGN_IN_REQUIRED', 'Sign in to run live analysis or save a research record.');
  }
  return userId;
}

export async function readJson(request: Request, maxBytes = JSON_LIMIT): Promise<Record<string, unknown>> {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    throw new ApiError(415, 'JSON_REQUIRED', 'Send an application/json request.');
  }
  const bytes = await readBoundedBytes(request, maxBytes);
  try {
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch {
    throw new ApiError(400, 'INVALID_JSON', 'Provide a valid JSON object.');
  }
}

export { requireString, canonicalJson } from '../domain/validation.ts';
export { sha256 } from '../infrastructure/crypto.ts';
