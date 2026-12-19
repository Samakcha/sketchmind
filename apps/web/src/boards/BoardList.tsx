import { LuPencil, LuSettings, LuTrash2, LuX } from 'react-icons/lu';
import { AnimatePresence } from 'motion/react';
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { APP_NAME } from '../config';
import { SettingsDialog } from '../settings/SettingsDialog';
import { THEMES } from '../theme/blueprint';
import { createBoard, deleteBoard, listBoards, renameBoard, type BoardSummary } from './db';
import { SAMPLE_BOARDS } from './samples';
import { ModalBackdrop, ModalPanel } from '../ui/motion';

interface ContentProps {
  onOpen: (id: string) => void;
  onNew: () => void;
  /** The board that's open right now, if any. */
  currentId?: string;
  onRenamed?: (id: string, name: string) => void;
  onDeleted?: (id: string) => void;
}

/** The boards grid plus samples. Used by the Boards modal and the #/boards page. */
export function BoardsContent({ onOpen, onNew, currentId, onRenamed, onDeleted }: ContentProps) {
  const boards = useLiveQuery(listBoards, []);

  const loadSample = async (id: string) => {
    const s = SAMPLE_BOARDS.find((x) => x.id === id)!;
    onOpen(
      await createBoard({
        name: s.name.replace(/^Sample: /, ''),
        theme: s.theme,
        elements: s.build(),
      }),
    );
  };

  return (
    <>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-[15px] font-semibold">Your boards</h2>
        <button type="button" className="sm-btn-primary" onClick={onNew}>
          + New board
        </button>
      </div>

      {boards === undefined ? null : boards.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 p-10 text-center text-slate-500 dark:border-white/20 dark:text-slate-400">
          No saved boards yet. Draw something and it's saved automatically, or start from a sample
          below.
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {boards.map((b) => (
            <BoardCard
              key={b.id}
              board={b}
              current={b.id === currentId}
              onOpen={() => onOpen(b.id)}
              onRenamed={(name) => onRenamed?.(b.id, name)}
              onDeleted={() => onDeleted?.(b.id)}
            />
          ))}
        </ul>
      )}

      <h2 className="mb-3 mt-8 text-[15px] font-semibold">Try a sample</h2>
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {SAMPLE_BOARDS.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              className="sm-card w-full text-left"
              onClick={() => loadSample(s.id)}
            >
              <span className="sm-card-thumb" style={{ background: THEMES[s.theme].background }} />
              <span className="block px-4 py-3">
                <span className="block text-[14px] font-semibold">{s.name}</span>
                <span className="mt-1 block text-[12px] text-slate-500 dark:text-slate-400">
                  {s.description}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

/** All boards, in a modal on top of the current board. */
export function BoardsModal(props: ContentProps & { onClose: () => void }) {
  const { onClose } = props;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <ModalBackdrop onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <ModalPanel
        className="sm-modal sm-modal-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="boards-title"
      >
        <div className="mb-5 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img src="/favicon.svg" alt="" className="h-8 w-8" />
            <h2 id="boards-title" className="text-[17px] font-semibold">
              {APP_NAME} boards
            </h2>
          </div>
          <button type="button" className="sm-icon-btn" onClick={onClose} aria-label="Close">
            <LuX size={16} aria-hidden />
          </button>
        </div>
        <BoardsContent {...props} />
      </ModalPanel>
    </ModalBackdrop>
  );
}

/** Full-page board list at #/boards (e.g. when a link points to a deleted board). */
export function BoardList({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: () => void }) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  return (
    <div className="sm-home" data-theme="light">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-6 pt-8">
        <div className="flex items-center gap-3">
          <img src="/favicon.svg" alt="" className="h-9 w-9" />
          <div>
            <h1 className="text-xl font-bold tracking-tight">{APP_NAME}</h1>
            <p className="text-[13px] text-slate-500">
              An AI whiteboard that understands your diagrams
            </p>
          </div>
        </div>
        <button
          type="button"
          className="sm-icon-btn"
          onClick={() => setSettingsOpen(true)}
          aria-label="Settings"
          title="Settings"
        >
          <LuSettings size={17} aria-hidden />
        </button>
      </header>
      <main className="mx-auto max-w-5xl px-6 py-8">
        <BoardsContent onOpen={onOpen} onNew={onNew} />
      </main>
      <AnimatePresence>
        {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
      </AnimatePresence>
    </div>
  );
}

function BoardCard({
  board,
  current,
  onOpen,
  onRenamed,
  onDeleted,
}: {
  board: BoardSummary;
  current: boolean;
  onOpen: () => void;
  onRenamed: (name: string) => void;
  onDeleted: () => void;
}) {
  const rename = (name: string) => {
    void renameBoard(board.id, name);
    onRenamed(name.trim() || 'Untitled board');
  };
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [draft, setDraft] = useState(board.name);
  const updated = new Date(board.updatedAt).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return (
    <li className="sm-card" data-current={current}>
      <button type="button" className="block w-full text-left" onClick={onOpen} disabled={renaming}>
        <span className="sm-card-thumb" style={{ background: THEMES[board.theme].background }}>
          {current && <span className="sm-card-current">Open now</span>}
          <span className="sm-card-count">
            {board.elementCount} {board.elementCount === 1 ? 'item' : 'items'}
          </span>
        </span>
      </button>
      <div className="flex items-center gap-2 px-4 py-3">
        <div className="min-w-0 flex-1">
          {renaming ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                rename(draft);
                setRenaming(false);
              }}
            >
              <input
                className="sm-input !py-1"
                autoFocus
                value={draft}
                maxLength={120}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={() => {
                  rename(draft);
                  setRenaming(false);
                }}
                onKeyDown={(e) => e.key === 'Escape' && (setDraft(board.name), setRenaming(false))}
                aria-label="Board name"
              />
            </form>
          ) : (
            <button
              type="button"
              className="block w-full truncate text-left text-[14px] font-semibold"
              onClick={onOpen}
            >
              {board.name}
            </button>
          )}
          <span className="block text-[12px] text-slate-500 dark:text-slate-400">
            Edited {updated}
          </span>
        </div>
        {confirming ? (
          <div className="flex items-center gap-1 text-[12px]">
            <button
              type="button"
              className="sm-btn-danger"
              onClick={() => {
                void deleteBoard(board.id);
                onDeleted();
              }}
            >
              Delete
            </button>
            <button type="button" className="sm-btn-ghost" onClick={() => setConfirming(false)}>
              Keep
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1">
            <button
              type="button"
              className="sm-icon-btn"
              title="Rename"
              aria-label="Rename"
              onClick={() => setRenaming(true)}
            >
              <LuPencil size={15} aria-hidden />
            </button>
            <button
              type="button"
              className="sm-icon-btn"
              title="Delete"
              aria-label="Delete"
              onClick={() => setConfirming(true)}
            >
              <LuTrash2 size={15} aria-hidden />
            </button>
          </div>
        )}
      </div>
    </li>
  );
}
