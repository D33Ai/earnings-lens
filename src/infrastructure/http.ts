import { AppError as ApiError } from '../domain/errors.ts';

export async function readBoundedBytes(request: Request | Response, maxBytes: number): Promise<Uint8Array> {
  const length = request.headers.get('content-length');
  if (length && Number(length) > maxBytes) throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'The submitted file or payload exceeds the allowed size.');
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'The submitted file or payload exceeds the allowed size.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
  return body;
}

