import { sql } from 'drizzle-orm';
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const workspaces = sqliteTable('workspaces', {
  id: text('id').primaryKey(), name: text('name').notNull(), ownerId: text('owner_id').notNull(),
  personal: integer('personal').notNull(), createdAt: text('created_at').notNull(),
}, table => [index('workspaces_owner_idx').on(table.ownerId), check('workspaces_personal_boolean', sql`${table.personal} IN (0,1)`)]);

export const workspaceMemberships = sqliteTable('workspace_memberships', {
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
  userId: text('user_id').notNull(), role: text('role').notNull(), active: integer('active').notNull(),
  version: integer('version').notNull(), lastEventId: text('last_event_id').notNull(),
  createdAt: text('created_at').notNull(), updatedAt: text('updated_at').notNull(),
}, table => [
  primaryKey({ columns: [table.workspaceId, table.userId] }), index('workspace_memberships_user_idx').on(table.userId, table.active),
  uniqueIndex('workspace_memberships_single_owner').on(table.workspaceId).where(sql`${table.role} = 'owner' AND ${table.active} = 1`),
  check('workspace_memberships_role', sql`${table.role} IN ('owner','analyst','reviewer','viewer')`),
  check('workspace_memberships_active', sql`${table.active} IN (0,1) AND (${table.role} != 'owner' OR ${table.active} = 1)`),
  check('workspace_memberships_version', sql`${table.version} >= 1`),
]);

// A mapping preserves old immutable records and guarantees one workspace per run.
export const workspaceResearchRuns = sqliteTable('workspace_research_runs', {
  runId: text('run_id').primaryKey(), workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
}, table => [index('workspace_research_runs_workspace_idx').on(table.workspaceId, table.runId)]);

export const researchGovernance = sqliteTable('research_governance', {
  runId: text('run_id').primaryKey().references(() => workspaceResearchRuns.runId),
  workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
  authorId: text('author_id').notNull(), state: text('state').notNull(), version: integer('version').notNull(),
  contentHash: text('content_hash').notNull(), approvedContentHash: text('approved_content_hash'),
  reviewedBy: text('reviewed_by'), lastEventId: text('last_event_id').notNull(), updatedAt: text('updated_at').notNull(),
}, table => [
  index('research_governance_workspace_state_idx').on(table.workspaceId, table.state),
  check('research_governance_state', sql`${table.state} IN ('draft','in_review','approved','rejected','released')`),
  check('research_governance_version', sql`${table.version} >= 1`),
  check('research_governance_approval', sql`(${table.state} IN ('approved','released') AND ${table.approvedContentHash} IS NOT NULL AND ${table.approvedContentHash} = ${table.contentHash} AND ${table.reviewedBy} IS NOT NULL AND ${table.reviewedBy} != ${table.authorId}) OR (${table.state} NOT IN ('approved','released') AND ${table.approvedContentHash} IS NULL)`),
]);

export const workspaceAuditEvents = sqliteTable('workspace_audit_events', {
  id: text('id').primaryKey(), workspaceId: text('workspace_id').notNull().references(() => workspaces.id),
  actorId: text('actor_id').notNull(), action: text('action').notNull(), targetId: text('target_id').notNull(),
  detailJson: text('detail_json').notNull(), createdAt: text('created_at').notNull(),
}, table => [index('workspace_audit_events_workspace_created_idx').on(table.workspaceId, table.createdAt, table.id)]);
