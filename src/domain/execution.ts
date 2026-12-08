import { AppError } from './errors.ts';

export type ExecutionOperation = 'analysis' | 'transcription';
export type ExecutionStatus = 'running' | 'succeeded' | 'failed' | 'indeterminate';
export type ExecutionScope = { workspaceId: string; userId: string };

export type ExecutionCommand = ExecutionScope & {
  operation: ExecutionOperation;
  requestFingerprint: string;
  idempotencyKey: string;
  requestId: string;
};

/** Metadata exposed to the requesting principal; keys and claim tokens stay private. */
export type ExecutionJob = ExecutionScope & {
  id: string;
  operation: ExecutionOperation;
  status: ExecutionStatus;
  inputHash: string;
  outputHash: string | null;
  requestId: string;
  createdAt: string;
  updatedAt: string;
  leaseExpiresAt: string;
  completedAt: string | null;
  failureCode: string | null;
};

export type StoredExecution = ExecutionJob & {
  idempotencyKey: string;
  claimToken: string;
  resultJson: string | null;
};

export type ExecutionPage = { jobs: ExecutionJob[]; nextCursor: string | null };
export type ExecutionResult<T = unknown> = { job: ExecutionJob; result: T; replayed: boolean };
export type ExecutionDetails<T = unknown> = { job: ExecutionJob; result: T | null; integrityVerified: boolean };

export const EXECUTION_LEASE_MS = 180_000;
export const EXECUTION_RESULT_BYTES = 1_000_000;
export const EXECUTION_DAILY_USER_LIMIT = 60;
export const EXECUTION_DAILY_GLOBAL_LIMIT = 500;

export class ExecutionError extends AppError {
  jobId?: string;
  retryAfterSeconds?: number;
  constructor(status: number, code: string, message: string, jobId?: string, retryAfterSeconds?: number) {
    super(status, code, message);
    this.name = 'ExecutionError';
    this.jobId = jobId;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function validateExecutionScope(scope: ExecutionScope): void {
  if (!scope || typeof scope.workspaceId !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(scope.workspaceId)
    || typeof scope.userId !== 'string' || scope.userId.length < 1 || scope.userId.length > 250 || /[\u0000-\u001f\u007f]/.test(scope.userId)) {
    throw new ExecutionError(400, 'INVALID_EXECUTION_SCOPE', 'A valid authenticated workspace and principal are required.');
  }
}

export function validateExecutionCommand(command: ExecutionCommand): void {
  validateExecutionScope(command);
  if (command.operation !== 'analysis' && command.operation !== 'transcription') {
    throw new ExecutionError(400, 'INVALID_EXECUTION_OPERATION', 'Unsupported execution operation.');
  }
  if (typeof command.requestFingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(command.requestFingerprint)) {
    throw new ExecutionError(400, 'INVALID_EXECUTION_FINGERPRINT', 'A canonical request SHA-256 fingerprint is required.');
  }
  if (typeof command.idempotencyKey !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(command.idempotencyKey)) {
    throw new ExecutionError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Send an Idempotency-Key of 8–128 ASCII letters, digits, dots, underscores, colons, or hyphens. Reuse it only for the same request.');
  }
  if (typeof command.requestId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(command.requestId)) {
    throw new ExecutionError(400, 'INVALID_REQUEST_ID', 'A valid server request identifier is required.');
  }
}

export function validateExecutionId(id: string): void {
  if (typeof id !== 'string' || !/^job_[a-f0-9]{32}$/.test(id)) {
    throw new ExecutionError(400, 'INVALID_EXECUTION_ID', 'Invalid execution record identifier.');
  }
}

export function executionMetadata(record: StoredExecution): ExecutionJob {
  return {
    id: record.id, workspaceId: record.workspaceId, userId: record.userId,
    operation: record.operation, status: record.status, inputHash: record.inputHash,
    outputHash: record.outputHash, requestId: record.requestId,
    createdAt: record.createdAt, updatedAt: record.updatedAt,
    leaseExpiresAt: record.leaseExpiresAt, completedAt: record.completedAt, failureCode: record.failureCode,
  };
}

export function parseExecutionCursor(cursor: string | undefined): { createdAt: string; id: string } | null {
  if (cursor === undefined || cursor === '') return null;
  if (typeof cursor !== 'string' || cursor.length > 100) throw new ExecutionError(400, 'INVALID_EXECUTION_CURSOR', 'Invalid execution pagination cursor.');
  const pieces = cursor.split('~');
  if (pieces.length !== 2 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(pieces[0])
    || !Number.isFinite(Date.parse(pieces[0])) || new Date(pieces[0]).toISOString() !== pieces[0]
    || !/^job_[a-f0-9]{32}$/.test(pieces[1])) {
    throw new ExecutionError(400, 'INVALID_EXECUTION_CURSOR', 'Invalid execution pagination cursor.');
  }
  return { createdAt: pieces[0], id: pieces[1] };
}
