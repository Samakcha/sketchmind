import { parseFindGaps, type FindGapsResult } from '@sketchmind/shared';
import {
  collect,
  generateWithFallback,
  type AIProvider,
  type ChainOptions,
  type GenerateRequest,
} from './providers';

export class InvalidOutputError extends Error {
  constructor(readonly detail: string) {
    super(`The AI reply was not valid JSON: ${detail}`);
    this.name = 'InvalidOutputError';
  }
}

/**
 * Ask for find-gaps JSON, validate it, and if it's invalid retry once with
 * the validation error included so the model can fix its reply.
 */
export async function runFindGaps(
  providers: AIProvider[],
  req: GenerateRequest,
  opts: ChainOptions & { onRetry?: () => void },
): Promise<{ result: FindGapsResult; provider: AIProvider; raw: string }> {
  const first = await generateWithFallback(providers, { ...req, jsonMode: true }, opts);
  const raw = await collect(first.stream);
  const parsed = parseFindGaps(raw);
  if (parsed.ok) return { result: parsed.value, provider: first.provider, raw };

  opts.log?.(`[ai] find_gaps reply invalid, retrying once: ${parsed.error}`);
  opts.onRetry?.();
  const retryReq: GenerateRequest = {
    ...req,
    jsonMode: true,
    messages: [
      ...req.messages,
      { role: 'assistant', content: raw.slice(0, 4000) },
      {
        role: 'user',
        content: `That reply was not valid. Error: ${parsed.error}\nReply again with ONLY the corrected JSON object.`,
      },
    ],
  };
  // Prefer the same provider for the retry, then fall back to the rest.
  const ordered = [first.provider, ...providers.filter((p) => p !== first.provider)];
  const second = await generateWithFallback(ordered, retryReq, opts);
  const raw2 = await collect(second.stream);
  const parsed2 = parseFindGaps(raw2);
  if (parsed2.ok) return { result: parsed2.value, provider: second.provider, raw: raw2 };
  throw new InvalidOutputError(parsed2.error);
}
