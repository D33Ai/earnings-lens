import { ApiError, assertSameOrigin, errorResponse, json, readJson, requireString, requireUser } from './http.ts';
import { getCapabilities } from './config.ts';
import type { AppEnvironment } from './config.ts';
import { analyzeTranscript, OpenAIResponsesProvider } from './agents.ts';
import { validateTranscript } from './transcript.ts';
import { parseAudioUpload, transcribeAudio } from './transcription.ts';
import { getResearchRun, listResearchRuns, requireDatabase, reserveProviderBudget, reserveQuota, saveResearchRun } from './storage.ts';
import { fetchSecFacts } from './sec.ts';
import { buildFundamentals, buildScenarios, buildSensitivity, hashValuationInput, MODEL_VERSION, normalizeAssumptions, normalizeFinancials, valueCompany, ValuationInputError } from '../core/valuation.ts';
import type { Financials, ValuationAssumptions } from '../core/valuation.ts';
import { assertTranscriptIssuer, validateQualitativeProvenance, validateSourceReferences } from './provenance.ts';

function valuationInput(body: Record<string, unknown>) {
  try {
    const financials = normalizeFinancials(body.financials as Financials);
    const assumptions = normalizeAssumptions(body.assumptions as ValuationAssumptions);
    return { financials, assumptions };
  } catch (error) {
    if (error instanceof ValuationInputError) throw new ApiError(400, error.code, error.message);
    throw error;
  }
}

function validatedValuation(body: Record<string, unknown>) {
  const input = valuationInput(body);
  try { return { ...input, valuation: valueCompany(input.financials, input.assumptions) }; }
  catch (error) { if (error instanceof ValuationInputError) throw new ApiError(400, error.code, error.message); throw error; }
}

