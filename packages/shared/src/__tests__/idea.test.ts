import { describe, expect, it } from 'vitest';
import { extractMindMap, parseMindMap, parseQuestions, splitPlan } from '../idea';
import { MINDMAP_LIMITS, mindMapSize } from '../shared';

describe('idea → flow', () => {
  it('reads the questions, even wrapped in a code fence', () => {
    expect(parseQuestions('```json\n{"questions": ["Who is it for?", "Budget?"]}\n```')).toEqual([
      'Who is it for?',
      'Budget?',
    ]);
    expect(parseQuestions('{"questions": []}')).toEqual([]);
    expect(parseQuestions('no idea')).toEqual([]);
    expect(parseQuestions('{"questions": ["a","b","c","d"]}')).toHaveLength(3);
  });

  it('separates the steps from the flowchart', () => {
    const raw =
      '# Plan\n\n1. Validate\n2. Build\n\n```mermaid\nflowchart TD\n  A[Validate] --> B[Build]\n```\n';
    expect(splitPlan(raw)).toEqual({
      text: '# Plan\n\n1. Validate\n2. Build',
      mermaid: 'flowchart TD\n  A[Validate] --> B[Build]',
    });
    expect(splitPlan('just text').mermaid).toBeNull();
  });
});

describe('parseMindMap', () => {
  const branch = (label: string, topics = 3, details = 2) => ({
    label,
    fill: 'yellow',
    topics: Array.from({ length: topics }, (_, i) => ({
      label: `${label} ${i}`,
      details: Array.from({ length: details }, (_, j) => `${label} ${i}.${j}`),
    })),
  });

  it('reads the JSON out of a chatty, fenced answer', () => {
    const raw =
      'Here you go:\n```json\n' +
      JSON.stringify({ title: 'Water', center: 'Water cycle', branches: [branch('Rain', 2, 0)] }) +
      '\n```';
    const m = parseMindMap(raw)!;
    expect(m.center).toBe('Water cycle');
    expect(m.branches[0]!.topics).toHaveLength(2);
    expect(m.branches[0]!.topics![0]!.details).toBeUndefined();
  });

  it('cuts it to fit and drops what the board cannot use', () => {
    const big = {
      center: 'x'.repeat(200),
      branches: [
        ...Array.from({ length: 10 }, (_, i) => branch(`B${i}`, 8, 6)),
        { label: '' },
        'nonsense',
      ],
    };
    big.branches[0] = { ...(big.branches[0] as object), color: 'purple', fill: 'rainbow' } as never;
    const m = parseMindMap(JSON.stringify(big))!;
    expect(m).not.toBeNull();
    expect(m.title).toBe(m.center);
    expect(m.center.length).toBeLessThanOrEqual(MINDMAP_LIMITS.maxCenter);
    expect(m.branches).toHaveLength(MINDMAP_LIMITS.maxBranches);
    expect(m.branches[0]!.color).toBeUndefined();
    expect(m.branches[0]!.fill).toBeUndefined();
    expect(mindMapSize(m)).toBeLessThanOrEqual(MINDMAP_LIMITS.maxNodes);
    expect(m.branches.every((b) => (b.topics?.length ?? 0) >= 1)).toBe(true);
  });

  it('accepts topics given as plain strings', () => {
    const m = parseMindMap(
      '{"center":"Cells","branches":[{"label":"Parts","topics":["Nucleus"]}]}',
    );
    expect(m!.branches[0]!.topics).toEqual([{ label: 'Nucleus' }]);
  });

  it('gives up on answers without a centre or branches', () => {
    expect(parseMindMap('no json here')).toBeNull();
    expect(parseMindMap('{"center":"A","branches":[]}')).toBeNull();
    expect(parseMindMap('{"branches":[{"label":"A"}]}')).toBeNull();
    expect(parseMindMap('{broken')).toBeNull();
  });
});

describe('extractMindMap', () => {
  const json = '{"title":"Tea","center":"Tea","branches":[{"label":"Green"},{"label":"Black"}]}';
  const answer = `Here is a map of tea.\n\n\`\`\`mindmap\n${json}\n\`\`\``;

  it('splits the sentence from the map', () => {
    const r = extractMindMap(answer);
    expect(r.text).toBe('Here is a map of tea.');
    expect(r.drawing).toBe(true);
    expect(r.map?.branches.map((b) => b.label)).toEqual(['Green', 'Black']);
  });

  it('never shows any of the block while it streams', () => {
    for (let i = 1; i <= answer.length; i++) {
      const { text } = extractMindMap(answer.slice(0, i));
      expect('Here is a map of tea.').toContain(text.trim());
    }
  });

  it('accepts a json block that holds a map, but leaves other code alone', () => {
    expect(extractMindMap(`\`\`\`json\n${json}\n\`\`\``).map?.center).toBe('Tea');
    for (const code of ['Try:\n```json\n{"a": 1}\n```', 'Use `npm`', 'Run:\n```\nls\n```'])
      expect(extractMindMap(code)).toEqual({ text: code, drawing: false, map: null });
  });

  it('reports a map that was cut off as drawing without a map', () => {
    const r = extractMindMap(answer.slice(0, -30));
    expect(r).toEqual({ text: 'Here is a map of tea.', drawing: true, map: null });
  });
});
