export type LiveOperation = 'analysis' | 'transcription';
export type PendingRequest = { key: string; slot: string; fingerprint: string };
type RequestStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const fallback = new Map<string, string>();
function browserStorage(): RequestStorage {
  try { return window.sessionStorage; } catch {
    return { getItem: key => fallback.get(key) ?? null, setItem: (key, value) => { fallback.set(key, value); }, removeItem: key => { fallback.delete(key); } };
  }
}
export async function browserFingerprint(value: unknown): Promise<string> {
  const input = typeof value === 'string' ? value : JSON.stringify(value);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))), byte => byte.toString(16).padStart(2, '0')).join('');
}
/** Retain an unfinished request key across reloads, without storing source text. */
export async function prepareLiveRequest(workspaceId: string, operation: LiveOperation, input: unknown, storage: RequestStorage = browserStorage()): Promise<PendingRequest> {
  const fingerprint = await browserFingerprint(input);
  const slot = `earnings-lens:pending:${workspaceId}:${operation}`;
  try {
    const existing = JSON.parse(storage.getItem(slot) || fallback.get(slot) || 'null');
    if (existing?.fingerprint === fingerprint && typeof existing.key === 'string' && /^[a-f0-9-]{36}$/.test(existing.key)) return { key: existing.key, slot, fingerprint };
  } catch {
    try {
      const existing = JSON.parse(fallback.get(slot) || 'null');
      if (existing?.fingerprint === fingerprint && typeof existing.key === 'string' && /^[a-f0-9-]{36}$/.test(existing.key)) return { key: existing.key, slot, fingerprint };
    } catch { /* Corrupt browser state cannot authorize anything. */ }
  }
  const request = { key: crypto.randomUUID(), slot, fingerprint };
  const encoded = JSON.stringify({ key: request.key, fingerprint });
  fallback.set(slot, encoded);
  try { storage.setItem(slot, encoded); } catch { /* Server idempotency still applies to this attempt. */ }
  return request;
}
export function finishLiveRequest(request: PendingRequest, storage: RequestStorage = browserStorage()): void {
  try { if (JSON.parse(fallback.get(request.slot) || 'null')?.key === request.key) fallback.delete(request.slot); } catch { /* Corrupt optional state. */ }
  try {
    const current = JSON.parse(storage.getItem(request.slot) || 'null');
    if (current?.key === request.key) storage.removeItem(request.slot);
  } catch { /* No source or credential is stored here. */ }
}
export function resetLiveRequest(workspaceId: string, operation: LiveOperation, storage: RequestStorage = browserStorage()): void {
  fallback.delete(`earnings-lens:pending:${workspaceId}:${operation}`);
  try { storage.removeItem(`earnings-lens:pending:${workspaceId}:${operation}`); } catch { /* Best effort for optional client recovery. */ }
}
