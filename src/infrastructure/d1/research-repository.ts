import { AppError } from '../../domain/errors.ts';
import { permissionsFor } from '../../domain/access.ts';
import type { WorkspaceAccess, WorkspaceRole } from '../../domain/access.ts';
import type { AuditEvent, GovernanceRecord, GovernanceTransition, Page, PageOptions, ResearchState, ResearchSummary, SavedResearch, StoredResearch, WorkspaceMember } from '../../domain/research.ts';
import type { ResearchRepository } from '../../application/research-ports.ts';

type AccessRow = { id: string; name: string; personal: number; role: WorkspaceRole; version: number };
type GovernanceRow = {
  run_id: string; workspace_id: string; author_id: string; state: ResearchState; version: number;
  content_hash: string; approved_content_hash: string | null; reviewed_by: string | null;
  updated_at: string; last_event_id: string;
};
type ResearchRow = GovernanceRow & { id: string; company: string; ticker: string; model_version: string; input_hash: string; created_at: string; payload_json: string; record_hash: string };
type AuditRow = { id: string; workspace_id: string; actor_id: string; action: string; target_id: string; detail_json: string; created_at: string };

// This adapter intentionally owns serialization, clocks, IDs and database I/O.
// Domain policy and the application use case do not depend on those facilities.
function canonical(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`).join(',')}}`;
  throw new AppError(400, 'INVALID_RESEARCH_DATA', 'Research records must contain finite JSON values.');
}

async function digest(value: string): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), byte => byte.toString(16).padStart(2, '0')).join('');
}
function eventId() { return `evt_${crypto.randomUUID().replaceAll('-', '')}`; }
function now() { return new Date().toISOString(); }
function accessFrom(row: AccessRow): WorkspaceAccess {
  if (!['owner', 'analyst', 'reviewer', 'viewer'].includes(row.role)) throw new AppError(403, 'PERMISSION_DENIED', 'The stored workspace role is not recognized.');
  return { id: row.id, name: row.name, personal: row.personal === 1, role: row.role, memberVersion: row.version, permissions: permissionsFor(row.role) };
}
function governanceFrom(row: GovernanceRow): GovernanceRecord {
  return { runId: row.run_id, workspaceId: row.workspace_id, authorId: row.author_id, state: row.state, version: row.version, contentHash: row.content_hash, approvedContentHash: row.approved_content_hash, reviewedBy: row.reviewed_by, updatedAt: row.updated_at };
}
function subjectGuard(roles = "'owner','analyst','reviewer','viewer'") {
  return `EXISTS (SELECT 1 FROM workspace_memberships acl WHERE acl.workspace_id = ? AND acl.user_id = ? AND acl.active = 1 AND acl.version = ? AND acl.role = ? AND acl.role IN (${roles}))`;
}
function scope(actorId: string, access: WorkspaceAccess) { return [access.id, actorId, access.memberVersion, access.role]; }

function pagination(options: PageOptions) {
  const limit = options.limit ?? 25;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw new AppError(400, 'INVALID_PAGE_LIMIT', 'Page size must be an integer between 1 and 100.');
  let cursor: { createdAt: string; id: string } | null = null;
  if (options.cursor) {
    try {
      if (options.cursor.length > 512 || !/^[A-Za-z0-9_-]+$/.test(options.cursor)) throw new Error();
      const value = JSON.parse(atob(options.cursor.replaceAll('-', '+').replaceAll('_', '/')));
      if (!value || typeof value.createdAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value.createdAt) || typeof value.id !== 'string' || !/^(run|evt)_[a-f0-9]{32}$/.test(value.id)) throw new Error();
      cursor = { createdAt: value.createdAt, id: value.id };
    } catch { throw new AppError(400, 'INVALID_PAGE_CURSOR', 'Invalid pagination cursor.'); }
  }
  return { limit, cursor };
}
function makePage<T extends { id: string; createdAt: string }>(items: T[], limit: number): Page<T> {
  const more = items.length > limit;
  const page = items.slice(0, limit);
  const last = page.at(-1);
  return { items: page, nextCursor: more && last ? btoa(JSON.stringify({ createdAt: last.createdAt, id: last.id })).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '') : null };
}

export class D1ResearchRepository implements ResearchRepository {
  private readonly database: D1Database;
  constructor(database: D1Database) { this.database = database; }

