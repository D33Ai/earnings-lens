import { ApiError, assertSameOrigin, json, readJson, requireString, requireUser } from './http.ts';
import { getCapabilities } from './config.ts';
import type { AppEnvironment } from './config.ts';
import { MODEL_VERSION, ValuationInputError } from '../core/valuation.ts';
import { evaluateResearch } from '../application/valuation-service.ts';
import { analyzeTranscript, PROMPT_VERSION } from '../application/evidence-service.ts';
import type { AgentProvider } from '../application/evidence-service.ts';
import { ResearchService } from '../application/research-service.ts';
import type { GovernanceTransition } from '../domain/research.ts';
import { validateTranscript } from '../domain/evidence.ts';
import { canonicalJson } from '../domain/validation.ts';
import { D1ResearchRepository } from '../infrastructure/d1/research-repository.ts';
import { createExecutionService } from '../infrastructure/d1/execution-repository.ts';
import { OpenAIResponsesProvider } from '../infrastructure/providers/responses.ts';
import { parseAudioUpload, transcribeAudio } from '../infrastructure/providers/transcription.ts';
import { fetchSecFacts } from '../infrastructure/providers/sec.ts';
import { sha256 } from '../infrastructure/crypto.ts';
import { requireDatabase, reserveProviderBudget, reserveQuota } from './storage.ts';
import { API_VERSION, createRequestContext, finishRequest, publicError } from './request-context.ts';
import type { RequestContext, RequestEvent } from './request-context.ts';
import { researchSnapshot } from './research-input.ts';

/** Infrastructure dependencies may be replaced in contract tests, never by a client. */
export interface ApiDependencies {
  log?: (event: RequestEvent) => void;
  agentProvider?: AgentProvider;
  transcribe?: typeof transcribeAudio;
  secFacts?: typeof fetchSecFacts;
}

function pageOptions(url: URL) {
  return { ...(url.searchParams.has('limit') ? { limit: Number(url.searchParams.get('limit')) } : {}), cursor: url.searchParams.get('cursor') || undefined };
}
function authenticated(request: Request): boolean { try { requireUser(request); return true; } catch { return false; } }

