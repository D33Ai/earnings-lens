import { ApiError, canonicalJson, requireString, sha256 } from './http.ts';
import { transcriptHash } from './transcript.ts';
import type { TranscriptInput } from './transcript.ts';

export type SourceReference = {
  id: string; title: string; url?: string; kind: 'filing' | 'synthetic' | 'assumption' | 'imported';
  publishedAt?: string; accessedAt?: string; section: string; fields: string[];
};

function asObject(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ApiError(400, 'INVALID_PROVENANCE', `${label} must be an object.`);
  return value as Record<string, unknown>;
}

function isoDate(value: unknown, label: string): string {
  const date = requireString(value, label, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) throw new ApiError(400, 'INVALID_SOURCE_DATE', `${label} must be an ISO calendar date.`);
  return date;
}

/** Retain analyst-supplied source descriptors without treating them as verified. */
export function validateSourceReferences(value: unknown): SourceReference[] {
  if (!Array.isArray(value) || value.length > 40) throw new ApiError(400, 'INVALID_SOURCE_REFERENCES', 'Supply no more than 40 source references.');
  const ids = new Set<string>();
  return value.map(raw => {
    const item = asObject(raw, 'Source reference');
    const id = requireString(item.id, 'source ID', 100);
    if (ids.has(id)) throw new ApiError(400, 'DUPLICATE_SOURCE_ID', 'Source IDs must be unique.');
    ids.add(id);
    if (!['filing', 'synthetic', 'assumption', 'imported'].includes(String(item.kind))) throw new ApiError(400, 'INVALID_SOURCE_KIND', 'Source kind must be filing, synthetic, assumption, or imported.');
    const fields = item.fields === undefined && item.kind === 'imported' ? [] : item.fields;
    if (!Array.isArray(fields) || fields.length > 60) throw new ApiError(400, 'INVALID_SOURCE_FIELDS', 'Source references accept at most 60 field names.');
    const result: SourceReference = {
      id, title: requireString(item.title, 'source title', 300), kind: item.kind as SourceReference['kind'],
      section: requireString(item.section, 'source section', 1200),
      fields: fields.map(field => requireString(field, 'source field', 80)),
    };
    if (item.publishedAt !== undefined || item.kind !== 'imported') result.publishedAt = isoDate(item.publishedAt, 'publishedAt');
    if (item.accessedAt !== undefined || item.kind !== 'imported') result.accessedAt = isoDate(item.accessedAt, 'accessedAt');
    if (item.url !== undefined) {
      const rawUrl = requireString(item.url, 'source URL', 2000);
      let url: URL;
      try { url = new URL(rawUrl); } catch { throw new ApiError(400, 'INVALID_SOURCE_URL', 'Source URLs must be valid HTTPS links.'); }
      if (url.protocol !== 'https:' || url.username || url.password) throw new ApiError(400, 'INVALID_SOURCE_URL', 'Source URLs must use HTTPS and may not contain credentials.');
      result.url = url.href;
    }
    return result;
  });
}

export function assertTranscriptIssuer(transcript: TranscriptInput, financials: { company: string; ticker: string }): void {
  if (transcript.ticker.trim().toUpperCase() !== financials.ticker.trim().toUpperCase() || transcript.company.trim().toLowerCase() !== financials.company.trim().toLowerCase()) {
    throw new ApiError(422, 'TRANSCRIPT_ISSUER_MISMATCH', 'The attached transcript company and ticker must match the financial record. Confirm the issuer before saving.');
  }
}

/** A hash match proves attachment consistency, not the identity of its producer. */
export async function validateQualitativeProvenance(value: unknown, qualitative: unknown, transcript?: TranscriptInput) {
  const item = asObject(value, 'Qualitative provenance');
  if (!transcript || qualitative === undefined || qualitative === null) throw new ApiError(422, 'MISSING_PROVENANCE_ATTACHMENTS', 'Attach the original transcript and qualitative result with their provenance.');
  const sourceHash = requireString(item.sourceHash, 'sourceHash', 64);
  const outputHash = requireString(item.outputHash, 'outputHash', 64);
  if (!/^[a-f0-9]{64}$/.test(sourceHash) || !/^[a-f0-9]{64}$/.test(outputHash)) throw new ApiError(400, 'INVALID_PROVENANCE_HASH', 'Provenance hashes must be lowercase SHA-256 digests.');
  if (sourceHash !== await transcriptHash(transcript)) throw new ApiError(422, 'TRANSCRIPT_HASH_MISMATCH', 'The transcript differs from the transcript used for this qualitative result. Run the analysis again or remove the stale attachment.');
  if (outputHash !== await sha256(canonicalJson(qualitative))) throw new ApiError(422, 'QUALITATIVE_HASH_MISMATCH', 'The qualitative result differs from its recorded output hash.');
  const encoded = canonicalJson(item);
  if (encoded.length > 20_000) throw new ApiError(413, 'PROVENANCE_TOO_LARGE', 'Qualitative provenance exceeds 20,000 characters.');
  return {
    submittedMetadata: item,
    sourceHash,
    outputHash,
    attachmentsMatch: true,
    producerAttested: false,
    status: 'client_submitted_metadata_with_matching_hashes',
  };
}
