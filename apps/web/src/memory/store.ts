import { useLiveQuery } from 'dexie-react-hooks';
import { MEMORY_LIMITS } from '@sketchmind/shared';
import { db, newBoardId, type Memory } from '../boards/db';
import { isDuplicate, pickRelevant } from './pick';

/**
 * Where memories live. Today that's IndexedDB in this browser; the same
 * interface can sit in front of a server or a memory service later.
 */
export interface MemoryStore {
  all(): Promise<Memory[]>;
  /** Save new facts, skipping ones already known. Returns what was saved. */
  addFacts(texts: string[]): Promise<Memory[]>;
  /** Keep the latest summary of a board (one per board). */
  setBoardSummary(boardId: string, boardName: string, summary: string): Promise<void>;
  remove(id: string): Promise<void>;
  clear(): Promise<void>;
  /** The memories worth sending with a question. */
  relevant(query: string, currentBoardId?: string): Promise<string[]>;
}

/** A Markdown summary as one plain line: no ids, bullets or emphasis. */
export const summaryToLine = (md: string) =>
  md
    .replace(/\[(?:[nag]\d+)(?:\s*,\s*[nag]\d+)*\]/g, '')
    .replace(/[*_`#>]/g, '')
    .split('\n')
    .map((l) =>
      l
        .replace(/^\s*(?:[-•]|\d+\.)\s*/, '')
        .replace(/\s{2,}/g, ' ')
        .trim(),
    )
    .filter(Boolean)
    .join('; ')
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/\.;/g, ';');

const clip = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, MEMORY_LIMITS.maxChars);

export const memoryStore: MemoryStore = {
  all: () => db.memories.orderBy('updatedAt').reverse().toArray(),

  async addFacts(texts) {
    const known = await db.memories.toArray();
    const added: Memory[] = [];
    for (const raw of texts) {
      const text = clip(raw);
      if (!text || isDuplicate(text, [...known, ...added])) continue;
      const now = Date.now();
      added.push({ id: newBoardId(), kind: 'fact', text, createdAt: now, updatedAt: now });
    }
    if (added.length) await db.memories.bulkAdd(added);
    return added;
  },

  async setBoardSummary(boardId, boardName, summary) {
    const body = summaryToLine(summary);
    const text = clip(`Board "${boardName.trim() || 'Untitled board'}": ${body}`);
    const now = Date.now();
    const old = await db.memories.where('boardId').equals(boardId).first();
    await db.memories.put({
      id: old?.id ?? newBoardId(),
      kind: 'board',
      boardId,
      text,
      createdAt: old?.createdAt ?? now,
      updatedAt: now,
    });
  },

  remove: (id) => db.memories.delete(id),
  clear: () => db.memories.clear(),

  async relevant(query, currentBoardId) {
    return pickRelevant(await db.memories.toArray(), query, currentBoardId);
  },
};

/** Every memory, newest first, kept up to date (for Settings → About you). */
export function useMemories(): Memory[] | undefined {
  return useLiveQuery(() => memoryStore.all(), []);
}
