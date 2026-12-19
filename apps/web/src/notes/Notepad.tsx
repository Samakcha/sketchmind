import { forwardRef, useRef } from 'react';
import { motion } from 'motion/react';
import { LuChevronLeft, LuChevronRight, LuChevronsLeft, LuPlus, LuTrash2 } from 'react-icons/lu';
import { NOTE_COLORS, type NoteColor, type NotePage } from '../boards/db';
import { EASE } from '../ui/motion';

/** Pastel paper per colour, and a shade darker for the back of a page being turned. */
export const NOTE_PAPER: Record<NoteColor, { paper: string; back: string }> = {
  yellow: { paper: '#ffe680', back: '#e9c94f' },
  green: { paper: '#b2f2bb', back: '#8fd99b' },
  blue: { paper: '#a5d8ff', back: '#82bff0' },
  pink: { paper: '#ffc9c9', back: '#f0a5a5' },
};

/** The note is square; the tools sit in a column beside it. */
export const NOTE_SIZE = 240;
export const PAD_W = NOTE_SIZE + 56;

/**
 * The notepad: a sticky note that floats over the board, with its tools in a
 * column beside it. Drag it by the note's top (the sticky strip). Click the
 * curled corner for the next note. The ref is the note itself (what flips,
 * crumples and unfolds).
 */
export const Notepad = forwardRef<
  HTMLDivElement,
  {
    pos: { x: number; y: number };
    pages: NotePage[];
    current: number;
    onMove: (pos: { x: number; y: number }, done: boolean) => void;
    onHide: () => void;
    onText: (id: string, text: string) => void;
    onColor: (id: string, color: NoteColor) => void;
    onGo: (index: number) => void;
    onAdd: () => void;
    /** Turn to the next note (keyboard on the corner). */
    onNext: () => void;
    /** Pointer down on the curled corner: pull it to turn the page. */
    onPullCorner: (e: React.PointerEvent<HTMLButtonElement>) => void;
    onBin: (id: string) => void;
  }
>(function Notepad(props, noteRef) {
  const { pos, pages, current, onMove } = props;
  const page = pages[current];
  const color = page?.color ?? 'yellow';
  const hasNext = current + 1 < pages.length;
  // The sheets showing under this one: the next notes' colours, or this one's.
  const under = [1, 2].map((k) => pages[current + k]?.color ?? color);
  const drag = useRef<{ dx: number; dy: number } | null>(null);

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
  };
  const moveDrag = (e: React.PointerEvent) => {
    if (!drag.current) return;
    onMove({ x: e.clientX - drag.current.dx, y: e.clientY - drag.current.dy }, false);
  };
  const endDrag = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const { dx, dy } = drag.current;
    drag.current = null;
    onMove({ x: e.clientX - dx, y: e.clientY - dy }, true);
  };

  return (
    <motion.section
      className="sm-notepad"
      style={{ left: pos.x, top: pos.y }}
      initial={{ x: -(pos.x + PAD_W + 40), rotate: -6 }}
      animate={{ x: 0, rotate: 0 }}
      exit={{ x: -(pos.x + PAD_W + 40), rotate: -6 }}
      transition={{ duration: 0.45, ease: EASE }}
      aria-label="Notepad"
      data-notepad
    >
      <div className="sm-sticky-shadow">
        {/* The rest of the pad under the top note: there's always another page. */}
        {under
          .map((c, i) => (
            <div
              key={i}
              className="sm-sticky-under"
              style={{ ['--k' as string]: i + 1, background: NOTE_PAPER[c].paper }}
              aria-hidden
            />
          ))
          .reverse()}
        <div
          ref={noteRef}
          className="sm-sticky"
          data-note-page
          style={{
            ['--paper' as string]: NOTE_PAPER[color].paper,
            ['--back' as string]: NOTE_PAPER[color].back,
          }}
        >
          <div
            className="sm-sticky-glue"
            onPointerDown={startDrag}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            title="Drag to move the note"
          />
          {page ? (
            <textarea
              key={page.id}
              className="sm-note-text"
              value={page.text}
              placeholder="Write a note…"
              onChange={(e) => props.onText(page.id, e.target.value)}
              aria-label={`Note ${current + 1} of ${pages.length}`}
            />
          ) : (
            <button type="button" className="sm-note-empty" onClick={props.onAdd}>
              No notes yet.
              <br />
              <span>Start one</span>
            </button>
          )}
          {pages.length > 1 && (
            <div className="sm-sticky-pager">
              <button
                type="button"
                onClick={() => props.onGo(current - 1)}
                disabled={current <= 0}
                aria-label="Previous note"
                title="Previous note"
              >
                <LuChevronLeft size={15} aria-hidden />
              </button>
              <span>
                {current + 1} / {pages.length}
              </span>
              <button
                type="button"
                onClick={() => props.onGo(current + 1)}
                disabled={current >= pages.length - 1}
                aria-label="Next note"
                title="Next note"
              >
                <LuChevronRight size={15} aria-hidden />
              </button>
            </div>
          )}
          {page && (
            <button
              type="button"
              className="sm-sticky-curl"
              onPointerDown={props.onPullCorner}
              // Pointer clicks are handled on pointer down; this is the keyboard.
              onClick={(e) => e.detail === 0 && props.onNext()}
              aria-label={hasNext ? 'Turn to the next note' : 'Start a new note'}
              title={
                hasNext ? 'Pull the corner for the next note' : 'Pull the corner for a new note'
              }
            />
          )}
        </div>
      </div>

      <div className="sm-sticky-tools">
        <button
          type="button"
          className="sm-sticky-tool sm-sticky-add"
          onClick={props.onAdd}
          aria-label="New note"
          title="New note"
        >
          <LuPlus size={20} aria-hidden />
        </button>

        {page && (
          <div className="sm-color-stack" role="radiogroup" aria-label="Note colour">
            {/* A little stack of notes, the current colour on top; it fans out into a row on hover. */}
            {[...NOTE_COLORS]
              .sort((a, b) => (a === color ? 1 : 0) - (b === color ? 1 : 0))
              .map((c, i) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={c === color}
                  aria-label={c}
                  title={c[0]!.toUpperCase() + c.slice(1)}
                  className="sm-color-chip"
                  data-active={c === color || undefined}
                  style={{
                    ['--i' as string]: i,
                    ['--slot' as string]: NOTE_COLORS.indexOf(c),
                    background: NOTE_PAPER[c].paper,
                  }}
                  onClick={() => props.onColor(page.id, c)}
                />
              ))}
          </div>
        )}

        <button
          type="button"
          className="sm-sticky-tool"
          onClick={() => page && props.onBin(page.id)}
          disabled={!page}
          aria-label="Throw this note away"
          title="Throw this note away"
        >
          <LuTrash2 size={17} aria-hidden />
        </button>
        <button
          type="button"
          className="sm-sticky-tool"
          onClick={props.onHide}
          aria-label="Hide the notepad"
          title="Hide the notepad"
        >
          <LuChevronsLeft size={18} aria-hidden />
        </button>
      </div>
    </motion.section>
  );
});
