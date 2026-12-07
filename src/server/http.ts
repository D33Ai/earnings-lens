/** HTTP boundaries shared by API routes. No provider secrets enter responses. */
export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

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
  if (error instanceof ApiError) return json({ error: { code: error.code, message: error.message } }, error.status);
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
  if (!userId || userId.length > 250 || /[\u0000-\u001f]/.test(userId)) {
    throw new ApiError(401, 'SIGN_IN_REQUIRED', 'Sign in to run live analysis or save a research record.');
  }
  return userId;
}

export async function readBoundedBytes(request: Request | Response, maxBytes: number): Promise<Uint8Array> {
  const length = request.headers.get('content-length');
  if (length && Number(length) > maxBytes) throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'The submitted file or payload exceeds the allowed size.');
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'The submitted file or payload exceeds the allowed size.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
  return body;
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

export function requireString(value: unknown, field: string, maxLength: number, minimum = 1): string {
  if (typeof value !== 'string' || value.trim().length < minimum || value.length > maxLength) {
    throw new ApiError(400, 'INVALID_INPUT', `${field} must be text between ${minimum} and ${maxLength} characters.`);
  }
  return value;
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`).join(',')}}`;
  }
  throw new ApiError(400, 'INVALID_CANONICAL_DATA', 'Research records must contain finite JSON data.');
}

export async function sha256(value: string | Uint8Array): Promise<string> {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}
