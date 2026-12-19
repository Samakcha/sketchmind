import { SHARE_ID_RE, type SharedBoard } from '@sketchmind/shared';

/** Where shared flow boards are kept: Cloudflare KV when deployed, memory in local dev. */
export interface BoardStore {
  put(board: SharedBoard, ttlSeconds: number): Promise<void>;
  get(id: string): Promise<SharedBoard | null>;
}

/** The part of a Cloudflare KV namespace binding this uses. */
export interface KVLike {
  get(key: string, type: 'json'): Promise<unknown>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

const key = (id: string) => `board:${id}`;

export function kvBoardStore(kv: KVLike): BoardStore {
  return {
    put: (board, ttlSeconds) =>
      kv.put(key(board.id), JSON.stringify(board), { expirationTtl: ttlSeconds }),
    get: async (id) => {
      if (!SHARE_ID_RE.test(id)) return null;
      return ((await kv.get(key(id), 'json')) as SharedBoard | null) ?? null;
    },
  };
}

/** For local development and tests. Forgets everything on restart. */
export function memoryBoardStore(now: () => number = Date.now): BoardStore {
  const boards = new Map<string, { board: SharedBoard; expires: number }>();
  return {
    put: async (board, ttlSeconds) => {
      boards.set(board.id, { board, expires: now() + ttlSeconds * 1000 });
    },
    get: async (id) => {
      const hit = boards.get(id);
      if (!hit) return null;
      if (hit.expires <= now()) {
        boards.delete(id);
        return null;
      }
      return hit.board;
    },
  };
}
