import { useEffect, useState } from 'react';
import { BoardList } from '../boards/BoardList';
import { db, type Board } from '../boards/db';
import { BoardView } from '../canvas/BoardView';

/** Tiny hash router: #/b/<id> opens a board, anything else shows the list. */
function useHashRoute() {
  const read = () => window.location.hash.match(/^#\/b\/([\w-]+)/)?.[1] ?? null;
  const [boardId, setBoardId] = useState(read);
  useEffect(() => {
    const onHash = () => setBoardId(read());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const go = (id: string | null) => {
    window.location.hash = id ? `/b/${id}` : '';
  };
  return [boardId, go] as const;
}

export function App() {
  const [boardId, go] = useHashRoute();
  const [board, setBoard] = useState<Board | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    if (!boardId) {
      setBoard(undefined);
      return;
    }
    setBoard(undefined);
    void db.boards.get(boardId).then((b) => !cancelled && setBoard(b ?? null));
    return () => {
      cancelled = true;
    };
  }, [boardId]);

  if (!boardId) return <BoardList onOpen={(id) => go(id)} />;
  if (board === undefined) return null;
  if (board === null) {
    return (
      <div className="sm-home grid place-items-center" data-theme="light">
        <div className="text-center">
          <p className="mb-3">That board doesn't exist anymore.</p>
          <button type="button" className="sm-btn-primary" onClick={() => go(null)}>
            Back to boards
          </button>
        </div>
      </div>
    );
  }
  return <BoardView key={board.id} board={board} onExit={() => go(null)} />;
}