  async access(actorId: string, workspaceId: string): Promise<WorkspaceAccess> {
    const row = await this.database.prepare(`SELECT w.id, w.name, w.personal, m.role, m.version FROM workspaces w
      JOIN workspace_memberships m ON m.workspace_id = w.id WHERE w.id = ? AND m.user_id = ? AND m.active = 1`).bind(workspaceId, actorId).first<AccessRow>();
    if (!row) throw new AppError(404, 'WORKSPACE_NOT_FOUND', 'The workspace was not found or is not available to this identity.');
    return accessFrom(row);
  }

  async ensurePersonalWorkspace(actorId: string): Promise<WorkspaceAccess> {
    const id = `ws_${(await digest(`personal:${actorId}`)).slice(0, 32)}`;
    const timestamp = now();
    const creationEvent = `evt_${(await digest(`personal-created:${id}`)).slice(0, 32)}`;
    // No legacy record is rewritten: only previously unmapped own records are adopted.
    // Existing workspace mappings take precedence, including records in shared workspaces.
    await this.database.batch([
      this.database.prepare('INSERT OR IGNORE INTO workspaces(id,name,owner_id,personal,created_at) VALUES(?,?,?,?,?)').bind(id, 'Personal research', actorId, 1, timestamp),
      this.database.prepare(`INSERT OR IGNORE INTO workspace_memberships(workspace_id,user_id,role,active,version,last_event_id,created_at,updated_at)
        SELECT id, ?, 'owner', 1, 1, ?, ?, ? FROM workspaces WHERE id = ? AND owner_id = ?`).bind(actorId, creationEvent, timestamp, timestamp, id, actorId),
      this.database.prepare(`INSERT OR IGNORE INTO workspace_audit_events(id,workspace_id,actor_id,action,target_id,detail_json,created_at)
        SELECT ?, id, ?, 'workspace_created', id, '{"personal":true}', created_at FROM workspaces WHERE id = ? AND owner_id = ?`).bind(creationEvent, actorId, id, actorId),
      this.database.prepare(`INSERT OR IGNORE INTO workspace_research_runs(run_id,workspace_id)
        SELECT r.id, ? FROM research_runs r WHERE r.owner_id = ? AND NOT EXISTS (SELECT 1 FROM workspace_research_runs m WHERE m.run_id = r.id)
        AND EXISTS (SELECT 1 FROM workspace_memberships a WHERE a.workspace_id = ? AND a.user_id = ? AND a.role = 'owner' AND a.active = 1)`).bind(id, actorId, id, actorId),
      this.database.prepare(`INSERT OR IGNORE INTO research_governance(run_id,workspace_id,author_id,state,version,content_hash,approved_content_hash,reviewed_by,last_event_id,updated_at)
        SELECT r.id, m.workspace_id, r.owner_id, 'draft', 1, r.content_hash, NULL, NULL, 'legacy_' || r.id, r.created_at FROM research_runs r
        JOIN workspace_research_runs m ON m.run_id = r.id WHERE m.workspace_id = ? AND r.owner_id = ?`).bind(id, actorId),
      this.database.prepare(`INSERT OR IGNORE INTO workspace_audit_events(id,workspace_id,actor_id,action,target_id,detail_json,created_at)
        SELECT 'evt_' || substr(g.run_id,5), g.workspace_id, ?, 'legacy_record_adopted', g.run_id, '{"originalRecordPreserved":true}', ? FROM research_governance g
        WHERE g.workspace_id = ? AND g.last_event_id = 'legacy_' || g.run_id`).bind(actorId, timestamp, id),
    ]);
    return this.access(actorId, id);
  }

  async listWorkspaces(actorId: string): Promise<WorkspaceAccess[]> {
    const result = await this.database.prepare(`SELECT w.id,w.name,w.personal,m.role,m.version FROM workspaces w JOIN workspace_memberships m ON m.workspace_id = w.id
      WHERE m.user_id = ? AND m.active = 1 ORDER BY w.personal DESC,w.created_at,w.id LIMIT 100`).bind(actorId).all<AccessRow>();
    return result.results.map(accessFrom);
  }

