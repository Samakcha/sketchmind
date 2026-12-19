import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { flushSync } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { LuTrash2 } from 'react-icons/lu';
import { getSceneVersion } from '@excalidraw/excalidraw';
import { db, type NoteColor, type NotePage } from '../boards/db';
import type { ExcalidrawAPI } from '../canvas/canvasOps';
import { afterPaint, isFlipping, prepareFlip, REST, type Flip } from '../canvas/flip';
import { crumpleIntoBin, unfoldFromBin } from './crumple';
import { Bin } from './Bin';
import { NOTE_PAPER, Notepad, PAD_W } from './Notepad';
import { RadialMenu, type RadialChoice } from './RadialMenu';
import { StuckNotes, type BoardView } from './StuckNotes';
import { reverse, UnifiedHistory, type NoteMove } from './history';
import {
  addPage,
  binPage,
  emptyPad,
  goTo,
  moveStuck,
  peelPage,
  restorePage,
  unpeelPage,
  updatePage,
  type PadState,
} from './notepadModel';

/** How long to press and hold before the circle menu opens. */
export const HOLD_MS = 600;
/** Moving further than this (px) while holding cancels it: it's a drag. */
const HOLD_SLOP = 6;
const START = { x: 96, y: 64 };
const FLIP_MS = 600;
/** Pulling the corner this far (px) from where it was grabbed peels the whole note. */
const FULL_PULL = 240;
/** Share of the peel at which the last of the glue lets go and the note comes away. */
const DETACH_AT = 0.9;

/** A note's slight tilt once stuck on the board (−2.5° to 2.5°), the same every time. */
function tiltOf(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0;
  return ((Math.abs(h) % 51) - 25) / 10;
}

/** A note in your hand, peeled off the pad (client px; `carry`: it has come away). */
interface Held {
  page: NotePage;
  left: number;
  top: number;
  grab: { x: number; y: number };
  rot: number;
  carry: boolean;
  /** Where it came away from, relative to where it is now (it glides from there). */
  from?: { dx: number; dy: number };
}

export interface NotesHandle {
  /** Show or hide the notepad (the top bar's Notes button). */
  toggle: () => void;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform);
const writable = (el: EventTarget | null) =>
  el instanceof HTMLElement &&
  (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'INPUT');

/**
 * Everything to do with the notepad on a board: the pad itself, the bin, the
 * press-and-hold circle menu, and one undo/redo order for the board and the
 * notes together (see history.ts).
 */
export const NotesLayer = forwardRef<
  NotesHandle,
  {
    boardId: string;
    api: ExcalidrawAPI | null;
    boardRef: RefObject<HTMLDivElement | null>;
    ink: string;
    onOpenChange?: (open: boolean) => void;
  }
