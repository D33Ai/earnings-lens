import { sql } from 'drizzle-orm';
import { check, index, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

/** Result ledger; requests/audio are fingerprinted, never persisted here. */
export const executionJobs = sqliteTable('execution_jobs', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id').notNull(),
  userId: text('user_id').notNull(),
  operation: text('operation').notNull(),
  idempotencyKey: text('idempotency_key').notNull(),
  inputHash: text('input_hash').notNull(),
  claimToken: text('claim_token').notNull(),
  status: text('status').notNull(),
  requestId: text('request_id').notNull(),
  resultJson: text('result_json'),
  outputHash: text('output_hash'),
  failureCode: text('failure_code'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
  leaseExpiresAt: text('lease_expires_at').notNull(),
  completedAt: text('completed_at'),
}, table => [
  uniqueIndex('execution_jobs_idempotency_idx').on(table.workspaceId, table.userId, table.operation, table.idempotencyKey),
  index('execution_jobs_scope_created_idx').on(table.workspaceId, table.userId, table.createdAt, table.id),
  index('execution_jobs_user_day_idx').on(table.userId, table.createdAt),
  index('execution_jobs_created_idx').on(table.createdAt),
  check('execution_jobs_operation_check', sql`${table.operation} IN ('analysis', 'transcription')`),
  check('execution_jobs_status_check', sql`${table.status} IN ('running', 'succeeded', 'failed', 'indeterminate')`),
  check('execution_jobs_result_check', sql`(${table.status} = 'succeeded' AND ${table.resultJson} IS NOT NULL AND ${table.outputHash} IS NOT NULL AND ${table.completedAt} IS NOT NULL AND ${table.failureCode} IS NULL) OR (${table.status} = 'running' AND ${table.resultJson} IS NULL AND ${table.outputHash} IS NULL AND ${table.completedAt} IS NULL AND ${table.failureCode} IS NULL) OR (${table.status} IN ('failed', 'indeterminate') AND ${table.resultJson} IS NULL AND ${table.outputHash} IS NULL AND ${table.completedAt} IS NOT NULL AND ${table.failureCode} IS NOT NULL)`),
]);
