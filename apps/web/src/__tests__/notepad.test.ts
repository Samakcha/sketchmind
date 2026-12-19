import { describe, expect, it } from 'vitest';
import {
  addPage,
  BIN_LIMIT,
  binPage,
  emptyPad,
  goTo,
  restorePage,
  updatePage,
} from '../notes/notepadModel';
import { reverse, UnifiedHistory } from '../notes/history';

const pad = (n: number) => {
  let s = emptyPad();
  for (let i = 0; i < n; i++) {
    s = addPage(s);
    s = updatePage(s, s.pages[s.current]!.id, { text: `note ${i}` });
  }
  return s;
};

describe('notepad', () => {
  it('adds a page after the one on top and shows it', () => {
    const s = goTo(pad(3), 0);
    const t = addPage(s, 'pink');
    expect(t.pages.map((p) => p.text)).toEqual(['note 0', '', 'note 1', 'note 2']);
    expect(t.current).toBe(1);
    expect(t.pages[1]!.color).toBe('pink');
  });

  it('new pages take the colour of the page on top', () => {
    let s = addPage(emptyPad(), 'green');
    s = addPage(s);
    expect(s.pages.map((p) => p.color)).toEqual(['green', 'green']);
  });

  it('bins a page and shows the next one, or the one before at the end', () => {
    const s = goTo(pad(3), 1);
    const t = binPage(s, s.pages[1]!.id);
    expect(t.pages.map((p) => p.text)).toEqual(['note 0', 'note 2']);
    expect(t.current).toBe(1);
    expect(t.bin.map((b) => [b.page.text, b.index])).toEqual([['note 1', 1]]);
    const u = binPage(t, t.pages[1]!.id);
    expect(u.current).toBe(0);
    const empty = binPage(u, u.pages[0]!.id);
    expect(empty.pages).toEqual([]);
    expect(empty.bin).toHaveLength(3);
  });

  it('restores the most recent page to where it was, on top', () => {
    const s = pad(3);
    const t = binPage(binPage(s, s.pages[0]!.id), s.pages[2]!.id);
    const u = restorePage(t);
    expect(u.pages.map((p) => p.text)).toEqual(['note 1', 'note 2']);
    expect(u.current).toBe(1);
    const v = restorePage(u);
    expect(v.pages.map((p) => p.text)).toEqual(['note 0', 'note 1', 'note 2']);
    expect(v.current).toBe(0);
    expect(v.bin).toEqual([]);
    expect(restorePage(v)).toBe(v);
  });

  it('restores a given page from the bin', () => {
    const s = pad(3);
    const t = binPage(binPage(s, s.pages[0]!.id), s.pages[1]!.id);
    const u = restorePage(t, s.pages[0]!.id);
    expect(u.pages.map((p) => p.text)).toEqual(['note 0', 'note 2']);
    expect(u.bin.map((b) => b.page.text)).toEqual(['note 1']);
  });

  it('keeps the bin to a limit, dropping the oldest', () => {
    let s = pad(BIN_LIMIT + 2);
    while (s.pages.length) s = binPage(s, s.pages[0]!.id);
    expect(s.bin).toHaveLength(BIN_LIMIT);
    expect(s.bin[0]!.page.text).toBe('note 2');
  });
});

describe('undo order across the board and the notepad', () => {
  it('undoes the newest change first, board or note', () => {
    const h = new UnifiedHistory();
    h.board();
    h.note('bin', 'p1');
    h.board();
    expect(h.undo()).toEqual({ kind: 'board' });
    expect(h.undo()).toEqual({ kind: 'note', type: 'bin', pageId: 'p1' });
    expect(h.undo()).toEqual({ kind: 'board' });
    // Nothing left: still hands over to the board's own undo.
    expect(h.undo()).toEqual({ kind: 'board' });
  });

  it('redoes in the opposite order, and a new change clears redo', () => {
    const h = new UnifiedHistory();
    h.note('bin', 'p1');
    h.board();
    h.undo();
    h.undo();
    expect(h.redo()).toEqual({ kind: 'note', type: 'bin', pageId: 'p1' });
    h.note('restore', 'p2');
    expect(h.redo()).toEqual({ kind: 'board' });
    expect(reverse({ kind: 'note', type: 'bin', pageId: 'x' })).toBe('restore');
  });
});
