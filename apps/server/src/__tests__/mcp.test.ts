import { describe, expect, it } from 'vitest';
import { SHARE_ID_RE } from '@sketchmind/shared';
import { createApp } from '../app';
import { memoryBoardStore } from '../boards';
import { loadConfig } from '../config';

const chart = 'flowchart TD\n  A[Talk to students] --> B{Want it?}\n  B -->|Yes| C[Build MVP]';
const args = {
  title: 'Hostel textbook swap',
  summary: 'Start small in one hostel.',
  steps: ['Talk to 10 students', 'Build a simple web app'],
  mermaid: chart,
};

function setup(env: Record<string, string> = {}) {
  const boards = memoryBoardStore();
  const app = createApp({
    config: loadConfig({ PUBLIC_URL: 'https://sm.example', ...env }),
    providers: [],
    log: () => {},
    boards,
  });
  return { app, boards };
}

/** The parts of a JSON-RPC tool reply these tests read. */
interface Reply {
  result: {
    isError?: boolean;
    content: { text: string }[];
    structuredContent: { url: string; id: string; edit_key?: string; version?: number };
  };
}

const LEGACY = '2025-11-25';
const MODERN = '2026-07-28';

/** A 2025-era client: plain JSON-RPC over POST, no per-request _meta. */
async function legacy(app: ReturnType<typeof createApp>, method: string, params: object = {}) {
  const res = await app.request('/mcp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': LEGACY,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const text = await res.text();
  // Legacy responses may come as one SSE event.
  const json = text.startsWith('{') ? text : text.match(/^data: (.*)$/m)?.[1];
  return { status: res.status, body: json ? JSON.parse(json) : null };
}

/** A 2026-07-28 client: every request carries its version and capabilities. */
async function modern(
  app: ReturnType<typeof createApp>,
  method: string,
  params: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) {
  const res = await app.request('/mcp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': MODERN,
      'mcp-method': method,
      ...(typeof params.name === 'string' ? { 'mcp-name': params.name } : {}),
      ...headers,
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 7,
      method,
      params: {
        ...params,
        _meta: {
          'io.modelcontextprotocol/protocolVersion': MODERN,
          'io.modelcontextprotocol/clientCapabilities': {},
          'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' },
        },
      },
    }),
  });
  return { status: res.status, body: (await res.json()) as Reply };
}

describe('MCP, 2025-era clients', () => {
  it('initializes and lists the tool', async () => {
    const { app } = setup();
    const init = await legacy(app, 'initialize', {
      protocolVersion: LEGACY,
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    });
    expect(init.status).toBe(200);
    expect(init.body.result.serverInfo.name).toBe('sketchmind');
    const list = await legacy(app, 'tools/list');
    const tool = list.body.result.tools[0];
    expect(tool.name).toBe('create_flow_board');
    expect(tool.inputSchema.required).toEqual(['title', 'steps', 'mermaid']);
  });

  it('creates a board and returns its link', async () => {
    const { app, boards } = setup();
    const r = await legacy(app, 'tools/call', { name: 'create_flow_board', arguments: args });
    expect(r.body.result.isError).toBeFalsy();
    const { url, id } = r.body.result.structuredContent;
    expect(id).toMatch(SHARE_ID_RE);
    expect(url).toBe(`https://sm.example/b/${id}`);
    expect(r.body.result.content[0]!.text).toContain(url);
    const saved = await boards.get(id);
    expect(saved?.title).toBe('Hostel textbook swap');

    const res = await app.request(`/api/boards/${id}`);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { mermaid: string }).mermaid).toBe(chart);
  });

  it('explains what to fix when the chart is not allowed', async () => {
    const { app } = setup();
    const r = await legacy(app, 'tools/call', {
      name: 'create_flow_board',
      arguments: { ...args, mermaid: `${chart}\n  click A "https://x.example"` },
    });
    expect(r.body.result.isError).toBe(true);
    expect(r.body.result.content[0]!.text).toMatch(/click/);
  });
});