  async createWorkspace(actorId: string, name: string): Promise<WorkspaceAccess> {
    const id = `ws_${crypto.randomUUID().replaceAll('-', '')}`;
    const timestamp = now();
    const event = eventId();
    await this.database.batch([
      this.database.prepare(`INSERT INTO workspaces(id,name,owner_id,personal,created_at) SELECT ?,?,?,0,?
        WHERE (SELECT count(*) FROM workspaces WHERE owner_id = ? AND personal = 0) < 25`).bind(id, name, actorId, timestamp, actorId),
      this.database.prepare(`INSERT INTO workspace_memberships(workspace_id,user_id,role,active,version,last_event_id,created_at,updated_at)
        SELECT id,owner_id,'owner',1,1,?,?,? FROM workspaces WHERE id = ? AND owner_id = ?`).bind(event, timestamp, timestamp, id, actorId),
      this.database.prepare(`INSERT INTO workspace_audit_events(id,workspace_id,actor_id,action,target_id,detail_json,created_at)
        SELECT ?,id,owner_id,'workspace_created',id,'{"personal":false}',created_at FROM workspaces WHERE id = ? AND owner_id = ?`).bind(event, id, actorId),
    ]);
    const created = await this.database.prepare('SELECT id FROM workspaces WHERE id = ? AND owner_id = ?').bind(id, actorId).first();
    if (!created) throw new AppError(409, 'WORKSPACE_LIMIT_REACHED', 'Each identity may create up to 25 shared workspaces.');
    return this.access(actorId, id);
  }

  async listMembers(actorId: string, access: WorkspaceAccess): Promise<WorkspaceMember[]> {
    const result = await this.database.prepare(`SELECT user_id,role,version,created_at,updated_at FROM workspace_memberships WHERE workspace_id = ? AND active = 1
      AND ${subjectGuard("'owner'")} ORDER BY role,user_id LIMIT 100`).bind(access.id, ...scope(actorId, access)).all<{ user_id: string; role: WorkspaceRole; version: number; created_at: string; updated_at: string }>();
    return result.results.map(row => ({ userId: row.user_id, role: row.role, version: row.version, createdAt: row.created_at, updatedAt: row.updated_at }));
  }

  async setMember(actorId: string, access: WorkspaceAccess, userId: string, role: Exclude<WorkspaceRole, 'owner'> | null): Promise<void> {
    const event = eventId();
    const timestamp = now();
    const target = await this.database.prepare('SELECT role FROM workspace_memberships WHERE workspace_id = ? AND user_id = ?').bind(access.id, userId).first<{ role: string }>();
    if (target?.role === 'owner') throw new AppError(409, 'OWNER_MEMBERSHIP_IMMUTABLE', 'Workspace ownership cannot be reassigned or revoked.');
    if (!target && role === null) throw new AppError(404, 'MEMBER_NOT_FOUND', 'The workspace member was not found.');
    const active = role === null ? 0 : 1;
    const nextRole = role ?? 'viewer';
    await this.database.batch([
      this.database.prepare(`INSERT INTO workspace_memberships(workspace_id,user_id,role,active,version,last_event_id,created_at,updated_at)
        SELECT ?,?,?,?,1,?,?,? WHERE ${subjectGuard("'owner'")}
        AND (? = 0 OR (SELECT count(*) FROM workspace_memberships WHERE workspace_id = ? AND active = 1) < 100 OR EXISTS (SELECT 1 FROM workspace_memberships WHERE workspace_id = ? AND user_id = ? AND active = 1))
        ON CONFLICT(workspace_id,user_id) DO UPDATE SET role=excluded.role,active=excluded.active,version=workspace_memberships.version+1,last_event_id=excluded.last_event_id,updated_at=excluded.updated_at
        WHERE workspace_memberships.role != 'owner' AND ${subjectGuard("'owner'")}`)
        .bind(access.id, userId, nextRole, active, event, timestamp, timestamp, ...scope(actorId, access), active, access.id, access.id, userId, ...scope(actorId, access)),
      this.database.prepare(`INSERT INTO workspace_audit_events(id,workspace_id,actor_id,action,target_id,detail_json,created_at)
        SELECT ?,workspace_id,?,?,user_id,?,? FROM workspace_memberships WHERE workspace_id = ? AND user_id = ? AND last_event_id = ?`)
        .bind(event, actorId, active ? 'membership_granted' : 'membership_revoked', canonical({ role, active: Boolean(active) }), timestamp, access.id, userId, event),
    ]);
    const changed = await this.database.prepare('SELECT last_event_id FROM workspace_memberships WHERE workspace_id = ? AND user_id = ?').bind(access.id, userId).first<{ last_event_id: string }>();
    if (changed?.last_event_id !== event) throw new AppError(409, 'MEMBERSHIP_CHANGE_REJECTED', 'Membership changed or the workspace member limit was reached. Refresh access before trying again.');
  }

