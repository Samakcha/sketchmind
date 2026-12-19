import { forwardRef, useRef } from 'react';
import { motion } from 'motion/react';
import {
  LuChevronLeft,
  LuChevronRight,
  LuChevronsLeft,
  LuGripVertical,
  LuPlus,
  LuTrash2,
} from 'react-icons/lu';
import { NOTE_COLORS, type NoteColor, type NotePage } from '../boards/db';
import { EASE } from '../ui/motion';

/** Pastel paper per colour, and a shade darker for the back of a page being turned. */
export const NOTE_PAPER: Record<NoteColor, { paper: string; back: string }> = {
  yellow: { paper: '#ffec99', back: '#f5dc7a' },
  green: { paper: '#b2f2bb', back: '#97e2a3' },
  blue: { paper: '#a5d8ff', back: '#8cc8f5' },
  pink: { paper: '#ffc9c9', back: '#f5b0b0' },
};

export const PAD_W = 260;

/**
 * The notepad: a small pad of coloured pages that floats over the board. Drag
 * it by its top bar; hide it with the « button. The ref is the page itself
 * (what flips, crumples and unfolds).
 */
export const Notepad = forwardRef<
  HTMLDivElement,
  {
    pos: { x: number; y: number };
    pages: NotePage[];
    current: number;
    /** Hide the page's content (a note is unfolding into it). */
    busy?: boolean;
    onMove: (pos: { x: number; y: number }, done: boolean) => void;
    onHide: () => void;
    onText: (id: string, text: string) => void;
    onColor: (id: string, color: NoteColor) => void;
    onGo: (index: number) => void;
    onAdd: () => void;
    onBin: (id: string) => void;
  }
>(function Notepad(props, pageRef) {
  const { pos, pages, current, onMove } = props;
  const page = pages[current];
  const drag = useRef<{ dx: number; dy: number } | null>(null);

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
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
      style={{ left: pos.x, top: pos.y, width: PAD_W }}
      initial={{ x: -(pos.x + PAD_W + 40), opacity: 0.6 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: -(pos.x + PAD_W + 40), opacity: 0.6 }}
      transition={{ duration: 0.42, ease: EASE }}
      aria-label="Notepad"
      data-notepad
    >
      <div
        className="sm-notepad-bar"
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        title="Drag to move the notepad"
      >
        <LuGripVertical size={14} className="sm-notepad-grip" aria-hidden />
        <span className="sm-notepad-count">
          {pages.length ? `${current + 1} / ${pages.length}` : 'Notes'}
        </span>
        <button
          type="button"
          className="sm-note-btn"
          onClick={() => props.onGo(current - 1)}
          disabled={current <= 0}
          aria-label="Previous note"
          title="Previous note"
        >
          <LuChevronLeft size={16} aria-hidden />
        </button>
        <button
          type="button"
          className="sm-note-btn"
          onClick={() => props.onGo(current + 1)}
          disabled={current >= pages.length - 1}
          aria-label="Next note"
          title="Next note"
        >
          <LuChevronRight size={16} aria-hidden />
        </button>
        <button
          type="button"
          className="sm-note-btn"
          onClick={props.onAdd}
          aria-label="New note"
          title="New note"
        >
          <LuPlus size={16} aria-hidden />
        </button>
        <span className="flex-1" />
        <button
          type="button"
          className="sm-note-btn"
          onClick={() => page && props.onBin(page.id)}
          disabled={!page}
          aria-label="Throw this note away"
          title="Throw this note away"
        >
          <LuTrash2 size={15} aria-hidden />
        </button>
        <button
          type="button"
          className="sm-note-btn"
          onClick={props.onHide}
          aria-label="Hide the notepad"
          title="Hide the notepad"
        >
          <LuChevronsLeft size={16} aria-hidden />
        </button>
      </div>

      <div
        ref={pageRef}
        className="sm-note-page"
        data-note-page
        style={{
          background: page ? NOTE_PAPER[page.color].paper : NOTE_PAPER.yellow.paper,
          visibility: props.busy ? 'hidden' : undefined,
        }}
      >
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
      </div>

      {page && (
        <div className="sm-notepad-colors" role="radiogroup" aria-label="Note colour">
          {NOTE_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={page.color === c}
              aria-label={c}
              title={c[0]!.toUpperCase() + c.slice(1)}
              className="sm-note-swatch"
              data-active={page.color === c || undefined}
              style={{ background: NOTE_PAPER[c].paper }}
              onClick={() => props.onColor(page.id, c)}
            />
          ))}
        </div>
      )}
    </motion.section>
  );
});