export async function handleApi(request: Request, env: AppEnvironment): Promise<Response> {
  try {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/$/, '');
    if (request.method === 'GET' && path === '/api/health') return json({ status: 'ok', modelVersion: MODEL_VERSION, mode: getCapabilities(env).mode });
    if (request.method === 'GET' && path === '/api/capabilities') return json({ ...getCapabilities(env), authenticated: Boolean(request.headers.get('oai-authenticated-user-id')) });
    if (request.method === 'POST') assertSameOrigin(request);

    if (request.method === 'POST' && path === '/api/valuate') {
      const { financials, assumptions, valuation } = validatedValuation(await readJson(request));
      return json({ modelVersion: MODEL_VERSION, financialInputHash: await hashValuationInput(financials, assumptions), valuation, fundamentals: buildFundamentals(financials), scenarios: buildScenarios(financials, assumptions), sensitivity: buildSensitivity(financials, assumptions), financialMutation: false });
    }
    if (request.method === 'POST' && path === '/api/analyze') {
      const ownerId = requireUser(request);
      const transcript = validateTranscript(await readJson(request));
      if (!env.OPENAI_API_KEY?.trim()) throw new ApiError(503, 'AI_NOT_CONFIGURED', 'Live AI analysis needs a server-side API key. The reproducible demo remains available.');
      const database = requireDatabase(env.DB);
      await reserveProviderBudget(database, ownerId, 2);
      const provider = new OpenAIResponsesProvider(env.OPENAI_API_KEY, env.OPENAI_ANALYSIS_MODEL || 'gpt-5-mini');
      return json(await analyzeTranscript(transcript, provider));
    }
    if (request.method === 'POST' && path === '/api/transcribe') {
      const ownerId = requireUser(request);
      if (!env.OPENAI_API_KEY?.trim()) throw new ApiError(503, 'AI_NOT_CONFIGURED', 'Live transcription needs a server-side API key. You can paste or upload a text transcript.');
      const database = requireDatabase(env.DB);
      const file = await parseAudioUpload(request);
      await reserveProviderBudget(database, ownerId, 1);
      return json(await transcribeAudio(file, env.OPENAI_API_KEY, env.OPENAI_TRANSCRIPTION_MODEL || 'gpt-transcribe'));
    }
    if (path === '/api/runs' && request.method === 'POST') {
      const ownerId = requireUser(request);
      const database = requireDatabase(env.DB);
      const body = await readJson(request);
      const { financials, assumptions, valuation } = validatedValuation(body);
      const snapshot: Record<string, unknown> = {
        schemaVersion: 'research-record-v1', modelVersion: MODEL_VERSION, financials, assumptions, valuation,
        financialInputHash: await hashValuationInput(financials, assumptions),
        notes: body.notes === undefined ? '' : requireString(body.notes, 'notes', 10_000, 0),
        inputApproval: { status: 'analyst_submitted', meaning: 'The signed-in analyst submitted these values; provenance must still be independently reviewed.' },
      };
      const transcript = body.transcript === undefined ? undefined : validateTranscript(body.transcript as Record<string, unknown>);
      if (transcript) { assertTranscriptIssuer(transcript, financials); snapshot.transcript = transcript; }
      if (body.sourceReferences !== undefined) {
        snapshot.sourceReferences = validateSourceReferences(body.sourceReferences);
        snapshot.sourceReferenceStatus = 'client_submitted_references; source contents not independently fetched or attested during save';
      }
      if (body.qualitative !== undefined && body.qualitative !== null) {
        if (!body.qualitative || typeof body.qualitative !== 'object' || Array.isArray(body.qualitative)) throw new ApiError(400, 'INVALID_QUALITATIVE', 'Qualitative content must be a JSON object.');
        snapshot.qualitative = { content: body.qualitative, provenanceStatus: 'client_submitted_attachment', acceptedAsVerifiedAiOutput: false };
        const qualitative = body.qualitative as Record<string, unknown>;
        if (qualitative.provenance !== undefined && qualitative.provenance !== null) snapshot.qualitativeProvenance = await validateQualitativeProvenance(qualitative.provenance, qualitative.analysis, transcript);
      }
      if (body.qualitativeProvenance !== undefined && body.qualitativeProvenance !== null) snapshot.qualitativeProvenance = await validateQualitativeProvenance(body.qualitativeProvenance, body.qualitative, transcript);
      // The server calculates the valuation. Client-supplied prices/results are ignored.
      return json(await saveResearchRun(database, ownerId, snapshot), 201);
    }
    if (path === '/api/runs' && request.method === 'GET') {
      const ownerId = requireUser(request);
      const database = requireDatabase(env.DB);
      const id = url.searchParams.get('id');
      if (id) {
        if (!/^run_[a-f0-9]{32}$/.test(id)) throw new ApiError(400, 'INVALID_RUN_ID', 'Invalid research record ID.');
        return json(await getResearchRun(database, ownerId, id));
      }
      return json({ runs: await listResearchRuns(database, ownerId) });
    }
    if (path === '/api/sec' && request.method === 'GET') {
      const ownerId = requireUser(request);
      const database = requireDatabase(env.DB);
      if (!env.SEC_USER_AGENT) throw new ApiError(503, 'SEC_NOT_CONFIGURED', 'A SEC contact user-agent must be configured before live filing imports.');
      // Two total SEC requests/second per database, below the SEC 10/sec ceiling.
      await reserveQuota(database, `sec:${Math.floor(Date.now() / 1000)}:global`, 1, 2);
      await reserveQuota(database, `sec:${new Date().toISOString().slice(0, 10)}:${ownerId}`, 1, 100);
      return json(await fetchSecFacts(url.searchParams.get('cik') || '', env.SEC_USER_AGENT, url.searchParams.get('asOf') || new Date().toISOString().slice(0, 10)));
    }
    return json({ error: { code: 'NOT_FOUND', message: 'API route or method not found.' } }, 404);
  } catch (error) {
    if (error instanceof ValuationInputError) return errorResponse(new ApiError(400, error.code, error.message));
    return errorResponse(error);
  }
}
