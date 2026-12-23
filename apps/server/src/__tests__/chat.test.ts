import { describe, expect, it } from 'vitest';
import { createSSEParser, type BoardGraph, type ChatMessage } from '@sketchmind/shared';
import { createApp } from '../app';
import { loadConfig } from '../config';
import { trimHistory } from '../prompts/chat';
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
const empty: BoardGraph = { ...graph, nodes: [], edges: [], readingOrder: [], refs: {} };

function setup(
  scripts: Script[] = [{ reply: ['It starts at ', 'Start [n1].'] }],
  noProviders = false,
) {
  const provider = fakeProvider('fake', scripts);
  const app = createApp({
    config: loadConfig({ RATE_LIMIT_PER_MINUTE: '3' }),
    providers: noProviders ? [] : [provider],
    getIp: () => '1.2.3.4',
    log: () => {},
  });
  const call = (body: unknown) =>
    app.request('/api/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:5173' },
      body: JSON.stringify(body),
    });
  return { provider, call };
}

async function events(res: Response) {
  const p = createSSEParser();
  return p.push(await res.text()).map((m) => ({ event: m.event, data: JSON.parse(m.data) }));
}

const ask = (content: string): ChatMessage => ({ role: 'user', content });

describe('POST /api/chat', () => {
  it('tells the model how to draw a mind map, on an empty board too', async () => {
    const { call, provider } = setup();
    await (await call({ graph: empty, messages: [ask('Mind map of tea')] })).text();
    expect(provider.calls[0]!.system).toContain('```mindmap');
    expect(provider.calls[0]!.system).toContain('"branches"');
  });

  it('streams an answer and sends the board and history to the model', async () => {
    const { call, provider } = setup();
    const messages: ChatMessage[] = [
      ask('What is this?'),
      { role: 'assistant', content: 'A payment flow.' },
      ask('Where does it start?'),
    ];
    const res = await call({ graph, messages, boardName: 'Checkout' });
    expect(res.status).toBe(200);
    const ev = await events(res);
    expect(ev[0]).toEqual({ event: 'meta', data: { provider: 'fake', model: 'fake-model' } });
    const text = ev
      .filter((e) => e.event === 'delta')
      .map((e) => e.data.text)
      .join('');
    expect(text).toBe('It starts at Start [n1].');
    expect(ev.at(-1)?.event).toBe('done');

    const req = provider.calls[0]!;
    expect(req.messages).toEqual(messages);
    expect(req.system).toContain('n2 [decision] "Paid?"');
    expect(req.system).toContain('"Checkout"');
    expect(req.system).toContain('whole board');
  });

  it('sends what the AI remembers, and asks for new memories only when memory is on', async () => {
    const { call, provider } = setup();
    await call({
      graph,
      messages: [ask('Hi')],
      memories: ['Sam earns in USD, spends in INR'],
      remember: true,
    });
    const sys = provider.calls[0]!.system;
    expect(sys).toContain('- Sam earns in USD, spends in INR');
    expect(sys).toContain('[[remember:');

    await call({ graph, messages: [ask('Hi')] });
    expect(provider.calls[1]!.system).not.toContain('[[remember:');
    expect(provider.calls[1]!.system).not.toContain('WHAT YOU REMEMBER');
  });

  it('refuses too many memories', async () => {
    const { call } = setup();
    const res = await call({ graph, messages: [ask('Hi')], memories: Array(13).fill('x') });
    expect(res.status).toBe(400);
  });

  it('answers on an empty board instead of refusing', async () => {
    const { call, provider } = setup();
    const res = await call({ graph: empty, messages: [ask('Hi')] });
    expect(res.status).toBe(200);
    expect(provider.calls[0]!.system).toContain('The board is empty');
  });

  it('says when only a selection is shown', async () => {
    const { call, provider } = setup();
    await call({ graph: { ...graph, wholeBoard: false }, messages: [ask('?')] });
    expect(provider.calls[0]!.system).toContain('only the part of the board the user has selected');
  });

  it('rejects a conversation that does not end with the user', async () => {
    const { call } = setup();
    const res = await call({ graph, messages: [{ role: 'assistant', content: 'hi' }] });
    expect(res.status).toBe(400);
  });

  it('rejects an empty conversation', async () => {
    const { call } = setup();
    expect((await call({ graph, messages: [] })).status).toBe(400);
  });

  it('rate limits like the other AI routes', async () => {
    const { call } = setup();
    for (let i = 0; i < 3; i++) await (await call({ graph, messages: [ask('q')] })).text();
    const res = await call({ graph, messages: [ask('q')] });
    expect(res.status).toBe(429);
  });

  it('says when no provider is configured', async () => {
    const { call } = setup(undefined, true);
    const res = await call({ graph, messages: [ask('q')] });
    expect(res.status).toBe(503);
  });

  it('streams a friendly error when every provider fails', async () => {
    const { call } = setup([{ error: 500 }]);
    const ev = await events(await call({ graph, messages: [ask('q')] }));
    expect(ev.at(-1)).toMatchObject({ event: 'error', data: { code: 'provider_failed' } });
  });
});

