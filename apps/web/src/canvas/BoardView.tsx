import { LuLayoutGrid, LuSparkles, LuStickyNote } from 'react-icons/lu';
import { NotesLayer, type NotesHandle } from '../notes/NotesLayer';
import { AnimatePresence, motion } from 'motion/react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { flushSync } from 'react-dom';
import {
  CaptureUpdateAction,
  Excalidraw,
  Footer,
  MainMenu,
  getCommonBounds,
  getSceneVersion,
  newElementWith,
  restoreElements,
  serializeAsJSON,
} from '@excalidraw/excalidraw';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type {
  AppState,
  BinaryFiles,
  ExcalidrawInitialDataState,
  NormalizedZoomValue,
} from '@excalidraw/excalidraw/types';
import {
  parseBrief,
  sharedBoardText,
  splitPlan,
  mindMapToMarkdown,
  type AIAction,
  type SharedBoard,
} from '@sketchmind/shared';
import { memoryStore } from '../memory/store';
import { AIPanel, type SelectionInfo } from '../ai/AIPanel';
import { useAI, type AIRun } from '../ai/useAI';
import { useChat } from '../ai/useChat';
import { IdeaDialog, type IdeaPlan } from '../ai/IdeaDialog';
import { drawFlow, shareOf } from './drawFlow';
import { drawShared } from './drawShared';
import { fetchShared, linksOf, rememberShared } from '../app/sharedLink';
import { drawMindMap } from './drawMindMap';
import { BoardsModal } from '../boards/BoardList';
import {
  createBoard,
  newBoardId,
  renameBoard,
  saveBoardScene,
  saveBoardView,
  setBoardTheme,
  type Board,
} from '../boards/db';
import { getPrefs, setPrefs, usePrefs } from '../prefs';
import { SettingsDialog } from '../settings/SettingsDialog';
import { keepOnTheme, snapToPen, THEMES, type BoardTheme, type PenColor } from '../theme/blueprint';
import {
  captureGraph,
  captureWholeBoard,
  focusShortIds,
  insertNote,
  type ExcalidrawAPI,
} from './canvasOps';
import { insertChecklist, watchChecklists } from './checklist';
import { taskBoxAt } from './checklistModel';
import { downloadText, fileName } from './text';
import { QuickSummary } from './QuickSummary';
import { EditableTitle } from './EditableTitle';
import { afterPaint, isFlipping, prepareFlip, REST, type Flip } from './flip';
import { ConfirmClear, HeaderMenu, type MenuItem } from './HeaderMenu';
import { PenPicker } from './PenPicker';
import { GridSwitch } from './GridSwitch';
import { RecenterButton } from './RecenterButton';
import { paintRulers, RULER, Rulers, type RulersHandle, type Viewport } from './Rulers';
import { TitleBlock } from './TitleBlock';
import { Checklist } from '../onboarding/Checklist';
import {
  checklistDone,
  getOnboarding,
  markStep,
  setOnboarding,
  showChecklist,
  stepsInScene,
  useOnboarding,
} from '../onboarding/store';
import { Tour, type TourStep } from '../onboarding/Tour';
import { FlowChoice, WelcomeCard } from '../onboarding/WelcomeCard';

interface Props {
  board: Board;
  /** A new board that isn't stored yet: it's saved the first time something is drawn. */
  isDraft?: boolean;
  /** Called once a draft has been saved for the first time. */
  onCreated?: (id: string) => void;
  /** Switch to another saved board. */
  onOpenBoard: (id: string) => void;
  /** Start a fresh, empty board. */
  onNewBoard: () => void;
  /** A board an assistant made, drawn as soon as the board opens (a shared /b/<id> link). */
  initialBoard?: SharedBoard;
}

/** Selection rectangle in wrapper pixels, for placing the floating AI button. */
interface FabPos {
  x: number;
  y: number;
}

/** How long a full page turn takes, in ms. */
const TURN_MS = 1800;
/** How long the top bar and side panel take to ease into the new colours. */
const CHROME_FADE_MS = 900;
/** How far across the board (corner to corner) the page must be pulled before it turns. */
const PULL_COMMIT = 0.55;
/**
 * The back of a sheet: the same colour as its front, a little paler, like the
 * back of coloured paper. Shown on the dog-ear and on a page being turned.
 */
const paperBack = (t: BoardTheme) => `color-mix(in srgb, ${THEMES[t].background} 90%, #fff)`;
/** Size of the canvas under the dog-ear: room for its biggest nudge (46px × 1.6). */
const PEEK = 76;
const GRID = 20; // scene px per small square; every 5th line is stronger

