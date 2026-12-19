import { describe, expect, it } from 'vitest';
import { addPage, emptyPad, goTo, nextPage, updatePage } from '../notes/notepadModel';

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