  async saveRun(actorId: string, access: WorkspaceAccess, snapshot: Record<string, unknown>): Promise<SavedResearch> {
    const payload = canonical(snapshot);
    if (new TextEncoder().encode(payload).length > 1_000_000) throw new AppError(413, 'RESEARCH_RECORD_TOO_LARGE', 'Research records may not exceed one megabyte.');
    const contentHash = await digest(payload);
    const id = `run_${(await digest(`${access.id}:${actorId}:${contentHash}`)).slice(0, 32)}`;
    const event = eventId();
    const timestamp = now();
    const financials = snapshot.financials as { company: string; ticker: string };
    await this.database.batch([
      this.database.prepare(`INSERT OR IGNORE INTO research_runs(id,owner_id,company,ticker,model_version,input_hash,content_hash,payload_json,created_at)
        SELECT ?,?,?,?,?,?,?,?,? WHERE ${subjectGuard("'owner','analyst'")}`)
        .bind(id, actorId, financials.company, financials.ticker, snapshot.modelVersion, snapshot.financialInputHash, contentHash, payload, timestamp, ...scope(actorId, access)),
      this.database.prepare(`INSERT OR IGNORE INTO workspace_research_runs(run_id,workspace_id) SELECT id,? FROM research_runs
        WHERE id = ? AND owner_id = ? AND ${subjectGuard("'owner','analyst'")}`).bind(access.id, id, actorId, ...scope(actorId, access)),
      this.database.prepare(`INSERT OR IGNORE INTO research_governance(run_id,workspace_id,author_id,state,version,content_hash,approved_content_hash,reviewed_by,last_event_id,updated_at)
        SELECT r.id,m.workspace_id,r.owner_id,'draft',1,r.content_hash,NULL,NULL,?,? FROM research_runs r JOIN workspace_research_runs m ON m.run_id=r.id
        WHERE r.id=? AND m.workspace_id=? AND ${subjectGuard("'owner','analyst'")}`).bind(event, timestamp, id, access.id, ...scope(actorId, access)),
      this.database.prepare(`INSERT INTO workspace_audit_events(id,workspace_id,actor_id,action,target_id,detail_json,created_at)
        SELECT ?,workspace_id,?,'research_created',run_id,?,? FROM research_governance WHERE run_id=? AND workspace_id=? AND last_event_id=?`)
        .bind(event, actorId, canonical({ contentHash }), timestamp, id, access.id, event),
    ]);
    const record = await this.getRun(actorId, access, id);
    const ownEvent = await this.database.prepare('SELECT id FROM workspace_audit_events WHERE id=? AND workspace_id=?').bind(event, access.id).first();
    return { id, workspaceId: access.id, createdAt: record.createdAt, contentHash: record.contentHash, duplicate: !ownEvent, governance: record.governance };
  }

  async listRuns(actorId: string, access: WorkspaceAccess, options: PageOptions): Promise<Page<ResearchSummary>> {
    const { limit, cursor } = pagination(options);
    const result = await this.database.prepare(`SELECT r.id,r.company,r.ticker,r.model_version,r.input_hash,r.created_at,g.*,r.content_hash AS record_hash FROM research_runs r JOIN workspace_research_runs m ON m.run_id=r.id
      JOIN research_governance g ON g.run_id=r.id AND g.workspace_id=m.workspace_id WHERE m.workspace_id=? AND ${subjectGuard()}
      ${cursor ? 'AND (r.created_at < ? OR (r.created_at = ? AND r.id < ?))' : ''} ORDER BY r.created_at DESC,r.id DESC LIMIT ?`)
      .bind(access.id, ...scope(actorId, access), ...(cursor ? [cursor.createdAt, cursor.createdAt, cursor.id] : []), limit + 1).all<ResearchRow>();
    return makePage(result.results.map(row => ({ id: row.id, company: row.company, ticker: row.ticker, modelVersion: row.model_version, inputHash: row.input_hash, contentHash: row.record_hash, createdAt: row.created_at, authorId: row.author_id, governance: governanceFrom(row) })), limit);
  }

