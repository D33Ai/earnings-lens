import test from 'node:test';
import assert from 'node:assert/strict';
import { handleApi } from '../src/server/handlers.ts';
import { testDatabase } from './helpers/d1.mjs';

const financials = { company: 'API Example', ticker: 'API', currency: 'USD', periodEnd: '2025-12-31', revenue: '100', ebit: '20', netIncome: '15', depreciationAmortization: '4', capitalExpenditures: '6', operatingCashFlow: '20', cashAndInvestments: '10', totalDebt: '5', dilutedShares: '10' };
const assumptions = { revenueGrowth: ['0.08','0.07','0.06','0.05','0.04'], operatingMargin: '0.20', taxRate: '0.25', daToRevenue: '0.04', capexToRevenue: '0.06', nwcToRevenue: '0.10', wacc: '0.10', terminalGrowth: '0.02', terminalRoic: '0.12', evEbitdaMultiple: '10', peMultiple: '15' };
const transcript = { company: financials.company, ticker: financials.ticker, segments: [{ id: 's1', speaker: 'CFO', text: 'Demand grew this quarter, but the backlog may not convert to revenue.' }] };
const extraction = { summary: 'Fixture draft.', insights: [{ id: 'i1', category: 'growth', direction: 'positive', title: 'Management reports demand growth', interpretation: 'Management reported demand growth; revenue conversion remains uncertain.', evidence: [{ segmentId: 's1', quote: 'Demand grew this quarter' }] }], questions: ['How much backlog is cancelable?'] };
const review = { reviews: [{ insightId: 'i1', status: 'qualified', reason: 'The same passage cautions that backlog may not convert to revenue.' }] };
const input = { financials, assumptions };

