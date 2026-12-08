import test from 'node:test';
import assert from 'node:assert/strict';
import { testDatabase } from './helpers/d1.mjs';
import { AppError } from '../src/domain/errors.ts';
import { EXECUTION_DAILY_GLOBAL_LIMIT, EXECUTION_DAILY_USER_LIMIT, EXECUTION_LEASE_MS } from '../src/domain/execution.ts';
import { ExecutionService } from '../src/application/execution-service.ts';
import { D1ExecutionRepository, executionRuntime } from '../src/infrastructure/d1/execution-repository.ts';

const scope = { workspaceId: 'ws_fixture', userId: 'analyst-a' };
const command = {
  ...scope, operation: 'analysis', requestFingerprint: 'a'.repeat(64),
  idempotencyKey: 'operation-fixture-1', requestId: 'request-fixture-1',
};
const result = { analysis: { summary: 'Reviewed result.', insights: [] }, provenance: { model: 'test-fixture', sourceHash: 'b'.repeat(64) }, financialMutation: false };

function fixture(t) {
  const db = testDatabase();
  t.after(() => db.close());
  let now = Date.parse('2026-12-07T12:00:00.000Z');
  let sequence = 0;
  const runtime = { ...executionRuntime(), now: () => new Date(now), newId: () => (++sequence).toString(16).padStart(32, '0') };
  const repository = new D1ExecutionRepository(db);
  const service = new ExecutionService(repository, runtime);
  return { db, repository, service, runtime, advance: milliseconds => { now += milliseconds; } };
}

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test('an execution replays its exact verified persisted result without a second provider call', async t => {
  const { service, db } = fixture(t);
  let calls = 0;
  const first = await service.execute(command, async () => { calls++; return result; });
  const replay = await service.execute({ ...command, requestId: 'retry-request' }, async () => { calls++; throw new Error('Must never be called'); });
  assert.equal(calls, 1);
  assert.equal(first.replayed, false);
  assert.equal(replay.replayed, true);
  assert.deepEqual(first.result, replay.result);
  assert.equal(replay.job.id, first.job.id);
  assert.equal(replay.job.requestId, command.requestId);
  assert.equal((await service.get(scope, first.job.id)).integrityVerified, true);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM execution_jobs').get().n, 1);
  assert.equal('claimToken' in replay.job, false);
  assert.equal('idempotencyKey' in replay.job, false);
});

test('concurrent duplicate claims invoke the provider once and expose the original recovery ID', async t => {
  const { service } = fixture(t);
  const entered = deferred(); const release = deferred();
  let calls = 0;
  const first = service.execute(command, async job => { calls++; entered.resolve(job.id); await release.promise; return result; });
  const id = await entered.promise;
  const retries = await Promise.allSettled(Array.from({ length: 8 }, () => service.execute(command, async () => { calls++; return result; })));
  assert.equal(calls, 1);
  for (const retry of retries) {
    assert.equal(retry.status, 'rejected');
    assert.equal(retry.reason.code, 'EXECUTION_IN_PROGRESS');
    assert.equal(retry.reason.jobId, id);
    assert.equal(retry.reason.retryAfterSeconds, 5);
  }
  const running = await service.get(scope, id);
  assert.equal(running.job.status, 'running');
  assert.equal(running.result, null);
  release.resolve();
  assert.equal((await first).job.status, 'succeeded');
});

test('same key with altered source or model fingerprint is rejected without a provider call', async t => {
  const { service } = fixture(t);
  await service.execute(command, async () => result);
  let called = false;
  await assert.rejects(service.execute({ ...command, requestFingerprint: 'c'.repeat(64) }, async () => { called = true; return result; }), error => error.status === 409 && error.code === 'IDEMPOTENCY_CONFLICT');
  assert.equal(called, false);
});

