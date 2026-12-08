import { AppError as ApiError } from '../../domain/errors.ts';
import { readBoundedBytes } from '../http.ts';
import { sha256 } from '../crypto.ts';
import type { TranscriptSegment } from '../../domain/evidence.ts';

export const MAX_AUDIO_BYTES = 25_000_000;
const AUDIO_EXTENSIONS = new Set(['flac', 'mp3', 'mp4', 'mpeg', 'mpga', 'm4a', 'ogg', 'wav', 'webm']);

export async function parseAudioUpload(request: Request): Promise<File> {
  const contentType = request.headers.get('content-type') || '';
  if (!contentType.startsWith('multipart/form-data;')) throw new ApiError(415, 'AUDIO_FORM_REQUIRED', 'Upload audio using multipart/form-data with an audio file field.');
  // Read an enforced byte ceiling even when Content-Length is absent or forged.
  const body = await readBoundedBytes(request, MAX_AUDIO_BYTES + 100_000);
  let form: FormData;
  try { form = await new Response(body as BodyInit, { headers: { 'Content-Type': contentType } }).formData(); }
  catch { throw new ApiError(400, 'INVALID_MULTIPART', 'The audio upload could not be read.'); }
  const file = form.get('audio');
  if (!(file instanceof File) || file.size < 1 || file.size > MAX_AUDIO_BYTES) throw new ApiError(413, 'INVALID_AUDIO_SIZE', 'Select a non-empty audio file of at most 25 MB.');
  const extension = file.name.toLowerCase().split('.').pop() || '';
  if (!AUDIO_EXTENSIONS.has(extension)) throw new ApiError(415, 'UNSUPPORTED_AUDIO', 'Use FLAC, MP3, MP4, MPEG, MPGA, M4A, OGG, WAV, or WebM.');
  return file;
}

export async function transcribeAudio(file: File, apiKey: string, model = 'gpt-transcribe', fetcher: typeof fetch = fetch) {
  if (!apiKey) throw new ApiError(503, 'AI_NOT_CONFIGURED', 'Live transcription requires a server-side API key.');
  const legacyTimestamps = model === 'whisper-1';
  const form = new FormData();
  form.set('file', file);
  form.set('model', model);
  form.set('response_format', legacyTimestamps ? 'verbose_json' : 'json');
  if (legacyTimestamps) form.append('timestamp_granularities[]', 'segment');
  let response: Response;
  try {
    response = await fetcher('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${apiKey}` }, body: form, signal: AbortSignal.timeout(55_000) });
  } catch { throw new ApiError(504, 'TRANSCRIPTION_TIMEOUT', 'The recording did not finish within the synchronous upload window. Try a shorter recording or upload an existing text transcript.'); }
  if (!response.ok) { await response.body?.cancel(); throw new ApiError(response.status === 429 ? 429 : 502, 'TRANSCRIPTION_PROVIDER_ERROR', 'The transcription provider rejected the recording. Verify the file format, model access, and billing.'); }
  let output: Record<string, unknown>;
  try { output = JSON.parse(new TextDecoder().decode(await readBoundedBytes(response, 1_000_000))); }
  catch { throw new ApiError(502, 'INVALID_TRANSCRIPTION', 'The provider returned an unreadable transcript.'); }
  if (typeof output.text !== 'string' || !output.text.trim()) throw new ApiError(422, 'EMPTY_TRANSCRIPTION', 'No speech was returned for this recording.');
  let segments: TranscriptSegment[];
  if (legacyTimestamps && Array.isArray(output.segments) && output.segments.length) {
    segments = (output.segments as Array<Record<string, unknown>>).map((segment, index) => {
      if (typeof segment.text !== 'string' || typeof segment.start !== 'number' || typeof segment.end !== 'number' || !Number.isFinite(segment.start) || !Number.isFinite(segment.end) || segment.start < 0 || segment.end < segment.start) throw new ApiError(502, 'INVALID_TRANSCRIPTION_SEGMENT', 'The provider returned invalid segment timestamps.');
      return { id: `audio-${String(index + 1).padStart(4, '0')}`, speaker: 'Unassigned speaker', text: segment.text.trim(), startSeconds: segment.start, endSeconds: segment.end };
    });
  } else {
    // Paragraph/chunk IDs are evidence anchors, not fabricated speaker turns or times.
    const paragraphs: string[] = [];
    let remaining = output.text;
    while (remaining.length > 3000) {
      const window = remaining.slice(0, 3000);
      const boundary = Math.max(window.lastIndexOf(' '), window.lastIndexOf('\n'));
      const length = boundary > 1000 ? boundary + 1 : 3000;
      paragraphs.push(remaining.slice(0, length));
      remaining = remaining.slice(length);
    }
    if (remaining) paragraphs.push(remaining);
    segments = paragraphs.map((text, index) => ({ id: `audio-${String(index + 1).padStart(4, '0')}`, speaker: 'Unassigned speaker', text: text.trim() })).filter(segment => segment.text);
  }
  return {
    text: output.text,
    segments,
    provenance: {
      mode: 'live-transcription', provider: 'OpenAI', model, generatedAt: new Date().toISOString(),
      audioSha256: await sha256(new Uint8Array(await file.arrayBuffer())),
      transcriptSha256: await sha256(output.text),
      originalFilename: file.name, byteLength: file.size,
      timestamps: legacyTimestamps ? 'provider-generated; review against audio' : 'not available',
      speakers: 'not diarized; analyst review required', audioStored: false,
      warning: legacyTimestamps ? 'whisper-1 is deprecated; scheduled shutdown February 26, 2027.' : 'Transcription is probabilistic. Verify names, numbers, negations, and speaker attribution before relying on them.',
    },
  };
}
