import { useEffect, useState } from 'react';
import { BoardList } from '../boards/BoardList';
import { db, draftBoard, type Board } from '../boards/db';
import { useSharedLink, rememberShared } from './sharedLink';
import { BoardView } from '../canvas/BoardView';
import { PageFade } from '../ui/motion';

type Route = { name: 'draft' } | { name: 'list' } | { name: 'board'; id: string };

/**
 * Tiny hash router.
 *   (no hash) or #/new  → a fresh, empty board (saved once you draw on it)
 *   #/boards            → the board list
 *   #/b/<id>            → a saved board
 * Plus one real path: /b/<share id> opens a board an AI assistant made (see sharedLink.ts).
 */
function readRoute(): Route {
  const h = window.location.hash;
  const id = h.match(/^#\/b\/([\w-]+)/)?.[1];
  if (id) return { name: 'board', id };
  if (h.startsWith('#/boards')) return { name: 'list' };
  return { name: 'draft' };
}

function useHashRoute() {
  const [route, setRoute] = useState(readRoute);
  // Bumped on every navigation so "#/new" twice in a row still gives a new draft.
  const [visit, setVisit] = useState(0);
  useEffect(() => {
    const onHash = () => {
      setRoute(readRoute());
      setVisit((v) => v + 1);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return [route, visit] as const;
}

const go = {
  list: () => (window.location.hash = '/boards'),
  board: (id: string) => (window.location.hash = `/b/${id}`),
  draft: () => (window.location.hash = '/new'),
};

export function App() {
  const shared = useSharedLink();
  const [route, visit] = useHashRoute();
  const [board, setBoard] = useState<Board | null | undefined>(undefined);
  const [isDraft, setIsDraft] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setBoard(undefined);
    if (route.name === 'draft') {
      setIsDraft(true);
      setBoard(draftBoard());
    } else if (route.name === 'board') {
      setIsDraft(false);
      void db.boards.get(route.id).then((b) => !cancelled && setBoard(b ?? null));
    }
    return () => {
      cancelled = true;
    };
  }, [route, visit]);

  if (shared.status === 'loading') return null;
  if (shared.status === 'missing') {
    return (
      <div className="sm-home grid place-items-center" data-theme="light">
        <div className="max-w-sm px-6 text-center">
          <p className="mb-3">This board link has expired or doesn't exist.</p>
          <button type="button" className="sm-btn-primary" onClick={go.draft}>
            Start a new board
          </button>
        </div>
      </div>
    );
  }
  if (shared.status === 'ready') {
    const { board: sharedBoard, shared: initialBoard, shareId } = shared;
    return (
      <PageFade key={sharedBoard.id}>
        <BoardView
          board={sharedBoard}
          isDraft
          initialBoard={initialBoard}
          onCreated={(id) => {
            rememberShared(shareId, id, initialBoard.version ?? 1);
            window.history.replaceState(null, '', `/#/b/${id}`);
          }}
          onOpenBoard={go.board}
          onNewBoard={go.draft}
        />
      </PageFade>
    );
  }

  if (route.name === 'list')
    return (
      <PageFade key="list">
        <BoardList onOpen={go.board} onNew={go.draft} />
      </PageFade>
    );
  if (board === undefined) return null;
  if (board === null) {
    return (
      <div className="sm-home grid place-items-center" data-theme="light">
        <div className="text-center">
          <p className="mb-3">That board doesn't exist anymore.</p>
          <button type="button" className="sm-btn-primary" onClick={go.list}>
            Back to boards
          </button>
        </div>
      </div>
    );
  }
  // Each board (and every reload) fades in instead of popping onto the screen.
  return (
    <PageFade key={board.id}>
      <BoardView
        board={board}
        isDraft={isDraft}
        // Once a draft is saved, give it its real address without reloading the view.
        onCreated={(id) => window.history.replaceState(null, '', `#/b/${id}`)}
        onOpenBoard={go.board}
        onNewBoard={go.draft}
      />
    </PageFade>
  );
}
