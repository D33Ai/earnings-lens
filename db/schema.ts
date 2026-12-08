import { sqliteTable, text, integer, index } from 'drizzle-orm/sqlite-core';
export * from './research-schema';
export * from './execution-schema';

export const researchRuns = sqliteTable('research_runs', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  company: text('company').notNull(),
  ticker: text('ticker').notNull(),
  modelVersion: text('model_version').notNull(),
  inputHash: text('input_hash').notNull(),
  contentHash: text('content_hash').notNull(),
  payloadJson: text('payload_json').notNull(),
  createdAt: text('created_at').notNull(),
}, table => [index('research_runs_owner_created_idx').on(table.ownerId, table.createdAt)]);

export const auditEvents = sqliteTable('audit_events', {
  id: text('id').primaryKey(),
  ownerId: text('owner_id').notNull(),
  runId: text('run_id').notNull(),
  action: text('action').notNull(),
  contentHash: text('content_hash').notNull(),
  eventHash: text('event_hash').notNull(),
  createdAt: text('created_at').notNull(),
}, table => [index('audit_events_owner_run_idx').on(table.ownerId, table.runId)]);

export const usageBudgets = sqliteTable('usage_budgets', {
  bucketKey: text('bucket_key').primaryKey(),
  usageCount: integer('usage_count').notNull(),
  updatedAt: text('updated_at').notNull(),
});
