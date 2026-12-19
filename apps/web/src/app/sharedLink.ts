import { useEffect, useState } from 'react';
import { SHARE_ID_RE, sharedToMarkdown, type SharedBoard } from '@sketchmind/shared';
import { API_BASE } from '../config';
import { db, draftBoard, type Board } from '../boards/db';

export interface SharedFlowToDraw {
  title: string;
  text: string;
  mermaid: string;
  colors?: SharedBoard['colors'];
  fills?: SharedBoard['fills'];
}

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
      flow: SharedFlowToDraw;
    };

const KEY = 'sketchmind:shared';

function opened(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

/** Remember which board a link became, so opening it again doesn't make a copy. */
export function rememberShared(shareId: string, boardId: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...opened(), [shareId]: boardId }));
  } catch {
    // Private mode etc.: a second visit just makes another copy.
  }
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
      if (known && (await db.boards.get(known))) {
        // Opened before: go to that board through the normal route.
        window.history.replaceState(null, '', `/#/b/${known}`);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
        if (!cancelled) setState({ status: 'none' });
        return;
      }
      const res = await fetch(`${API_BASE}/api/boards/${shareId}`).catch(() => null);
      if (cancelled) return;
      if (!res?.ok) return setState({ status: 'missing' });
      const shared = (await res.json()) as SharedBoard;
      if (cancelled) return;
      setState({
        status: 'ready',
        shareId,
        board: { ...draftBoard(), name: shared.title, theme: shared.theme ?? 'blue' },
        flow: {
          title: shared.title,
          text: sharedToMarkdown(shared),
          mermaid: shared.mermaid,
          ...(shared.colors ? { colors: shared.colors } : {}),
          ...(shared.fills ? { fills: shared.fills } : {}),
        },
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [shareId]);

  return state;
}
