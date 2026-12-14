import { describe, expect, it } from 'vitest';
import { collect, ProviderError } from '../providers';
import { OpenAICompatibleProvider } from '../providers/openaiCompatible';

const sse = (...events: string[]) =>
  new Response(
    new ReadableStream({
      start(c) {
        const enc = new TextEncoder();
        // Split awkwardly to exercise buffering.
        const all = events.map((e) => `data: ${e}\n\n`).join('');
        c.enqueue(enc.encode(all.slice(0, 17)));
        c.enqueue(enc.encode(all.slice(17)));
        c.close();
      },
    }),
    { status: 200, headers: { 'content-type': 'text/event-stream' } },
  );

describe('OpenAICompatibleProvider', () => {
  it('streams content deltas and sends the right request', async () => {
    let sent: { url: string; init: RequestInit } | undefined;
    const p = new OpenAICompatibleProvider({
      name: 'groq',
      baseUrl: 'https://api.example.com/v1/',
      apiKey: 'k',
      model: 'm',
      fetchImpl: async (url, init) => {
        sent = { url: String(url), init: init! };
        return sse(
          JSON.stringify({ choices: [{ delta: { role: 'assistant' } }] }),
          JSON.stringify({ choices: [{ delta: { content: 'Hello ' } }] }),
          JSON.stringify({ choices: [{ delta: { content: 'world' } }] }),
          '[DONE]',
        );
      },
    });
    const out = await collect(
      p.generate({ system: 'sys', messages: [{ role: 'user', content: 'q' }], jsonMode: true }),
    );
    expect(out).toBe('Hello world');
    expect(sent!.url).toBe('https://api.example.com/v1/chat/completions');
    const body = JSON.parse(String(sent!.init.body));
    expect(body).toMatchObject({
      model: 'm',
      stream: true,
      response_format: { type: 'json_object' },
    });
    expect(body.messages[0]).toEqual({ role: 'system', content: 'sys' });
    expect((sent!.init.headers as Record<string, string>).authorization).toBe('Bearer k');
  });

  it('turns HTTP 429 into a rate-limit ProviderError with retry-after', async () => {
    const p = new OpenAICompatibleProvider({
      name: 'x',
      baseUrl: 'https://e',
      apiKey: 'k',
      model: 'm',
      fetchImpl: async () =>
        new Response('slow down', { status: 429, headers: { 'retry-after': '12' } }),
    });
    const err = await collect(p.generate({ system: '', messages: [] })).catch((e) => e);
    expect(err).toBeInstanceOf(ProviderError);
    expect(err.isRateLimit).toBe(true);
    expect(err.retryAfterSeconds).toBe(12);
  });
});
