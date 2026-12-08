import { AppError } from './errors.ts';

export const WORKSPACE_ROLES = ['owner', 'analyst', 'reviewer', 'viewer'] as const;
export type WorkspaceRole = typeof WORKSPACE_ROLES[number];
export type Permission = 'research:read' | 'research:write' | 'research:submit' | 'research:review' | 'research:release' | 'members:manage' | 'evidence:run' | 'audit:read';

const grants: Record<WorkspaceRole, readonly Permission[]> = {
  owner: ['research:read', 'research:write', 'research:submit', 'research:review', 'research:release', 'members:manage', 'evidence:run', 'audit:read'],
  analyst: ['research:read', 'research:write', 'research:submit', 'evidence:run', 'audit:read'],
  reviewer: ['research:read', 'research:review', 'evidence:run', 'audit:read'],
  viewer: ['research:read', 'audit:read'],
};

export interface WorkspaceAccess {
  id: string;
  name: string;
  personal: boolean;
  role: WorkspaceRole;
  memberVersion: number;
  permissions: readonly Permission[];
}

export function permissionsFor(role: WorkspaceRole): readonly Permission[] { return [...grants[role]]; }

export function assertPermission(access: WorkspaceAccess, permission: Permission): void {
  // The role is loaded from durable membership. Ignore caller-supplied grant arrays.
  if (!grants[access.role]?.includes(permission)) throw new AppError(403, 'PERMISSION_DENIED', `Your workspace role does not permit ${permission}.`);
}

export function validateSubject(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value !== value.trim() || value.length > 250 || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new AppError(400, 'INVALID_USER_ID', 'A stable authenticated user ID is required.');
  }
  return value;
}

export function validateWorkspaceId(value: unknown): string {
  if (typeof value !== 'string' || !/^ws_[a-f0-9]{32}$/.test(value)) throw new AppError(400, 'INVALID_WORKSPACE_ID', 'Invalid workspace ID.');
  return value;
}

export function validateWorkspaceName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 80 || /[\u0000-\u001f\u007f]/.test(value)) throw new AppError(400, 'INVALID_WORKSPACE_NAME', 'Workspace name must be between 1 and 80 characters.');
  return value.trim();
}

export function validateAssignableRole(value: unknown): Exclude<WorkspaceRole, 'owner'> | null {
  if (value === null) return null;
  if (value !== 'analyst' && value !== 'reviewer' && value !== 'viewer') throw new AppError(400, 'INVALID_MEMBER_ROLE', 'Members may be assigned analyst, reviewer or viewer; use null to revoke access. Ownership cannot be reassigned.');
  return value;
}