test('idempotency namespaces include workspace, requesting principal and operation', async t => {
  const { service } = fixture(t);
  const commands = [command, { ...command, workspaceId: 'ws_other' }, { ...command, userId: 'analyst-b' }, { ...command, operation: 'transcription' }];
  const ids = new Set();
  for (const item of commands) ids.add((await service.execute(item, async () => result)).job.id);
  assert.equal(ids.size, 4);
  assert.equal((await service.list(scope)).jobs.length, 2);
  assert.equal((await service.list({ ...scope, userId: 'analyst-b' })).jobs.length, 1);
});

test('execution results and job listings are isolated by both workspace and user', async t => {
  const { service } = fixture(t);
  const saved = await service.execute(command, async () => result);
  for (const outsider of [{ ...scope, workspaceId: 'ws_other' }, { ...scope, userId: 'analyst-b' }]) {
    await assert.rejects(service.get(outsider, saved.job.id), error => error.status === 404);
    assert.deepEqual((await service.list(outsider)).jobs, []);
  }
});

test('expired work becomes indeterminate and is never reclaimed or replayed automatically', async t => {
  const { service, advance } = fixture(t);
  const entered = deferred(); const release = deferred();
  let calls = 0;
  const running = service.execute(command, async job => { calls++; entered.resolve(job.id); await release.promise; return result; });
  const id = await entered.promise;
  advance(EXECUTION_LEASE_MS);
  const expired = await service.get(scope, id);
  assert.equal(expired.job.status, 'indeterminate');
  assert.equal(expired.job.failureCode, 'EXECUTION_LEASE_EXPIRED');
  await assert.rejects(service.execute(command, async () => { calls++; return result; }), error => error.code === 'EXECUTION_OUTCOME_UNKNOWN');
  assert.equal(calls, 1);
  release.resolve();
  await assert.rejects(running, error => error.code === 'EXECUTION_OUTCOME_UNKNOWN');
  assert.equal((await service.get(scope, id)).result, null);
});

test('a result arriving after the lease cannot become a successful late write', async t => {
  const { service, advance } = fixture(t);
  await assert.rejects(service.execute(command, async () => { advance(EXECUTION_LEASE_MS + 1); return result; }), error => error.code === 'EXECUTION_OUTCOME_UNKNOWN');
  const page = await service.list(scope);
  assert.equal(page.jobs[0].status, 'indeterminate');
  assert.equal((await service.get(scope, page.jobs[0].id)).result, null);
});

test('provider timeouts are uncertain outcomes, retain only safe codes and never auto retry', async t => {
  const { service } = fixture(t);
  for (const code of ['PROVIDER_TIMEOUT', 'TRANSCRIPTION_TIMEOUT']) {
    const item = { ...command, idempotencyKey: `timeout-${code}` };
    let calls = 0;
    await assert.rejects(service.execute(item, async () => { calls++; throw new AppError(504, code, 'private transcript and token'); }), error => error.status === 504 && error.code === code && !error.message.includes('private'));
    await assert.rejects(service.execute(item, async () => { calls++; return result; }), error => error.code === 'EXECUTION_OUTCOME_UNKNOWN');
    assert.equal(calls, 1);
  }
  for (const job of (await service.list(scope)).jobs) assert.equal(job.status, 'indeterminate');
});

test('unknown errors and invented error codes cannot leak credentials into durable records', async t => {
  const { service, db } = fixture(t);
  const secret = 'private-untrusted-upstream-text';
  for (const [i, failure] of [new Error(secret), new AppError(502, secret, secret)].entries()) {
    await assert.rejects(service.execute({ ...command, idempotencyKey: `unknown-error-${i}` }, async () => { throw failure; }), error => error.code === 'EXECUTION_OUTCOME_UNKNOWN' && !error.message.includes(secret));
  }
  assert.equal(JSON.stringify(db.sqlite.prepare('SELECT * FROM execution_jobs').all()).includes(secret), false);
  assert.ok((await service.list(scope)).jobs.every(job => job.status === 'indeterminate'));
});

