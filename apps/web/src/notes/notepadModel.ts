import type { NoteColor, NotePage, Notepad } from '../boards/db';

// The notepad's state changes, kept pure so they can be tested on their own.

export type PadState = Pick<Notepad, 'pages' | 'current' | 'bin'>;

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;

export const emptyPad = (): PadState => ({ pages: [], current: 0, bin: [] });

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

export function updatePage(s: PadState, id: string, change: Partial<Omit<NotePage, 'id'>>) {
  return { ...s, pages: s.pages.map((p) => (p.id === id ? { ...p, ...change } : p)) };
}

export function goTo(s: PadState, index: number): PadState {
  return s.pages.length ? { ...s, current: clampIndex(index, s.pages.length) } : s;
}

/** Move a page into the bin. The next page (or the one before, at the end) comes on top. */
export function binPage(s: PadState, id: string): PadState {
  const index = s.pages.findIndex((p) => p.id === id);
  if (index < 0) return s;
  const pages = s.pages.filter((p) => p.id !== id);
  const bin = [...s.bin, { page: s.pages[index]!, index }].slice(-BIN_LIMIT);
  return { pages, bin, current: pages.length ? clampIndex(index, pages.length) : 0 };
}

/**
 * Take a page out of the bin (the most recent, or a given one) and put it back
 * where it was, on top.
 */
export function restorePage(s: PadState, id?: string): PadState {
  const at = id ? s.bin.findIndex((b) => b.page.id === id) : s.bin.length - 1;
  const item = s.bin[at];
  if (!item) return s;
  const index = Math.min(item.index, s.pages.length);
  return {
    pages: [...s.pages.slice(0, index), item.page, ...s.pages.slice(index)],
    bin: s.bin.filter((_, i) => i !== at),
    current: index,
  };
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
