import { AppError } from '../domain/errors.ts';
import {
  EXECUTION_LEASE_MS, EXECUTION_RESULT_BYTES, ExecutionError, executionMetadata,
  parseExecutionCursor, validateExecutionCommand, validateExecutionId, validateExecutionScope,
} from '../domain/execution.ts';
import type {
  ExecutionCommand, ExecutionDetails, ExecutionPage, ExecutionResult,
  ExecutionScope, StoredExecution,
} from '../domain/execution.ts';

/** Infrastructure supplies durable atomic claims and compare-and-swap completion. */
export interface ExecutionRepository {
  /** A null record means the atomic new-claim capacity check rejected the insert. */
  claim(record: StoredExecution): Promise<{ created: boolean; record: StoredExecution | null }>;
  find(scope: ExecutionScope, id: string): Promise<StoredExecution | null>;
  expire(scope: ExecutionScope, id: string, now: string): Promise<StoredExecution | null>;
  complete(scope: ExecutionScope, id: string, claimToken: string, resultJson: string, outputHash: string, now: string): Promise<StoredExecution | null>;
  fail(scope: ExecutionScope, id: string, claimToken: string, status: 'failed' | 'indeterminate', failureCode: string, now: string): Promise<StoredExecution | null>;
  list(scope: ExecutionScope, limit: number, cursor: { createdAt: string; id: string } | null): Promise<StoredExecution[]>;
}

export interface ExecutionRuntime {
  now(): Date;
  newId(): string;
  hash(value: string): Promise<string>;
  serialize(value: unknown): string;
  byteLength(value: string): number;
}

const KNOWN_FAILURE_CODES = new Set([
  'DAILY_BUDGET_EXHAUSTED', 'AI_NOT_CONFIGURED', 'FORBIDDEN', 'WORKSPACE_NOT_FOUND',
  'ROLE_FORBIDDEN', 'ACCESS_DENIED', 'MEMBERSHIP_REQUIRED', 'SIGN_IN_REQUIRED', 'PERMISSION_DENIED',
  'PROVIDER_ERROR', 'PROVIDER_REFUSAL', 'INVALID_PROVIDER_RESPONSE',
  'INCOMPLETE_PROVIDER_RESPONSE', 'INVALID_PROVIDER_JSON', 'TRANSCRIPTION_PROVIDER_ERROR',
  'INVALID_TRANSCRIPTION', 'EMPTY_TRANSCRIPTION', 'INVALID_TRANSCRIPTION_SEGMENT',
  'INVALID_MODEL_OUTPUT', 'UNEXPECTED_MODEL_FIELD', 'MISSING_EVIDENCE',
  'EVIDENCE_MISMATCH', 'INCOMPLETE_REVIEW', 'INVALID_REVIEW',
  'INVALID_INPUT', 'INVALID_TRANSCRIPT', 'INVALID_SEGMENT_ID', 'INVALID_TIMESTAMP',
  'INVALID_TRANSCRIPT_TICKER', 'TRANSCRIPT_TOO_LONG', 'EXECUTION_RESULT_TOO_LARGE',
  'INVALID_EXECUTION_RESULT',
]);

const UNCERTAIN_CODES = new Set(['PROVIDER_TIMEOUT', 'TRANSCRIPTION_TIMEOUT']);

/**
 * Executes work in the current request, while preserving a durable result ledger.
 * There is no automatic background retry. A lease expiry means the outcome may
 * be unknown, not that a provider call is safe to repeat.
 */
export class ExecutionService {
  private repository: ExecutionRepository;
  private runtime: ExecutionRuntime;

  constructor(repository: ExecutionRepository, runtime: ExecutionRuntime) {
    this.repository = repository;
    this.runtime = runtime;
  }

  private now(): string { return this.runtime.now().toISOString(); }

  private async storage<T>(action: () => Promise<T>, jobId?: string): Promise<T> {
    try { return await action(); }
    catch {
      throw new ExecutionError(503, 'EXECUTION_STORAGE_UNAVAILABLE', 'Execution storage is unavailable. Check the execution record before starting another paid request.', jobId);
    }
  }