  async getRun(actorId: string, access: WorkspaceAccess, runId: string): Promise<StoredResearch> {
    const row = await this.database.prepare(`SELECT r.*,g.*,r.content_hash AS record_hash FROM research_runs r JOIN workspace_research_runs m ON m.run_id=r.id
      JOIN research_governance g ON g.run_id=r.id AND g.workspace_id=m.workspace_id WHERE r.id=? AND m.workspace_id=? AND ${subjectGuard()}`)
      .bind(runId, access.id, ...scope(actorId, access)).first<ResearchRow>();
    if (!row) throw new AppError(404, 'RUN_NOT_FOUND', 'The research record was not found.');
    if (row.record_hash !== row.content_hash || await digest(row.payload_json) !== row.record_hash) throw new AppError(409, 'INTEGRITY_CHECK_FAILED', 'The stored record does not match its immutable content hash.');
    return { id: row.id, workspaceId: access.id, createdAt: row.created_at, contentHash: row.record_hash, integrityVerified: true, snapshot: JSON.parse(row.payload_json), governance: governanceFrom(row) };
  }

  async getGovernance(actorId: string, access: WorkspaceAccess, runId: string): Promise<GovernanceRecord> {
    // Approval/release must see a record whose payload still matches the bound digest.
    return (await this.getRun(actorId, access, runId)).governance;
  }

  async transition(actorId: string, access: WorkspaceAccess, current: GovernanceRecord, transition: GovernanceTransition, nextState: ResearchState): Promise<GovernanceRecord> {
    const event = eventId();
    const timestamp = now();
    const review = transition.action === 'approve' || transition.action === 'reject';
    const allowedRoles = review ? "'owner','reviewer'" : transition.action === 'release' ? "'owner'" : "'owner','analyst'";
    const extra = review ? 'AND author_id != ?' : transition.action === 'submit' ? "AND (author_id = ? OR ? = 'owner')" : 'AND approved_content_hash = content_hash AND reviewed_by IS NOT NULL AND reviewed_by != author_id';
    const extraValues = review ? [actorId] : transition.action === 'submit' ? [actorId, access.role] : [];
    await this.database.batch([
      this.database.prepare(`UPDATE research_governance SET state=?,version=version+1,approved_content_hash=?,reviewed_by=?,last_event_id=?,updated_at=?
        WHERE run_id=? AND workspace_id=? AND version=? AND state=? AND content_hash=? AND ${subjectGuard(allowedRoles)} ${extra}`)
        .bind(nextState, transition.action === 'approve' ? current.contentHash : current.approvedContentHash, review ? actorId : current.reviewedBy, event, timestamp,
          current.runId, access.id, transition.expectedVersion, current.state, current.contentHash, ...scope(actorId, access), ...extraValues),
      this.database.prepare(`INSERT INTO workspace_audit_events(id,workspace_id,actor_id,action,target_id,detail_json,created_at)
        SELECT ?,workspace_id,?,?,run_id,?,? FROM research_governance WHERE run_id=? AND workspace_id=? AND last_event_id=?`)
        .bind(event, actorId, `research_${transition.action}`, canonical({ from: current.state, to: nextState, version: current.version + 1, contentHash: current.contentHash, note: transition.note ?? '' }), timestamp, current.runId, access.id, event),
    ]);
    const changed = await this.database.prepare('SELECT last_event_id FROM research_governance WHERE run_id=? AND workspace_id=?').bind(current.runId, access.id).first<{ last_event_id: string }>();
    if (changed?.last_event_id !== event) throw new AppError(409, 'STALE_RESEARCH_VERSION', 'The workflow or your membership changed. Refresh before taking another action.');
    return this.getGovernance(actorId, access, current.runId);
  }

  async listAudit(actorId: string, access: WorkspaceAccess, options: PageOptions): Promise<Page<AuditEvent>> {
    const { limit, cursor } = pagination(options);
    const result = await this.database.prepare(`SELECT * FROM workspace_audit_events e WHERE workspace_id=? AND ${subjectGuard()}
      ${cursor ? 'AND (e.created_at < ? OR (e.created_at = ? AND e.id < ?))' : ''} ORDER BY e.created_at DESC,e.id DESC LIMIT ?`)
      .bind(access.id, ...scope(actorId, access), ...(cursor ? [cursor.createdAt, cursor.createdAt, cursor.id] : []), limit + 1).all<AuditRow>();
    return makePage(result.results.map(row => ({ id: row.id, workspaceId: row.workspace_id, actorId: row.actor_id, action: row.action, targetId: row.target_id, detail: JSON.parse(row.detail_json) as Record<string, unknown>, createdAt: row.created_at })), limit);
  }
}