test('known rejection is terminal failed and intentional retry requires a fresh key', async t => {
  const { service } = fixture(t);
  let calls = 0;
  await assert.rejects(service.execute(command, async () => { calls++; throw new AppError(422, 'PROVIDER_REFUSAL', 'Declined'); }), error => error.code === 'PROVIDER_REFUSAL');
  await assert.rejects(service.execute(command, async () => { calls++; return result; }), error => error.code === 'EXECUTION_ALREADY_FAILED');
  assert.equal(calls, 1);
  const retry = await service.execute({ ...command, idempotencyKey: 'intentional-new-attempt' }, async () => { calls++; return result; });
  assert.equal(retry.job.status, 'succeeded');
  assert.equal(calls, 2);
});

test('budget rejection is persisted without allowing the same key to consume another reservation', async t => {
  const { service } = fixture(t);
  let reservations = 0;
  await assert.rejects(service.execute(command, async () => { reservations++; throw new AppError(429, 'DAILY_BUDGET_EXHAUSTED', 'Limit reached.'); }), error => error.status === 429 && error.code === 'DAILY_BUDGET_EXHAUSTED');
  await assert.rejects(service.execute(command, async () => { reservations++; return result; }), error => error.code === 'EXECUTION_ALREADY_FAILED');
  assert.equal(reservations, 1);
});

test('invalid execution keys and scopes fail before creating a claim or invoking a provider', async t => {
  const { service, db } = fixture(t);
  let calls = 0;
  const invalid = [{ idempotencyKey: '' }, { idempotencyKey: 'x'.repeat(129) }, { idempotencyKey: 'bad/key:value' }, { requestFingerprint: 'no-hash' }, { workspaceId: '' }, { userId: '\u0000' }, { operation: 'arbitrary-network-request' }, { requestId: 'invalid request' }];
  for (const patch of invalid) await assert.rejects(service.execute({ ...command, ...patch }, async () => { calls++; return result; }), error => error.status === 400);
  assert.equal(calls, 0);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM execution_jobs').get().n, 0);
});

test('tampered durable result is rejected on both lookup and replay without another provider call', async t => {
  const { service, db } = fixture(t);
  const saved = await service.execute(command, async () => result);
  db.sqlite.prepare('UPDATE execution_jobs SET result_json = ? WHERE id = ?').run('{"tampered":true}', saved.job.id);
  await assert.rejects(service.get(scope, saved.job.id), error => error.code === 'EXECUTION_INTEGRITY_FAILED');
  let calls = 0;
  await assert.rejects(service.execute(command, async () => { calls++; return result; }), error => error.code === 'EXECUTION_INTEGRITY_FAILED');
  assert.equal(calls, 0);
});

test('storage failure before claim fails closed and prevents provider work', async t => {
  const { repository, runtime } = fixture(t);
  repository.claim = async () => { throw new Error('private database connection string'); };
  const service = new ExecutionService(repository, runtime);
  let calls = 0;
  await assert.rejects(service.execute(command, async () => { calls++; return result; }), error => error.code === 'EXECUTION_STORAGE_UNAVAILABLE' && !error.message.includes('private'));
  assert.equal(calls, 0);
});

test('a provider result is not published if durable completion fails', async t => {
  const { repository, runtime, db } = fixture(t);
  repository.complete = async () => { throw new Error('database unavailable'); };
  const service = new ExecutionService(repository, runtime);
  let calls = 0;
  await assert.rejects(service.execute(command, async () => { calls++; return result; }), error => error.code === 'EXECUTION_PERSISTENCE_FAILED' && Boolean(error.jobId));
  const row = db.sqlite.prepare('SELECT * FROM execution_jobs').get();
  assert.equal(row.status, 'indeterminate');
  assert.equal(row.result_json, null);
  await assert.rejects(service.execute(command, async () => { calls++; return result; }), error => error.code === 'EXECUTION_OUTCOME_UNKNOWN');
  assert.equal(calls, 1);
});