>(function NotesLayer({ boardId, api, boardRef, ink, onOpenChange }, ref) {
  const [pad, setPadState] = useState<PadState>(emptyPad);
  const [open, setOpenState] = useState(false);
  const [pos, setPos] = useState(START);
  const [loaded, setLoaded] = useState(false);
  /** 'auto': shown for a throw or a take-out, hides by itself. 'manual': the user asked for it. */
  const [binShown, setBinShown] = useState<false | 'auto' | 'manual'>(false);
  const [lid, setLid] = useState(false);
  const [radial, setRadial] = useState<{
    x: number;
    y: number;
    on: 'board' | 'note';
    /** A note stuck on the board (otherwise the pad's top note). */
    noteId?: string;
  } | null>(null);
  const [ring, setRing] = useState<{ x: number; y: number } | null>(null);
  const [view, setView] = useState<BoardView>({ x: 0, y: 0, zoom: 1 });
  const [held, setHeld] = useState<Held | null>(null);
  const [landed, setLanded] = useState<string | null>(null);

  const padRef = useRef(pad);
  padRef.current = pad;
  const openRef = useRef(open);
  openRef.current = open;
  const binRef = useRef(binShown);
  binRef.current = binShown;
  const pageRef = useRef<HTMLDivElement>(null);
  const mouthRef = useRef<HTMLDivElement>(null);
  const history = useRef(new UnifiedHistory());
  const busy = useRef(false);

  // ── Load and save (per board) ──────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    void db.notepads.get(boardId).then((n) => {
      if (cancelled) return;
      setPadState(
        n ? { pages: n.pages, current: n.current, bin: n.bin, stuck: n.stuck ?? [] } : emptyPad(),
      );
      setOpenState(n?.open ?? false);
      setPos(n?.pos ?? START);
      setLoaded(true);
    });
    history.current = new UnifiedHistory();
    return () => {
      cancelled = true;
    };
  }, [boardId]);

  useEffect(() => {
    if (!loaded) return;
    const t = setTimeout(() => {
      const empty = !pad.pages.length && !pad.bin.length && !pad.stuck.length && !open;
      void (empty
        ? db.notepads.delete(boardId)
        : db.notepads.put({ boardId, ...pad, open, pos, updatedAt: Date.now() }));
    }, 300);
    return () => clearTimeout(t);
  }, [loaded, boardId, pad, open, pos]);

  useEffect(() => onOpenChange?.(open), [open, onOpenChange]);

  // Follow the board's scroll and zoom, so stuck notes move with the drawing.
  useEffect(() => {
    if (!api) return;
    const update = () => {
      const b = boardRef.current?.getBoundingClientRect();
      if (!b) return;
      const st = api.getAppState();
      const z = st.zoom.value;
      const v = {
        x: st.offsetLeft - b.left + st.scrollX * z,
        y: st.offsetTop - b.top + st.scrollY * z,
        zoom: z,
      };
      setView((o) => (o.x === v.x && o.y === v.y && o.zoom === v.zoom ? o : v));
    };
    update();
    const off = api.onChange(update);
    window.addEventListener('resize', update);
    return () => {
      off();
      window.removeEventListener('resize', update);
    };
  }, [api, boardRef]);

  const setPad = (fn: (s: PadState) => PadState) => {
    padRef.current = fn(padRef.current);
    setPadState(padRef.current);
  };
  const setOpen = useCallback((o: boolean) => {
    openRef.current = o;
    setOpenState(o);
  }, []);

  /** Keep the pad inside the board. */
  const clamp = useCallback(
    (p: { x: number; y: number }) => {
      const b = boardRef.current;
      if (!b) return p;
      return {
        x: Math.round(Math.max(8, Math.min(p.x, b.clientWidth - PAD_W - 8))),
        y: Math.round(Math.max(8, Math.min(p.y, b.clientHeight - 260))),
      };
    },
    [boardRef],
  );

  // ── Pages: turned like the board's page ────────────────────────────────
  const turnPage = (apply: () => void) => {
    const el = pageRef.current;
    const page = padRef.current.pages[padRef.current.current];
    const flip = el && page && !reduced() ? prepareFlip(el, NOTE_PAPER[page.color].back) : null;
    if (!flip) return apply();
    // The copy of the page doesn't copy what's typed in it.
    const copy = el!.querySelector<HTMLTextAreaElement>('.sm-flip textarea');
    if (copy) copy.value = page!.text;
    flushSync(apply);
    afterPaint(() => void flip.animate(flip.end, FLIP_MS).then(() => flip.dispose()));
  };
  const go = (i: number) => {
    if (i === padRef.current.current || i < 0 || i >= padRef.current.pages.length) return;
    turnPage(() => setPad((s) => goTo(s, i)));
  };
  const nudge = (el: HTMLElement) => {
    el.classList.remove('sm-corner-nudge');
    void el.offsetWidth;
    el.classList.add('sm-corner-nudge');
  };

  /** Board-area point (client px) to scene coordinates. */
  const toScene = (left: number, top: number) => {
    const st = api!.getAppState();
    const z = st.zoom.value;
    return { x: (left - st.offsetLeft) / z - st.scrollX, y: (top - st.offsetTop) / z - st.scrollY };
  };
  const settle = (id: string) => {
    setLanded(id);
    setTimeout(() => setLanded((l) => (l === id ? null : l)), 450);
  };

  /**
   * Peeling the top note off the pad, like a real sticky note: grab the curled
   * corner and pull. The paper curls up off the pad (the board's page-turn
   * peel), and once pulled far enough it comes away in your hand, the next
   * note already waiting on the pad. Carry it anywhere and let go: it sticks
   * to the board there. Let go before it comes off and it lays back down;
   * drop it back on the pad and it goes back on top.
   */
  const pullCorner = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || busy.current || isFlipping() || !api) return;
    e.preventDefault();
    e.stopPropagation();
    const corner = e.currentTarget;
    const before = padRef.current;
    const page = before.pages[before.current];
    const el = pageRef.current;
    if (!page || !el) return;
    const rect = el.getBoundingClientRect();
    const grab = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    const rot = tiltOf(page.id);
    const x0 = e.clientX;
    const y0 = e.clientY;
    let last = { x: x0, y: y0 };
    let started = false;
    let carrying = false;
    let ended = false;
    let flip: Flip | null = null;

    // The peel eases after the pointer instead of jumping with it.
    let target = REST;
    let shown = REST;
    let raf = 0;
    const tick = () => {
      raf = 0;
      if (!flip || carrying) return;
      shown += (target - shown) * 0.28;
      if (Math.abs(target - shown) < 0.4) shown = target;
      flip.set(shown);
      if (shown !== target) raf = requestAnimationFrame(tick);
    };
    const aim = (s: number) => {
      target = s;
      if (!raf) raf = requestAnimationFrame(tick);
    };
    // How far the note is peeled: the corner follows the pointer, and pulling
    // away from the pad in any direction peels it further.
    const peelFor = (f: Flip, x: number, y: number) =>
      Math.max(f.fromPoint(x, y), REST + (Math.hypot(x - x0, y - y0) / FULL_PULL) * (f.end - REST));

    const stop = () => {
      cancelAnimationFrame(raf);
      document.documentElement.classList.remove('sm-grabbing');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('blur', release);
    };
    const putBack = () => {
      setPad(() => before);
      setHeld(null);
    };
    const follow = () => setHeld((h) => h && { ...h, left: last.x - grab.x, top: last.y - grab.y });
    /**
     * The last of the glue lets go: the page finishes curling off the pad and
     * the note lifts away from where it was, gliding into your hand.
     */
    const detach = () => {
      carrying = true;
      cancelAnimationFrame(raf);
      const f = flip;
      flip = null;
      const left = last.x - grab.x;
      const top = last.y - grab.y;
      setHeld(
        (h) =>
          h && { ...h, carry: true, left, top, from: { dx: rect.left - left, dy: rect.top - top } },
      );
      if (f) void f.animate(f.end, 180).then(() => f.dispose());
    };
    const drop = () => {
      // Dropped back on the pad: it goes back on top.
      const pad = pageRef.current?.getBoundingClientRect();
      if (pad && last.x > pad.left && last.x < pad.right && last.y > pad.top && last.y < pad.bottom)
        return putBack();
      // Stuck down where it was let go (kept on the board).
      const b = boardRef.current!.getBoundingClientRect();
      const px = Math.max(b.left + 20, Math.min(last.x, b.right - 20));
      const py = Math.max(b.top + 20, Math.min(last.y, b.bottom - 20));
      const z = api.getAppState().zoom.value;
      const spot = { ...toScene(px - grab.x * z, py - grab.y * z), rot };
      flushSync(() => {
        setPad((s) => moveStuck(s, page.id, spot));
        setHeld(null);
      });
      settle(page.id);
      history.current.note('peel', page.id, spot);
    };

    const move = (ev: PointerEvent) => {
      if (ended) return;
      last = { x: ev.clientX, y: ev.clientY };
      if (!started) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
        started = true;
        flip = reduced() ? null : prepareFlip(el, NOTE_PAPER[page.color].back);
        const copy = el.querySelector<HTMLTextAreaElement>('.sm-flip textarea');
        if (copy) copy.value = page.text;
        // Underneath, the pad already shows the next note.
        flushSync(() => {
          setHeld({ page, left: rect.left, top: rect.top, grab, rot, carry: false });
          setPad((s) => peelPage(s, page.id, { x: 0, y: 0, rot }));
        });
      }
      if (!carrying) {
        if (!flip) return detach();
        aim(peelFor(flip, ev.clientX, ev.clientY));
        // Peeled all the way: it comes off.
        if (target >= flip.end * DETACH_AT) detach();
        return;
      }
      follow();
    };
    const release = () => {
      if (ended) return;
      ended = true;
      stop();
      if (!started) return nudge(corner); // a click: the corner has to be pulled
      if (carrying) return drop();
      const f = flip;
      if (!f) return putBack();
      if (target >= f.end * 0.5) {
        // More than half way off: it finishes coming off and sticks there.
        detach();
        return drop();
      }
      // Not far enough: the paper lays back down on the pad.
      const ms = Math.max(260, (FLIP_MS * (shown - REST)) / f.end);
      void f.animate(REST, ms).then(() => {
        flushSync(putBack);
        afterPaint(() => f.dispose());
      });
    };

    document.documentElement.classList.add('sm-grabbing');
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('blur', release);
  };

  /** The keyboard's way to peel: the top note is stuck on the board just beside the pad. */
  const stickBeside = () => {
    const page = padRef.current.pages[padRef.current.current];
    const r = pageRef.current?.getBoundingClientRect();
    if (!api || !page || !r) return;
    const spot = { ...toScene(r.right + 90, r.top + 10), rot: tiltOf(page.id) };
    setPad((s) => peelPage(s, page.id, spot));
    settle(page.id);
    history.current.note('peel', page.id, spot);
  };

  const newPage = () => {
    if (!padRef.current.pages.length) return setPad((s) => addPage(s));
    turnPage(() => setPad((s) => addPage(s)));
  };

  const showPad = async () => {
    if (openRef.current) return;
    setOpen(true);
    await sleep(reduced() ? 0 : 450);
  };
  const showBin = async (how: 'auto' | 'manual') => {
    const was = binRef.current;
    if (!was || how === 'manual') setBinShown(how);
    if (!was) await sleep(reduced() ? 0 : 380);
  };
  const hideBinSoon = () => {
    if (binRef.current === 'auto')
      setTimeout(() => binRef.current === 'auto' && setBinShown(false), 500);
  };
  const lift = (ms: number) => {
    setLid(true);
    setTimeout(() => setLid(false), ms);
  };

  // ── Throwing a note away, and taking it back out ────────────────────────
  const stuckEl = (id: string) =>
    boardRef.current?.querySelector<HTMLElement>(
      `.sm-stuck[data-note-id="${CSS.escape(id)}"] .sm-sticky`,
    ) ?? null;
  const throwAway = async (id: string, record = true) => {
    if (busy.current) return;
    const el = pageRef.current;
    const onBoard = padRef.current.stuck.some((p) => p.id === id);
    if (!onBoard && !padRef.current.pages.some((p) => p.id === id)) return;
    busy.current = true;
    try {
      if (!onBoard) {
        await showPad();
        // Show the note being thrown: it may not be the one on top (redo).
        const i = padRef.current.pages.findIndex((p) => p.id === id);
        if (i !== padRef.current.current) flushSync(() => setPad((s) => goTo(s, i)));
      }
      void showBin('auto');
      const page = onBoard ? stuckEl(id) : (pageRef.current ?? el);
      const thrown = page
        ? crumpleIntoBin(
            page,
            id,
            () => mouthRef.current?.getBoundingClientRect() ?? null,
            () => lift(320),
          )
        : Promise.resolve();
      // The ghost is already over the page: the next note shows underneath.
      setPad((s) => binPage(s, id));
      if (record) history.current.note('bin', id);
      await thrown;
      hideBinSoon();
    } finally {
      busy.current = false;
    }
  };

  const takeOut = async (id?: string, record = true) => {
    if (busy.current) return;
    const bin = padRef.current.bin;
    const item = id ? bin.find((b) => b.page.id === id) : bin.at(-1);
    if (!item) return;
    busy.current = true;
    try {
      if (!item.at) await showPad();
      await showBin('auto');
      const mouth = mouthRef.current?.getBoundingClientRect() ?? null;
      lift(380);
      flushSync(() => setPad((s) => restorePage(s, item.page.id)));
      if (record) history.current.note('restore', item.page.id);
      const page = item.at ? stuckEl(item.page.id) : pageRef.current;
      if (page) await unfoldFromBin(page, item.page.id, mouth);
      if (!padRef.current.bin.length && binRef.current === 'manual') setBinShown('auto');
      hideBinSoon();
    } finally {
      busy.current = false;
    }
  };

  // ── One undo/redo for the board and the notes ──────────────────────────
  const replaying = useRef(false);
  const boardKey = useCallback(
    (redo: boolean) => {
      const target = boardRef.current?.querySelector('.excalidraw');
      if (!target) return;
      replaying.current = true;
      const mac = isMac();
      target.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: redo ? 'Z' : 'z',
          code: 'KeyZ',
          metaKey: mac,
          ctrlKey: !mac,
          shiftKey: redo,
          bubbles: true,
          cancelable: true,
        }),
      );
      setTimeout(() => (replaying.current = false), 120);
    },
    [boardRef],
  );
  const undoRef = useRef<() => void>(() => {});
  const redoRef = useRef<() => void>(() => {});
  undoRef.current = () => {
    if (busy.current) return;
    const e = history.current.undo();
    if (e.kind === 'board') return boardKey(false);
    replay(reverse(e), e);
  };
  redoRef.current = () => {
    if (busy.current) return;
    const e = history.current.redo();
    if (e.kind === 'board') return boardKey(true);
    replay(e.type, e);
  };
  /** Do a note move again (redo) or its opposite (undo), without recording it. */
  const replay = (type: NoteMove['type'], e: NoteMove) => {
    if (type === 'bin') return void throwAway(e.pageId, false);
    if (type === 'restore') return void takeOut(e.pageId, false);
    if (type === 'unpeel') {
      setOpen(true);
      return setPad((s) => unpeelPage(s, e.pageId));
    }
    if (e.at) {
      setPad((s) => peelPage(s, e.pageId, e.at!));
      settle(e.pageId);
    }
  };

  // Every board change (one per gesture) leaves a marker in the shared order.
  useEffect(() => {
    if (!api) return;
    let version = getSceneVersion(api.getSceneElementsIncludingDeleted());
    let dirty = false;
    let down = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const commit = () => {
      clearTimeout(timer);
      if (dirty) history.current.board();
      dirty = false;
    };
    const off = api.onChange((elements) => {
      const v = getSceneVersion(elements);
      if (v === version) return;
      version = v;
      if (replaying.current) return;
      dirty = true;
      if (!down) {
        clearTimeout(timer);
        timer = setTimeout(commit, 250);
      }
    });
    const onDown = () => (down = true);
    const onUp = () => {
      down = false;
      // Let Excalidraw finish the gesture first.
      setTimeout(commit, 0);
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointerup', onUp, true);
    return () => {
      off();
      clearTimeout(timer);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointerup', onUp, true);
    };
  }, [api]);

  // ⌘Z / ⇧⌘Z (Ctrl on Windows), and Excalidraw's own undo/redo buttons.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (replaying.current || !(e.metaKey || e.ctrlKey) || e.altKey) return;
      if (writable(e.target)) return; // typing: the text box's own undo
      const k = e.key.toLowerCase();
      const undo = k === 'z' && !e.shiftKey;
      const redo = (k === 'z' && e.shiftKey) || (k === 'y' && !isMac());
      if (!undo && !redo) return;
      e.preventDefault();
      e.stopPropagation();
      (undo ? undoRef : redoRef).current();
    };
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      const which = t.closest('.undo-button-container')
        ? undoRef
        : t.closest('.redo-button-container')
          ? redoRef
          : null;
      if (!which || replaying.current) return;
      e.preventDefault();
      e.stopPropagation();
      which.current();
    };
    window.addEventListener('keydown', onKey, true);
    const board = boardRef.current;
    board?.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      board?.removeEventListener('click', onClick, true);
    };
  }, [boardRef]);

  // ── Press and hold: the circle menu ─────────────────────────────────────
  useEffect(() => {
    const board = boardRef.current;
    if (!board) return;
    let fire: ReturnType<typeof setTimeout> | undefined;
    let show: ReturnType<typeof setTimeout> | undefined;
    let start: { x: number; y: number; id: number } | null = null;
    const cancel = () => {
      clearTimeout(fire);
      clearTimeout(show);
      start = null;
      setRing(null);
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      // Clicking the board leaves the note being typed in, so ⌘Z undoes on the board again.
      const typing = document.activeElement;
      if (
        typing instanceof HTMLElement &&
        typing.closest('[data-notepad], .sm-stuck') &&
        !t.closest('[data-notepad], .sm-stuck')
      )
        typing.blur();
      if (e.button !== 0 || !e.isPrimary) return;
      // The curled corner is for pulling the page over, not for the circle menu.
      const onNote = !!t.closest('[data-note-page]') && !t.closest('.sm-sticky-curl');
      const onCanvas = t.tagName === 'CANVAS' && !!t.closest('.excalidraw');
      if (!onNote && !onCanvas) return;
      if (onCanvas) {
        const st = api?.getAppState();
        if (
          st?.editingTextElement ||
          ['freedraw', 'text', 'eraser', 'laser'].includes(st?.activeTool.type ?? '')
        )
          return;
      }
      start = { x: e.clientX, y: e.clientY, id: e.pointerId };
      const at = { x: e.clientX, y: e.clientY };
      show = setTimeout(() => setRing(at), 120);
      fire = setTimeout(() => {
        cancel();
        const noteId = t.closest<HTMLElement>('[data-note-id]')?.dataset.noteId;
        setRadial({ ...at, on: onNote ? 'note' : 'board', noteId });
      }, HOLD_MS);
    };
    const onMove = (e: PointerEvent) => {
      if (
        start &&
        e.pointerId === start.id &&
        Math.hypot(e.clientX - start.x, e.clientY - start.y) > HOLD_SLOP
      )
        cancel();
    };
    board.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', cancel, true);
    window.addEventListener('pointercancel', cancel, true);
    return () => {
      cancel();
      board.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', cancel, true);
      window.removeEventListener('pointercancel', cancel, true);
    };
  }, [api, boardRef]);

  const current = pad.pages[pad.current];
  const pick = (c: RadialChoice) => {
    const on = radial?.on;
    const noteId = radial?.noteId;
    setRadial(null);
    if (c === 'undo') return undoRef.current();
    if (c === 'redo') return redoRef.current();
    if (c === 'note') {
      if (on === 'board' && !openRef.current) {
        setOpen(true);
        if (!padRef.current.pages.length) setPad((s) => addPage(s));
        return;
      }
      return newPage();
    }
    // Bin
    if (on === 'note') {
      const id = noteId ?? current?.id;
      return id && void throwAway(id);
    }
    setBinShown(binRef.current ? false : 'manual');
  };

  useImperativeHandle(ref, () => ({
    toggle: () => {
      const next = !openRef.current;
      setOpen(next);
      if (next && !padRef.current.pages.length) setPad((s) => addPage(s));
    },
  }));

  return (
    <>
      {loaded && (
        <StuckNotes
          notes={pad.stuck}
          view={view}
          hidden={held?.page.id}
          landed={landed}
          onText={(id, text) => setPad((s) => updatePage(s, id, { text }))}
          onMove={(id, at) => setPad((s) => moveStuck(s, id, at))}
          onBin={(id) => void throwAway(id)}
        />
      )}
      {held?.carry && (
        <div
          className="sm-held"
          style={{
            left: held.left,
            top: held.top,
            ['--z' as string]: view.zoom,
            ['--gx' as string]: `${held.grab.x}px`,
            ['--gy' as string]: `${held.grab.y}px`,
            ['--rot' as string]: `${held.rot}deg`,
            ['--fdx' as string]: `${held.from?.dx ?? 0}px`,
            ['--fdy' as string]: `${held.from?.dy ?? 0}px`,
          }}
          aria-hidden
        >
          <div
            className="sm-sticky sm-sticky-flat"
            style={{
              ['--paper' as string]: NOTE_PAPER[held.page.color].paper,
              ['--back' as string]: NOTE_PAPER[held.page.color].back,
            }}
          >
            <textarea className="sm-note-text" value={held.page.text} readOnly tabIndex={-1} />
          </div>
        </div>
      )}
      <AnimatePresence>
        {open && loaded && (
          <Notepad
            key="pad"
            ref={pageRef}
            pos={pos}
            pages={pad.pages}
            current={pad.current}
            onMove={(p, done) => {
              const c = clamp(p);
              setPos(c);
              if (done) setPos(c);
            }}
            onHide={() => setOpen(false)}
            onText={(id, text) => setPad((s) => updatePage(s, id, { text }))}
            onColor={(id, color: NoteColor) => setPad((s) => updatePage(s, id, { color }))}
            onGo={go}
            onAdd={newPage}
            onNext={stickBeside}
            onPullCorner={pullCorner}
            onBin={(id) => void throwAway(id)}
          />
        )}
      </AnimatePresence>

      <Bin
        ref={mouthRef}
        shown={!!binShown}
        count={pad.bin.length}
        open={lid}
        ink={ink}
        onTakeOut={() => void takeOut()}
        onHide={() => setBinShown(false)}
      />
      <AnimatePresence>
        {!binShown && pad.bin.length > 0 && (
          <motion.button
            key="bin-tab"
            type="button"
            className="sm-bin-tab"
            initial={{ x: 40 }}
            animate={{ x: 0 }}
            exit={{ x: 40 }}
            onClick={() => setBinShown('manual')}
            title="Show the bin, to take a note back out"
            aria-label={`Show the bin (${pad.bin.length} notes in it)`}
          >
            <LuTrash2 size={15} aria-hidden />
            <span>{pad.bin.length}</span>
          </motion.button>
        )}
      </AnimatePresence>

      {ring && (
        <div
          className="sm-hold-ring"
          style={{ left: ring.x, top: ring.y, ['--hold' as string]: `${HOLD_MS - 120}ms` }}
          aria-hidden
        />
      )}
      <AnimatePresence>
        {radial && (
          <RadialMenu
            key="radial"
            x={radial.x}
            y={radial.y}
            labels={{
              note: radial.on === 'board' && !open ? 'Open notepad' : 'New note',
              bin:
                radial.on === 'note' ? 'Throw this note away' : binShown ? 'Hide bin' : 'Show bin',
              undo: 'Undo',
              redo: 'Redo',
            }}
            disabled={{ bin: radial.on === 'note' && !current }}
            onPick={pick}
            onClose={() => setRadial(null)}
          />
        )}
      </AnimatePresence>
    </>
  );
});
