import { ApiError, canonicalJson, sha256 } from './http.ts';

export function requireDatabase(database?: D1Database): D1Database {
  if (!database) throw new ApiError(503, 'STORAGE_NOT_CONFIGURED', 'Durable storage is not configured. Download the research record instead.');
  return database;
}

/** Atomic SQLite upsert enforces a hard ceiling under concurrent requests. */
export async function reserveQuota(database: D1Database, key: string, units: number, limit: number): Promise<void> {
  if (!Number.isSafeInteger(units) || !Number.isSafeInteger(limit) || units < 1 || limit < units) throw new ApiError(400, 'INVALID_BUDGET', 'Invalid request budget configuration.');
  const row = await database.prepare(`INSERT INTO usage_budgets (bucket_key, usage_count, updated_at)
    VALUES (?, ?, ?) ON CONFLICT(bucket_key) DO UPDATE SET usage_count = usage_count + excluded.usage_count,
    updated_at = excluded.updated_at WHERE usage_count + excluded.usage_count <= ? RETURNING usage_count`)
    .bind(key, units, new Date().toISOString(), limit).first<{ usage_count: number }>();
  if (!row) throw new ApiError(429, 'DAILY_BUDGET_EXHAUSTED', 'The request limit for this time window has been reached. No provider request was made.');
}

export async function reserveProviderBudget(database: D1Database, ownerId: string, calls: 1 | 2, workspaceId?: string): Promise<void> {
  const day = new Date().toISOString().slice(0, 10);
  const ownerHash = await sha256(ownerId);
  // Reserve first; failures consume the reservation. No automatic retries or
  // optimistic refunds that could exceed the ceiling under concurrency.
  await reserveQuota(database, `provider:${day}:${ownerHash}`, calls, 12);
  if (workspaceId) await reserveQuota(database, `provider:${day}:workspace:${workspaceId}`, calls, 24);
  // Check the user's capacity first so an already-exhausted user cannot drain
  // everyone else's global reservation pool by repeatedly retrying.
  await reserveQuota(database, `provider:${day}:global`, calls, 48);
}

export async function saveResearchRun(database: D1Database, ownerId: string, snapshot: Record<string, unknown>) {
  const contentJson = canonicalJson(snapshot);
  const contentHash = await sha256(contentJson);
  const id = `run_${(await sha256(`${ownerId}:${contentHash}`)).slice(0, 32)}`;
  const existing = await database.prepare('SELECT id, created_at, content_hash FROM research_runs WHERE id = ? AND owner_id = ?').bind(id, ownerId).first<{ id: string; created_at: string; content_hash: string }>();
  if (existing) return { id, createdAt: existing.created_at, contentHash: existing.content_hash, duplicate: true };
  const createdAt = new Date().toISOString();
  const financials = snapshot.financials as { ticker: string; company: string };
  const eventHash = await sha256(canonicalJson({ id, ownerId, contentHash, action: 'research_run_created', createdAt }));
  await database.batch([
    database.prepare('INSERT OR IGNORE INTO research_runs (id, owner_id, company, ticker, model_version, input_hash, content_hash, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, ownerId, financials.company, financials.ticker, snapshot.modelVersion, snapshot.financialInputHash, contentHash, contentJson, createdAt),
    database.prepare('INSERT OR IGNORE INTO audit_events (id, owner_id, run_id, action, content_hash, event_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(`audit_${id}`, ownerId, id, 'research_run_created', contentHash, eventHash, createdAt),
  ]);
  // Re-read the committed row in case an identical request won the insert race.
  const saved = await database.prepare('SELECT id, created_at, content_hash FROM research_runs WHERE id = ? AND owner_id = ?').bind(id, ownerId).first<{ id: string; created_at: string; content_hash: string }>();
  if (!saved) throw new ApiError(500, 'SAVE_FAILED', 'The research record could not be saved.');
  return { id, createdAt: saved.created_at, contentHash: saved.content_hash, duplicate: saved.created_at !== createdAt };
}

export async function listResearchRuns(database: D1Database, ownerId: string) {
  const rows = await database.prepare('SELECT id, company, ticker, model_version, input_hash, content_hash, created_at FROM research_runs WHERE owner_id = ? ORDER BY created_at DESC LIMIT 50').bind(ownerId).all();
  return rows.results;
}

export async function getResearchRun(database: D1Database, ownerId: string, id: string) {
  const row = await database.prepare('SELECT id, payload_json, content_hash, created_at FROM research_runs WHERE id = ? AND owner_id = ?').bind(id, ownerId).first<{ id: string; payload_json: string; content_hash: string; created_at: string }>();
  if (!row) throw new ApiError(404, 'RUN_NOT_FOUND', 'The research record was not found.');
  const valid = (await sha256(row.payload_json)) === row.content_hash;
  if (!valid) throw new ApiError(409, 'INTEGRITY_CHECK_FAILED', 'The stored research record failed its content integrity check.');
  return { id: row.id, createdAt: row.created_at, contentHash: row.content_hash, integrityVerified: true, snapshot: JSON.parse(row.payload_json) };
}
