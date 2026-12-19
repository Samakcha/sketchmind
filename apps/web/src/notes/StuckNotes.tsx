import { useRef } from 'react';
import { LuTrash2 } from 'react-icons/lu';
import type { NoteSpot, StuckNote } from '../boards/db';
import { NOTE_PAPER, NOTE_SIZE } from './Notepad';

/** Smallest and largest a stuck note can be resized to (scene units). */
const MIN_SIZE = 140;
const MAX_SIZE = 640;

/** How the board is showing the scene: where scene (0, 0) is in the board area, and the zoom. */
export interface BoardView {
  x: number;
  y: number;
  zoom: number;
}

/**
 * Notes peeled off the pad and stuck on the board. They live in scene
 * coordinates, so they pan and zoom with the drawing, like paper stuck on a
 * real board. Drag one by its top strip to move it.
 */
export function StuckNotes({
  notes,
  view,
  hidden,
  landed,
  onText,
  onMove,
  onBin,
}: {
  notes: StuckNote[];
  view: BoardView;
  /** A note not to show here (it's in someone's hand). */
  hidden?: string;
  /** The note that was just stuck down: it settles onto the board. */
  landed?: string | null;
  onText: (id: string, text: string) => void;
  onMove: (id: string, at: Partial<NoteSpot>) => void;
  onBin: (id: string) => void;
}) {
  const drag = useRef<{ id: string; x0: number; y0: number; at: NoteSpot } | null>(null);
  const sizing = useRef<{ id: string; x0: number; y0: number; size: number } | null>(null);

  return (
    <div
      className="sm-stuck-layer"
      style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}
    >
      {notes
        .filter((n) => n.id !== hidden)
        .map((n) => (
          <div
            key={n.id}
            className="sm-stuck"
            data-note-id={n.id}
            data-landed={n.id === landed || undefined}
            style={{ left: n.x, top: n.y, ['--rot' as string]: `${n.rot}deg` }}
          >
            <div
              className="sm-sticky sm-sticky-flat"
              data-note-page
              style={{
                ['--paper' as string]: NOTE_PAPER[n.color].paper,
                ['--back' as string]: NOTE_PAPER[n.color].back,
                width: n.size ?? NOTE_SIZE,
                height: n.size ?? NOTE_SIZE,
              }}
            >
              <div
                className="sm-sticky-glue"
                title="Drag to move the note"
                onPointerDown={(e) => {
                  if (e.button !== 0) return;
                  e.preventDefault();
                  e.currentTarget.setPointerCapture(e.pointerId);
                  drag.current = { id: n.id, x0: e.clientX, y0: e.clientY, at: n };
                  e.currentTarget.closest('.sm-stuck')?.classList.add('is-lifted');
                }}
                onPointerMove={(e) => {
                  const d = drag.current;
                  if (!d) return;
                  onMove(d.id, {
                    x: d.at.x + (e.clientX - d.x0) / view.zoom,
                    y: d.at.y + (e.clientY - d.y0) / view.zoom,
                  });
                }}
                onPointerUp={(e) => {
                  drag.current = null;
                  e.currentTarget.closest('.sm-stuck')?.classList.remove('is-lifted');
                }}
                onPointerCancel={(e) => {
                  drag.current = null;
                  e.currentTarget.closest('.sm-stuck')?.classList.remove('is-lifted');
                }}
              />
              <textarea
                className="sm-note-text"
                value={n.text}
                placeholder="Write a note…"
                onChange={(e) => onText(n.id, e.target.value)}
                aria-label="Note on the board"
              />
            </div>
            <button
              type="button"
              className="sm-stuck-bin"
              onClick={() => onBin(n.id)}
              aria-label="Throw this note away"
              title="Throw this note away"
            >
              <LuTrash2 size={14} aria-hidden />
            </button>
            {/* Drag the bottom-right corner to make the note bigger or smaller (it stays square). */}
            <div
              className="sm-stuck-size"
              title="Drag to resize the note"
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                sizing.current = {
                  id: n.id,
                  x0: e.clientX,
                  y0: e.clientY,
                  size: n.size ?? NOTE_SIZE,
                };
              }}
              onPointerMove={(e) => {
                const r = sizing.current;
                if (!r) return;
                const d = Math.max(e.clientX - r.x0, e.clientY - r.y0) / view.zoom;
                const size = Math.round(Math.max(MIN_SIZE, Math.min(MAX_SIZE, r.size + d)));
                onMove(r.id, { size });
              }}
              onPointerUp={() => (sizing.current = null)}
              onPointerCancel={() => (sizing.current = null)}
            />
          </div>
        ))}
    </div>
  );
}
