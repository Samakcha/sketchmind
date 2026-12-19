import type { NoteColor, NotePage, Notepad, NoteSpot, StuckNote } from '../boards/db';

// The notepad's state changes, kept pure so they can be tested on their own.

export type PadState = Pick<Notepad, 'pages' | 'current' | 'bin'> & { stuck: StuckNote[] };

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;

export const emptyPad = (): PadState => ({ pages: [], current: 0, bin: [], stuck: [] });

/** At most this many pages in the bin; the oldest go first. */
export const BIN_LIMIT = 30;

const clampIndex = (i: number, length: number) => Math.max(0, Math.min(i, length - 1));

/** A new blank page after the current one, which becomes the page on top. */
export function addPage(s: PadState, color?: NoteColor): PadState {
  const at = s.pages.length ? s.current + 1 : 0;
  const page: NotePage = {
    id: newId(),
    text: '',
    color: color ?? s.pages[s.current]?.color ?? 'yellow',
  };
  return { ...s, pages: [...s.pages.slice(0, at), page, ...s.pages.slice(at)], current: at };
}

/** Change a note, on the pad or stuck on the board. */
export function updatePage(
  s: PadState,
  id: string,
  change: Partial<Omit<NotePage, 'id'>>,
): PadState {
  return {
    ...s,
    pages: s.pages.map((p) => (p.id === id ? { ...p, ...change } : p)),
    stuck: s.stuck.map((p) => (p.id === id ? { ...p, ...change } : p)),
  };
}

export function goTo(s: PadState, index: number): PadState {
  return s.pages.length ? { ...s, current: clampIndex(index, s.pages.length) } : s;
}

/**
 * Move a note into the bin, from the pad or off the board. On the pad, the
 * next page (or the one before, at the end) comes on top.
 */
export function binPage(s: PadState, id: string): PadState {
  const onBoard = s.stuck.find((p) => p.id === id);
  if (onBoard) {
    const { x, y, rot, size, ...page } = onBoard;
    const at = size ? { x, y, rot, size } : { x, y, rot };
    const bin = [...s.bin, { page, index: 0, at }].slice(-BIN_LIMIT);
    return { ...s, stuck: s.stuck.filter((p) => p.id !== id), bin };
  }
  const index = s.pages.findIndex((p) => p.id === id);
  if (index < 0) return s;
  const pages = s.pages.filter((p) => p.id !== id);
  const bin = [...s.bin, { page: s.pages[index]!, index }].slice(-BIN_LIMIT);
  return { ...s, pages, bin, current: pages.length ? clampIndex(index, pages.length) : 0 };
}

/**
 * Take a note out of the bin (the most recent, or a given one) and put it back
 * where it was: on top of the pad, or on its spot on the board.
 */
export function restorePage(s: PadState, id?: string): PadState {
  const at = id ? s.bin.findIndex((b) => b.page.id === id) : s.bin.length - 1;
  const item = s.bin[at];
  if (!item) return s;
  const bin = s.bin.filter((_, i) => i !== at);
  if (item.at) return { ...s, bin, stuck: [...s.stuck, { ...item.page, ...item.at }] };
  const index = Math.min(item.index, s.pages.length);
  return {
    ...s,
    pages: [...s.pages.slice(0, index), item.page, ...s.pages.slice(index)],
    bin,
    current: index,
  };
}

/**
 * Peel a note off the pad and stick it on the board at `at`. The pad never
 * runs out: if that was its last note, a fresh one (same colour) is on top.
 */
export function peelPage(s: PadState, id: string, at: NoteSpot): PadState {
  const index = s.pages.findIndex((p) => p.id === id);
  if (index < 0) return s;
  const page = s.pages[index]!;
  const pages = s.pages.filter((p) => p.id !== id);
  const next: PadState = {
    ...s,
    pages,
    current: pages.length ? clampIndex(index, pages.length) : 0,
    stuck: [...s.stuck.filter((p) => p.id !== id), { ...page, ...at }],
  };
  return pages.length ? next : addPage(next, page.color);
}

/**
 * Put a stuck note back on top of the pad (undoing a peel). A blank note the
 * peel brought up for it is taken away again.
 */
export function unpeelPage(s: PadState, id: string): PadState {
  const note = s.stuck.find((p) => p.id === id);
  if (!note) return s;
  const { x: _x, y: _y, rot: _rot, size: _size, ...page } = note;
  const pages = s.pages.length === 1 && !s.pages[0]!.text.trim() ? [] : s.pages;
  const index = pages.length ? Math.min(s.current, pages.length) : 0;
  return {
    ...s,
    stuck: s.stuck.filter((p) => p.id !== id),
    pages: [...pages.slice(0, index), page, ...pages.slice(index)],
    current: index,
  };
}

/** Move a stuck note to another spot on the board. */
export function moveStuck(s: PadState, id: string, at: Partial<NoteSpot>): PadState {
  return { ...s, stuck: s.stuck.map((p) => (p.id === id ? { ...p, ...at } : p)) };
}

/**
 * The page after this one. Past the last note the pad never runs out: a fresh
 * note comes up, as long as the one on top has something written on it.
 */
export function nextPage(s: PadState): PadState | null {
  if (s.current + 1 < s.pages.length) return goTo(s, s.current + 1);
  const page = s.pages[s.current];
  return page && page.text.trim() ? addPage(s) : null;
}
