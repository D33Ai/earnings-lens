import test from 'node:test';
import assert from 'node:assert/strict';
import { checkArchitecture, readArchitectureSources } from '../scripts/check-architecture.mjs';
import { fileURLToPath } from 'node:url';

const check = entries => checkArchitecture(new Map(Object.entries(entries)));

test('authored application obeys dependency and effect boundaries', () => {
  const issues = checkArchitecture(readArchitectureSources(fileURLToPath(new URL('..', import.meta.url))));
  assert.deepEqual(issues, []);
});

test('core forbids server imports, type-only shortcuts, re-exports and computed loading', () => {
  const issues = check({ 'src/core/leak.ts': `
    import type { Key } from '../server/config.ts';
    export * from '@/src/infrastructure/d1/repository';
    const extra = import('../server/agents.ts');
    const unsafe = import(moduleName);
    type Other = import('../server/storage.ts').Other;
  ` });
  assert.equal(issues.filter(issue => issue.rule === 'DEPENDENCY_DIRECTION').length, 4);
  assert.equal(issues.filter(issue => issue.rule === 'STATIC_IMPORT_REQUIRED').length, 1);
});

test('pure layers allow explicit date parsing and deterministic hashing but reject sampled time/randomness', () => {
  assert.deepEqual(check({ 'src/core/valid.ts': `
    const date = new Date('2025-01-01');
    const parsed = Date.parse('2025-01-01');
    const hash = crypto.subtle.digest('SHA-256', new Uint8Array());
  ` }), []);
  const issues = check({ 'src/domain/policy.ts': `
    const now = Date.now(); const current = new Date();
    const dice = Math.random(); const id = crypto.randomUUID();
  ` });
  assert.equal(issues.filter(issue => issue.rule === 'DETERMINISTIC_DOMAIN').length, 4);
});

test('application cannot bypass ports using conditional fetch, environment or raw SQL', () => {
  const issues = check({ 'src/application/unsafe.ts': `
    if (enabled) await globalThis['fetch']('https://example.test');
    const key = process.env.SECRET;
    database.prepare('SELECT * FROM workspace_memberships');
    type Database = D1Database;
    const raw = sql\`SELECT * FROM records\`;
  ` });
  assert.ok(issues.length >= 5);
  assert.ok(issues.every(issue => issue.rule === 'SIDE_EFFECT_BOUNDARY'));
});

test('application accepts abstract ports and dependency injection', () => {
  assert.deepEqual(check({
    'src/application/valid.ts': `import type { Principal } from '../domain/principal.ts';
      interface Repository { load(id: string): Promise<unknown> }
      export async function run(repository: Repository, principal: Principal) { return repository.load(principal.id); }`,
    'src/domain/principal.ts': 'export interface Principal { id: string }',
  }), []);
});

test('browser boundary detects a transitive shared barrel and server type imports', () => {
  const issues = check({
    'components/example.tsx': `"use client"; import { helper } from '../lib/shared'; import type { Secret } from '../src/server/config';`,
    'lib/shared.ts': `export { helper } from '../src/infrastructure/provider';`,
    'src/infrastructure/provider.ts': 'export const helper = () => null;',
  });
  assert.equal(issues.filter(issue => issue.rule === 'BROWSER_SERVER_BOUNDARY').length, 2);
});

test('HTTP adapters may compose infrastructure while client components may use the financial core', () => {
  assert.deepEqual(check({
    'app/api/runs/route.ts': `import { handleApi } from '@/src/server/handlers';`,
    'components/example.tsx': `"use client"; import { value } from '@/src/core/value';`,
    'src/core/value.ts': 'export const value = (input: bigint) => input * 2n;',
    'src/server/handlers.ts': `import { repository } from '../infrastructure/repository';`,
  }), []);
});