function request(path, { body, actor = 'owner', workspace, headers = {}, method } = {}) {
  return new Request(`https://research.example${path}`, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: {
      ...(body === undefined ? {} : { Origin: 'https://research.example', 'Content-Type': 'application/json' }),
      ...(actor === null ? {} : { 'oai-authenticated-user-id': actor }),
      ...(workspace ? { 'X-Workspace-ID': workspace } : {}),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

function controlledProvider() {
  const calls = [];
  return { calls, async run(command) {
    calls.push(command);
    return { output: command.role === 'evidence_analyst' ? structuredClone(extraction) : structuredClone(review), responseId: `fixture-response-${calls.length}`, model: 'explicit-test-fixture', usage: { input_tokens: 10, output_tokens: 10 } };
  } };
}

async function fixture(t, { configured = true, provider = controlledProvider() } = {}) {
  const db = testDatabase(); t.after(() => db.close());
  const events = [];
  const env = { DB: db, ...(configured ? { OPENAI_API_KEY: 'test-placeholder-never-sent' } : {}) };
  const dependencies = { log: event => events.push(event), agentProvider: provider };
  async function api(path, options = {}) {
    const response = await handleApi(request(path, options), env, dependencies);
    const body = await response.json();
    return { response, body, status: response.status };
  }
  const created = await api('/api/workspaces', { body: { name: 'HTTP research team' } });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const workspace = created.body.workspace.id;
  return { db, env, events, dependencies, provider, api, workspace };
}

async function grant(api, workspace, userId, role) {
  const result = await api('/api/members', { workspace, body: { userId, role } });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  return result.body;
}

function budgetRows(db) { return db.sqlite.prepare('SELECT bucket_key,usage_count FROM usage_budgets ORDER BY bucket_key').all(); }

test('HTTP routes execute independent research approval through workspace membership, save and release', async t => {
  const { api, workspace } = await fixture(t);
  await grant(api, workspace, 'reviewer', 'reviewer');
  await grant(api, workspace, 'viewer', 'viewer');
  const members = await api('/api/members', { workspace });
  assert.deepEqual(members.body.members.map(member => member.userId).sort(), ['owner', 'reviewer', 'viewer']);
  const save = await api('/api/runs', { workspace, body: { ...input, ownerId: 'forged-owner', role: 'owner', workspaceId: 'forged-workspace', valuation: { fairValuePerShare: '999999' }, inputApproval: { status: 'approved' } } });
  assert.equal(save.status, 201, JSON.stringify(save.body));
  assert.equal(save.body.workspaceId, workspace);
  assert.equal(save.body.governance.authorId, 'owner');
  assert.equal(save.body.governance.state, 'draft');
  const runId = save.body.id;
  const submit = await api('/api/governance', { workspace, body: { runId, action: 'submit', expectedVersion: 1 } });
  assert.equal(submit.status, 200);
  assert.equal(submit.body.governance.state, 'in_review');
  const selfApproval = await api('/api/governance', { workspace, body: { runId, action: 'approve', expectedVersion: 2, userId: 'reviewer' } });
  assert.equal(selfApproval.status, 403);
  assert.equal(selfApproval.body.error.code, 'INDEPENDENT_REVIEW_REQUIRED');
  const approval = await api('/api/governance', { workspace, actor: 'reviewer', body: { runId, action: 'approve', expectedVersion: 2, note: 'Source reconciliation and assumptions independently reviewed.' } });
  assert.equal(approval.status, 200, JSON.stringify(approval.body));
  assert.equal(approval.body.governance.approvedContentHash, save.body.contentHash);
  const reviewerRelease = await api('/api/governance', { workspace, actor: 'reviewer', body: { runId, action: 'release', expectedVersion: 3, role: 'owner' } });
  assert.equal(reviewerRelease.status, 403);
  const release = await api('/api/governance', { workspace, body: { runId, action: 'release', expectedVersion: 3 } });
  assert.equal(release.status, 200);
  assert.equal(release.body.governance.state, 'released');
  const read = await api(`/api/runs?id=${runId}`, { workspace, actor: 'viewer' });
  assert.equal(read.status, 200);
  assert.equal(read.body.integrityVerified, true);
  assert.equal(read.body.contentHash, save.body.contentHash);
  assert.equal(read.body.snapshot.inputApproval.status, 'analyst_submitted');
  assert.notEqual(read.body.snapshot.valuation.fairValuePerShare, '999999');
  const audit = await api('/api/audit', { workspace, actor: 'viewer' });
  assert.equal(audit.status, 200);
  assert.deepEqual(audit.body.events.filter(event => event.targetId === runId).map(event => event.action).sort(), ['research_approve', 'research_created', 'research_release', 'research_submit']);
});

test('HTTP authorization ignores body role claims and enforces membership revocation', async t => {
  const { api, workspace, provider, db } = await fixture(t);
  await grant(api, workspace, 'viewer', 'viewer');
  const save = await api('/api/runs', { workspace, body: input });
  for (const attempt of [
    ['/api/runs', { ...input, role: 'owner', userId: 'owner' }],
    ['/api/members', { userId: 'intruder', role: 'reviewer', ownerId: 'owner' }],
    ['/api/analyze', { ...transcript, role: 'owner' }],
  ]) {
    const result = await api(attempt[0], { workspace, actor: 'viewer', body: attempt[1], headers: { 'Idempotency-Key': 'viewer-attempt-001' } });
    assert.equal(result.status, 403, JSON.stringify(result.body));
    assert.equal(result.body.error.code, 'PERMISSION_DENIED');
  }
  assert.equal(provider.calls.length, 0);
  assert.equal(budgetRows(db).length, 0);
  const outsider = await api(`/api/runs?id=${save.body.id}`, { workspace, actor: 'outsider' });
  assert.equal(outsider.status, 404);
  const unauthenticated = await api('/api/workspaces', { actor: null });
  assert.equal(unauthenticated.status, 401);
  const revoke = await grant(api, workspace, 'viewer', null);
  assert.equal(revoke.active, false);
  const revoked = await api(`/api/runs?id=${save.body.id}`, { workspace, actor: 'viewer' });
  assert.equal(revoked.status, 404);
  assert.equal(revoked.body.error.code, 'WORKSPACE_NOT_FOUND');
});

test('request IDs and security headers cover success and failure without logging submitted identity or text', async t => {
  const { api, workspace, events } = await fixture(t);
  const result = await api('/api/runs', { workspace, actor: 'private-subject-must-not-be-logged', body: { privateText: 'sensitive-call-text' }, headers: { 'X-Request-ID': 'client-spoofed-id' } });
  assert.equal(result.status, 404);
  const requestId = result.response.headers.get('x-request-id');
  assert.match(requestId, /^[a-f0-9-]{36}$/);
  assert.notEqual(requestId, 'client-spoofed-id');
  assert.equal(result.body.error.requestId, requestId);
  for (const [header, value] of [['x-api-version', '2.0.0'], ['cache-control', 'no-store'], ['x-content-type-options', 'nosniff'], ['referrer-policy', 'same-origin']]) assert.equal(result.response.headers.get(header), value);
  assert.equal(result.response.headers.get('content-security-policy'), "default-src 'none'; frame-ancestors 'none'");
  assert.match(result.response.headers.get('server-timing'), /^app;dur=/);
  const unknown = await api('/api/private-sensitive-path?token=do-not-log', { actor: null });
  assert.equal(unknown.status, 404);
  assert.equal(events.at(-1).route, 'unmatched');
  const encodedEvents = JSON.stringify(events);
  for (const secret of ['private-subject-must-not-be-logged', 'sensitive-call-text', 'private-sensitive-path', 'do-not-log', 'client-spoofed-id']) assert.equal(encodedEvents.includes(secret), false);
  const success = await api('/api/health', { actor: null });
  assert.equal(success.status, 200);
  assert.equal(success.response.headers.get('x-api-version'), '2.0.0');
  const telemetryFailure = await handleApi(request('/api/health', { actor: null }), {}, { log() { throw new Error('logger unavailable'); } });
  assert.equal(telemetryFailure.status, 200);
});

test('readiness checks migrated database structure and truthfully distinguishes key configuration', async t => {
  const db = testDatabase(); t.after(() => db.close());
  const check = async env => {
    const response = await handleApi(request('/api/ready', { actor: null }), env, { log() {} });
    return { status: response.status, body: await response.json() };
  };
  const missing = await check({});
  assert.equal(missing.status, 503);
  assert.equal(missing.body.database, 'unavailable');
  assert.equal(missing.body.deterministicEngine, 'available');
  const ready = await check({ DB: db });
  assert.equal(ready.status, 200);
  assert.equal(ready.body.ai, 'unconfigured');
  assert.equal(ready.body.providerVerification, 'configuration_only');
  const configured = await check({ DB: db, OPENAI_API_KEY: 'test-placeholder-never-sent' });
  assert.equal(configured.body.ai, 'configured');
  assert.equal(configured.body.providerVerification, 'configuration_only');
  db.sqlite.exec('DROP TABLE research_governance');
  const incomplete = await check({ DB: db });
  assert.equal(incomplete.status, 503);
  assert.equal(JSON.stringify(incomplete.body).includes('research_governance'), false);
});

test('analysis idempotency returns the persisted two-agent output without repeating calls or budgets', async t => {
  const { api, workspace, provider, db } = await fixture(t);
  const options = { workspace, body: transcript, headers: { 'Idempotency-Key': 'analysis-replay-001' } };
  const first = await api('/api/analyze', options);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(provider.calls.length, 2);
  assert.deepEqual(provider.calls.map(call => call.role), ['evidence_analyst', 'skeptical_reviewer']);
  assert.equal(first.body.execution.status, 'succeeded');
  assert.equal(first.body.execution.replayed, false);
  assert.equal(first.body.financialMutation, false);
  const reserved = budgetRows(db);
  assert.equal(reserved.length, 3);
  assert.ok(reserved.every(row => row.usage_count === 2));
  const repeated = await api('/api/analyze', options);
  assert.equal(repeated.status, 200);
  assert.equal(repeated.body.execution.id, first.body.execution.id);
  assert.equal(repeated.body.execution.replayed, true);
  assert.deepEqual(repeated.body.analysis, first.body.analysis);
  assert.deepEqual(repeated.body.provenance, first.body.provenance);
  assert.equal(provider.calls.length, 2);
  assert.deepEqual(budgetRows(db), reserved);
  const conflict = await api('/api/analyze', { ...options, body: { ...transcript, segments: [{ ...transcript.segments[0], text: `${transcript.segments[0].text} Additional disclosure.` }] } });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.error.code, 'IDEMPOTENCY_CONFLICT');
  assert.equal(conflict.body.error.jobId, first.body.execution.id);
  assert.equal(provider.calls.length, 2);
  assert.deepEqual(budgetRows(db), reserved);
  assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM execution_jobs').get().n, 1);
  const recovered = await api(`/api/jobs?id=${first.body.execution.id}`, { workspace });
  assert.equal(recovered.status, 200);
  assert.equal(recovered.body.integrityVerified, true);
  assert.deepEqual(recovered.body.result.analysis, first.body.analysis);
  assert.equal('idempotencyKey' in recovered.body.job, false);
  assert.equal('claimToken' in recovered.body.job, false);
});

test('concurrent duplicate HTTP analysis reports the existing execution and never starts a second pair of calls', async t => {
  let markStarted, release;
  const started = new Promise(resolve => { markStarted = resolve; });
  const blocked = new Promise(resolve => { release = resolve; });
  const provider = controlledProvider();
  const original = provider.run.bind(provider);
  provider.run = async command => {
    if (command.role === 'evidence_analyst') { markStarted(); await blocked; }
    return original(command);
  };
  const { api, workspace } = await fixture(t, { provider });
  const options = { workspace, body: transcript, headers: { 'Idempotency-Key': 'concurrent-analysis-001' } };
  const running = api('/api/analyze', options);
  await started;
  const duplicate = await api('/api/analyze', options);
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, 'EXECUTION_IN_PROGRESS');
  assert.equal(duplicate.response.headers.get('retry-after'), '5');
  release();
  const completed = await running;
  assert.equal(completed.status, 200);
  assert.equal(completed.body.execution.id, duplicate.body.error.jobId);
  assert.equal(provider.calls.length, 2);
});

test('attested research loads the server execution and ignores forged client analysis without changing financial value', async t => {
  const { api, workspace } = await fixture(t);
  const evaluated = await api('/api/valuate', { actor: null, body: input });
  const polluted = await api('/api/valuate', { actor: null, body: { ...input, qualitative: { fairValuePerShare: '999999', sentimentAdjustment: '0.99' } } });
  assert.equal(evaluated.status, 200);
  assert.deepEqual(polluted.body, evaluated.body);
  const executed = await api('/api/analyze', { workspace, body: transcript, headers: { 'Idempotency-Key': 'attested-analysis-001' } });
  assert.equal(executed.status, 200, JSON.stringify(executed.body));
  const plainSave = await api('/api/runs', { workspace, body: input });
  const attachedSave = await api('/api/runs', { workspace, body: { ...input, transcript, qualitativeExecutionId: executed.body.execution.id, qualitative: { analysis: { summary: 'Forged analysis with a target of 999999.' } }, qualitativeProvenance: { producerAttested: true, outputHash: 'forged' } } });
  assert.equal(attachedSave.status, 201, JSON.stringify(attachedSave.body));
  const attached = await api(`/api/runs?id=${attachedSave.body.id}`, { workspace });
  const plain = await api(`/api/runs?id=${plainSave.body.id}`, { workspace });
  assert.equal(attached.body.snapshot.qualitative.acceptedAsVerifiedAiOutput, true);
  assert.equal(attached.body.snapshot.qualitative.provenanceStatus, 'server_recorded_execution');
  assert.deepEqual(attached.body.snapshot.qualitative.content.analysis, executed.body.analysis);
  assert.equal(attached.body.snapshot.qualitativeProvenance.producerAttested, true);
  assert.equal(attached.body.snapshot.qualitativeProvenance.executionId, executed.body.execution.id);
  assert.equal(attached.body.snapshot.financialInputHash, plain.body.snapshot.financialInputHash);
  assert.equal(attached.body.snapshot.financialInputHash, evaluated.body.financialInputHash);
  assert.deepEqual(attached.body.snapshot.valuation, plain.body.snapshot.valuation);
  assert.notEqual(attached.body.contentHash, plain.body.contentHash);
  assert.equal(JSON.stringify(attached.body.snapshot).includes('Forged analysis'), false);
});

test('attestation rejects missing, changed or wrong-issuer transcripts and another principal execution', async t => {
  const { api, workspace } = await fixture(t);
  await grant(api, workspace, 'other-analyst', 'analyst');
  const executed = await api('/api/analyze', { workspace, body: transcript, headers: { 'Idempotency-Key': 'provenance-check-001' } });
  assert.equal(executed.status, 200, JSON.stringify(executed.body));
  const jobId = executed.body.execution.id;
  const base = { ...input, qualitativeExecutionId: jobId };
  for (const [extra, code] of [
    [{}, 'MISSING_PROVENANCE_ATTACHMENTS'],
    [{ transcript: { ...transcript, segments: [{ ...transcript.segments[0], text: 'The current transcript was changed after analysis.' }] } }, 'TRANSCRIPT_HASH_MISMATCH'],
    [{ transcript: { ...transcript, ticker: 'OTHER' } }, 'TRANSCRIPT_ISSUER_MISMATCH'],
  ]) {
    const result = await api('/api/runs', { workspace, body: { ...base, ...extra } });
    assert.equal(result.status, 422, JSON.stringify(result.body));
    assert.equal(result.body.error.code, code);
  }
  const otherRead = await api(`/api/jobs?id=${jobId}`, { workspace, actor: 'other-analyst' });
  assert.equal(otherRead.status, 404);
  assert.equal(otherRead.body.error.code, 'EXECUTION_NOT_FOUND');
  const otherAttach = await api('/api/runs', { workspace, actor: 'other-analyst', body: { ...base, transcript } });
  assert.equal(otherAttach.status, 404);
  const list = await api('/api/jobs', { workspace, actor: 'other-analyst' });
  assert.deepEqual(list.body.jobs, []);
});

test('missing configuration and missing idempotency keys fail before paid calls or reservations', async t => {
  const { api, workspace, db, provider } = await fixture(t, { configured: false });
  const missing = await api('/api/analyze', { workspace, body: transcript, headers: { 'Idempotency-Key': 'not-configured-001' } });
  assert.equal(missing.status, 503);
  assert.equal(missing.body.error.code, 'AI_NOT_CONFIGURED');
  assert.equal(provider.calls.length, 0);
  assert.equal(budgetRows(db).length, 0);
  assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM execution_jobs').get().n, 0);
  const noKeyHeader = await handleApi(request('/api/analyze', { workspace, body: transcript }), { DB: db, OPENAI_API_KEY: 'test-placeholder-never-sent' }, { log() {}, agentProvider: provider });
  assert.equal(noKeyHeader.status, 400);
  assert.equal((await noKeyHeader.json()).error.code, 'IDEMPOTENCY_KEY_REQUIRED');
  assert.equal(budgetRows(db).length, 0);
  assert.equal(provider.calls.length, 0);
  const noDatabase = await handleApi(request('/api/analyze', { body: transcript, headers: { 'Idempotency-Key': 'no-database-001' } }), { OPENAI_API_KEY: 'test-placeholder-never-sent' }, { log() {}, agentProvider: provider });
  assert.equal(noDatabase.status, 503);
  assert.equal((await noDatabase.json()).error.code, 'STORAGE_NOT_CONFIGURED');
});

test('an exhausted caller cannot drain team budgets, and completed executions still replay after exhaustion', async t => {
  const { api, workspace, provider, db } = await fixture(t);
  let firstId;
  for (let index = 0; index < 6; index++) {
    const result = await api('/api/analyze', { workspace, body: transcript, headers: { 'Idempotency-Key': `budget-analysis-${index}` } });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    if (index === 0) firstId = result.body.execution.id;
  }
  assert.equal(provider.calls.length, 12);
  const exhausted = budgetRows(db);
  assert.ok(exhausted.every(row => row.usage_count === 12));
  const rejected = await api('/api/analyze', { workspace, body: transcript, headers: { 'Idempotency-Key': 'budget-analysis-overflow' } });
  assert.equal(rejected.status, 429);
  assert.equal(rejected.body.error.code, 'DAILY_BUDGET_EXHAUSTED');
  assert.equal(provider.calls.length, 12);
  assert.deepEqual(budgetRows(db), exhausted);
  const failed = await api(`/api/jobs?id=${rejected.body.error.jobId}`, { workspace });
  assert.equal(failed.status, 200);
  assert.equal(failed.body.job.status, 'failed');
  assert.equal(failed.body.job.failureCode, 'DAILY_BUDGET_EXHAUSTED');
  const replay = await api('/api/analyze', { workspace, body: transcript, headers: { 'Idempotency-Key': 'budget-analysis-0' } });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.execution.id, firstId);
  assert.equal(replay.body.execution.replayed, true);
  assert.equal(provider.calls.length, 12);
  assert.deepEqual(budgetRows(db), exhausted);
});