  private async current(record: StoredExecution): Promise<StoredExecution> {
    if (record.status !== 'running' || record.leaseExpiresAt > this.now()) return record;
    const updated = await this.storage(() => this.repository.expire(record, record.id, this.now()), record.id);
    if (!updated) throw new ExecutionError(404, 'EXECUTION_NOT_FOUND', 'The execution record was not found.');
    return updated;
  }

  private async result<T>(record: StoredExecution): Promise<T> {
    if (record.status !== 'succeeded' || record.resultJson === null || record.outputHash === null
      || await this.runtime.hash(record.resultJson) !== record.outputHash) {
      throw new ExecutionError(409, 'EXECUTION_INTEGRITY_FAILED', 'The persisted execution result failed its integrity check.', record.id);
    }
    try { return JSON.parse(record.resultJson) as T; }
    catch { throw new ExecutionError(409, 'EXECUTION_INTEGRITY_FAILED', 'The persisted execution result failed its integrity check.', record.id); }
  }

  async execute<T>(command: ExecutionCommand, executeProvider: (job: ReturnType<typeof executionMetadata>) => Promise<T>): Promise<ExecutionResult<T>> {
    validateExecutionCommand(command);
    const now = this.runtime.now();
    const id = `job_${this.runtime.newId().replace(/-/g, '')}`;
    validateExecutionId(id);
    const proposed: StoredExecution = {
      ...command, id, inputHash: command.requestFingerprint, claimToken: this.runtime.newId(),
      status: 'running', outputHash: null, resultJson: null,
      createdAt: now.toISOString(), updatedAt: now.toISOString(), completedAt: null,
      leaseExpiresAt: new Date(now.getTime() + EXECUTION_LEASE_MS).toISOString(), failureCode: null,
    };
    const claimed = await this.storage(() => this.repository.claim(proposed));
    if (!claimed.record) {
      const nextDay = Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`) + 86_400_000;
      throw new ExecutionError(429, 'EXECUTION_ATTEMPT_LIMIT', 'The daily execution-record limit has been reached. Existing results remain available; no new provider request was made.', undefined, Math.max(1, Math.ceil((nextDay - now.getTime()) / 1000)));
    }
    let record = claimed.record;
    if (record.inputHash !== command.requestFingerprint) {
      throw new ExecutionError(409, 'IDEMPOTENCY_CONFLICT', 'This Idempotency-Key belongs to different request contents or model settings. Use a new key for an intentional new operation.', record.id);
    }
    if (!claimed.created) {
      record = await this.current(record);
      if (record.status === 'succeeded') return { job: executionMetadata(record), result: await this.result<T>(record), replayed: true };
      if (record.status === 'running') {
        throw new ExecutionError(409, 'EXECUTION_IN_PROGRESS', 'This request is already running. Check its execution record; do not start a duplicate paid request.', record.id, 5);
      }
      if (record.status === 'indeterminate') {
        throw new ExecutionError(409, 'EXECUTION_OUTCOME_UNKNOWN', 'The previous operation has an uncertain outcome. It will not be retried automatically. Inspect the execution record and provider usage before intentionally starting a new request.', record.id);
      }
      throw new ExecutionError(409, 'EXECUTION_ALREADY_FAILED', 'This operation previously failed. Its record is retained; an intentional new attempt requires a new Idempotency-Key and may incur another provider charge.', record.id);
    }

    let output: T;
    let resultJson: string;
    let outputHash: string;
    try {
      output = await executeProvider(executionMetadata(record));
      try { resultJson = this.runtime.serialize(output); }
      catch { throw new ExecutionError(502, 'INVALID_EXECUTION_RESULT', 'The operation did not return valid finite JSON data.'); }
      if (this.runtime.byteLength(resultJson) > EXECUTION_RESULT_BYTES) {
        throw new ExecutionError(502, 'EXECUTION_RESULT_TOO_LARGE', 'The operation result exceeds its durable storage limit.');
      }
      outputHash = await this.runtime.hash(resultJson);
    } catch (error) {
      const known = error instanceof AppError && KNOWN_FAILURE_CODES.has(error.code);
      const uncertain = !known;
      const code = error instanceof AppError && (known || UNCERTAIN_CODES.has(error.code)) ? error.code : 'EXECUTION_OUTCOME_UNKNOWN';
      const failed = await this.storage(() => this.repository.fail(record, record.id, record.claimToken, uncertain ? 'indeterminate' : 'failed', code, this.now()), record.id);
      if (!failed || failed.status === 'running') {
        throw new ExecutionError(503, 'EXECUTION_PERSISTENCE_FAILED', 'The operation outcome could not be durably confirmed. Check the execution record before any intentional retry.', record.id);
      }
      const status = error instanceof AppError && (known || UNCERTAIN_CODES.has(error.code)) && error.status >= 400 && error.status <= 599 ? error.status : 502;
      throw new ExecutionError(status, code,
        uncertain
          ? 'The provider operation may have completed, but its outcome is uncertain. It will not be retried automatically. Inspect the execution record and provider usage before intentionally trying again.'
          : 'The operation did not produce an accepted result. Its failed execution record is retained. A new paid attempt requires a new Idempotency-Key.',
        record.id);
    }

    let saved: StoredExecution | null;
    try { saved = await this.repository.complete(record, record.id, record.claimToken, resultJson, outputHash, this.now()); }
    catch {
      // A provider result without confirmed persistence is never returned as a
      // successful application result. The original claim remains recoverable.
      try { await this.repository.fail(record, record.id, record.claimToken, 'indeterminate', 'EXECUTION_PERSISTENCE_FAILED', this.now()); } catch { /* The lease will expose uncertainty when storage recovers. */ }
      throw new ExecutionError(503, 'EXECUTION_PERSISTENCE_FAILED', 'A provider response was received, but durable persistence could not be confirmed. Check the execution record before any intentional retry.', record.id);
    }
    if (!saved) {
      await this.storage(() => this.repository.expire(record, record.id, this.now()), record.id);
      throw new ExecutionError(409, 'EXECUTION_OUTCOME_UNKNOWN', 'The execution lease expired before its result could be committed. No automatic retry will occur.', record.id);
    }
    // Rehydrate the persisted canonical representation so first responses and
    // replays have the same JSON values and do not leak in-memory object extras.
    return { job: executionMetadata(saved), result: await this.result<T>(saved), replayed: false };
  }

  async get<T = unknown>(scope: ExecutionScope, id: string): Promise<ExecutionDetails<T>> {
    validateExecutionScope(scope); validateExecutionId(id);
    const record = await this.storage(() => this.repository.find(scope, id), id);
    if (!record) throw new ExecutionError(404, 'EXECUTION_NOT_FOUND', 'The execution record was not found.');
    const current = await this.current(record);
    if (current.status === 'succeeded') return { job: executionMetadata(current), result: await this.result<T>(current), integrityVerified: true };
    return { job: executionMetadata(current), result: null, integrityVerified: false };
  }

  async list(scope: ExecutionScope, options: { limit?: number; cursor?: string } = {}): Promise<ExecutionPage> {
    validateExecutionScope(scope);
    const limit = options.limit ?? 20;
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
      throw new ExecutionError(400, 'INVALID_EXECUTION_LIMIT', 'Execution page size must be an integer from 1 to 50.');
    }
    const cursor = parseExecutionCursor(options.cursor);
    const rows = await this.storage(() => this.repository.list(scope, limit + 1, cursor));
    const selected = rows.slice(0, limit);
    const jobs = [];
    for (const row of selected) jobs.push(executionMetadata(await this.current(row)));
    const last = selected.at(-1);
    return { jobs, nextCursor: rows.length > limit && last ? `${last.createdAt}~${last.id}` : null };
  }
}
