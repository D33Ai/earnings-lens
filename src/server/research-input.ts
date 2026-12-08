import { calculateResearch } from '../application/valuation-service.ts';
import { hashValuationInput, MODEL_VERSION } from '../core/valuation.ts';
import type { ExecutionService } from '../application/execution-service.ts';
import { AppError } from '../domain/errors.ts';
import { validateTranscript } from '../domain/evidence.ts';
import { requireString } from '../domain/validation.ts';
import { assertTranscriptIssuer, validateQualitativeProvenance, validateSourceReferences } from './provenance.ts';

/** Translate untrusted HTTP input into a complete, server-calculated snapshot. */
export async function researchSnapshot(
  body: Record<string, unknown>,
  executions: ExecutionService,
  scope: { workspaceId: string; userId: string },
): Promise<Record<string, unknown>> {
  const { financials, assumptions, valuation } = calculateResearch(body);
  const snapshot: Record<string, unknown> = {
    schemaVersion: 'research-record-v2', modelVersion: MODEL_VERSION, financials, assumptions, valuation,
    financialInputHash: await hashValuationInput(financials, assumptions),
    notes: body.notes === undefined ? '' : requireString(body.notes, 'notes', 10_000, 0),
    inputApproval: {
      status: 'analyst_submitted',
      meaning: 'The signed-in analyst submitted these values. Independent approval of the immutable record is required before release.',
    },
  };
  const transcript = body.transcript === undefined ? undefined : validateTranscript(body.transcript as Record<string, unknown>);
  if (transcript) { assertTranscriptIssuer(transcript, financials); snapshot.transcript = transcript; }
  if (body.sourceReferences !== undefined) {
    snapshot.sourceReferences = validateSourceReferences(body.sourceReferences);
    snapshot.sourceReferenceStatus = 'client_submitted_references; source contents not independently fetched or attested during save';
  }
  if (body.qualitativeExecutionId !== undefined && body.qualitativeExecutionId !== null) {
    const id = requireString(body.qualitativeExecutionId, 'qualitativeExecutionId', 80);
    const executed = await executions.get<{ analysis: unknown; provenance: unknown }>(scope, id);
    if (executed.job.operation !== 'analysis' || executed.job.status !== 'succeeded' || !executed.result) {
      throw new AppError(422, 'ANALYSIS_EXECUTION_REQUIRED', 'Attach a completed qualitative analysis execution from this workspace and identity.');
    }
    const checked = await validateQualitativeProvenance(executed.result.provenance, executed.result.analysis, transcript);
    snapshot.qualitative = {
      content: executed.result,
      provenanceStatus: 'server_recorded_execution',
      acceptedAsVerifiedAiOutput: true,
      verificationScope: 'Application execution and attachment integrity; not factual truth or independent financial approval.',
    };
    snapshot.qualitativeProvenance = {
      ...checked, producerAttested: true, status: 'server_recorded_execution', executionId: executed.job.id,
      executionInputHash: executed.job.inputHash, executionOutputHash: executed.job.outputHash,
    };
    return snapshot;
  }
  if (body.qualitative !== undefined && body.qualitative !== null) {
    if (!body.qualitative || typeof body.qualitative !== 'object' || Array.isArray(body.qualitative)) {
      throw new AppError(400, 'INVALID_QUALITATIVE', 'Qualitative content must be a JSON object.');
    }
    snapshot.qualitative = { content: body.qualitative, provenanceStatus: 'client_submitted_attachment', acceptedAsVerifiedAiOutput: false };
    const qualitative = body.qualitative as Record<string, unknown>;
    if (qualitative.provenance !== undefined && qualitative.provenance !== null) {
      snapshot.qualitativeProvenance = await validateQualitativeProvenance(qualitative.provenance, qualitative.analysis, transcript);
    }
  }
  if (body.qualitativeProvenance !== undefined && body.qualitativeProvenance !== null) {
    snapshot.qualitativeProvenance = await validateQualitativeProvenance(body.qualitativeProvenance, body.qualitative, transcript);
  }
  return snapshot;
}
