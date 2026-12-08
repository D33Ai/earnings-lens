import { AppError } from './errors.ts';
import { assertPermission } from './access.ts';
import type { WorkspaceAccess, WorkspaceRole } from './access.ts';

export type ResearchState = 'draft' | 'in_review' | 'approved' | 'rejected' | 'released';
export type ResearchAction = 'submit' | 'approve' | 'reject' | 'release';
export interface GovernanceRecord {
  runId: string;
  workspaceId: string;
  authorId: string;
  state: ResearchState;
  version: number;
  contentHash: string;
  approvedContentHash: string | null;
  reviewedBy: string | null;
  updatedAt: string;
}
export interface GovernanceTransition {
  runId: string;
  action: ResearchAction;
  expectedVersion: number;
  note?: string;
}
export interface WorkspaceMember { userId: string; role: WorkspaceRole; version: number; createdAt: string; updatedAt: string }
export interface PageOptions { limit?: number; cursor?: string | null }
export interface Page<T> { items: T[]; nextCursor: string | null }
export interface ResearchSummary {
  id: string; company: string; ticker: string; modelVersion: string; inputHash: string;
  contentHash: string; createdAt: string; authorId: string; governance: GovernanceRecord;
}
export interface StoredResearch {
  id: string; workspaceId: string; createdAt: string; contentHash: string; integrityVerified: true;
  snapshot: Record<string, unknown>; governance: GovernanceRecord;
}
export interface SavedResearch { id: string; workspaceId: string; createdAt: string; contentHash: string; duplicate: boolean; governance: GovernanceRecord }
export interface AuditEvent {
  id: string; workspaceId: string; actorId: string; action: string; targetId: string;
  detail: Record<string, unknown>; createdAt: string;
}

export function validateRunId(value: unknown): string {
  if (typeof value !== 'string' || !/^run_[a-f0-9]{32}$/.test(value)) throw new AppError(400, 'INVALID_RUN_ID', 'Invalid research record ID.');
  return value;
}

export function validateTransition(value: GovernanceTransition): GovernanceTransition {
  validateRunId(value.runId);
  if (!['submit', 'approve', 'reject', 'release'].includes(value.action)) throw new AppError(400, 'INVALID_RESEARCH_ACTION', 'Choose submit, approve, reject or release.');
  if (!Number.isSafeInteger(value.expectedVersion) || value.expectedVersion < 1) throw new AppError(400, 'INVALID_RESEARCH_VERSION', 'Supply the current governance version.');
  if (value.note !== undefined && (typeof value.note !== 'string' || value.note.length > 2000)) throw new AppError(400, 'INVALID_REVIEW_NOTE', 'Review notes must be text of at most 2,000 characters.');
  if (value.action === 'reject' && !value.note?.trim()) throw new AppError(400, 'REJECTION_REASON_REQUIRED', 'Explain why the research was rejected.');
  return { ...value, note: value.note?.trim() ?? '' };
}

export function nextResearchState(actorId: string, access: WorkspaceAccess, current: GovernanceRecord, transition: GovernanceTransition): ResearchState {
  if (current.workspaceId !== access.id) throw new AppError(404, 'RUN_NOT_FOUND', 'The research record was not found.');
  if (current.version !== transition.expectedVersion) throw new AppError(409, 'STALE_RESEARCH_VERSION', 'The research workflow changed. Refresh it before taking another action.');
  if (transition.action === 'submit') {
    assertPermission(access, 'research:submit');
    if (access.role !== 'owner' && current.authorId !== actorId) throw new AppError(403, 'AUTHOR_REQUIRED', 'Only the author or workspace owner may submit this record.');
    if (current.state !== 'draft') throw new AppError(409, 'INVALID_RESEARCH_TRANSITION', 'Only a draft can be submitted. Rejected research requires a new immutable revision.');
    return 'in_review';
  }
  if (transition.action === 'approve' || transition.action === 'reject') {
    assertPermission(access, 'research:review');
    if (current.authorId === actorId) throw new AppError(403, 'INDEPENDENT_REVIEW_REQUIRED', 'The author cannot review their own research, including when they own the workspace.');
    if (current.state !== 'in_review') throw new AppError(409, 'INVALID_RESEARCH_TRANSITION', 'Only research in review can be approved or rejected.');
    return transition.action === 'approve' ? 'approved' : 'rejected';
  }
  assertPermission(access, 'research:release');
  if (current.state !== 'approved' || current.approvedContentHash !== current.contentHash || !current.reviewedBy || current.reviewedBy === current.authorId) {
    throw new AppError(409, 'APPROVAL_REQUIRED', 'Release requires independent approval of this exact immutable content.');
  }
  return 'released';
}
