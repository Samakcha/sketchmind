import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { APP_NAME } from '../config';
import { SettingsDialog } from '../settings/SettingsDialog';
import { THEMES } from '../theme/blueprint';
import { createBoard, deleteBoard, listBoards, renameBoard, type BoardSummary } from './db';
import { SAMPLE_BOARDS } from './samples';

export function BoardList({ onOpen, onNew }: { onOpen: (id: string) => void; onNew: () => void }) {
  const boards = useLiveQuery(listBoards, []);
  const [settingsOpen, setSettingsOpen] = useState(false);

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
          ⚙
        </button>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-8">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[15px] font-semibold">Your boards</h2>
          <button type="button" className="sm-btn-primary" onClick={onNew}>
            + New board
          </button>
        </div>

        {boards === undefined ? null : boards.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 p-10 text-center text-slate-500">
            No boards yet. Create one, or start from a sample below.
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {boards.map((b) => (
              <BoardCard key={b.id} board={b} onOpen={() => onOpen(b.id)} />
            ))}
          </ul>
        )}

        <h2 className="mb-3 mt-10 text-[15px] font-semibold">Try a sample</h2>
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {SAMPLE_BOARDS.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                className="sm-card w-full text-left"
                onClick={() => loadSample(s.id)}
              >
                <span
                  className="sm-card-thumb"
                  style={{ background: THEMES[s.theme].background }}
                />
                <span className="block px-4 py-3">
                  <span className="block text-[14px] font-semibold">{s.name}</span>
                  <span className="mt-1 block text-[12px] text-slate-500">{s.description}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </main>
      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}

function BoardCard({ board, onOpen }: { board: BoardSummary; onOpen: () => void }) {
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [draft, setDraft] = useState(board.name);
  const updated = new Date(board.updatedAt).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return (
    <li className="sm-card">
      <button type="button" className="block w-full text-left" onClick={onOpen} disabled={renaming}>
        <span className="sm-card-thumb" style={{ background: THEMES[board.theme].background }}>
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
                void renameBoard(board.id, draft);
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
                  void renameBoard(board.id, draft);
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
          <span className="block text-[12px] text-slate-500">Edited {updated}</span>
        </div>
        {confirming ? (
          <div className="flex items-center gap-1 text-[12px]">
            <button
              type="button"
              className="sm-btn-danger"
              onClick={() => void deleteBoard(board.id)}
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
              ✎
            </button>
            <button
              type="button"
              className="sm-icon-btn"
              title="Delete"
              aria-label="Delete"
              onClick={() => setConfirming(true)}
            >
              🗑
            </button>
          </div>
        )}
      </div>
    </li>
  );
}