describe('mind maps', () => {
  const map = {
    title: 'Photosynthesis',
    center: 'Photosynthesis',
    branches: [
      { label: 'Inputs', fill: 'green', topics: [{ label: 'Sunlight' }, { label: 'Water' }] },
      {
        label: 'Outputs',
        color: 'orange',
        topics: [{ label: 'Glucose', details: ['Stored as starch'] }],
      },
    ],
  };

  it('lists both tools', async () => {
    const { app } = setup();
    const list = await legacy(app, 'tools/list');
    const names = (list.body.result as unknown as { tools: { name: string }[] }).tools.map(
      (t) => t.name,
    );
    expect(names).toEqual([
      'create_flow_board',
      'create_mind_map',
      'update_flow_board',
      'update_mind_map',
    ]);
  });

  it('stores a mind map and returns its link', async () => {
    const { app } = setup();
    const r = await legacy(app, 'tools/call', { name: 'create_mind_map', arguments: map });
    expect(r.body.result.isError).toBeFalsy();
    expect(r.body.result.content[0]!.text).toContain('mind map');
    const res = await app.request(`/api/boards/${r.body.result.structuredContent.id}`);
    expect(await res.json()).toMatchObject({ kind: 'mindmap', center: 'Photosynthesis' });
  });

  it('explains what to fix', async () => {
    const { app } = setup();
    const r = await legacy(app, 'tools/call', {
      name: 'create_mind_map',
      arguments: { ...map, branches: [] },
    });
    expect(r.body.result.isError).toBe(true);
    expect(r.body.result.content[0]!.text).toMatch(/branches/);
  });
});

describe('changing a board', () => {
  const map = {
    title: 'Photosynthesis',
    center: 'Photosynthesis',
    branches: [{ label: 'Inputs', topics: [{ label: 'Sunlight' }] }],
  };
  const create = async (app: ReturnType<typeof createApp>) => {
    const r = await legacy(app, 'tools/call', { name: 'create_mind_map', arguments: map });
    return r.body.result.structuredContent as { id: string; edit_key: string; url: string };
  };

  it('gives the assistant an edit key, and keeps only its hash', async () => {
    const { app, boards } = setup();
    const r = await legacy(app, 'tools/call', { name: 'create_mind_map', arguments: map });
    const { id, edit_key } = r.body.result.structuredContent;
    expect(edit_key).toMatch(/^[a-z2-9]{20}$/);
    expect(r.body.result.content[0]!.text).toContain(`update_mind_map with id "${id}"`);
    const saved = await boards.get(id);
    expect(saved?.version).toBe(1);
    expect(JSON.stringify(saved)).not.toContain(edit_key!);
    const pub = await (await app.request(`/api/boards/${id}`)).json();
    expect(pub).not.toHaveProperty('editKeyHash');
  });

  it('replaces the drawing under the same link, one version up', async () => {
    const { app } = setup();
    const { id, edit_key, url } = await create(app);
    const changed = {
      ...map,
      branches: [...map.branches, { label: 'Respiration', fill: 'pink' }],
    };
    const r = await legacy(app, 'tools/call', {
      name: 'update_mind_map',
      arguments: { ...changed, id, edit_key },
    });
    expect(r.body.result.isError).toBeFalsy();
    expect(r.body.result.structuredContent).toMatchObject({ id, url, version: 2 });
    const res = await app.request(`/api/boards/${id}`);
    expect(res.headers.get('cache-control')).toContain('no-cache');
    const board = (await res.json()) as { version: number; branches: unknown[] };
    expect(board.version).toBe(2);
    expect(board.branches).toHaveLength(2);

    // A mind map can become a flowchart too, still under the same link.
    const f = await legacy(app, 'tools/call', {
      name: 'update_flow_board',
      arguments: { ...args, id, edit_key },
    });
    expect(f.body.result.structuredContent.version).toBe(3);
    expect(await (await app.request(`/api/boards/${id}`)).json()).toMatchObject({
      kind: 'flow',
      version: 3,
    });
  });

  it('refuses a wrong key or an unknown board, and changes nothing', async () => {
    const { app, boards } = setup();
    const { id } = await create(app);
    const wrong = await legacy(app, 'tools/call', {
      name: 'update_mind_map',
      arguments: { ...map, title: 'Hacked', id, edit_key: 'x'.repeat(20) },
    });
    expect(wrong.body.result.isError).toBe(true);
    expect(wrong.body.result.content[0]!.text).toMatch(/edit key/);
    expect((await boards.get(id))?.title).toBe('Photosynthesis');

    const gone = await legacy(app, 'tools/call', {
      name: 'update_mind_map',
      arguments: { ...map, id: 'abcdefghjk', edit_key: 'x' },
    });
    expect(gone.body.result.isError).toBe(true);
    expect(gone.body.result.content[0]!.text).toMatch(/no board/);
  });
});

