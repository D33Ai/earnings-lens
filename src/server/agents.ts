/** Compatibility composition for callers of the original provider module. */
export { PROMPT_VERSION, EXTRACTION_SCHEMA, REVIEW_SCHEMA } from '../application/evidence-service.ts';
export type { AgentProvider, AgentRequest, AgentResponse } from '../application/evidence-service.ts';
export { OpenAIResponsesProvider } from '../infrastructure/providers/responses.ts';
import { analyzeTranscript as analyze } from '../application/evidence-service.ts';
import type { AgentProvider } from '../application/evidence-service.ts';
import type { TranscriptInput } from '../domain/evidence.ts';
import { sha256 } from '../infrastructure/crypto.ts';

export function analyzeTranscript(transcript: TranscriptInput, provider: AgentProvider) {
  return analyze(transcript, provider, { now: () => new Date().toISOString(), hash: sha256 });
}
