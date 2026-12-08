import test from 'node:test';
import assert from 'node:assert/strict';
import { testDatabase } from './helpers/d1.mjs';
import { ResearchService } from '../src/application/research-service.ts';
import { D1ResearchRepository } from '../src/infrastructure/d1/research-repository.ts';
import { assertPermission } from '../src/domain/access.ts';
import { saveResearchRun } from '../src/server/storage.ts';

const financials = { company: 'Governance Example', ticker: 'GOV', currency: 'USD', periodEnd: '2025-12-31', revenue: '100', ebit: '20', netIncome: '15', depreciationAmortization: '4', capitalExpenditures: '6', operatingCashFlow: '20', cashAndInvestments: '10', totalDebt: '5', dilutedShares: '10' };
const assumptions = { revenueGrowth: ['0.08','0.07','0.06','0.05','0.04'], operatingMargin: '0.20', taxRate: '0.25', daToRevenue: '0.04', capexToRevenue: '0.06', nwcToRevenue: '0.10', wacc: '0.10', terminalGrowth: '0.02', terminalRoic: '0.12', evEbitdaMultiple: '10', peMultiple: '15' };
const snapshot = { financials, assumptions, notes: 'Source review in progress.' };

async function fixture(t) {
  const db = testDatabase(); t.after(() => db.close());
  const repo = new D1ResearchRepository(db);
  const service = new ResearchService(repo);
  const workspace = await service.createWorkspace('owner', 'Research team');
  return { db, repo, service, workspace };
}

test('personal provisioning adopts only unmapped legacy records without changing their bytes or hashes', async t => {
  const db = testDatabase(); t.after(() => db.close());
  const legacy = await saveResearchRun(db, 'owner', { financials, modelVersion: 'legacy', financialInputHash: 'historical-input', valuation: { fairValuePerShare: '10' } });
  await saveResearchRun(db, 'other-owner', { financials, modelVersion: 'legacy', financialInputHash: 'historical-input', valuation: { fairValuePerShare: '10' } });
  const before = db.sqlite.prepare('SELECT * FROM research_runs WHERE id=?').get(legacy.id);
  const service = new ResearchService(new D1ResearchRepository(db));
  const access = await service.resolveWorkspace('owner');
  const repeated = await service.resolveWorkspace('owner');
  assert.equal(access.id, repeated.id);
  assert.equal(access.personal, true);
  const page = await service.listRuns('owner', access.id);
  assert.deepEqual(page.items.map(run => run.id), [legacy.id]);
  assert.equal(page.items[0].governance.state, 'draft');
  assert.equal((await service.getRun('owner', access.id, legacy.id)).contentHash, legacy.contentHash);
  assert.deepEqual(db.sqlite.prepare('SELECT * FROM research_runs WHERE id=?').get(legacy.id), before);
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM workspace_audit_events WHERE action='legacy_record_adopted'").get().n, 1);
});

test('workspace lookup and every record query deny a nonmember and a different workspace', async t => {
  const { service, workspace } = await fixture(t);
  const saved = await service.saveRun('owner', workspace.id, snapshot);
  await assert.rejects(service.resolveWorkspace('stranger', workspace.id), error => error.code === 'WORKSPACE_NOT_FOUND');
  await assert.rejects(service.getRun('stranger', workspace.id, saved.id), error => error.status === 404);
  const other = await service.createWorkspace('owner', 'Other team');
  await assert.rejects(service.getRun('owner', other.id, saved.id), error => error.code === 'RUN_NOT_FOUND');
  assert.equal((await service.listRuns('owner', other.id)).items.length, 0);
  assert.equal((await service.listAudit('owner', other.id)).items.some(event => event.targetId === saved.id), false);
});

