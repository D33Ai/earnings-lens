import { ApiError, canonicalJson, requireString, sha256 } from './http.ts';

export const TRANSCRIPT_LIMIT = 80_000;
export const SEGMENT_LIMIT = 600;
export type TranscriptSegment = { id: string; speaker: string; text: string; role?: string; startSeconds?: number; endSeconds?: number };
export type TranscriptInput = { company: string; ticker: string; segments: TranscriptSegment[] };
export type Evidence = { segmentId: string; quote: string };
export type Insight = {
  id: string;
  category: 'growth' | 'margin' | 'capital' | 'risk' | 'guidance';
  direction: 'positive' | 'negative' | 'neutral';
  title: string;
  interpretation: string;
  evidence: Evidence[];
};
export type ReviewedInsight = Insight & { review: { status: 'supported' | 'qualified' | 'unsupported'; reason: string } };
export type ExtractedAnalysis = { summary: string; insights: Insight[]; questions: string[] };

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError(400, 'INVALID_INPUT', 'Expected an object.');
  return value as Record<string, unknown>;
}

function exactKeys(value: Record<string, unknown>, allowed: string[]): void {
  if (Object.keys(value).some(key => !allowed.includes(key))) throw new ApiError(422, 'UNEXPECTED_MODEL_FIELD', 'The analysis contained an unexpected field and was rejected.');
}

export function validateTranscript(body: Record<string, unknown>): TranscriptInput {
  body = object(body);
  const company = requireString(body.company, 'company', 180);
  const ticker = requireString(body.ticker, 'ticker', 20);
  if (!/^[A-Za-z0-9.^-]{1,16}$/.test(ticker)) throw new ApiError(400, 'INVALID_TRANSCRIPT_TICKER', 'Use a valid company ticker or research identifier.');
  if (!Array.isArray(body.segments) || body.segments.length < 1 || body.segments.length > SEGMENT_LIMIT) {
    throw new ApiError(400, 'INVALID_TRANSCRIPT', `Supply between 1 and ${SEGMENT_LIMIT} transcript segments.`);
  }
  const ids = new Set<string>();
  let chars = 0;
  const segments = body.segments.map(value => {
    const item = object(value);
    const id = requireString(item.id, 'segment id', 80);
    if (!/^[a-zA-Z0-9_-]+$/.test(id) || ids.has(id)) throw new ApiError(400, 'INVALID_SEGMENT_ID', 'Each segment needs a unique alphanumeric ID.');
    ids.add(id);
    const segment: TranscriptSegment = { id, speaker: requireString(item.speaker, 'speaker', 160), text: requireString(item.text, 'segment text', 6_000) };
    chars += segment.text.length;
    if (item.role !== undefined) segment.role = requireString(item.role, 'role', 80);
    for (const field of ['startSeconds', 'endSeconds'] as const) {
      if (item[field] !== undefined) {
        if (typeof item[field] !== 'number' || !Number.isFinite(item[field]) || item[field] < 0 || item[field] > 86400) throw new ApiError(400, 'INVALID_TIMESTAMP', 'Transcript timestamps must be finite seconds between 0 and 86400.');
        segment[field] = item[field];
      }
    }
    if (segment.startSeconds !== undefined && segment.endSeconds !== undefined && segment.endSeconds < segment.startSeconds) throw new ApiError(400, 'INVALID_TIMESTAMP', 'A segment cannot end before it starts.');
    return segment;
  });
  if (chars > TRANSCRIPT_LIMIT) throw new ApiError(413, 'TRANSCRIPT_TOO_LONG', `This workflow accepts up to ${TRANSCRIPT_LIMIT.toLocaleString()} transcript characters. Split longer calls into reviewed sections.`);
  return { company, ticker, segments };
}

export async function transcriptHash(transcript: TranscriptInput): Promise<string> {
  return sha256(canonicalJson(transcript));
}

/** Citation integrity is mechanically checked; semantic truth still needs review. */
export function validateExtraction(output: unknown, transcript: TranscriptInput): ExtractedAnalysis {
  const body = object(output);
  exactKeys(body, ['summary', 'insights', 'questions']);
  const summary = requireString(body.summary, 'summary', 1600);
  if (!Array.isArray(body.insights) || body.insights.length > 10) throw new ApiError(422, 'INVALID_MODEL_OUTPUT', 'Analysis must contain at most 10 insights.');
  if (!Array.isArray(body.questions) || body.questions.length > 8) throw new ApiError(422, 'INVALID_MODEL_OUTPUT', 'Analysis must contain at most 8 research questions.');
  const byId = new Map(transcript.segments.map(segment => [segment.id, segment]));
  const ids = new Set<string>();
  const insights = body.insights.map(value => {
    const item = object(value);
    exactKeys(item, ['id', 'category', 'direction', 'title', 'interpretation', 'evidence']);
    const id = requireString(item.id, 'insight id', 80);
    if (ids.has(id)) throw new ApiError(422, 'INVALID_MODEL_OUTPUT', 'Insight IDs must be unique.');
    ids.add(id);
    if (!['growth', 'margin', 'capital', 'risk', 'guidance'].includes(String(item.category)) || !['positive', 'negative', 'neutral'].includes(String(item.direction))) throw new ApiError(422, 'INVALID_MODEL_OUTPUT', 'Invalid qualitative category.');
    if (!Array.isArray(item.evidence) || item.evidence.length < 1 || item.evidence.length > 3) throw new ApiError(422, 'MISSING_EVIDENCE', 'Every insight must cite one to three transcript passages.');
    const evidence = item.evidence.map(value => {
      const citation = object(value);
      exactKeys(citation, ['segmentId', 'quote']);
      const segmentId = requireString(citation.segmentId, 'evidence segment ID', 80);
      const quote = requireString(citation.quote, 'evidence quote', 600, 8);
      const source = byId.get(segmentId);
      if (!source || !source.text.includes(quote)) throw new ApiError(422, 'EVIDENCE_MISMATCH', 'An AI citation did not match its source segment. No qualitative result was accepted.');
      return { segmentId, quote };
    });
    return { id, category: item.category as Insight['category'], direction: item.direction as Insight['direction'], title: requireString(item.title, 'title', 140), interpretation: requireString(item.interpretation, 'interpretation', 1200), evidence };
  });
  return { summary, insights, questions: body.questions.map(value => requireString(value, 'research question', 400)) };
}

export function validateReview(output: unknown, extraction: ExtractedAnalysis): ReviewedInsight[] {
  const body = object(output);
  exactKeys(body, ['reviews']);
  if (!Array.isArray(body.reviews) || body.reviews.length !== extraction.insights.length) throw new ApiError(422, 'INCOMPLETE_REVIEW', 'Every extracted insight must receive one independent review.');
  const byId = new Map<string, ReviewedInsight['review']>();
  for (const value of body.reviews) {
    const row = object(value);
    exactKeys(row, ['insightId', 'status', 'reason']);
    const id = requireString(row.insightId, 'review insight ID', 80);
    if (byId.has(id) || !extraction.insights.some(insight => insight.id === id) || !['supported', 'qualified', 'unsupported'].includes(String(row.status))) throw new ApiError(422, 'INVALID_REVIEW', 'The review does not match the extracted insights.');
    byId.set(id, { status: row.status as ReviewedInsight['review']['status'], reason: requireString(row.reason, 'review reason', 700) });
  }
  return extraction.insights.map(insight => ({ ...insight, review: byId.get(insight.id)! }));
}