describe('MCP, 2026-07-28 clients', () => {
  it('answers server/discover', async () => {
    const { app } = setup();
    const r = await modern(app, 'server/discover');
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body.result)).toContain(MODERN);
  });

  it('creates a board in one stateless call', async () => {
    const { app } = setup();
    const r = await modern(app, 'tools/call', { name: 'create_flow_board', arguments: args });
    expect(r.status).toBe(200);
    expect(r.body.result.structuredContent.url).toMatch(/^https:\/\/sm\.example\/b\//);
  });

  it('rate limits board creation', async () => {
    const { app } = setup({ MCP_RATE_LIMIT_PER_MINUTE: '1' });
    await modern(app, 'tools/call', { name: 'create_flow_board', arguments: args });
    const r = await modern(app, 'tools/call', { name: 'create_flow_board', arguments: args });
    expect(r.body.result.isError).toBe(true);
    expect(r.body.result.content[0]!.text).toMatch(/Try again/);
  });
});

describe('MCP endpoint', () => {
  it('refuses browser calls from other sites', async () => {
    const { app } = setup();
    const r = await modern(app, 'server/discover', {}, { origin: 'https://evil.example' });
    expect(r.status).toBe(403);
  });
});

describe('GET /api/boards/:id', () => {
  it('restarts the clock when a link is opened, at most once a week', async () => {
    let now = 1_000_000;
    const boards = memoryBoardStore(() => now);
    const app = createApp({ config: loadConfig({}), providers: [], log: () => {}, boards });
    const board = { ...args, id: 'abcdefghjk', createdAt: now };
    await boards.put(board, 90 * 86_400);

    now += 89 * 86_400_000; // a day before it would expire
    expect((await app.request('/api/boards/abcdefghjk')).status).toBe(200);
    now += 60 * 86_400_000; // 149 days after creation, 60 after the last open
    expect((await app.request('/api/boards/abcdefghjk')).status).toBe(200);

    now += 91 * 86_400_000; // unopened for 91 days
    expect((await app.request('/api/boards/abcdefghjk')).status).toBe(404);
  });

  it('passes the style through', async () => {
    const { app } = setup();
    const r = await legacy(app, 'tools/call', {
      name: 'create_flow_board',
      arguments: { ...args, theme: 'black', colors: { B: 'orange' }, fills: { B: 'yellow' } },
    });
    const res = await app.request(`/api/boards/${r.body.result.structuredContent.id}`);
    expect(await res.json()).toMatchObject({
      theme: 'black',
      colors: { B: 'orange' },
      fills: { B: 'yellow' },
    });
  });

  it('404s for unknown or malformed ids', async () => {
    const { app } = setup();
    expect((await app.request('/api/boards/abcdefghjk')).status).toBe(404);
    expect((await app.request('/api/boards/..%2Fx')).status).toBe(404);
  });
});
