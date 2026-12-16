import { describe, expect, it } from 'vitest';
import { OpenAICompatibleProvider } from '../providers/openaiCompatible';

const sse = (text: string) =>
  new Response(
    `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`,
    { headers: { 'content-type': 'text/event-stream' } },
  );

async function run(p: OpenAICompatibleProvider) {
  let out = '';
  for await (const t of p.generate({ system: 's', messages: [{ role: 'user', content: 'q' }] }))
    out += t;
  return out;
}

describe('reasoning effort', () => {
  it('sends reasoning_effort when set', async () => {
    const bodies: Record<string, unknown>[] = [];
    const p = new OpenAICompatibleProvider({
      name: 'gemini',
      baseUrl: 'http://x',
      apiKey: 'k',
      model: 'm',
      reasoningEffort: 'low',
      fetchImpl: async (_u, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        return sse('hi');
      },
    });
    expect(await run(p)).toBe('hi');
    expect(bodies[0]!.reasoning_effort).toBe('low');
  });

  it('retries without it when the model rejects it', async () => {
    const bodies: Record<string, unknown>[] = [];
    const p = new OpenAICompatibleProvider({
      name: 'gemini',
      baseUrl: 'http://x',
      apiKey: 'k',
      model: 'm',
      reasoningEffort: 'low',
      fetchImpl: async (_u, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        return bodies.length === 1
          ? new Response('{"error":{"message":"reasoning_effort is not supported"}}', {
              status: 400,
            })
          : sse('ok');
      },
    });
    expect(await run(p)).toBe('ok');
    expect(bodies).toHaveLength(2);
    expect('reasoning_effort' in bodies[1]!).toBe(false);
  });
});