test('a committed result survives a lost database acknowledgement and is recovered without another call', async t => {
  const { repository, runtime } = fixture(t);
  const commit = repository.complete.bind(repository);
  repository.complete = async (...args) => { await commit(...args); throw new Error('acknowledgement lost'); };
  const service = new ExecutionService(repository, runtime);
  let calls = 0;
  await assert.rejects(service.execute(command, async () => { calls++; return result; }), error => error.code === 'EXECUTION_PERSISTENCE_FAILED');
  const replay = await service.execute(command, async () => { calls++; return result; });
  assert.equal(replay.replayed, true);
  assert.deepEqual(replay.result, result);
  assert.equal(calls, 1);
});

test('wrong claim tokens and terminal job writes cannot overwrite accepted results', async t => {
  const { service, repository, db, runtime } = fixture(t);
  const entered = deferred(); const release = deferred();
  const running = service.execute(command, async job => { entered.resolve(job.id); await release.promise; return result; });
  const id = await entered.promise;
  const now = runtime.now().toISOString();
  assert.equal(await repository.complete(scope, id, 'wrong-token', '{}', 'b'.repeat(64), now), null);
  release.resolve(); await running;
  const token = db.sqlite.prepare('SELECT claim_token FROM execution_jobs WHERE id = ?').get(id).claim_token;
  assert.equal(await repository.complete(scope, id, token, '{}', 'b'.repeat(64), now), null);
  const terminal = await repository.fail(scope, id, token, 'failed', 'PROVIDER_ERROR', now);
  assert.equal(terminal.status, 'succeeded');
  assert.deepEqual((await service.get(scope, id)).result, result);
});

test('result byte limits use encoded size and reject nonfinite or non-JSON values', async t => {
  const { service } = fixture(t);
  for (const [i, output] of [{ text: '€'.repeat(340_000) }, { notFinite: Infinity }, { date: new Date() }, { undefinedValue: undefined }].entries()) {
    await assert.rejects(service.execute({ ...command, idempotencyKey: `invalid-output-${i}` }, async () => output), error => ['EXECUTION_RESULT_TOO_LARGE', 'INVALID_EXECUTION_RESULT'].includes(error.code));
  }
  assert.ok((await service.list(scope)).jobs.every(job => job.status === 'failed' && job.outputHash === null));
});

test('keyset pagination is bounded, stable at equal timestamps, and does not duplicate jobs', async t => {
  const { service } = fixture(t);
  for (let i = 0; i < 5; i++) await service.execute({ ...command, idempotencyKey: `page-key-${i}` }, async () => result);
  const first = await service.list(scope, { limit: 2 });
  const second = await service.list(scope, { limit: 2, cursor: first.nextCursor });
  const third = await service.list(scope, { limit: 2, cursor: second.nextCursor });
  const ids = [...first.jobs, ...second.jobs, ...third.jobs].map(job => job.id);
  assert.equal(ids.length, 5);
  assert.equal(new Set(ids).size, 5);
  assert.equal(third.nextCursor, null);
  for (const limit of [0, 51, 1.2, NaN]) await assert.rejects(service.list(scope, { limit }), error => error.status === 400);
  for (const cursor of ['invalid', '2026-13-01T00:00:00.000Z~job_' + 'a'.repeat(32), '2026-02-31T00:00:00.000Z~job_' + 'a'.repeat(32)]) {
    await assert.rejects(service.list(scope, { cursor }), error => error.code === 'INVALID_EXECUTION_CURSOR' && error.status === 400);
  }
});

