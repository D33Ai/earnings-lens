'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { permissionsFor } from '../src/domain/access.ts';
import type { WorkspaceAccess, WorkspaceRole } from '../src/domain/access.ts';
import { ApiRequestError, describeApiError, requestJson } from '../src/client/api.ts';

const STORAGE_KEY = 'earnings-lens:workspace:v2';
type WorkspacePayload = { workspaces: WorkspaceAccess[]; currentWorkspace: WorkspaceAccess; userId: string };

export interface WorkspaceSession {
  enabled: boolean;
  current: WorkspaceAccess | null;
  workspaces: WorkspaceAccess[];
  userId: string | null;
  error: string | null;
  loading: boolean;
  select(id: string): Promise<void>;
  refresh(): Promise<void>;
  request<T = Record<string, unknown>>(path: string, options?: RequestInit): Promise<T>;
}

function storedSelection(): string | undefined {
  try {
    const id = window.localStorage.getItem(STORAGE_KEY);
    return id && /^ws_[a-f0-9]{32}$/.test(id) ? id : undefined;
  } catch { return undefined; }
}

function parseWorkspace(value: unknown): WorkspaceAccess {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiRequestError('The workspace response is invalid.', { code: 'INVALID_WORKSPACE_RESPONSE' });
  const item = value as Record<string, unknown>;
  if (typeof item.id !== 'string' || !/^ws_[a-f0-9]{32}$/.test(item.id) || typeof item.name !== 'string'
    || !['owner', 'analyst', 'reviewer', 'viewer'].includes(String(item.role)) || !Number.isSafeInteger(item.memberVersion)
    || Number(item.memberVersion) < 1 || typeof item.personal !== 'boolean') {
    throw new ApiRequestError('The workspace response is invalid.', { code: 'INVALID_WORKSPACE_RESPONSE' });
  }
  const role = item.role as WorkspaceRole;
  return { id: item.id, name: item.name, personal: item.personal, role, memberVersion: Number(item.memberVersion), permissions: permissionsFor(role) };
}

function parsePayload(data: WorkspacePayload): WorkspacePayload {
  if (!data || typeof data !== 'object' || !Array.isArray(data.workspaces) || typeof data.userId !== 'string' || !data.userId) {
    throw new ApiRequestError('The authenticated workspace response is invalid.', { code: 'INVALID_WORKSPACE_RESPONSE' });
  }
  return { workspaces: data.workspaces.map(parseWorkspace), currentWorkspace: parseWorkspace(data.currentWorkspace), userId: data.userId };
}

export function useResearchWorkspaces(enabled: boolean): WorkspaceSession {
  const [current, setCurrent] = useState<WorkspaceAccess | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceAccess[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const enabledRef = useRef(enabled);
  const currentRef = useRef<WorkspaceAccess | null>(null);
  const selectedRef = useRef<string | undefined>(undefined);
  const generation = useRef(0);
  const mounted = useRef(false);
  enabledRef.current = enabled;

  const load = useCallback(async (selected?: string, fallBack = true): Promise<void> => {
    if (!enabledRef.current || !mounted.current) return;
    const revision = ++generation.current;
    currentRef.current = null;
    setCurrent(null); setLoading(true); setError(null);
    try {
      let data: WorkspacePayload;
      try { data = await requestJson<WorkspacePayload>('/api/workspaces', { headers: selected ? { 'X-Workspace-ID': selected } : undefined }); }
      catch (failure) {
        if (!selected || !fallBack || !(failure instanceof ApiRequestError) || ![403, 404].includes(failure.status)) throw failure;
        // A removed or inaccessible stored selection cannot select another
        // tenant implicitly for an in-flight operation. Bootstrap starts anew.
        data = await requestJson<WorkspacePayload>('/api/workspaces');
      }
      const accepted = parsePayload(data);
      if (!mounted.current || !enabledRef.current || revision !== generation.current) return;
      selectedRef.current = accepted.currentWorkspace.id;
      currentRef.current = accepted.currentWorkspace;
      setCurrent(accepted.currentWorkspace); setWorkspaces(accepted.workspaces); setUserId(accepted.userId);
      try { window.localStorage.setItem(STORAGE_KEY, accepted.currentWorkspace.id); } catch { /* Selection persistence is optional. */ }
    } catch (failure) {
      if (!mounted.current || revision !== generation.current) return;
      currentRef.current = null; setCurrent(null); setError(describeApiError(failure));
    } finally {
      if (mounted.current && revision === generation.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    if (enabled) void load(selectedRef.current || storedSelection());
    else {
      generation.current++; currentRef.current = null;
      setCurrent(null); setWorkspaces([]); setUserId(null); setError(null); setLoading(false);
    }
    return () => { mounted.current = false; generation.current++; currentRef.current = null; };
  }, [enabled, load]);

  const select = useCallback(async (id: string): Promise<void> => {
    if (!/^ws_[a-f0-9]{32}$/.test(id)) {
      setError('Choose a valid research workspace.'); return;
    }
    selectedRef.current = id;
    await load(id, false);
  }, [load]);
  const refresh = useCallback(async (): Promise<void> => { await load(selectedRef.current || storedSelection()); }, [load]);

  const request = useCallback(async <T,>(path: string, options: RequestInit = {}): Promise<T> => {
    const workspace = currentRef.current;
    if (!enabledRef.current || !mounted.current || !workspace) {
      throw new ApiRequestError('Wait for an authenticated research workspace before running or saving this operation.', { code: 'WORKSPACE_NOT_READY' });
    }
    const revision = generation.current;
    const headers = new Headers(options.headers);
    headers.set('X-Workspace-ID', workspace.id);
    try {
      const data = await requestJson<T>(path, { ...options, headers });
      if (!enabledRef.current || !mounted.current || revision !== generation.current || currentRef.current?.id !== workspace.id) {
        throw new ApiRequestError('The workspace changed while this request was running. Its result was not applied here; review the original workspace’s saved records or execution history.', { code: 'STALE_WORKSPACE_RESPONSE' });
      }
      return data;
    } catch (failure) {
      if (revision !== generation.current || !enabledRef.current) {
        throw new ApiRequestError('The workspace changed while this request was running. Check the original workspace’s records before repeating an operation.', {
          code: 'STALE_WORKSPACE_RESPONSE',
          ...(failure instanceof ApiRequestError ? { requestId: failure.requestId, jobId: failure.jobId } : {}),
        });
      }
      throw failure;
    }
  }, []);

  return useMemo(() => ({ enabled, current, workspaces, userId, error, loading, select, refresh, request }),
    [enabled, current, workspaces, userId, error, loading, select, refresh, request]);
}
