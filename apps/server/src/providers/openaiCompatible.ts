import { createSSEParser } from '@sketchmind/shared';
import { ProviderError, type AIProvider, type GenerateRequest } from './types';

export interface OpenAICompatibleOptions {
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  supportsImages?: boolean;
  /** Whether the endpoint accepts `response_format: { type: "json_object" }`. */
  supportsJsonMode?: boolean;
  /**
   * Sent as `reasoning_effort` for models that think before answering (Gemini).
   * Lower effort means the first words arrive sooner. Dropped automatically if the API rejects it.
   */
  reasoningEffort?: string;
  headers?: Record<string, string>;
  fetchImpl?: typeof fetch;
}

type ContentPart =
  { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };

/**
 * One class for every OpenAI Chat Completions-compatible API:
 * Groq, OpenRouter, Ollama and Gemini's OpenAI-compatible endpoint.
 */
export class OpenAICompatibleProvider implements AIProvider {
  readonly name: string;
  readonly model: string;
  readonly supportsImages: boolean;
  private readonly opts: OpenAICompatibleOptions;

  constructor(opts: OpenAICompatibleOptions) {
    this.opts = opts;
    this.name = opts.name;
    this.model = opts.model;
    this.supportsImages = opts.supportsImages ?? false;
  }

  async *generate(req: GenerateRequest): AsyncIterable<string> {
    const { baseUrl, apiKey, model, headers, supportsJsonMode = true } = this.opts;
    const doFetch = this.opts.fetchImpl ?? fetch;

    const messages: { role: string; content: string | ContentPart[] }[] = [
      { role: 'system', content: req.system },
      ...req.messages.map((m) => ({ role: m.role, content: m.content })),
    ];
    // Attach images to the last user message.
    if (this.supportsImages && req.images?.length) {
      const last = messages[messages.length - 1];
      if (last && last.role === 'user' && typeof last.content === 'string') {
        last.content = [
          { type: 'text', text: last.content },
          ...req.images.map((url) => ({ type: 'image_url' as const, image_url: { url } })),
        ];
      }
    }

    const body: Record<string, unknown> = { model, messages, stream: true, temperature: 0.3 };
    if (req.jsonMode && supportsJsonMode) body.response_format = { type: 'json_object' };
    if (this.opts.reasoningEffort) body.reasoning_effort = this.opts.reasoningEffort;

    const post = async () => {
      try {
        return await doFetch(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${apiKey}`,
            ...headers,
          },
          body: JSON.stringify(body),
          ...(req.signal ? { signal: req.signal } : {}),
        });
      } catch (e) {
        throw new ProviderError(`Network error: ${(e as Error).message}`, this.name);
      }
    };

    let res = await post();
    // Some models don't accept the reasoning setting; ask once more without it.
    if (res.status === 400 && 'reasoning_effort' in body) {
      const detail = await res
        .clone()
        .text()
        .catch(() => '');
      if (/reasoning|thinking/i.test(detail)) {
        delete body.reasoning_effort;
        res = await post();
      }
    }

    if (!res.ok || !res.body) {
      const retryAfter = Number.parseInt(res.headers.get('retry-after') ?? '', 10);
      const detail = (await res.text().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 300);
      throw new ProviderError(
        `HTTP ${res.status}${detail ? `: ${detail}` : ''}`,
        this.name,
        res.status,
        Number.isFinite(retryAfter) ? retryAfter : undefined,
      );
    }

    const parser = createSSEParser();
    const decoder = new TextDecoder();
    const reader = res.body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        for (const msg of parser.push(decoder.decode(value, { stream: true }))) {
          if (msg.data === '[DONE]') return;
          let json: {
            choices?: { delta?: { content?: string | null } }[];
            error?: { message?: string; code?: number };
          };
          try {
            json = JSON.parse(msg.data);
          } catch {
            continue;
          }
          if (json.error) {
            throw new ProviderError(
              json.error.message ?? 'Provider error',
              this.name,
              json.error.code,
            );
          }
          const text = json.choices?.[0]?.delta?.content;
          if (text) yield text;
        }
      }
    } finally {
      reader.releaseLock();
    }
  }
}
