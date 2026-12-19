/**
 * One undo/redo order for the board and the notepad together.
 *
 * Excalidraw keeps its own history of board changes; the notepad's moves
 * (throwing a note away, taking one back out, peeling one off the pad onto
 * the board) aren't in it. This keeps the
 * order of both: each board change leaves a "board" marker, each bin move a
 * note entry. Undo takes the newest: a board marker hands over to
 * Excalidraw's own undo, a note entry is reversed here. Redo does the same in
 * the other direction.
 */
import type { NoteSpot } from '../boards/db';

export type NoteMove = {
  kind: 'note';
  type: 'bin' | 'restore' | 'peel' | 'unpeel';
  pageId: string;
  /** For a peel: where the note was stuck. */
  at?: NoteSpot;
};
export type HistoryEntry = { kind: 'board' } | NoteMove;

const LIMIT = 200;

export class UnifiedHistory {
  private done: HistoryEntry[] = [];
  private undone: HistoryEntry[] = [];

  /** A board change (one gesture). */
  board() {
    this.push({ kind: 'board' });
  }

  /** A note was thrown away, taken back out, or peeled off the pad (`at`: where it was stuck). */
  note(type: NoteMove['type'], pageId: string, at?: NoteSpot) {
    this.push({ kind: 'note', type, pageId, ...(at && { at }) });
  }

  private push(e: HistoryEntry) {
    this.done = [...this.done, e].slice(-LIMIT);
    this.undone = [];
  }

  /**
   * What undo should do now. With nothing recorded it still hands over to the
   * board, so Excalidraw's own history works as it always did.
   */
  undo(): HistoryEntry {
    const e = this.done.pop() ?? { kind: 'board' };
    this.undone.push(e);
    return e;
  }

  redo(): HistoryEntry {
    const e = this.undone.pop() ?? { kind: 'board' };
    this.done.push(e);
    return e;
  }

  get canUndoNote() {
    return this.done.at(-1)?.kind === 'note';
  }
}

const OPPOSITE = { bin: 'restore', restore: 'bin', peel: 'unpeel', unpeel: 'peel' } as const;

/** The opposite of a note move: undoing a throw takes the note back out, and so on. */
export const reverse = (m: NoteMove): NoteMove['type'] => OPPOSITE[m.type];
