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
import { db, type NoteColor } from '../boards/db';
import type { ExcalidrawAPI } from '../canvas/canvasOps';
import { afterPaint, isFlipping, prepareFlip, REST, type Flip } from '../canvas/flip';
import { crumpleIntoBin, unfoldFromBin } from './crumple';
import { Bin } from './Bin';
import { NOTE_PAPER, Notepad, PAD_W } from './Notepad';
import { RadialMenu, type RadialChoice } from './RadialMenu';
import { reverse, UnifiedHistory } from './history';
import {
  addPage,
  binPage,
  emptyPad,
  goTo,
  nextPage,
  restorePage,
  updatePage,
  type PadState,
} from './notepadModel';

/** How long to press and hold before the circle menu opens. */
export const HOLD_MS = 600;
/** Moving further than this (px) while holding cancels it: it's a drag. */
const HOLD_SLOP = 6;
const START = { x: 96, y: 64 };
const FLIP_MS = 600;
/** How far across the note the corner must be pulled before the page turns. */
const PULL_COMMIT = 0.45;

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
  const [radial, setRadial] = useState<{ x: number; y: number; on: 'board' | 'note' } | null>(null);
  const [ring, setRing] = useState<{ x: number; y: number } | null>(null);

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
      setPadState(n ? { pages: n.pages, current: n.current, bin: n.bin } : emptyPad());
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
      const empty = !pad.pages.length && !pad.bin.length && !open;
      void (empty
        ? db.notepads.delete(boardId)
        : db.notepads.put({ boardId, ...pad, open, pos, updatedAt: Date.now() }));
    }, 300);
    return () => clearTimeout(t);
  }, [loaded, boardId, pad, open, pos]);

  useEffect(() => onOpenChange?.(open), [open, onOpenChange]);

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
  /** The next note, or a new one after the last. */
  const turnForward = (corner?: HTMLElement) => {
    const after = nextPage(padRef.current);
    if (!after) return corner && nudge(corner);
    turnPage(() => setPad(() => after));
  };
  /**
   * Pulling the curled corner, like the board's: the page follows the pointer
   * the whole way. Let go past PULL_COMMIT and it turns over; otherwise it
   * lays back down. A click without pulling just turns the page.
   */
  const pullCorner = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || busy.current || isFlipping()) return;
    e.preventDefault();
    e.stopPropagation();
    const corner = e.currentTarget;
    const before = padRef.current;
    const after = nextPage(before);
    const x0 = e.clientX;
    const y0 = e.clientY;
    let flip: Flip | null = null;
    let ended = false;
    let pulled = 0;

    const stop = () => {
      document.documentElement.classList.remove('sm-grabbing');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('blur', release);
    };
    const finish = (turn: boolean) => {
      if (ended) return;
      ended = true;
      stop();
      if (!flip) return turnForward(corner);
      const f = flip;
      if (turn) {
        const left = 1 - f.progress / f.end;
        void f.animate(f.end, Math.max(250, FLIP_MS * left)).then(() => f.dispose());
      } else {
        const ms = Math.max(250, (FLIP_MS * (f.progress - REST)) / f.end);
        void f.animate(REST, ms).then(() => {
          setPad(() => before);
          afterPaint(() => f.dispose());
        });
      }
    };
    const move = (ev: PointerEvent) => {
      if (ended) return;
      if (!flip) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
        const el = pageRef.current;
        const page = before.pages[before.current];
        flip =
          after && el && page && !reduced() ? prepareFlip(el, NOTE_PAPER[page.color].back) : null;
        if (!flip) {
          ended = true;
          stop();
          if (!after) nudge(corner);
          return;
        }
        const copy = el!.querySelector<HTMLTextAreaElement>('.sm-flip textarea');
        if (copy) copy.value = page!.text;
        flushSync(() => setPad(() => after!));
      }
      flip.set(Math.max(REST, flip.fromPoint(ev.clientX, ev.clientY)));
      pulled = flip.share(ev.clientX, ev.clientY);
    };
    const release = () => finish(!!flip && pulled >= PULL_COMMIT);

    document.documentElement.classList.add('sm-grabbing');
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('blur', release);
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
  const throwAway = async (id: string, record = true) => {
    if (busy.current) return;
    const el = pageRef.current;
    if (!padRef.current.pages.some((p) => p.id === id)) return;
    busy.current = true;
    try {
      await showPad();
      // Show the note being thrown: it may not be the one on top (redo).
      const i = padRef.current.pages.findIndex((p) => p.id === id);
      if (i !== padRef.current.current) flushSync(() => setPad((s) => goTo(s, i)));
      void showBin('auto');
      const page = pageRef.current ?? el;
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
      await showPad();
      await showBin('auto');
      const mouth = mouthRef.current?.getBoundingClientRect() ?? null;
      lift(380);
      flushSync(() => setPad((s) => restorePage(s, item.page.id)));
      if (record) history.current.note('restore', item.page.id);
      if (pageRef.current) await unfoldFromBin(pageRef.current, item.page.id, mouth);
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
    void (reverse(e) === 'restore' ? takeOut(e.pageId, false) : throwAway(e.pageId, false));
  };
  redoRef.current = () => {
    if (busy.current) return;
    const e = history.current.redo();
    if (e.kind === 'board') return boardKey(true);
    void (e.type === 'bin' ? throwAway(e.pageId, false) : takeOut(e.pageId, false));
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
        typing.closest('[data-notepad]') &&
        !t.closest('[data-notepad]')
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
        setRadial({ ...at, on: onNote ? 'note' : 'board' });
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
    if (on === 'note') return current && void throwAway(current.id);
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
            onNext={() => turnForward()}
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
