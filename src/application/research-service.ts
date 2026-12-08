import { assertPermission, validateAssignableRole, validateSubject, validateWorkspaceId, validateWorkspaceName } from '../domain/access.ts';
import type { Permission } from '../domain/access.ts';
import { nextResearchState, validateRunId, validateTransition } from '../domain/research.ts';
import type { GovernanceTransition, PageOptions } from '../domain/research.ts';
import { AppError } from '../domain/errors.ts';
import { hashValuationInput, MODEL_VERSION, normalizeAssumptions, normalizeFinancials, valueCompany, ValuationInputError } from '../core/valuation.ts';
import type { Financials, ValuationAssumptions } from '../core/valuation.ts';
import type { ResearchRepository } from './research-ports.ts';

export class ResearchService {
  private readonly repository: ResearchRepository;
  constructor(repository: ResearchRepository) { this.repository = repository; }

  async resolveWorkspace(actorId: string, workspaceId?: string | null) {
    validateSubject(actorId);
    return workspaceId ? this.repository.access(actorId, validateWorkspaceId(workspaceId)) : this.repository.ensurePersonalWorkspace(actorId);
  }

  async requireAccess(actorId: string, workspaceId: string, permission: Permission) {
    const access = await this.resolveWorkspace(actorId, workspaceId);
    assertPermission(access, permission);
    return access;
  }

  async listWorkspaces(actorId: string) {
    validateSubject(actorId);
    await this.repository.ensurePersonalWorkspace(actorId);
    return this.repository.listWorkspaces(actorId);
  }

  async createWorkspace(actorId: string, name: string) {
    validateSubject(actorId);
    return this.repository.createWorkspace(actorId, validateWorkspaceName(name));
  }

  async listMembers(actorId: string, workspaceId: string) {
    return this.repository.listMembers(actorId, await this.requireAccess(actorId, workspaceId, 'members:manage'));
  }

  async setMember(actorId: string, workspaceId: string, change: { userId: string; role: unknown }) {
    const access = await this.requireAccess(actorId, workspaceId, 'members:manage');
    const userId = validateSubject(change.userId);
    const role = validateAssignableRole(change.role);
    if (actorId === userId) throw new AppError(409, 'OWNER_MEMBERSHIP_IMMUTABLE', 'The workspace owner cannot demote or remove their own membership.');
    await this.repository.setMember(actorId, access, userId, role);
    return { workspaceId, userId, role, active: role !== null };
  }

  async saveRun(actorId: string, workspaceId: string, snapshot: Record<string, unknown>) {
    const access = await this.requireAccess(actorId, workspaceId, 'research:write');
    try {
      // The use case recalculates independently, even if an HTTP adapter already did so.
      const financials = normalizeFinancials(snapshot.financials as Financials);
      const assumptions = normalizeAssumptions(snapshot.assumptions as ValuationAssumptions);
      const immutable = { ...snapshot, financials, assumptions, modelVersion: MODEL_VERSION, valuation: valueCompany(financials, assumptions), financialInputHash: await hashValuationInput(financials, assumptions) };
      return this.repository.saveRun(actorId, access, immutable);
    } catch (error) {
      if (error instanceof ValuationInputError) throw new AppError(400, error.code, error.message);
      throw error;
    }
  }

  async listRuns(actorId: string, workspaceId: string, options: PageOptions = {}) {
    return this.repository.listRuns(actorId, await this.requireAccess(actorId, workspaceId, 'research:read'), options);
  }

  async getRun(actorId: string, workspaceId: string, runId: string) {
    return this.repository.getRun(actorId, await this.requireAccess(actorId, workspaceId, 'research:read'), validateRunId(runId));
  }

  async getGovernance(actorId: string, workspaceId: string, runId: string) {
    return this.repository.getGovernance(actorId, await this.requireAccess(actorId, workspaceId, 'research:read'), validateRunId(runId));
  }

  async transition(actorId: string, workspaceId: string, value: GovernanceTransition) {
    const transition = validateTransition(value);
    const access = await this.resolveWorkspace(actorId, workspaceId);
    const current = await this.repository.getGovernance(actorId, access, transition.runId);
    const nextState = nextResearchState(actorId, access, current, transition);
    return this.repository.transition(actorId, access, current, transition, nextState);
  }

  async listAudit(actorId: string, workspaceId: string, options: PageOptions = {}) {
    return this.repository.listAudit(actorId, await this.requireAccess(actorId, workspaceId, 'audit:read'), options);
  }
}
