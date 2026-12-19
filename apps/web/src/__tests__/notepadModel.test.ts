import { describe, expect, it } from 'vitest';
import {
  addPage,
  binPage,
  emptyPad,
  goTo,
  moveStuck,
  nextPage,
  peelPage,
  restorePage,
  unpeelPage,
  updatePage,
} from '../notes/notepadModel';

describe('nextPage', () => {
  it('turns to the next note when there is one', () => {
    let s = addPage(addPage(emptyPad()));
    s = goTo(s, 0);
    expect(nextPage(s)?.current).toBe(1);
  });

  it('starts a fresh note past the last one, once something is written', () => {
    let s = addPage(emptyPad());
    expect(nextPage(s)).toBeNull();
    s = updatePage(s, s.pages[0]!.id, { text: 'milk' });
    const n = nextPage(s)!;
    expect(n.pages).toHaveLength(2);
    expect(n.current).toBe(1);
    expect(n.pages[1]!.text).toBe('');
  });

  it('has nothing to turn to on an empty pad', () => {
    expect(nextPage(emptyPad())).toBeNull();
  });
});

describe('peeling notes onto the board', () => {
  const spot = { x: 100, y: 50, rot: 1 };

  it('moves the top note onto the board, and a fresh one waits on the pad', () => {
    let s = addPage(emptyPad());
    const id = s.pages[0]!.id;
    s = updatePage(s, id, { text: 'call Riya', color: 'pink' });
    const p = peelPage(s, id, spot);
    expect(p.stuck).toEqual([{ id, text: 'call Riya', color: 'pink', ...spot }]);
    expect(p.pages).toHaveLength(1);
    expect(p.pages[0]!.text).toBe('');
    expect(p.pages[0]!.color).toBe('pink');
  });

  it('puts it back on top when undone, dropping the blank it brought up', () => {
    let s = addPage(emptyPad());
    const id = s.pages[0]!.id;
    s = updatePage(s, id, { text: 'milk' });
    const back = unpeelPage(peelPage(s, id, spot), id);
    expect(back.stuck).toEqual([]);
    expect(back.pages.map((p) => p.text)).toEqual(['milk']);
  });

  it('throws a stuck note away and brings it back to the same spot', () => {
    let s = addPage(emptyPad());
    const id = s.pages[0]!.id;
    s = peelPage(s, id, spot);
    const binned = binPage(s, id);
    expect(binned.stuck).toEqual([]);
    expect(binned.bin.at(-1)?.at).toEqual(spot);
    const back = restorePage(binned);
    expect(back.stuck[0]).toMatchObject({ id, ...spot });
    expect(back.pages).toHaveLength(1);
  });

  it('moves a stuck note', () => {
    let s = addPage(emptyPad());
    const id = s.pages[0]!.id;
    s = moveStuck(peelPage(s, id, spot), id, { x: 7 });
    expect(s.stuck[0]).toMatchObject({ x: 7, y: 50 });
  });

  it("keeps a resized note's size through the bin", () => {
    let s = addPage(emptyPad());
    const id = s.pages[0]!.id;
    s = moveStuck(peelPage(s, id, spot), id, { size: 320 });
    const back = restorePage(binPage(s, id));
    expect(back.stuck[0]).toMatchObject({ id, size: 320 });
    expect(unpeelPage(back, id).pages.find((p) => p.id === id)).not.toHaveProperty('size');
  });
});