test('an owner can grant scoped roles; viewers cannot write, invoke agents or manage members', async t => {
  const { service, workspace } = await fixture(t);
  await service.setMember('owner', workspace.id, { userId: 'viewer', role: 'viewer' });
  const access = await service.resolveWorkspace('viewer', workspace.id);
  assertPermission(access, 'research:read');
  assert.throws(() => assertPermission({ ...access, permissions: ['evidence:run'] }, 'evidence:run'), error => error.code === 'PERMISSION_DENIED');
  await assert.rejects(service.saveRun('viewer', workspace.id, snapshot), error => error.code === 'PERMISSION_DENIED');
  await assert.rejects(service.setMember('viewer', workspace.id, { userId: 'attacker', role: 'reviewer' }), error => error.code === 'PERMISSION_DENIED');
  await assert.rejects(service.listMembers('viewer', workspace.id), error => error.code === 'PERMISSION_DENIED');
  await assert.rejects(service.setMember('owner', workspace.id, { userId: 'owner', role: null }), error => error.code === 'OWNER_MEMBERSHIP_IMMUTABLE');
  await assert.rejects(service.setMember('owner', workspace.id, { userId: 'attacker', role: 'owner' }), error => error.code === 'INVALID_MEMBER_ROLE');
});

test('workspace snapshots are recalculated and duplicate saves never reset a workflow', async t => {
  const { service, workspace, db } = await fixture(t);
  const first = await service.saveRun('owner', workspace.id, { ...snapshot, valuation: { fairValuePerShare: '999999' } });
  const record = await service.getRun('owner', workspace.id, first.id);
  assert.notEqual(record.snapshot.valuation.fairValuePerShare, '999999');
  await service.transition('owner', workspace.id, { runId: first.id, action: 'submit', expectedVersion: 1 });
  const duplicate = await service.saveRun('owner', workspace.id, snapshot);
  assert.equal(duplicate.id, first.id);
  assert.equal(duplicate.duplicate, true);
  assert.equal(duplicate.governance.state, 'in_review');
  assert.equal(duplicate.governance.version, 2);
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM workspace_audit_events WHERE action='research_created'").get().n, 1);
});

test('independent approval and owner release bind the exact immutable content hash', async t => {
  const { service, workspace } = await fixture(t);
  await service.setMember('owner', workspace.id, { userId: 'reviewer', role: 'reviewer' });
  const saved = await service.saveRun('owner', workspace.id, snapshot);
  const submitted = await service.transition('owner', workspace.id, { runId: saved.id, action: 'submit', expectedVersion: 1 });
  await assert.rejects(service.transition('owner', workspace.id, { runId: saved.id, action: 'approve', expectedVersion: submitted.version }), error => error.code === 'INDEPENDENT_REVIEW_REQUIRED');
  const approved = await service.transition('reviewer', workspace.id, { runId: saved.id, action: 'approve', expectedVersion: submitted.version, note: 'Reconciled facts and reviewed assumptions.' });
  assert.equal(approved.state, 'approved');
  assert.equal(approved.approvedContentHash, saved.contentHash);
  assert.equal(approved.reviewedBy, 'reviewer');
  await assert.rejects(service.transition('reviewer', workspace.id, { runId: saved.id, action: 'release', expectedVersion: approved.version }), error => error.code === 'PERMISSION_DENIED');
  const released = await service.transition('owner', workspace.id, { runId: saved.id, action: 'release', expectedVersion: approved.version });
  assert.equal(released.state, 'released');
  assert.equal(released.version, 4);
  assert.equal((await service.getRun('owner', workspace.id, saved.id)).contentHash, saved.contentHash);
  await assert.rejects(service.transition('owner', workspace.id, { runId: saved.id, action: 'submit', expectedVersion: released.version }), error => error.code === 'INVALID_RESEARCH_TRANSITION');
});

test('changing an author to reviewer cannot circumvent independent review', async t => {
  const { service, workspace } = await fixture(t);
  await service.setMember('owner', workspace.id, { userId: 'analyst', role: 'analyst' });
  const saved = await service.saveRun('analyst', workspace.id, snapshot);
  await service.transition('analyst', workspace.id, { runId: saved.id, action: 'submit', expectedVersion: 1 });
  await service.setMember('owner', workspace.id, { userId: 'analyst', role: 'reviewer' });
  await assert.rejects(service.transition('analyst', workspace.id, { runId: saved.id, action: 'approve', expectedVersion: 2 }), error => error.code === 'INDEPENDENT_REVIEW_REQUIRED');
  const approved = await service.transition('owner', workspace.id, { runId: saved.id, action: 'approve', expectedVersion: 2 });
  assert.equal(approved.reviewedBy, 'owner');
});

