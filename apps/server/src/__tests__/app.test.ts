import { describe, expect, it } from 'vitest';
import { createSSEParser, type BoardGraph } from '@sketchmind/shared';
import { createApp } from '../app';
import { loadConfig } from '../config';
import { fakeProvider, type Script } from './helpers';

const graph: BoardGraph = {
  nodes: [
    { id: 'x1', shortId: 'n1', kind: 'start_end', label: 'Start' },
    { id: 'x2', shortId: 'n2', kind: 'decision', label: 'Paid?' },
  ],
  edges: [{ from: 'n1', to: 'n2' }],
  dangling: [],
  groups: [],
  orphans: [],
  readingOrder: ['n1', 'n2'],
  refs: { n1: 'x1', n2: 'x2' },
  wholeBoard: true,
};

function setup(
  scripts: Script[] = [{ reply: ['**TL;DR:** ', 'ok'] }],
  env: Record<string, string> = {},
) {
  const provider = fakeProvider('fake', scripts);
  const app = createApp({
    config: loadConfig({ RATE_LIMIT_PER_MINUTE: '3', ...env }),
    providers: env.NO_PROVIDERS ? [] : [provider],
    getIp: () => '1.2.3.4',
    log: () => {},
  });
  const call = (body: unknown) =>
    app.request('/api/ai', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:5173' },
      body: JSON.stringify(body),
    });
  return { app, provider, call };
}

type ErrBody = { error: { code: string; message: string } };

async function events(res: Response) {
  const p = createSSEParser();
  return p.push(await res.text()).map((m) => ({ event: m.event, data: JSON.parse(m.data) }));
}

describe('POST /api/ai', () => {
  it('runs the quick summary (brief) with its own prompt', async () => {
    const { call, provider } = setup([{ reply: '- A login flow.' }]);
    const res = await call({ action: 'brief', graph });
    expect(res.status).toBe(200);
    await res.text();
    expect(provider.calls[0]!.system).toContain('QUICK SUMMARY');
    expect(provider.calls[0]!.system).toContain('Never more than 6');
  });

  it.each([
    ['tasks', 'TURN THE BOARD INTO TASKS'],
    ['document', 'WRITE THE BOARD UP AS A DOCUMENT'],
  ])('runs %s with its own prompt', async (action, task) => {
    const { call, provider } = setup([{ reply: 'ok' }]);
    const ev = await events(await call({ action, graph }));
    expect(provider.calls[0]!.system).toContain(task);
    expect(ev.map((e) => e.event)).toEqual(['meta', 'delta', 'done']);
  });

  it('streams a summary with the provider name', async () => {
    const { call } = setup();
    const res = await call({ action: 'summarize', graph });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
    const ev = await events(res);
    expect(ev[0]).toEqual({ event: 'meta', data: { provider: 'fake', model: 'fake-model' } });
    expect(
      ev
        .filter((e) => e.event === 'delta')
        .map((e) => e.data.text)
        .join(''),
    ).toBe('**TL;DR:** ok');
    expect(ev.at(-1)!.event).toBe('done');
  });

  it('sends the graph as text, never coordinates or real ids', async () => {
    const { call, provider } = setup();
    await (await call({ action: 'explain', mode: 'developer', graph })).text();
    const prompt = provider.calls[0]!;
    expect(prompt.messages[0]!.content).toContain('n2 [decision] "Paid?"');
    expect(prompt.messages[0]!.content).not.toContain('x2');
    expect(prompt.system).toContain('software developer');
  });

  it('returns validated find-gaps JSON and tells the AI what checks already found', async () => {
    const { call, provider } = setup([
      {
        reply: JSON.stringify({
          issues: [{ type: 'unclear_label', severity: 'low', message: 'Vague', nodeIds: ['n2'] }],
          overall: 'ok',
        }),
      },
    ]);
    const ev = await events(await call({ action: 'find_gaps', graph }));
    expect(ev.find((e) => e.event === 'result')!.data.issues[0].type).toBe('unclear_label');
    expect(provider.calls[0]!.messages[0]!.content).toMatch(/missing_branch at n2/);
  });

  it('answers repeated requests from cache without calling the provider again', async () => {
    const { call, provider } = setup();
    await (await call({ action: 'summarize', graph })).text();
    const ev = await events(await call({ action: 'summarize', graph }));
    expect(provider.calls).toHaveLength(1);
    expect(ev[0]!.data.cached).toBe(true);
  });

  it('rate limits per IP with a friendly 429', async () => {
    const { call } = setup([{ reply: 'x' }], { CACHE_TTL_SECONDS: '0' });
    for (let i = 0; i < 3; i++) await (await call({ action: 'summarize', graph })).text();
    const res = await call({ action: 'summarize', graph });
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBeTruthy();
    const body = (await res.json()) as ErrBody;
    expect(body.error.code).toBe('rate_limited');
    expect(body.error.message).toMatch(/try again/i);
  });

  it('streams a rate-limit error when every provider is rate limited', async () => {
    const { call } = setup([{ error: 429 }]);
    const ev = await events(await call({ action: 'summarize', graph }));
    expect(ev.find((e) => e.event === 'error')!.data.code).toBe('rate_limited');
  });

  it('rejects bad and oversized input', async () => {
    const { call } = setup([{ reply: 'x' }], { MAX_NODES: '1' });
    expect((await call({ action: 'nope', graph })).status).toBe(400);
    expect((await call({ action: 'summarize' })).status).toBe(400);
    const res = await call({ action: 'summarize', graph });
    expect(res.status).toBe(413);
    expect(((await res.json()) as ErrBody).error.code).toBe('too_large');
  });

  it('explains how to set up a provider when none is configured', async () => {
    const { call } = setup([], { NO_PROVIDERS: '1' });
    const res = await call({ action: 'summarize', graph });
    expect(res.status).toBe(503);
    expect(((await res.json()) as ErrBody).error.code).toBe('no_provider');
  });

  it('blocks other origins via CORS', async () => {
    const { app } = setup();
    const res = await app.request('/api/health', { headers: { origin: 'https://evil.example' } });
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });
});
