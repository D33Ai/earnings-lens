import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiRequestError, describeApiError, requestJson } from '../src/client/api.ts';

test('browser API transport rejects external and ambiguous route URLs before fetch', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls++; return Response.json({}); });
  for (const path of ['https://attacker.test/api/runs', '//attacker.test/api/runs', '/api/../secret', '/api/runs#fragment', '/api/runs/../../']) {
    await assert.rejects(requestJson(path), error => error.code === 'INVALID_API_ROUTE');
  }
  assert.equal(calls, 0);
});

test('browser API transport fixes credential and redirect policy and sends JSON correctly', async t => {
  let captured;
  t.mock.method(globalThis, 'fetch', async (path, options) => { captured = { path, options }; return Response.json({ saved: true }); });
  const data = await requestJson('/api/runs', { method: 'POST', credentials: 'include', redirect: 'follow', cache: 'force-cache', headers: { 'X-Workspace-ID': 'ws_fixture' }, body: '{"notes":"example"}' });
  assert.deepEqual(data, { saved: true });
  assert.equal(captured.options.credentials, 'same-origin');
  assert.equal(captured.options.redirect, 'error');
  assert.equal(captured.options.cache, 'no-store');
  assert.equal(captured.options.headers.get('Content-Type'), 'application/json');
  assert.equal(captured.options.headers.get('X-Workspace-ID'), 'ws_fixture');
});

test('browser API failures retain safe correlation and execution recovery metadata', async t => {
  const jobId = 'job_' + 'a'.repeat(32);
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: { code: 'EXECUTION_IN_PROGRESS', message: 'Request already running.', requestId: 'request-123', jobId } }, { status: 409, headers: { 'Retry-After': '5' } }));
  await assert.rejects(requestJson('/api/analyze', { method: 'POST', body: '{}' }), error => {
    assert.ok(error instanceof ApiRequestError);
    assert.equal(error.status, 409); assert.equal(error.code, 'EXECUTION_IN_PROGRESS');
    assert.equal(error.jobId, jobId); assert.equal(error.retryAfterSeconds, 5);
    assert.match(describeApiError(error), /request-123/);
    return true;
  });
});

test('browser network loss never automatically retries a possibly paid operation', async t => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => { calls++; throw new Error('private network diagnostic'); });
  await assert.rejects(requestJson('/api/analyze', { method: 'POST', body: '{}' }), error => error.code === 'NETWORK_ERROR' && /could not be confirmed/.test(error.message) && !error.message.includes('private'));
  assert.equal(calls, 1);
});

test('browser API rejects unreadable responses without claiming an operation failed before execution', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('<html>sign-in</html>', { status: 200, headers: { 'X-Request-ID': 'request-abc' } }));
  await assert.rejects(requestJson('/api/analyze', { method: 'POST', body: '{}' }), error => error.code === 'INVALID_API_RESPONSE' && error.requestId === 'request-abc' && /history/.test(error.message));
});