test('rejection requires an explanation and a corrected immutable revision', async t => {
  const { service, workspace } = await fixture(t);
  await service.setMember('owner', workspace.id, { userId: 'reviewer', role: 'reviewer' });
  const saved = await service.saveRun('owner', workspace.id, snapshot);
  await service.transition('owner', workspace.id, { runId: saved.id, action: 'submit', expectedVersion: 1 });
  await assert.rejects(service.transition('reviewer', workspace.id, { runId: saved.id, action: 'reject', expectedVersion: 2 }), error => error.code === 'REJECTION_REASON_REQUIRED');
  const rejected = await service.transition('reviewer', workspace.id, { runId: saved.id, action: 'reject', expectedVersion: 2, note: 'Working capital requires reconciliation.' });
  await assert.rejects(service.transition('owner', workspace.id, { runId: saved.id, action: 'submit', expectedVersion: rejected.version }), error => error.code === 'INVALID_RESEARCH_TRANSITION');
  const revised = await service.saveRun('owner', workspace.id, { ...snapshot, notes: 'Reconciled working capital; revision 2.' });
  assert.notEqual(revised.id, saved.id);
  assert.equal(revised.governance.state, 'draft');
  assert.equal((await service.getGovernance('owner', workspace.id, saved.id)).state, 'rejected');
});

