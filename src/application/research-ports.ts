import type { WorkspaceAccess, WorkspaceRole } from '../domain/access.ts';
import type { AuditEvent, GovernanceRecord, GovernanceTransition, Page, PageOptions, ResearchState, ResearchSummary, SavedResearch, StoredResearch, WorkspaceMember } from '../domain/research.ts';

/** Durable adapter contract. Mutations recheck membership inside their transaction. */
export interface ResearchRepository {
  ensurePersonalWorkspace(actorId: string): Promise<WorkspaceAccess>;
  access(actorId: string, workspaceId: string): Promise<WorkspaceAccess>;
  listWorkspaces(actorId: string): Promise<WorkspaceAccess[]>;
  createWorkspace(actorId: string, name: string): Promise<WorkspaceAccess>;
  listMembers(actorId: string, access: WorkspaceAccess): Promise<WorkspaceMember[]>;
  setMember(actorId: string, access: WorkspaceAccess, userId: string, role: Exclude<WorkspaceRole, 'owner'> | null): Promise<void>;
  saveRun(actorId: string, access: WorkspaceAccess, snapshot: Record<string, unknown>): Promise<SavedResearch>;
  listRuns(actorId: string, access: WorkspaceAccess, options: PageOptions): Promise<Page<ResearchSummary>>;
  getRun(actorId: string, access: WorkspaceAccess, runId: string): Promise<StoredResearch>;
  getGovernance(actorId: string, access: WorkspaceAccess, runId: string): Promise<GovernanceRecord>;
  transition(actorId: string, access: WorkspaceAccess, current: GovernanceRecord, transition: GovernanceTransition, nextState: ResearchState): Promise<GovernanceRecord>;
  listAudit(actorId: string, access: WorkspaceAccess, options: PageOptions): Promise<Page<AuditEvent>>;
}