export function BoardView({
  board,
  isDraft = false,
  onCreated,
  onOpenBoard,
  onNewBoard,
  initialBoard,
}: Props) {
  const prefs = usePrefs();
  const [api, setApi] = useState<ExcalidrawAPI | null>(null);
  const [theme, setTheme] = useState<BoardTheme>(board.theme);
  // The top bar and side panel switch colour only once a page turn has
  // finished, so they lag behind `theme` (which the board itself follows).
  const [chromeTheme, setChromeTheme] = useState<BoardTheme>(board.theme);
  // While the chrome changes colour, ease every colour in it (see .sm-theming).
  const [theming, setTheming] = useState(false);
  const firstChrome = useRef(true);
  useEffect(() => {
    if (firstChrome.current) {
      firstChrome.current = false;
      return;
    }
    setTheming(true);
    const t = setTimeout(() => setTheming(false), CHROME_FADE_MS + 50);
    return () => clearTimeout(t);
  }, [chromeTheme]);
  const [name, setName] = useState(board.name);
  const [pen, setPen] = useState<string>(THEMES[board.theme].defaultPen.hex);
  const [selection, setSelection] = useState<SelectionInfo>({
    count: 0,
    boardHasContent: board.elements.some((e) => !e.isDeleted),
  });
  const [fab, setFab] = useState<FabPos | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // ── Onboarding: welcome card → tour → "how do you want to start?" ──────────
  const onboarding = useOnboarding();
  const [tourOpen, setTourOpen] = useState(false);
  const [choiceOpen, setChoiceOpen] = useState(false);
  // The first run ends with the start choice; a tour replayed from the menu doesn't.
  const firstRun = useRef(false);
  const openTour = () => {
    // On a phone the AI panel is a bottom sheet that would cover what the tour points at.
    if (window.innerWidth <= 768) setPrefs({ panelOpen: false });
    setTourOpen(true);
  };
  const [boardsOpen, setBoardsOpen] = useState(false);
  const ai = useAI();
  // The top bar's quick summary runs separately from the panel's actions.
  const brief = useAI();
  const chat = useChat(board.id);

  const spec = THEMES[theme];
  const themeRef = useRef(theme);
  themeRef.current = theme;

  const gridRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const rulersRef = useRef<RulersHandle>(null);
  const viewRef = useRef<Viewport>({
    scrollX: board.view?.scrollX ?? 0,
    scrollY: board.view?.scrollY ?? 0,
    zoom: board.view?.zoom ?? 1,
  });

  // Under the dog-ear: the corner of the other board, rulers and grid included,
  // exactly as it will look once the page is pulled away. Drawn unscaled (the
  // canvas counter-scales against the corner's hover growth), so grabbing the
  // corner reveals the same lines that were already showing in it.
  const peekRef = useRef<HTMLCanvasElement>(null);
  const showGridRef = useRef(prefs.showGrid);
  showGridRef.current = prefs.showGrid;
  const paintPeek = (v: Viewport) => {
    const canvas = peekRef.current;
    const boardEl = boardRef.current;
    if (!canvas || !boardEl) return;
    const W = boardEl.clientWidth;
    const H = boardEl.clientHeight;
    const S = PEEK;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(S * dpr)) {
      canvas.width = Math.round(S * dpr);
      canvas.height = Math.round(S * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx || !W || !H) return;
    const back = THEMES[themeRef.current === 'blue' ? 'black' : 'blue'];
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, S, S);
    ctx.fillStyle = back.background;
    ctx.fillRect(0, 0, S, S);
    // Board coordinates, with the board's bottom-left corner at the canvas's.
    ctx.translate(0, S - H);
    if (showGridRef.current) {
      const small = GRID * v.zoom;
      const x0 = RULER + v.scrollX * v.zoom;
      const y0 = RULER + v.scrollY * v.zoom;
      ctx.fillStyle = '#fff';
      for (const [step, alpha] of [
        [small, small < 6 ? 0 : 0.09],
        [small * 5, 0.2],
      ] as const) {
        if (!alpha || step <= 0) continue;
        ctx.globalAlpha = alpha;
        const bottom = H - RULER;
        const top = Math.max(RULER, H - S);
        for (let x = x0 + Math.ceil((RULER - x0) / step) * step; x < S; x += step)
          ctx.fillRect(Math.floor(x), top, 1, bottom - top);
        for (let y = y0 + Math.ceil((top - y0) / step) * step; y < bottom; y += step)
          ctx.fillRect(RULER, Math.floor(y), S - RULER, 1);
      }
      ctx.globalAlpha = 1;
    }
    paintRulers(ctx, W, H, v, back.ink, back.background, false);
  };

  // ── Grid + rulers follow the canvas ──────────────────────────────────────
  const paintViewport = useCallback((v: Viewport) => {
    viewRef.current = v;
    const g = gridRef.current;
    if (g) {
      const small = GRID * v.zoom;
      g.style.setProperty('--grid-small', `${small}px`);
      g.style.setProperty('--grid-big', `${small * 5}px`);
      g.style.setProperty('--grid-x', `${v.scrollX * v.zoom}px`);
      g.style.setProperty('--grid-y', `${v.scrollY * v.zoom}px`);
      // Hide the fine grid when zoomed far out, so it doesn't turn into noise.
      g.style.setProperty('--grid-small-alpha', small < 6 ? '0' : '0.09');
    }
    rulersRef.current?.draw(v);
    paintPeek(v);
  }, []);

  // Layout effect, so a new theme is painted in the very frame it shows: a page
  // being peeled never uncovers last theme's rulers.
  useLayoutEffect(() => {
    paintViewport(viewRef.current);
  }, [paintViewport, theme, ai.run, prefs.panelOpen, prefs.showGrid]);

  // Repaint the grid and rulers whenever the board changes size: window resizes,
  // and every frame while the AI panel slides open or shut.
  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => paintViewport(viewRef.current));
    ro.observe(el);
    return () => ro.disconnect();
  }, [paintViewport]);

  // ── Autosave ─────────────────────────────────────────────────────────────
  const sceneVersion = useRef(-1);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const viewTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pending = useRef<{ elements: readonly ExcalidrawElement[]; files: BinaryFiles } | null>(
    null,
  );

  // A draft lives only in memory until its first real drawing; then it's created
  // in IndexedDB (with its current name and theme) and saved normally from then on.
  const persisted = useRef(!isDraft);
  const creating = useRef(false);
  const nameRef = useRef(name);
  nameRef.current = name;

  const flush = useCallback(() => {
    clearTimeout(saveTimer.current);
    if (!pending.current || creating.current) return;
    const { elements, files } = pending.current;
    if (persisted.current) {
      pending.current = null;
      void saveBoardScene(board.id, elements, files);
      return;
    }
    // Still a draft: wait until there's something on it.
    if (!elements.some((e) => !e.isDeleted)) return;
    pending.current = null;
    creating.current = true;
    void createBoard({
      id: board.id,
      name: nameRef.current,
      theme: themeRef.current,
      createdAt: board.createdAt,
      elements,
      files,
      view: viewRef.current,
    })
      .then(() => {
        persisted.current = true;
        onCreated?.(board.id);
      })
      .finally(() => {
        creating.current = false;
        // Anything drawn while the board was being created.
        if (pending.current) flush();
      });
  }, [board.id, board.createdAt, onCreated]);

  useEffect(() => {
    window.addEventListener('beforeunload', flush);
    return () => {
      window.removeEventListener('beforeunload', flush);
      flush();
      clearTimeout(viewTimer.current);
    };
  }, [flush]);

  // True while the pen tool is in use or only pen strokes are selected: then
  // Excalidraw's own colour pickers are hidden and only the pen bar applies.
  const [penOnly, setPenOnly] = useState(false);

  // ── onChange: save, keep pens on-theme, track selection ─────────────────
  const lastSelKey = useRef('');
  const onChange = useCallback(
    (elements: readonly ExcalidrawElement[], appState: AppState, files: BinaryFiles) => {
      const v = { scrollX: appState.scrollX, scrollY: appState.scrollY, zoom: appState.zoom.value };
      if (getOnboarding().checklist !== 'hidden') stepsInScene(elements).forEach(markStep);
      const cur = viewRef.current;
      if (v.scrollX !== cur.scrollX || v.scrollY !== cur.scrollY || v.zoom !== cur.zoom) {
        paintViewport(v);
        clearTimeout(viewTimer.current);
        viewTimer.current = setTimeout(() => {
          if (persisted.current) void saveBoardView(board.id, v);
        }, 800);
      }

      const version = getSceneVersion(elements);
      if (version !== sceneVersion.current) {
        const first = sceneVersion.current === -1;
        sceneVersion.current = version;
        if (!first) {
          pending.current = { elements, files };
          clearTimeout(saveTimer.current);
          saveTimer.current = setTimeout(flush, 500);
        }
      }

      if (appState.currentItemStrokeColor !== pen) setPen(appState.currentItemStrokeColor);

      // Selection info (count excludes labels inside shapes).
      const selectedIds = Object.keys(appState.selectedElementIds).filter(
        (id) => appState.selectedElementIds[id],
      );
      const live = elements.filter((e) => !e.isDeleted);
      const selected = live.filter(
        (e) => selectedIds.includes(e.id) && !('containerId' in e && e.containerId),
      );
      const nowPenOnly =
        appState.activeTool.type === 'freedraw' ||
        (selected.length > 0 && selected.every((e) => e.type === 'freedraw'));
      setPenOnly((p) => (p === nowPenOnly ? p : nowPenOnly));
      const busy =
        appState.selectedElementsAreBeingDragged ||
        appState.isResizing ||
        appState.isRotating ||
        !!appState.editingTextElement ||
        !!appState.newElement ||
        appState.activeTool.type !== 'selection';
      let fabPos: FabPos | null = null;
      if (selected.length && !busy) {
        const [, minY, maxX] = getCommonBounds(selected);
        fabPos = {
          x: (maxX + appState.scrollX) * appState.zoom.value,
          y: (minY + appState.scrollY) * appState.zoom.value,
        };
      }
      const key = `${selected.length}|${live.length > 0}|${fabPos ? `${Math.round(fabPos.x)},${Math.round(fabPos.y)}` : '-'}`;
      if (key !== lastSelKey.current) {
        lastSelKey.current = key;
        setSelection({ count: selected.length, boardHasContent: live.length > 0 });
        setFab(fabPos);
      }
    },
    [board.id, flush, paintViewport, pen],
  );

  // Text sizes are measured with whatever font was loaded at the time; once
  // Excalidraw's hand-drawn font is ready, re-measure so labels aren't clipped.
  useEffect(() => {
    if (!api) return;
    let cancelled = false;
    // Ask for the font explicitly: fonts load lazily, so `document.fonts.ready`
    // alone can resolve before Excalifont has even been requested.
    void Promise.all([document.fonts.load('20px Excalifont'), document.fonts.ready]).then(() => {
      if (cancelled) return;
      api.updateScene({
        elements: restoreElements(api.getSceneElementsIncludingDeleted(), null, {
          refreshDimensions: true,
          repairBindings: true,
        }),
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [api]);

  const lastPen = useRef('');
  // The pen (freehand drawing) only ever uses the board's three pen colours;
  // shapes keep any colour, except that our pen colours are swapped to suit
  // the board (also catches pasted content).
  useEffect(() => {
    if (!api) return;
    const enforce = () => {
      const t = themeRef.current;
      const els = api.getSceneElementsIncludingDeleted();
      let changed = false;
      const next = els.map((el) => {
        if (el.isDeleted || el.type === 'image' || el.type === 'frame' || el.type === 'magicframe')
          return el;
        const snapped =
          el.type === 'freedraw' ? snapToPen(el.strokeColor, t) : keepOnTheme(el.strokeColor, t);
        if (snapped === el.strokeColor) return el;
        changed = true;
        return newElementWith(el, { strokeColor: snapped });
      });
      const app = api.getAppState();
      const curPen = app.currentItemStrokeColor;
      const pens = THEMES[t].pens;
      if (pens.some((p) => p.hex === curPen)) lastPen.current = curPen;
      // Picking the pen after using another colour on shapes goes back to
      // the last pen colour used, rather than the nearest one.
      const back = pens.some((p) => p.hex === lastPen.current)
        ? lastPen.current
        : snapToPen(curPen, t);
      const snappedPen =
        app.activeTool.type === 'freedraw'
          ? pens.some((p) => p.hex === curPen)
            ? curPen
            : back
          : keepOnTheme(curPen, t);
      if (changed || snappedPen !== curPen) {
        api.updateScene({
          ...(changed ? { elements: next } : {}),
          ...(snappedPen !== curPen ? { appState: { currentItemStrokeColor: snappedPen } } : {}),
          captureUpdate: CaptureUpdateAction.EVENTUALLY,
        });
      }
    };
    enforce();
    let lastVersion = -1;
    let lastTool = '';
    return api.onChange((elements, appState) => {
      const v = getSceneVersion(elements);
      const tool = appState.activeTool.type;
      if (v !== lastVersion || tool !== lastTool) {
        lastVersion = v;
        lastTool = tool;
        enforce();
      }
    });
  }, [api, theme]);

  // ── Actions ──────────────────────────────────────────────────────────────
  const pickPen = useCallback(
    (p: PenColor) => {
      if (!api) return;
      const sel = new Set(Object.keys(api.getAppState().selectedElementIds));
      const els = api.getSceneElementsIncludingDeleted();
      // Recolour selected shapes and the labels inside them.
      const touched = new Set(
        els
          .filter(
            (e) => sel.has(e.id) || ('containerId' in e && e.containerId && sel.has(e.containerId)),
          )
          .map((e) => e.id),
      );
      api.updateScene({
        elements: touched.size
          ? els.map((e) => (touched.has(e.id) ? newElementWith(e, { strokeColor: p.hex }) : e))
          : els,
        appState: { currentItemStrokeColor: p.hex },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      setPen(p.hex);
    },
    [api],
  );

  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const saveTheme = (t: BoardTheme) => {
    markStep('flip');
    if (persisted.current) void setBoardTheme(board.id, t);
  };
  // Snapshot the board and switch colour underneath it; the caller then turns
  // the snapshot away like a page (see flip.ts).
  const beginFlip = (t: BoardTheme) => {
    const flip = boardRef.current && prepareFlip(boardRef.current, paperBack(themeRef.current));
    // Render the new colour right away, so it is already underneath when the
    // page starts to lift.
    flushSync(() => setTheme(t));
    return flip || null;
  };

  /** Switch colour with a full page turn (header buttons, or a click on the corner). */
  const changeTheme = (t: BoardTheme) => {
    if (t === theme || isFlipping()) return;
    const flip = beginFlip(t);
    saveTheme(t);
    if (!flip) {
      setChromeTheme(t);
      return;
    }
    afterPaint(() => {
      const done = reduceMotion() ? flip.fade() : flip.animate(flip.end, TURN_MS);
      void done.then(() => {
        setChromeTheme(t);
        flip.dispose();
      });
    });
  };

  /**
   * Pulling the bottom-left corner: the page follows the pointer the whole
   * way, back and forth. On letting go it turns over if it was past
   * PULL_COMMIT of the way across, and lays back down otherwise.
   */
  const otherTheme: BoardTheme = theme === 'blue' ? 'black' : 'blue';
  const onCornerDown = (e: ReactPointerEvent) => {
    if (isFlipping() || e.button !== 0) return;
    e.preventDefault();
    const cornerEl = e.currentTarget;
    const from = theme;
    const to: BoardTheme = from === 'blue' ? 'black' : 'blue';
    const x0 = e.clientX;
    const y0 = e.clientY;
    let flip: Flip | null = null;
    let ended = false;
    let pulled = 0; // how far across the board the pointer is, 0–1

    // Listen on the window so a release anywhere (even over the page being
    // turned, or outside the board) is never missed.
    const stop = () => {
      document.documentElement.classList.remove('sm-grabbing');
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('blur', release);
      document.documentElement.removeEventListener('pointerleave', release);
    };
    const finish = (turn: boolean) => {
      if (ended) return;
      ended = true;
      stop();
      if (!flip) {
        // A click without pulling does nothing to the page; a little nudge hints
        // that the corner has to be dragged.
        const corner = cornerEl as HTMLElement;
        corner.classList.remove('sm-corner-nudge');
        void corner.offsetWidth;
        corner.classList.add('sm-corner-nudge');
        return;
      }
      const f = flip;
      if (turn) {
        saveTheme(to);
        const left = 1 - f.progress / f.end;
        void f.animate(f.end, Math.max(500, TURN_MS * left)).then(() => {
          setChromeTheme(to);
          f.dispose();
        });
      } else {
        // Back to where it started: the page falls flat and the colour stays.
        // It lands at the size the dog-ear will have (bigger while the pointer is
        // still over it), so the hand-over is seamless.
        const rest = (cornerEl as HTMLElement).matches(':hover') ? REST * 1.25 : REST;
        // Same motion and speed as a full turn, just in reverse.
        const ms = Math.max(450, (TURN_MS * (f.progress - rest)) / f.end);
        void f.animate(rest, ms).then(() => {
          setTheme(from);
          afterPaint(() => f.dispose());
        });
      }
    };
    const move = (ev: PointerEvent) => {
      if (ended) return;
      if (!flip) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
        flip = beginFlip(to);
        if (!flip) {
          ended = true;
          stop();
          return;
        }
      }
      // Never smaller than the dog-ear (shown 1.25× while hovered), so it grows out of it.
      flip.set(Math.max(REST * 1.25, flip.fromPoint(ev.clientX, ev.clientY)));
      pulled = flip.share(ev.clientX, ev.clientY);
    };
    // Letting go (or the pointer leaving the window) decides: past the
    // threshold the board turns, otherwise it lays back down.
    const release = () => finish(!!flip && pulled >= PULL_COMMIT);

    // Grabbing hand everywhere until the corner is let go.
    document.documentElement.classList.add('sm-grabbing');
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('blur', release);
    document.documentElement.addEventListener('pointerleave', release);
  };

  const runAction = useCallback(
    (action: AIAction) => {
      if (!api) return;
      setPrefs({ panelOpen: true });
      if (action === 'summarize') markStep('summary');
      const graph = captureGraph(api, action === 'tasks' || action === 'document');
      void ai.start(action, graph, prefs.mode);
    },
    [api, ai, prefs.mode],
  );

  const ask = useCallback(
    (question: string) => {
      if (!api) return;
      void chat.send(question, captureGraph(api), prefs.mode, name, {
        onMindMap: async (map) => {
          const t = themeRef.current;
          const drawn = await drawMindMap(api, map, map.title, t).catch(() => false);
          if (!drawn) insertNote(api, mindMapToMarkdown(map), t);
        },
      });
    },
    [api, chat, prefs.mode, name],
  );

  // Built-in memory: a finished summary of the whole board is remembered as that
  // board's summary, so the AI can recall it from other boards and chats.
  const rememberSummary = useCallback(
    (text: string) => {
      if (!text.trim() || !getPrefs().memoryOn || !persisted.current) return;
      void memoryStore.setBoardSummary(board.id, name, text).catch(() => {});
    },
    [board.id, name],
  );
  useEffect(() => {
    if (brief.run?.status === 'done') rememberSummary(parseBrief(brief.run.text).text);
  }, [brief.run, rememberSummary]);
  useEffect(() => {
    const r = ai.run;
    if (r?.status === 'done' && r.action === 'summarize' && r.graph.wholeBoard)
      rememberSummary(r.text);
  }, [ai.run, rememberSummary]);

  // "Move to AI chat": the summary in the top bar goes to the end of the chat, and
  // keeps writing itself there if it wasn't finished.
  const movedSummary = useRef<string | null>(null);
  const syncMovedSummary = useCallback(
    (r: AIRun) => {
      const id = movedSummary.current;
      if (!id) return;
      const live = r.status === 'loading' || r.status === 'streaming';
      chat.addSummary(id, parseBrief(r.text).text, {
        refs: r.graph.refs,
        labels: Object.fromEntries(r.graph.nodes.map((n) => [n.shortId, n.label])),
        streaming: live,
        provider: r.provider,
        model: r.model,
      });
      if (!live) movedSummary.current = null;
    },
    [chat],
  );
  const latestBrief = useRef(brief.run);
  latestBrief.current = brief.run;
  const moveSummaryToChat = useCallback(() => {
    setPrefs({ panelOpen: true, panelTab: 'chat' });
    const r = brief.run;
    if (!r || r.status === 'error' || (r.status === 'done' && !r.text.trim())) return;
    // Lands in the chat as the flying card arrives there (see flyToChat).
    const delay = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 480;
    setTimeout(() => {
      const now = latestBrief.current;
      if (!now) return;
      movedSummary.current = newBoardId();
      syncMovedSummary(now);
    }, delay);
  }, [brief.run, syncMovedSummary]);
  useEffect(() => {
    if (movedSummary.current && brief.run) syncMovedSummary(brief.run);
  }, [brief.run, syncMovedSummary]);

  // Reopening the summary on an unchanged board shows the last one instead of asking again.
  const lastBrief = useRef('');
  const runBrief = useCallback(() => {
    if (!api) return;
    const graph = captureWholeBoard(api);
    const key = `${prefs.mode}:${JSON.stringify(graph)}`;
    const reusable = brief.run && brief.run.status !== 'error';
    if (reusable && key === lastBrief.current) return markStep('summary');
    markStep('summary');
    lastBrief.current = key;
    void brief.start('brief', graph, prefs.mode);
  }, [api, brief, prefs.mode]);

  const summarizeInChat = useCallback(() => {
    if (!api) return;
    setPrefs({ panelOpen: true, panelTab: 'chat' });
    markStep('summary');
    void chat.send(
      'Summarize this whole board in detail, section by section.',
      captureWholeBoard(api),
      prefs.mode,
      name,
      { boardSummary: true },
    );
  }, [api, chat, prefs.mode, name]);

  const focus = useCallback(
    (refs: Record<string, string>, ids: string[]) => api && focusShortIds(api, refs, ids),
    [api],
  );
  const insert = useCallback(
    (text: string) => api && insertNote(api, text, themeRef.current),
    [api],
  );

  const insertTasks = useCallback(
    (md: string) => {
      if (api && !insertChecklist(api, md, themeRef.current)) insertNote(api, md, themeRef.current);
    },
    [api],
  );
  const downloadDocument = useCallback(
    (md: string) => downloadText(md, fileName(name, 'md'), 'text/markdown'),
    [name],
  );

  // Checklists: a click on a box ticks it, and the pointer turns into a hand over one.
  useEffect(() => (api ? watchChecklists(api) : undefined), [api]);
  const canvasRef = useRef<HTMLDivElement>(null);
  const onPointerUpdate = useCallback(
    ({ pointer }: { pointer: { x: number; y: number } }) => {
      if (!api || !canvasRef.current) return;
      const over =
        api.getAppState().activeTool.type === 'selection' &&
        !!taskBoxAt(api.getSceneElements(), pointer.x, pointer.y);
      canvasRef.current.toggleAttribute('data-over-task', over);
    },
    [api],
  );

  // Bring the drawing back into the middle of the screen: fit everything on
  // the board, or on an empty board put the page origin in the centre.
  const recenter = useCallback(
    (animate = true) => {
      if (!api) return;
      if (api.getSceneElements().length) {
        api.scrollToContent(undefined, {
          fitToViewport: true,
          viewportZoomFactor: 0.8,
          maxZoom: 1,
          animate,
        });
        return;
      }
      const { width, height } = api.getAppState();
      api.updateScene({
        appState: {
          scrollX: width / 2,
          scrollY: height / 2,
          zoom: { value: 1 as NormalizedZoomValue },
        },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    },
    [api],
  );

  // Every time a board opens (including a page refresh) it starts centred:
  // the board stays hidden until it has been centred, then fades in, so the
  // view never visibly jumps into place.
  const [centred, setCentred] = useState(false);
  useEffect(() => {
    if (!api) return;
    const raf = requestAnimationFrame(() => {
      recenter(false);
      requestAnimationFrame(() => setCentred(true));
    });
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  const [clearOpen, setClearOpen] = useState(false);
  const [ideaOpen, setIdeaOpen] = useState<false | 'flow' | 'mindmap'>(false);
  const notesRef = useRef<NotesHandle>(null);
  const [notesOpen, setNotesOpen] = useState(false);

  // Idea → flow: draw the plan's flowchart on the board (or the steps as a note
  // if there's no usable chart), and put the next steps in the chat.
  const applyPlan = useCallback(
    async (
      plan: {
        text: string;
        title?: string;
        /** Draws the plan; false (or none) puts the text on the board as a note instead. */
        draw?: (api: ExcalidrawAPI, theme: BoardTheme, title: string) => Promise<boolean>;
      },
      chatTurn: { question: string; scopeLabel: string; provider?: string; model?: string },
    ) => {
      if (!api) return;
      const title = plan.title ?? /^#\s+(.+)$/m.exec(plan.text)?.[1]?.trim() ?? 'Your idea';
      const drawn = plan.draw
        ? await plan.draw(api, themeRef.current, title).catch(() => false)
        : false;
      if (!drawn) insertNote(api, plan.text, themeRef.current);
      setPrefs({ panelOpen: true, panelTab: 'chat' });
      chat.addSummary(newBoardId(), plan.text, {
        refs: {},
        labels: {},
        streaming: false,
        ...chatTurn,
      });
    },
    [api, chat],
  );
  const onIdeaPlan = useCallback(
    (p: IdeaPlan) => {
      setIdeaOpen(false);
      const map = p.map;
      if (map) {
        void applyPlan(
          {
            text: mindMapToMarkdown(map),
            title: map.title,
            draw: (a, theme, title) => drawMindMap(a, map, title, theme),
          },
          {
            question: `Mind map: ${p.idea}`,
            scopeLabel: 'Mind map',
            provider: p.provider,
            model: p.model,
          },
        );
        return;
      }
      const { text, mermaid } = splitPlan(p.text);
      void applyPlan(
        {
          text,
          ...(mermaid ? { draw: (a, theme, title) => drawFlow(a, mermaid, title, theme) } : {}),
        },
        {
          question: `My idea: ${p.idea}`,
          scopeLabel: 'Idea',
          provider: p.provider,
          model: p.model,
        },
      );
    },
    [applyPlan],
  );

  // A shared link: draw its board once, as soon as the board is ready.
  const drewInitial = useRef(false);
  useEffect(() => {
    const b = initialBoard;
    if (!b || !api || !chat.loaded || drewInitial.current) return;
    drewInitial.current = true;
    void applyPlan(
      {
        text: sharedBoardText(b),
        title: b.title,
        draw: (a, theme, title) => drawShared(a, b, title, theme, { share: b.id }),
      },
      {
        question: `${b.kind === 'mindmap' ? 'Draw this mind map' : 'Draw this plan'}: ${b.title}`,
        scopeLabel: 'Shared link',
      },
    );
  }, [initialBoard, api, chat.loaded, applyPlan]);

  // A link the assistant has changed since this board was made from it: swap
  // the old drawing for the new one, in the same place, and keep everything
  // else. Checked when the board opens and whenever the tab comes back into view.
  const checking = useRef(false);
  useEffect(() => {
    if (!api || !chat.loaded) return;
    let lastCheck = 0;
    const check = async () => {
      if (checking.current || document.visibilityState !== 'visible') return;
      if (Date.now() - lastCheck < 5000) return;
      lastCheck = Date.now();
      checking.current = true;
      try {
        for (const link of linksOf(board.id)) {
          const b = await fetchShared(link.shareId);
          const version = b?.version ?? 1;
          if (!b || version <= link.version) continue;
          rememberShared(link.shareId, board.id, version);
          await applyPlan(
            {
              text: sharedBoardText(b),
              title: b.title,
              draw: async (a, theme, title) => {
                const old = a.getSceneElements().filter((el) => shareOf(el) === link.shareId);
                const at = old.length ? (([x, y]) => ({ x, y }))(getCommonBounds(old)) : undefined;
                if (old.length) {
                  const gone = new Set(old.map((el) => el.id));
                  a.updateScene({
                    elements: a
                      .getSceneElementsIncludingDeleted()
                      .map((el) =>
                        gone.has(el.id) ? newElementWith(el, { isDeleted: true }) : el,
                      ),
                    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
                  });
                }
                return drawShared(a, b, title, theme, { share: link.shareId, at });
              },
            },
            {
              question: `Your assistant updated this board: ${b.title}`,
              scopeLabel: 'Shared link',
            },
          );
        }
      } finally {
        checking.current = false;
      }
    };
    void check();
    const onVisible = () => void check();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [api, chat.loaded, board.id, applyPlan]);
  const openDialog = useCallback(
    (name: 'imageExport' | 'jsonExport') =>
      api?.updateScene({ appState: { openDialog: { name } } }),
    [api],
  );
  const saveToFile = useCallback(() => {
    if (!api) return;
    const json = serializeAsJSON(
      api.getSceneElements(),
      api.getAppState(),
      api.getFiles(),
      'local',
    );
    downloadText(json, fileName(name, 'excalidraw'), 'application/json');
  }, [api, name]);
  const clearBoard = useCallback(() => {
    api?.updateScene({ elements: [], captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  }, [api]);
  const menuItems: (MenuItem | null)[] = [
    {
      label: 'Settings',
      hint: 'Your name, memory and privacy',
      icon: 'settings',
      onSelect: () => setSettingsOpen(true),
    },
    null,
    {
      label: 'Save to file',
      hint: 'Download a .excalidraw copy',
      icon: 'save',
      onSelect: saveToFile,
    },
    {
      label: 'Export…',
      hint: 'Save or share the board file',
      icon: 'export',
      onSelect: () => openDialog('jsonExport'),
    },
    {
      label: 'Save as image…',
      hint: 'PNG or SVG of the board',
      icon: 'image',
      onSelect: () => openDialog('imageExport'),
    },
    null,
    {
      label: 'Take the tour again',
      hint: 'A quick look at every feature',
      icon: 'tour',
      onSelect: openTour,
    },
    // Gone for good once every step is done.
    ...(checklistDone(onboarding)
      ? []
      : [
          {
            label: 'Show checklist',
            hint: 'Draw your first flow, step by step',
            icon: 'checklist' as const,
            onSelect: showChecklist,
          },
        ]),
    {
      label: 'Clear board',
      hint: 'Remove everything (undo works)',
      icon: 'clear',
      onSelect: () => setClearOpen(true),
      danger: true,
    },
  ];

  const tourSteps: TourStep[] = [
    {
      targets: ['.sm-pens', '.sm-gridswitch'],
      title: 'Pens and grid',
      text: 'Pick a pen colour here. The switch hides the grid lines; the rulers always stay.',
    },
    {
      targets: ['.sm-corner'],
      title: 'Flip the board',
      text: 'Grab this corner and pull it across to turn the page to the other board colour.',
      onShow: () => {
        const c = document.querySelector('.sm-corner');
        c?.classList.remove('sm-corner-nudge');
        void (c as HTMLElement | null)?.offsetWidth;
        c?.classList.add('sm-corner-nudge');
      },
    },
    {
      targets: ['.sm-qs-trigger'],
      title: 'Quick summary',
      text: 'One click sums up the whole board in a few bullets. Hover it to see the last one.',
    },
    {
      targets: ['[data-tour="ai"]'],
      title: 'Your AI assistant',
      text: 'Select part of a drawing and ask the AI to explain it, find gaps, or chat about it.',
    },
    {
      targets: ['[data-tour="boards"]'],
      title: 'Your boards',
      text: 'Open, rename or delete a board here, or start a new one.',
    },
    {
      targets: ['.sm-menu-trigger'],
      title: 'Menu',
      text: 'Save, export and settings. You can take this tour again from here too.',
    },
  ];
  const closeTour = useCallback(() => {
    setTourOpen(false);
    if (firstRun.current) {
      firstRun.current = false;
      setChoiceOpen(true);
    }
  }, []);

  const initialData = useMemo(
    (): ExcalidrawInitialDataState => ({
      elements: board.elements,
      files: board.files,
      appState: {
        viewBackgroundColor: 'transparent',
        currentItemStrokeColor: THEMES[board.theme].defaultPen.hex,
        currentItemRoughness: 1,
        ...(board.view
          ? {
              scrollX: board.view.scrollX,
              scrollY: board.view.scrollY,
              zoom: { value: board.view.zoom as NormalizedZoomValue },
            }
          : {}),
      },
    }),
    // Only on mount: Excalidraw owns the scene afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [board.id],
  );

  return (
    <div
      className={theming ? 'sm-app sm-theming' : 'sm-app'}
      data-theme={THEMES[chromeTheme].excalidrawTheme}
      data-board={chromeTheme}
    >
      <header className="sm-header">
        <QuickSummary
          run={brief.run}
          enabled={selection.boardHasContent}
          onRun={runBrief}
          onFocus={focus}
          onInsert={insert}
          onSummarizeInChat={summarizeInChat}
          onMoveToChat={moveSummaryToChat}
        />
        <div className="flex min-w-0 items-center gap-2">
          <HeaderMenu items={menuItems} />
          <EditableTitle
            value={name}
            onSave={(n) => {
              setName(n.trim() || 'Untitled board');
              if (persisted.current) void renameBoard(board.id, n);
            }}
          />
        </div>
        <div className="flex items-center gap-2">
          {/* Icons only on narrower windows, so they never run into Summarize in the middle. */}
          <div className="sm-segment" role="radiogroup" aria-label="Board colour">
            {(Object.keys(THEMES) as BoardTheme[]).map((t) => (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={theme === t}
                data-active={theme === t}
                onClick={() => changeTheme(t)}
                title={THEMES[t].name}
              >
                {theme === t && (
                  <motion.span
                    layoutId="sm-seg-pill"
                    className="sm-seg-pill"
                    transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                  />
                )}
                <span className="sm-seg-swatch" style={{ background: THEMES[t].background }} />
                <span className="relative hidden lg:inline">{t === 'blue' ? 'Blue' : 'Black'}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            className="sm-btn-ghost"
            data-active={boardsOpen}
            onClick={() => setBoardsOpen(true)}
            title="Open, rename or start a board"
            aria-label="Boards"
            data-tour="boards"
          >
            <LuLayoutGrid size={15} aria-hidden />
            <span className="hidden lg:inline">Boards</span>
          </button>
          <button
            type="button"
            className="sm-btn-ghost"
            data-active={notesOpen}
            onClick={() => notesRef.current?.toggle()}
            title={notesOpen ? 'Hide the notepad' : 'Show the notepad'}
          >
            <LuStickyNote size={15} aria-hidden />
            <span className="hidden lg:inline">Notes</span>
          </button>
          <button
            type="button"
            className="sm-btn-ghost"
            data-active={prefs.panelOpen}
            onClick={() => setPrefs({ panelOpen: !prefs.panelOpen })}
            title="Toggle AI panel"
            data-tour="ai"
          >
            <LuSparkles size={15} className="sm-ai-mark" aria-hidden />
            AI
          </button>
        </div>
      </header>

      <div className="sm-body">
        <div
          ref={boardRef}
          className="sm-board"
          data-board-theme={theme}
          data-centred={centred || undefined}
          style={{ background: spec.background }}
        >
          <Rulers ref={rulersRef} ink={spec.ink} background={spec.background} />
          <button
            type="button"
            className="sm-corner"
            style={{
              ['--corner-back' as string]: THEMES[otherTheme].background,
              ['--corner-paper' as string]: paperBack(theme),
            }}
            onPointerDown={onCornerDown}
            title={`Pull the corner to flip to ${THEMES[otherTheme].name}`}
            aria-label={`Flip the board to ${THEMES[otherTheme].name}`}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                changeTheme(otherTheme);
              }
            }}
          >
            <span className="sm-corner-peek" aria-hidden>
              <canvas ref={peekRef} />
            </span>
          </button>
          <div
            ref={canvasRef}
            className="sm-canvas"
            data-pen-only={penOnly || undefined}
            style={{ inset: RULER }}
          >
            <div
              ref={gridRef}
              className="sm-grid"
              data-hidden={!prefs.showGrid || undefined}
              style={{ ['--grid-ink' as string]: spec.ink }}
            />
            <Excalidraw
              excalidrawAPI={setApi}
              initialData={initialData}
              onChange={onChange}
              onPointerUpdate={onPointerUpdate}
              theme={spec.excalidrawTheme}
              name={name}
              UIOptions={{
                canvasActions: {
                  changeViewBackgroundColor: false,
                  toggleTheme: false,
                  loadScene: false,
                },
              }}
              renderTopRightUI={(isMobile) => (
                <>
                  {!isMobile && (
                    <TitleBlock
                      title={name}
                      userName={prefs.userName}
                      createdAt={board.createdAt}
                      ink={spec.ink}
                      background={spec.background}
                      onEditName={() => setSettingsOpen(true)}
                    />
                  )}
                  <RecenterButton onClick={() => recenter()} />
                </>
              )}
            >
              {/* Hidden on the board (see index.css): the menu lives in the top bar.
                  Kept so Excalidraw doesn't fall back to its own default menu. */}
              <MainMenu />
              <Footer>
                <PenPicker pens={spec.pens} active={pen} onPick={pickPen} />
                <GridSwitch on={prefs.showGrid} onChange={(showGrid) => setPrefs({ showGrid })} />
              </Footer>
            </Excalidraw>
            {fab && !prefs.panelOpen && (
              <button
                type="button"
                className="sm-fab"
                style={{ left: fab.x + 10, top: Math.max(8, fab.y - 40) }}
                onClick={() => setPrefs({ panelOpen: true })}
              >
                <LuSparkles size={15} className="sm-ai-mark" aria-hidden />
                AI
              </button>
            )}
          </div>
          <NotesLayer
            ref={notesRef}
            boardId={board.id}
            api={api}
            boardRef={boardRef}
            ink={spec.ink}
            onOpenChange={setNotesOpen}
          />
          <Checklist />
        </div>

        <AIPanel
          open={prefs.panelOpen}
          onClose={() => setPrefs({ panelOpen: false })}
          selection={selection}
          run={ai.run}
          mode={prefs.mode}
          showProvider={prefs.showProvider}
          onAction={runAction}
          onCancel={ai.cancel}
          onFocus={focus}
          onInsert={insert}
          onInsertTasks={insertTasks}
          onDownload={downloadDocument}
          onOpenSettings={() => setSettingsOpen(true)}
          onIdea={() => setIdeaOpen('flow')}
          onMindMap={() => setIdeaOpen('mindmap')}
          tab={prefs.panelTab}
          onTab={(panelTab) => setPrefs({ panelTab })}
          chat={chat}
          memoryOn={prefs.memoryOn}
          onAsk={ask}
        />
      </div>

      <AnimatePresence>
        {!onboarding.welcomed && (
          <WelcomeCard
            key="welcome"
            onTour={() => {
              firstRun.current = true;
              setOnboarding({ welcomed: true });
              openTour();
            }}
            onSkip={() => {
              setOnboarding({ welcomed: true });
              setChoiceOpen(true);
            }}
          />
        )}
        {tourOpen && <Tour key="tour" steps={tourSteps} onClose={closeTour} />}
        {choiceOpen && (
          <FlowChoice
            key="choice"
            onEmpty={() => setChoiceOpen(false)}
            onFlow={() => {
              setChoiceOpen(false);
              showChecklist();
            }}
          />
        )}
        {settingsOpen && <SettingsDialog key="settings" onClose={() => setSettingsOpen(false)} />}
        {ideaOpen && (
          <IdeaDialog
            key="idea"
            kind={ideaOpen}
            mode={prefs.mode}
            boardId={board.id}
            onPlan={onIdeaPlan}
            onClose={() => setIdeaOpen(false)}
          />
        )}
        {clearOpen && (
          <ConfirmClear key="clear" onConfirm={clearBoard} onClose={() => setClearOpen(false)} />
        )}
        {boardsOpen && (
          <BoardsModal
            key="boards"
            currentId={board.id}
            onClose={() => setBoardsOpen(false)}
            onOpen={(id) => {
              flush();
              setBoardsOpen(false);
              if (id !== board.id) onOpenBoard(id);
            }}
            onNew={() => {
              flush();
              setBoardsOpen(false);
              onNewBoard();
            }}
            onRenamed={(id, n) => id === board.id && setName(n)}
            onDeleted={(id) => {
              if (id !== board.id) return;
              // The open board is gone: drop unsaved edits and start fresh.
              pending.current = null;
              persisted.current = false;
              setBoardsOpen(false);
              onNewBoard();
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
