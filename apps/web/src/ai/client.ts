import {
  createSSEParser,
  type AIErrorCode,
  type AIRequest,
  type AIStreamEvents,
} from '@sketchmind/shared';
import { API_BASE } from '../config';

export interface StreamHandlers {
  onMeta?: (m: AIStreamEvents['meta']) => void;
  onDelta?: (text: string) => void;
  onStatus?: (message: string) => void;
  onResult?: (r: AIStreamEvents['result']) => void;
}

export class AIRequestError extends Error {
  constructor(
    readonly code: AIErrorCode | 'network',
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'AIRequestError';
  }
}

/**
 * POST the request and read the Server-Sent Events reply as it streams.
 * Resolves when the server sends `done`; throws AIRequestError otherwise.
 */
export async function streamAI(
  req: AIRequest,
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/ai`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(req),
      ...(signal ? { signal } : {}),
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new AIRequestError(
      'network',
      "Can't reach the Sketchmind server. Is it running? (pnpm dev)",
    );
  }

  if (!res.ok || !res.body) {
    const body = (await res.json().catch(() => null)) as {
      error?: { code: AIErrorCode; message: string; retryAfterSeconds?: number };
    } | null;
    if (body?.error)
      throw new AIRequestError(body.error.code, body.error.message, body.error.retryAfterSeconds);
    throw new AIRequestError(
      res.status === 429 ? 'rate_limited' : 'provider_failed',
      res.status === 429
        ? 'Rate limit reached. Try again in a bit.'
        : `The server answered with an error (${res.status}).`,
    );
  }

  const parser = createSSEParser();
  const decoder = new TextDecoder();
  const reader = res.body.getReader();
  let finished = false;
  while (!finished) {
    const { done, value } = await reader.read();
    if (done) break;
    for (const msg of parser.push(decoder.decode(value, { stream: true }))) {
      const data = JSON.parse(msg.data) as unknown;
      switch (msg.event) {
        case 'meta':
          handlers.onMeta?.(data as AIStreamEvents['meta']);
          break;
        case 'delta':
          handlers.onDelta?.((data as AIStreamEvents['delta']).text);
          break;
        case 'status':
          handlers.onStatus?.((data as AIStreamEvents['status']).message);
          break;
        case 'result':
          handlers.onResult?.(data as AIStreamEvents['result']);
          break;
        case 'error': {
          const err = data as AIStreamEvents['error'];
          throw new AIRequestError(err.code, err.message, err.retryAfterSeconds);
        }
        case 'done':
          finished = true;
          break;
      }
    }
  }
  if (!finished) throw new AIRequestError('provider_failed', 'The answer was cut off. Try again.');
}
