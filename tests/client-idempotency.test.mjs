import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareLiveRequest, finishLiveRequest, resetLiveRequest } from '../src/client/live-request.ts';

function memory() {
  const values = new Map();
  return { values, getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) };
}

test('a pending client attempt survives reload and never persists transcript text', async () => {
  const storage = memory();
  const payload = { transcript: 'Private earnings call words', model: 'fixture' };
  const first = await prepareLiveRequest('ws-test', 'analysis', payload, storage);
  const reloaded = await prepareLiveRequest('ws-test', 'analysis', structuredClone(payload), storage);
  assert.equal(first.key, reloaded.key);
  assert.ok(![...storage.values.values()].join('').includes(payload.transcript));
  assert.match(first.fingerprint, /^[a-f0-9]{64}$/);
});

test('workspace, operation and changed model or source isolate client retry keys', async () => {
  const storage = memory();
  const first = await prepareLiveRequest('workspace-a', 'analysis', { source: 'one', model: 'a' }, storage);
  const other = await prepareLiveRequest('workspace-b', 'analysis', { source: 'one', model: 'a' }, storage);
  const audio = await prepareLiveRequest('workspace-a', 'transcription', { source: 'one', model: 'a' }, storage);
  const changed = await prepareLiveRequest('workspace-a', 'analysis', { source: 'one', model: 'b' }, storage);
  assert.equal(new Set([first.key, other.key, audio.key, changed.key]).size, 4);
  finishLiveRequest(first, storage);
  assert.equal((await prepareLiveRequest('workspace-a', 'analysis', { source: 'one', model: 'b' }, storage)).key, changed.key);
});

test('success or an explicit new-attempt action releases its client retry key', async () => {
  const storage = memory();
  const first = await prepareLiveRequest('ws-test', 'analysis', 'source', storage);
  finishLiveRequest(first, storage);
  const next = await prepareLiveRequest('ws-test', 'analysis', 'source', storage);
  assert.notEqual(next.key, first.key);
  resetLiveRequest('ws-test', 'analysis', storage);
  assert.notEqual((await prepareLiveRequest('ws-test', 'analysis', 'source', storage)).key, next.key);
});

test('corrupt or blocked client storage cannot forge a key or prevent an explicit request', async () => {
  const storage = memory();
  storage.setItem('earnings-lens:pending:ws-test:analysis', '{bad');
  assert.match((await prepareLiveRequest('ws-test', 'analysis', 'source', storage)).key, /^[a-f0-9-]{36}$/);
  const blocked = { getItem() { throw new Error('disabled'); }, setItem() { throw new Error('disabled'); }, removeItem() { throw new Error('disabled'); } };
  const request = await prepareLiveRequest('ws-test', 'analysis', 'source', blocked);
  assert.match(request.key, /^[a-f0-9-]{36}$/);
  assert.equal((await prepareLiveRequest('ws-test', 'analysis', 'source', blocked)).key, request.key);
  assert.doesNotThrow(() => finishLiveRequest(request, blocked));
});
