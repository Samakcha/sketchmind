import { useEffect, useState } from 'react';
import { SHARE_ID_RE, type SharedBoard } from '@sketchmind/shared';
import { API_BASE } from '../config';
import { db, draftBoard, type Board } from '../boards/db';

/**
 * Opening /b/<share id>: a board an AI assistant made through the Sketchmind
 * MCP. The first visit copies it into this browser as a new board; later
 * visits to the same link open that copy again.
 */
export type SharedLinkState =
  | { status: 'none' }
  | { status: 'loading' }
  | { status: 'missing' }
  | {
      status: 'ready';
      shareId: string;
      board: Board;
      shared: SharedBoard;
    };

const KEY = 'sketchmind:shared';

/** Which board each link became, and which version of the link's drawing it has. */
type Opened = Record<string, { board: string; version: number }>;

function opened(): Opened {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<
      string,
      string | { board: string; version: number }
    >;
    // Older entries were just the board id, from before links could change.
    return Object.fromEntries(
      Object.entries(raw).map(([k, v]) => [
        k,
        typeof v === 'string' ? { board: v, version: 1 } : v,
      ]),
    );
  } catch {
    return {};
  }
}

/** Remember which board a link became, so opening it again doesn't make a copy. */
export function rememberShared(shareId: string, boardId: string, version = 1) {
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({ ...opened(), [shareId]: { board: boardId, version } }),
    );
  } catch {
    // Private mode etc.: a second visit just makes another copy.
  }
}

/** The links that became this board, with the version each was last drawn at. */
export const linksOf = (boardId: string) =>
  Object.entries(opened())
    .filter(([, v]) => v.board === boardId)
    .map(([shareId, v]) => ({ shareId, version: v.version }));

/** The board behind a link, as the server has it now (null if it's gone or offline). */
export async function fetchShared(shareId: string): Promise<SharedBoard | null> {
  const res = await fetch(`${API_BASE}/api/boards/${shareId}`, { cache: 'no-store' }).catch(
    () => null,
  );
  return res?.ok ? ((await res.json()) as SharedBoard) : null;
}

export const shareIdFromPath = (path: string) => {
  const id = /^\/b\/([^/]+)\/?$/.exec(path)?.[1];
  return id && SHARE_ID_RE.test(id) ? id : null;
};

export function useSharedLink(): SharedLinkState {
  const [shareId] = useState(() => shareIdFromPath(window.location.pathname));
  const [state, setState] = useState<SharedLinkState>(
    shareId ? { status: 'loading' } : { status: 'none' },
  );

  // Leaving for another board or the list: drop the /b/<id> path so a reload stays there.
  useEffect(() => {
    if (!shareId) return;
    const onHash = () => {
      if (shareIdFromPath(window.location.pathname))
        window.history.replaceState(null, '', `/${window.location.hash}`);
      setState({ status: 'none' });
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [shareId]);

  useEffect(() => {
    if (!shareId) return;
    let cancelled = false;
    void (async () => {
      const known = opened()[shareId];
      if (known && (await db.boards.get(known.board))) {
        // Opened before: go to that board through the normal route.
        // The board checks the link for a newer version itself (see useSharedUpdates).
        window.history.replaceState(null, '', `/#/b/${known.board}`);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
        if (!cancelled) setState({ status: 'none' });
        return;
      }
      const shared = await fetchShared(shareId);
      if (cancelled) return;
      if (!shared) return setState({ status: 'missing' });
      setState({
        status: 'ready',
        shareId,
        board: { ...draftBoard(), name: shared.title, theme: shared.theme ?? 'blue' },
        shared,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [shareId]);

  return state;
}
