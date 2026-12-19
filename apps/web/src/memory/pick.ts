import MiniSearch from 'minisearch';
import { MEMORY_LIMITS } from '@sketchmind/shared';
import type { Memory } from '../boards/db';

/** Total characters of memory sent with one question. */
const BUDGET = 2500;

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Already known: the same fact, or one that says it with more or fewer words. */
export function isDuplicate(text: string, known: readonly Memory[]): boolean {
  const t = norm(text);
  if (!t) return true;
  return known.some((m) => {
    if (m.kind !== 'fact') return false;
    const k = norm(m.text);
    return k === t || k.includes(t) || t.includes(k);
  });
}

/**
 * The memories worth sending with a question: the best matches for it (fuzzy
 * search over every memory), topped up with the newest facts about the user,
 * within a size budget. Summaries of the board being asked about are left out:
 * the board itself is sent.
 */
export function pickRelevant(
  memories: readonly Memory[],
  query: string,
  currentBoardId?: string,
): string[] {
  const pool = memories.filter((m) => !(m.kind === 'board' && m.boardId === currentBoardId));
  if (!pool.length) return [];
  const search = new MiniSearch<Memory>({ fields: ['text'], storeFields: ['id'] });
  search.addAll(pool);
  const byId = new Map(pool.map((m) => [m.id, m]));
  const hits = query.trim()
    ? search.search(query, { fuzzy: 0.2, prefix: true, combineWith: 'OR' })
    : [];

  const chosen: Memory[] = [];
  const take = (m: Memory | undefined) => {
    if (m && !chosen.includes(m)) chosen.push(m);
  };
  hits.slice(0, 8).forEach((h) => take(byId.get(h.id as string)));
  [...pool]
    .filter((m) => m.kind === 'fact')
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .forEach(take);

  const out: string[] = [];
  let used = 0;
  for (const m of chosen) {
    if (out.length >= MEMORY_LIMITS.maxSent) break;
    const text = m.text.slice(0, MEMORY_LIMITS.maxChars);
    if (used + text.length > BUDGET) continue;
    out.push(text);
    used += text.length;
  }
  return out;
}