test('execution ledger stores source fingerprints and result JSON, not raw request/audio bytes', async t => {
  const { service, db } = fixture(t);
  await service.execute(command, async () => result);
  const columns = db.sqlite.prepare('PRAGMA table_info(execution_jobs)').all().map(row => row.name);
  assert.equal(columns.some(name => ['request_json', 'input_json', 'audio', 'audio_bytes', 'api_key'].includes(name)), false);
  const stored = db.sqlite.prepare('SELECT input_hash, result_json FROM execution_jobs').get();
  assert.equal(stored.input_hash, command.requestFingerprint);
  assert.deepEqual(JSON.parse(stored.result_json), result);
});

test('job status constraints reject contradictory durable outcomes', t => {
  const { db } = fixture(t);
  assert.throws(() => db.sqlite.prepare(`INSERT INTO execution_jobs (id, workspace_id, user_id, operation, idempotency_key, input_hash, claim_token, status, request_id, created_at, updated_at, lease_expires_at)
    VALUES (?, ?, ?, 'analysis', 'invalid-status-key', ?, 'token', 'succeeded', 'request', ?, ?, ?)`)
    .run('job_' + 'a'.repeat(32), scope.workspaceId, scope.userId, command.requestFingerprint, '2026-12-07T12:00:00.000Z', '2026-12-07T12:00:00.000Z', '2026-12-07T12:03:00.000Z'), /CHECK constraint/);
});

test('atomic user creation cap spans workspaces, includes failures and preserves existing replays', async t => {
  const { service, db, advance } = fixture(t);
  const initial = await service.execute(command, async () => result);
  let calls = 1;
  const attempts = await Promise.allSettled(Array.from({ length: EXECUTION_DAILY_USER_LIMIT + 5 }, (_, i) => service.execute({
    ...command, workspaceId: `ws_cap_${i % 2}`, idempotencyKey: `attempt-limit-${i}`,
  }, async () => { calls++; throw new AppError(429, 'DAILY_BUDGET_EXHAUSTED', 'No provider work was started.'); })));
  assert.equal(calls, EXECUTION_DAILY_USER_LIMIT);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM execution_jobs').get().n, EXECUTION_DAILY_USER_LIMIT);
  assert.equal(attempts.filter(item => item.status === 'rejected' && item.reason.code === 'EXECUTION_ATTEMPT_LIMIT').length, 6);
  const replay = await service.execute(command, async () => { throw new Error('Should replay after capacity exhaustion'); });
  assert.equal(replay.job.id, initial.job.id);
  assert.equal(replay.replayed, true);
  advance(86_400_000);
  assert.equal((await service.execute({ ...command, idempotencyKey: 'new-day-allowed' }, async () => result)).job.status, 'succeeded');
});

test('atomic global creation cap holds across concurrent distinct principals', async t => {
  const { service, db } = fixture(t);
  let calls = 0;
  const attempts = await Promise.allSettled(Array.from({ length: EXECUTION_DAILY_GLOBAL_LIMIT + 3 }, (_, i) => service.execute({
    ...command, userId: `global-cap-user-${i}`, idempotencyKey: `global-attempt-${i}`,
  }, async () => { calls++; return result; })));
  assert.equal(calls, EXECUTION_DAILY_GLOBAL_LIMIT);
  assert.equal(attempts.filter(item => item.status === 'fulfilled').length, EXECUTION_DAILY_GLOBAL_LIMIT);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM execution_jobs').get().n, EXECUTION_DAILY_GLOBAL_LIMIT);
  for (const attempt of attempts.filter(item => item.status === 'rejected')) {
    assert.equal(attempt.reason.code, 'EXECUTION_ATTEMPT_LIMIT');
    assert.equal(attempt.reason.status, 429);
    assert.equal(attempt.reason.retryAfterSeconds, 43_200);
  }
  const replay = await service.execute({ ...command, userId: 'global-cap-user-0', idempotencyKey: 'global-attempt-0' }, async () => { calls++; return result; });
  assert.equal(replay.replayed, true);
  assert.equal(calls, EXECUTION_DAILY_GLOBAL_LIMIT);
});