async function dispatchApi(request: Request, env: AppEnvironment, context: RequestContext, dependencies: ApiDependencies): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/$/, '');
  if (request.method === 'GET' && path === '/api/health') {
    return json({ status: 'ok', apiVersion: API_VERSION, modelVersion: MODEL_VERSION, mode: getCapabilities(env).mode });
  }
  if (request.method === 'GET' && path === '/api/capabilities') return json({ ...getCapabilities(env), authenticated: authenticated(request) });
  if (request.method === 'GET' && path === '/api/ready') {
    let database = 'unavailable';
    if (env.DB) {
      try {
        await env.DB.batch([
          env.DB.prepare('SELECT id FROM workspaces LIMIT 1'),
          env.DB.prepare('SELECT id FROM execution_jobs LIMIT 1'),
          env.DB.prepare('SELECT run_id FROM research_governance LIMIT 1'),
        ]);
        database = 'ready';
      } catch { /* No database or schema details are returned. */ }
    }
    return json({ status: database === 'ready' ? 'ready' : 'degraded', apiVersion: API_VERSION, database, deterministicEngine: 'available', ai: env.OPENAI_API_KEY?.trim() ? 'configured' : 'unconfigured', providerVerification: 'configuration_only' }, database === 'ready' ? 200 : 503);
  }
  if (request.method === 'POST') assertSameOrigin(request);
  if (request.method === 'POST' && path === '/api/valuate') return json(await evaluateResearch(await readJson(request)));

  const protectedRoutes = ['/api/analyze', '/api/transcribe', '/api/runs', '/api/sec', '/api/workspaces', '/api/members', '/api/governance', '/api/audit', '/api/jobs'];
  if (!protectedRoutes.includes(path) || !['GET', 'POST'].includes(request.method)) {
    throw new ApiError(404, 'NOT_FOUND', 'API route or method not found.');
  }
  const userId = requireUser(request);
  if (request.method === 'POST' && ['/api/analyze', '/api/transcribe'].includes(path) && !env.OPENAI_API_KEY?.trim()) {
    throw new ApiError(503, 'AI_NOT_CONFIGURED', 'Live AI requires a server-side API key. The reproducible demo and text transcript import remain available.');
  }
  const database = requireDatabase(env.DB);
  const research = new ResearchService(new D1ResearchRepository(database));
  const executions = createExecutionService(database);
  const selectedWorkspace = request.headers.get('x-workspace-id');
  const workspace = await research.resolveWorkspace(userId, selectedWorkspace);
  const scope = { userId, workspaceId: workspace.id };

  if (path === '/api/workspaces' && request.method === 'GET') {
    return json({ workspaces: await research.listWorkspaces(userId), currentWorkspace: workspace, userId });
  }
  if (path === '/api/workspaces' && request.method === 'POST') {
    const body = await readJson(request);
    return json({ workspace: await research.createWorkspace(userId, requireString(body.name, 'name', 80)) }, 201);
  }
  if (path === '/api/members' && request.method === 'GET') return json({ members: await research.listMembers(userId, workspace.id), workspaceId: workspace.id });
  if (path === '/api/members' && request.method === 'POST') {
    const body = await readJson(request);
    return json(await research.setMember(userId, workspace.id, { userId: requireString(body.userId, 'userId', 250), role: body.role }));
  }
  if (path === '/api/analyze' && request.method === 'POST') {
    await research.requireAccess(userId, workspace.id, 'evidence:run');
    const transcript = validateTranscript(await readJson(request));
    const model = env.OPENAI_ANALYSIS_MODEL || 'gpt-5-mini';
    const execution = await executions.execute({
      ...scope, operation: 'analysis', requestId: context.requestId,
      idempotencyKey: request.headers.get('idempotency-key') || '',
      requestFingerprint: await sha256(canonicalJson({ operation: 'analysis-v1', model, promptVersion: PROMPT_VERSION, transcript })),
    }, async () => {
      await research.requireAccess(userId, workspace.id, 'evidence:run');
      await reserveProviderBudget(database, userId, 2, workspace.id);
      return analyzeTranscript(transcript, dependencies.agentProvider || new OpenAIResponsesProvider(env.OPENAI_API_KEY!, model), { now: () => new Date().toISOString(), hash: sha256 });
    });
    await research.requireAccess(userId, workspace.id, 'evidence:run');
    return json({ ...execution.result, execution: { ...execution.job, replayed: execution.replayed } });
  }
  if (path === '/api/transcribe' && request.method === 'POST') {
    await research.requireAccess(userId, workspace.id, 'evidence:run');
    const file = await parseAudioUpload(request);
    const model = env.OPENAI_TRANSCRIPTION_MODEL || 'gpt-transcribe';
    const execution = await executions.execute({
      ...scope, operation: 'transcription', requestId: context.requestId,
      idempotencyKey: request.headers.get('idempotency-key') || '',
      requestFingerprint: await sha256(canonicalJson({ operation: 'transcription-v1', model, audioHash: await sha256(new Uint8Array(await file.arrayBuffer())), filename: file.name, mimeType: file.type })),
    }, async () => {
      await research.requireAccess(userId, workspace.id, 'evidence:run');
      await reserveProviderBudget(database, userId, 1, workspace.id);
      return (dependencies.transcribe || transcribeAudio)(file, env.OPENAI_API_KEY!, model);
    });
    await research.requireAccess(userId, workspace.id, 'evidence:run');
    return json({ ...execution.result, execution: { ...execution.job, replayed: execution.replayed } });
  }
  if (path === '/api/jobs' && request.method === 'GET') {
    await research.requireAccess(userId, workspace.id, 'research:read');
    const id = url.searchParams.get('id');
    const result = id ? await executions.get(scope, id) : await executions.list(scope, pageOptions(url));
    await research.requireAccess(userId, workspace.id, 'research:read');
    return json(result);
  }
  if (path === '/api/runs' && request.method === 'POST') {
    await research.requireAccess(userId, workspace.id, 'research:write');
    const snapshot = await researchSnapshot(await readJson(request), executions, scope);
    return json(await research.saveRun(userId, workspace.id, snapshot), 201);
  }
  if (path === '/api/runs' && request.method === 'GET') {
    const id = url.searchParams.get('id');
    if (id) return json(await research.getRun(userId, workspace.id, id));
    const page = await research.listRuns(userId, workspace.id, pageOptions(url));
    return json({ runs: page.items, nextCursor: page.nextCursor, workspaceId: workspace.id });
  }
  if (path === '/api/governance' && request.method === 'GET') {
    return json({ governance: await research.getGovernance(userId, workspace.id, url.searchParams.get('runId') || '') });
  }
  if (path === '/api/governance' && request.method === 'POST') {
    const body = await readJson(request);
    return json({ governance: await research.transition(userId, workspace.id, body as unknown as GovernanceTransition) });
  }
  if (path === '/api/audit' && request.method === 'GET') {
    const page = await research.listAudit(userId, workspace.id, pageOptions(url));
    return json({ events: page.items, nextCursor: page.nextCursor });
  }
  if (path === '/api/sec' && request.method === 'GET') {
    await research.requireAccess(userId, workspace.id, 'evidence:run');
    if (!env.SEC_USER_AGENT) throw new ApiError(503, 'SEC_NOT_CONFIGURED', 'A SEC contact user-agent must be configured before live filing imports.');
    await reserveQuota(database, `sec:${Math.floor(Date.now() / 1000)}:global`, 1, 2);
    await reserveQuota(database, `sec:${new Date().toISOString().slice(0, 10)}:${await sha256(userId)}`, 1, 100);
    return json(await (dependencies.secFacts || fetchSecFacts)(url.searchParams.get('cik') || '', env.SEC_USER_AGENT, url.searchParams.get('asOf') || new Date().toISOString().slice(0, 10)));
  }
  throw new ApiError(404, 'NOT_FOUND', 'API route or method not found.');
}

export async function handleApi(request: Request, env: AppEnvironment, dependencies: ApiDependencies = {}): Promise<Response> {
  const context = createRequestContext(request);
  const log = dependencies.log || (env.REQUEST_LOGGING === 'off' ? () => {} : event => console.info(JSON.stringify(event)));
  try { return finishRequest(await dispatchApi(request, env, context, dependencies), context, log); }
  catch (error) {
    const normalized = error instanceof ValuationInputError ? new ApiError(400, error.code, error.message) : error;
    const { response, code } = publicError(normalized, context);
    return finishRequest(response, context, log, code);
  }
}
