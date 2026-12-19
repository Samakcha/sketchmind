import { describe, expect, it } from 'vitest';
import {
  mermaidProblem,
  mindMapSize,
  mindMapToMarkdown,
  SharedMindMapSchema,
  newShareId,
  SHARE_ID_RE,
  SharedFlowSchema,
  sharedToMarkdown,
} from '../shared';

const chart = 'flowchart TD\n  A[Talk to users] --> B{Want it?}\n  B -->|Yes| C[Build MVP]';

describe('share ids', () => {
  it('are 10 unambiguous characters and differ every time', () => {
    const ids = new Set(Array.from({ length: 500 }, newShareId));
    expect(ids.size).toBe(500);
    for (const id of ids) expect(id).toMatch(SHARE_ID_RE);
    expect(SHARE_ID_RE.test('abc0ol1i23')).toBe(false);
  });
});

describe('mermaidProblem', () => {
  it('accepts a plain flowchart', () => {
    expect(mermaidProblem(chart)).toBeNull();
    expect(mermaidProblem('graph LR\nA-->B')).toBeNull();
  });
  it('refuses other diagrams and directives', () => {
    expect(mermaidProblem('sequenceDiagram\nA->>B: hi')).toMatch(/flowchart/);
    expect(mermaidProblem(`${chart}\n  click A "https://evil.example"`)).toMatch(/click/);
    expect(mermaidProblem(`%%{init: {}}%%\n${chart}`)).toMatch(/flowchart/);
    expect(mermaidProblem(`${chart}\n%%{init: {}}%%`)).toMatch(/init/);
    expect(mermaidProblem(`${chart}\n  style A fill:#f00`)).toMatch(/style/);
  });
  it('refuses huge charts', () => {
    const big = [
      'flowchart TD',
      ...Array.from({ length: 50 }, (_, i) => `N${i}[Step ${i}] --> N${i + 1}[x]`),
    ];
    expect(mermaidProblem(big.join('\n'))).toMatch(/at most/);
  });
});

describe('SharedFlowSchema', () => {
  it('cleans and validates input', () => {
    const r = SharedFlowSchema.parse({
      title: '  Hostel   swap ',
      steps: ['Talk to students', 'Build it'],
      mermaid: chart,
    });
    expect(r.title).toBe('Hostel swap');
  });
  it('needs at least one step and a valid chart', () => {
    expect(SharedFlowSchema.safeParse({ title: 'x', steps: [], mermaid: chart }).success).toBe(
      false,
    );
    expect(
      SharedFlowSchema.safeParse({ title: 'x', steps: ['a'], mermaid: 'pie\n"a": 1' }).success,
    ).toBe(false);
  });
});

describe('board style', () => {
  it('accepts a board colour and pen colours per box', () => {
    const r = SharedFlowSchema.parse({
      title: 'x',
      steps: ['a'],
      mermaid: chart,
      theme: 'black',
      colors: { B: 'orange', C: 'blue' },
    });
    expect(r.theme).toBe('black');
    expect(r.colors).toEqual({ B: 'orange', C: 'blue' });
  });
  it('accepts boxes to fill', () => {
    const base = { title: 'x', steps: ['a'], mermaid: chart };
    expect(SharedFlowSchema.parse({ ...base, fills: { B: 'yellow', C: 'hatch' } }).fills).toEqual({
      B: 'yellow',
      C: 'hatch',
    });
    // The first version sent a list of ids to hatch.
    expect(SharedFlowSchema.parse({ ...base, fills: ['B'] }).fills).toEqual({ B: 'hatch' });
    expect(SharedFlowSchema.safeParse({ ...base, fills: { B: 'purple' } }).success).toBe(false);
    expect(SharedFlowSchema.safeParse({ ...base, fills: ['<b>'] }).success).toBe(false);
  });
  it('refuses colours outside the pens', () => {
    const base = { title: 'x', steps: ['a'], mermaid: chart };
    expect(SharedFlowSchema.safeParse({ ...base, colors: { A: '#ff00ff' } }).success).toBe(false);
    expect(SharedFlowSchema.safeParse({ ...base, theme: 'pink' }).success).toBe(false);
  });
});

describe('sharedToMarkdown', () => {
  it('writes the title, summary and numbered steps', () => {
    expect(
      sharedToMarkdown({ title: 'Plan', summary: 'Start small.', steps: ['1. First', 'Second'] }),
    ).toBe('# Plan\n\nStart small.\n\n## Next steps\n1. First\n2. Second');
  });
});

describe('mind maps', () => {
  const map = {
    title: 'Photosynthesis',
    center: 'Photosynthesis',
    branches: [
      {
        label: 'Inputs',
        color: 'orange',
        topics: [{ label: 'Sunlight' }, { label: 'Water', details: ['From roots'] }],
      },
      { label: 'Outputs', fill: 'yellow', topics: [{ label: 'Glucose' }] },
    ],
  };
  it('validates and counts labels', () => {
    const r = SharedMindMapSchema.parse(map);
    expect(mindMapSize(r)).toBe(7);
  });
  it('refuses maps that are too big', () => {
    const big = {
      ...map,
      branches: Array.from({ length: 8 }, (_, i) => ({
        label: `B${i}`,
        topics: Array.from({ length: 8 }, (_, j) => ({ label: `T${j}`, details: ['a', 'b'] })),
      })),
    };
    expect(SharedMindMapSchema.safeParse(big).success).toBe(false);
  });
  it('writes an outline', () => {
    expect(mindMapToMarkdown(SharedMindMapSchema.parse(map))).toBe(
      '# Photosynthesis\n\n**Photosynthesis**\n\n- **Inputs**\n  - Sunlight\n  - Water\n    - From roots\n- **Outputs**\n  - Glucose',
    );
  });
});
