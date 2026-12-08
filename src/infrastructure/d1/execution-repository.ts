import { ExecutionService } from '../../application/execution-service.ts';
import type { ExecutionRepository, ExecutionRuntime } from '../../application/execution-service.ts';
import type { ExecutionScope, StoredExecution } from '../../domain/execution.ts';
import { EXECUTION_DAILY_GLOBAL_LIMIT, EXECUTION_DAILY_USER_LIMIT } from '../../domain/execution.ts';
import { canonicalJson } from '../../domain/validation.ts';
import { sha256 } from '../crypto.ts';

type ExecutionRow = {
  id: string; workspace_id: string; user_id: string; operation: StoredExecution['operation'];
  idempotency_key: string; input_hash: string; claim_token: string; status: StoredExecution['status'];
  request_id: string; result_json: string | null; output_hash: string | null; failure_code: string | null;
  created_at: string; updated_at: string; lease_expires_at: string; completed_at: string | null;
};

function record(row: ExecutionRow): StoredExecution {
  return {
    id: row.id, workspaceId: row.workspace_id, userId: row.user_id, operation: row.operation,
    idempotencyKey: row.idempotency_key, inputHash: row.input_hash, claimToken: row.claim_token,
    status: row.status, requestId: row.request_id, resultJson: row.result_json,
    outputHash: row.output_hash, failureCode: row.failure_code,
    createdAt: row.created_at, updatedAt: row.updated_at, leaseExpiresAt: row.lease_expires_at, completedAt: row.completed_at,
  };
}

export class D1ExecutionRepository implements ExecutionRepository {
  private database: D1Database;
  constructor(database: D1Database) { this.database = database; }

  async claim(value: StoredExecution): Promise<{ created: boolean; record: StoredExecution | null }> {
    const start = `${value.createdAt.slice(0, 10)}T00:00:00.000Z`;
    const end = new Date(Date.parse(start) + 86_400_000).toISOString();
    // Both capacity predicates and the unique-key claim execute in one SQLite
    // write statement. Retries still find their existing record after a cap.
    const inserted = await this.database.prepare(`INSERT INTO execution_jobs
      (id, workspace_id, user_id, operation, idempotency_key, input_hash, claim_token, status, request_id, result_json, output_hash, failure_code, created_at, updated_at, lease_expires_at, completed_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, 'running', ?, NULL, NULL, NULL, ?, ?, ?, NULL
      WHERE (SELECT COUNT(*) FROM execution_jobs WHERE user_id = ? AND created_at >= ? AND created_at < ?) < ?
        AND (SELECT COUNT(*) FROM execution_jobs WHERE created_at >= ? AND created_at < ?) < ?
      ON CONFLICT(workspace_id, user_id, operation, idempotency_key) DO NOTHING RETURNING *`)
      .bind(value.id, value.workspaceId, value.userId, value.operation, value.idempotencyKey,
        value.inputHash, value.claimToken, value.requestId, value.createdAt, value.updatedAt, value.leaseExpiresAt,
        value.userId, start, end, EXECUTION_DAILY_USER_LIMIT, start, end, EXECUTION_DAILY_GLOBAL_LIMIT)
      .first<ExecutionRow>();
    if (inserted) return { created: true, record: record(inserted) };
    const existing = await this.database.prepare(`SELECT * FROM execution_jobs
      WHERE workspace_id = ? AND user_id = ? AND operation = ? AND idempotency_key = ?`)
      .bind(value.workspaceId, value.userId, value.operation, value.idempotencyKey).first<ExecutionRow>();
    return { created: false, record: existing ? record(existing) : null };
  }

  async find(scope: ExecutionScope, id: string): Promise<StoredExecution | null> {
    const row = await this.database.prepare('SELECT * FROM execution_jobs WHERE workspace_id = ? AND user_id = ? AND id = ?')
      .bind(scope.workspaceId, scope.userId, id).first<ExecutionRow>();
    return row ? record(row) : null;
  }

  async expire(scope: ExecutionScope, id: string, now: string): Promise<StoredExecution | null> {
    const row = await this.database.prepare(`UPDATE execution_jobs
      SET status = 'indeterminate', failure_code = 'EXECUTION_LEASE_EXPIRED', updated_at = ?, completed_at = ?
      WHERE workspace_id = ? AND user_id = ? AND id = ? AND status = 'running' AND lease_expires_at <= ? RETURNING *`)
      .bind(now, now, scope.workspaceId, scope.userId, id, now).first<ExecutionRow>();
    return row ? record(row) : this.find(scope, id);
  }

  async complete(scope: ExecutionScope, id: string, claimToken: string, resultJson: string, outputHash: string, now: string): Promise<StoredExecution | null> {
    const row = await this.database.prepare(`UPDATE execution_jobs
      SET status = 'succeeded', result_json = ?, output_hash = ?, updated_at = ?, completed_at = ?
      WHERE workspace_id = ? AND user_id = ? AND id = ? AND claim_token = ? AND status = 'running' AND lease_expires_at > ? RETURNING *`)
      .bind(resultJson, outputHash, now, now, scope.workspaceId, scope.userId, id, claimToken, now).first<ExecutionRow>();
    return row ? record(row) : null;
  }

  async fail(scope: ExecutionScope, id: string, claimToken: string, status: 'failed' | 'indeterminate', failureCode: string, now: string): Promise<StoredExecution | null> {
    const row = await this.database.prepare(`UPDATE execution_jobs
      SET status = ?, failure_code = ?, updated_at = ?, completed_at = ?
      WHERE workspace_id = ? AND user_id = ? AND id = ? AND claim_token = ? AND status = 'running' RETURNING *`)
      .bind(status, failureCode, now, now, scope.workspaceId, scope.userId, id, claimToken).first<ExecutionRow>();
    return row ? record(row) : this.find(scope, id);
  }

  async list(scope: ExecutionScope, limit: number, cursor: { createdAt: string; id: string } | null): Promise<StoredExecution[]> {
    const statement = cursor
      ? this.database.prepare(`SELECT id, workspace_id, user_id, operation, idempotency_key, input_hash, claim_token, status, request_id, NULL AS result_json, output_hash, failure_code, created_at, updated_at, lease_expires_at, completed_at FROM execution_jobs WHERE workspace_id = ? AND user_id = ? AND (created_at < ? OR (created_at = ? AND id < ?)) ORDER BY created_at DESC, id DESC LIMIT ?`)
        .bind(scope.workspaceId, scope.userId, cursor.createdAt, cursor.createdAt, cursor.id, limit)
      : this.database.prepare('SELECT id, workspace_id, user_id, operation, idempotency_key, input_hash, claim_token, status, request_id, NULL AS result_json, output_hash, failure_code, created_at, updated_at, lease_expires_at, completed_at FROM execution_jobs WHERE workspace_id = ? AND user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?')
        .bind(scope.workspaceId, scope.userId, limit);
    const rows = await statement.all<ExecutionRow>();
    return rows.results.map(record);
  }
}

export function executionRuntime(): ExecutionRuntime {
  return {
    now: () => new Date(),
    newId: () => crypto.randomUUID(),
    serialize: canonicalJson,
    byteLength: value => new TextEncoder().encode(value).byteLength,
    hash: sha256,
  };
}

export function createExecutionService(database: D1Database, runtime: ExecutionRuntime = executionRuntime()): ExecutionService {
  return new ExecutionService(new D1ExecutionRepository(database), runtime);
}