test('competing reviews use compare-and-set and create exactly one transition event', async t => {
  const { service, workspace, db } = await fixture(t);
  await service.setMember('owner', workspace.id, { userId: 'reviewer-a', role: 'reviewer' });
  await service.setMember('owner', workspace.id, { userId: 'reviewer-b', role: 'reviewer' });
  const saved = await service.saveRun('owner', workspace.id, snapshot);
  await service.transition('owner', workspace.id, { runId: saved.id, action: 'submit', expectedVersion: 1 });
  const results = await Promise.allSettled([
    service.transition('reviewer-a', workspace.id, { runId: saved.id, action: 'approve', expectedVersion: 2 }),
    service.transition('reviewer-b', workspace.id, { runId: saved.id, action: 'reject', expectedVersion: 2, note: 'Conflicting view.' }),
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  const rejected = results.find(result => result.status === 'rejected');
  assert.equal(rejected.reason.code, 'STALE_RESEARCH_VERSION');
  assert.equal(db.sqlite.prepare("SELECT count(*) AS n FROM workspace_audit_events WHERE action IN ('research_approve','research_reject')").get().n, 1);
  assert.equal((await service.getGovernance('owner', workspace.id, saved.id)).version, 3);
});

test('revoked membership invalidates already-authorized SQL writes and reads', async t => {
  const { service, repo, workspace, db } = await fixture(t);
  await service.setMember('owner', workspace.id, { userId: 'analyst', role: 'analyst' });
  const access = await service.resolveWorkspace('analyst', workspace.id);
  const saved = await service.saveRun('analyst', workspace.id, snapshot);
  const original = await service.getRun('analyst', workspace.id, saved.id);
  await service.setMember('owner', workspace.id, { userId: 'analyst', role: null });
  await assert.rejects(repo.saveRun('analyst', access, { ...original.snapshot, notes: 'Revoked write attempt.' }), error => error.code === 'RUN_NOT_FOUND');
  await assert.rejects(repo.getRun('analyst', access, saved.id), error => error.code === 'RUN_NOT_FOUND');
  await assert.rejects(service.resolveWorkspace('analyst', workspace.id), error => error.code === 'WORKSPACE_NOT_FOUND');
  assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM research_runs').get().n, 1);
  await service.setMember('owner', workspace.id, { userId: 'analyst', role: 'analyst' });
  const renewed = await service.resolveWorkspace('analyst', workspace.id);
  assert.ok(renewed.memberVersion > access.memberVersion);
  await assert.rejects(repo.getRun('analyst', access, saved.id), error => error.code === 'RUN_NOT_FOUND');
  assert.equal((await service.getRun('analyst', workspace.id, saved.id)).id, saved.id);
});

test('a stale owner grant cannot mutate membership after its authorization version changes', async t => {
  const { service, repo, workspace, db } = await fixture(t);
  const access = await service.resolveWorkspace('owner', workspace.id);
  db.sqlite.prepare('UPDATE workspace_memberships SET version=version+1 WHERE workspace_id=? AND user_id=?').run(workspace.id, 'owner');
  await assert.rejects(repo.setMember('owner', access, 'intruder', 'analyst'), error => error.code === 'MEMBERSHIP_CHANGE_REJECTED');
  assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM workspace_memberships WHERE user_id=?').get('intruder').n, 0);
});

test('audit failure rolls back the state transition and a membership grant atomically', async t => {
  const { service, workspace, db } = await fixture(t);
  const saved = await service.saveRun('owner', workspace.id, snapshot);
  db.sqlite.exec("CREATE TRIGGER block_transition_audit BEFORE INSERT ON workspace_audit_events WHEN NEW.action = 'research_submit' BEGIN SELECT RAISE(ABORT,'test audit failure'); END;");
  await assert.rejects(service.transition('owner', workspace.id, { runId: saved.id, action: 'submit', expectedVersion: 1 }));
  assert.equal((await service.getGovernance('owner', workspace.id, saved.id)).state, 'draft');
  assert.equal((await service.getGovernance('owner', workspace.id, saved.id)).version, 1);
  db.sqlite.exec("CREATE TRIGGER block_membership_audit BEFORE INSERT ON workspace_audit_events WHEN NEW.action = 'membership_granted' BEGIN SELECT RAISE(ABORT,'test audit failure'); END;");
  await assert.rejects(service.setMember('owner', workspace.id, { userId: 'analyst', role: 'analyst' }));
  assert.equal(db.sqlite.prepare('SELECT count(*) AS n FROM workspace_memberships WHERE user_id=?').get('analyst').n, 0);
});

test('tampered payloads cannot enter independent approval or release', async t => {
  const { service, workspace, db } = await fixture(t);
  await service.setMember('owner', workspace.id, { userId: 'reviewer', role: 'reviewer' });
  const saved = await service.saveRun('owner', workspace.id, snapshot);
  await service.transition('owner', workspace.id, { runId: saved.id, action: 'submit', expectedVersion: 1 });
  db.sqlite.prepare('UPDATE research_runs SET payload_json=? WHERE id=?').run('{}', saved.id);
  await assert.rejects(service.transition('reviewer', workspace.id, { runId: saved.id, action: 'approve', expectedVersion: 2 }), error => error.code === 'INTEGRITY_CHECK_FAILED');
  assert.equal(db.sqlite.prepare('SELECT state FROM research_governance WHERE run_id=?').get(saved.id).state, 'in_review');
});

test('bounded cursor pagination has no duplicates and rejects malformed cursors', async t => {
  const { service, workspace } = await fixture(t);
  for (let i=0; i<4; i++) await service.saveRun('owner', workspace.id, { ...snapshot, notes: `Revision ${i}` });
  const first = await service.listRuns('owner', workspace.id, { limit: 2 });
  const second = await service.listRuns('owner', workspace.id, { limit: 2, cursor: first.nextCursor });
  assert.equal(first.items.length, 2);
  assert.equal(second.items.length, 2);
  assert.equal(second.nextCursor, null);
  assert.equal(new Set([...first.items, ...second.items].map(run => run.id)).size, 4);
  await assert.rejects(service.listRuns('owner', workspace.id, { limit: 101 }), error => error.code === 'INVALID_PAGE_LIMIT');
  await assert.rejects(service.listAudit('owner', workspace.id, { cursor: 'not-a-json-cursor' }), error => error.code === 'INVALID_PAGE_CURSOR');
});

test('personal workspace resolution never reclaims records already mapped into a team', async t => {
  const { service, workspace } = await fixture(t);
  const saved = await service.saveRun('owner', workspace.id, snapshot);
  const personal = await service.resolveWorkspace('owner');
  assert.equal((await service.listRuns('owner', personal.id)).items.length, 0);
  assert.equal((await service.getRun('owner', workspace.id, saved.id)).id, saved.id);
});

test('database constraints reject impossible roles and an unreviewed released state', async t => {
  const { service, workspace, db } = await fixture(t);
  const saved = await service.saveRun('owner', workspace.id, snapshot);
  assert.throws(() => db.sqlite.prepare("UPDATE workspace_memberships SET role='superuser' WHERE workspace_id=?").run(workspace.id));
  assert.throws(() => db.sqlite.prepare("UPDATE research_governance SET state='released' WHERE run_id=?").run(saved.id));
  assert.throws(() => db.sqlite.prepare('UPDATE workspace_memberships SET active=0 WHERE workspace_id=?').run(workspace.id));
});
