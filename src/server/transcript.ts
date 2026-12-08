export * from '../domain/evidence.ts';
import type { TranscriptInput } from '../domain/evidence.ts';
import { canonicalJson } from '../domain/validation.ts';
import { sha256 } from '../infrastructure/crypto.ts';

export async function transcriptHash(transcript: TranscriptInput): Promise<string> {
  return sha256(canonicalJson(transcript));
}