describe('trimHistory', () => {
  const m = (role: 'user' | 'assistant', n: number): ChatMessage => ({
    role,
    content: 'x'.repeat(n),
  });

  it('keeps everything that fits', () => {
    const all = [m('user', 10), m('assistant', 10), m('user', 10)];
    expect(trimHistory(all, 100)).toEqual(all);
  });

  it('drops the oldest turns and starts on a user turn', () => {
    const all = [
      m('user', 50),
      m('assistant', 50),
      m('user', 20),
      m('assistant', 20),
      m('user', 20),
    ];
    const kept = trimHistory(all, 70);
    expect(kept).toHaveLength(3);
    expect(kept[0]!.role).toBe('user');
  });

  it('always keeps the newest question, even if it is over budget', () => {
    const kept = trimHistory([m('user', 10), m('assistant', 10), m('user', 500)], 100);
    expect(kept).toEqual([m('user', 500)]);
  });
});

describe('POST /api/idea', () => {
  const idea = 'A small app that helps students in India find paid remote internships.';

  it('asks for questions, then for a plan with a flowchart', async () => {
    const { provider } = setup([{ reply: '{"questions":["Who pays?"]}' }, { reply: '# Plan' }]);
    const app = createApp({
      config: loadConfig({}),
      providers: [provider],
      getIp: () => '9.9.9.9',
      log: () => {},
    });
    const post = (body: unknown) =>
      app.request('/api/idea', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    const q = await post({ step: 'questions', idea });
    expect(q.status).toBe(200);
    expect(provider.calls[0]!.system).toContain('{"questions"');
    expect(provider.calls[0]!.messages[0]!.content).toContain(idea);

    await post({
      step: 'plan',
      idea,
      answers: [{ question: 'Who pays?', answer: 'Companies' }],
      memories: ['Sam is a student'],
    });
    const sys = provider.calls[1]!.system;
    expect(sys).toContain('flowchart TD');
    expect(sys).toContain('- Sam is a student');
    expect(provider.calls[1]!.messages[0]!.content).toContain('Companies');
  });

  it('refuses an empty idea', async () => {
    const { provider } = setup();
    const app = createApp({ config: loadConfig({}), providers: [provider], log: () => {} });
    const res = await app.request('/api/idea', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ step: 'plan', idea: 'hi' }),
    });
    expect(res.status).toBe(400);
  });

  it('makes a mind map of a one-word topic', async () => {
    const { provider } = setup([{ reply: '{"center":"Volcanoes"}' }]);
    const app = createApp({ config: loadConfig({}), providers: [provider], log: () => {} });
    const res = await app.request('/api/idea', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ step: 'plan', kind: 'mindmap', idea: 'Volcanoes' }),
    });
    expect(res.status).toBe(200);
    await res.text();
    expect(provider.calls[0]!.system).toContain('mind map');
    expect(provider.calls[0]!.system).toContain('"branches"');
    expect(provider.calls[0]!.messages[0]!.content).toContain('Volcanoes');
  });
});
