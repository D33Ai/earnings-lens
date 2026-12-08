import { AppError as ApiError } from '../../domain/errors.ts';
import { readBoundedBytes } from '../http.ts';
import type { AgentProvider, AgentRequest, AgentResponse } from '../../application/evidence-service.ts';

export class OpenAIResponsesProvider implements AgentProvider {
  private apiKey: string;
  private model: string;
  private fetcher: typeof fetch;
  constructor(apiKey: string, model: string, fetcher: typeof fetch = fetch) { this.apiKey = apiKey; this.model = model; this.fetcher = fetcher; }
  async run(request: AgentRequest): Promise<AgentResponse> {
    let response: Response;
    try {
      response = await this.fetcher('https://api.openai.com/v1/responses', {
        method: 'POST', headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: this.model, instructions: request.instructions, input: JSON.stringify(request.input), store: false, max_output_tokens: 6000, text: { format: { type: 'json_schema', name: request.role, strict: true, schema: request.schema } } }),
        signal: AbortSignal.timeout(55_000),
      });
    } catch { throw new ApiError(504, 'PROVIDER_TIMEOUT', 'The AI provider did not complete the request. No qualitative result was accepted.'); }
    if (!response.ok) { await response.body?.cancel(); throw new ApiError(response.status === 429 ? 429 : 502, 'PROVIDER_ERROR', 'The AI provider rejected the request. Check model access, API billing, and server configuration.'); }
    let body: Record<string, unknown>;
    try { body = JSON.parse(new TextDecoder().decode(await readBoundedBytes(response, 500_000))); }
    catch { throw new ApiError(502, 'INVALID_PROVIDER_RESPONSE', 'The AI provider returned an unreadable response.'); }
    if (body.status !== 'completed' || !Array.isArray(body.output)) throw new ApiError(502, 'INCOMPLETE_PROVIDER_RESPONSE', 'The AI response was incomplete or refused. No analysis was accepted.');
    const text: string[] = [];
    for (const item of body.output as Array<Record<string, unknown>>) {
      if (item.type === 'message' && Array.isArray(item.content)) {
        for (const part of item.content as Array<Record<string, unknown>>) {
          if (part.type === 'refusal') throw new ApiError(422, 'PROVIDER_REFUSAL', 'The provider declined this analysis.');
          if (part.type === 'output_text' && typeof part.text === 'string') text.push(part.text);
        }
      }
    }
    let output: unknown;
    try { output = JSON.parse(text.join('')); } catch { throw new ApiError(502, 'INVALID_PROVIDER_JSON', 'The AI provider did not return valid structured analysis.'); }
    return { output, responseId: typeof body.id === 'string' ? body.id : 'unavailable', model: typeof body.model === 'string' ? body.model : this.model, usage: body.usage ?? null };
  }
}
