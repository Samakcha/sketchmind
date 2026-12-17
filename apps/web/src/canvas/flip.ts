/**
 * Page-turn animation for switching the board colour.
 *
 * The board is copied as it looks right now (DOM clone plus canvas pixels)
 * and laid over the real board, which then switches colour underneath. The
 * copy is peeled away starting at the bottom-left corner: the fold sweeps
 * diagonally to the top-right, and the lifted part folds back over the copy
 * showing the other colour, like turning a page.
 *
 * Progress is the fold's distance `s` from the bottom-left corner, measured
 * along the diagonal. It can be animated, or driven by a pointer when the
 * user pulls the page corner.
 */

type Pt = [number, number];

const SQRT2 = Math.SQRT2;
/** How far the lifted flap lies back (1 = flat mirror image, smaller = lifted at an angle). */
const LIFT = 0.3;

/** Size of the dog-eared corner (.sm-corner in index.css), in px. */
const CORNER = 46;
/**
 * Fold distance of the dog-ear at rest. A turn starts here and a page that
 * falls back settles here, so the folded corner never disappears.
 */
export const REST = CORNER / SQRT2;

let active: Flip | null = null;

export function isFlipping() {
  return active !== null;
}

export interface Flip {
  /** Fold distance at which the old side is completely gone. */
  readonly end: number;
  /** Current fold distance. */
  readonly progress: number;
  /** Jump to a fold distance. */
  set(s: number): void;
  /** Fold distance that puts the page's corner under a screen point. */
  fromPoint(clientX: number, clientY: number): number;
  /** How far across the board a screen point is, from the bottom-left (0) to the top-right corner (1). */
  share(clientX: number, clientY: number): number;
  /** Animate to a fold distance. */
  animate(to: number, ms: number): Promise<void>;
  /** Fade the old side out instead of peeling it (reduced motion). */
  fade(ms?: number): Promise<void>;
  /** Remove the overlay. */
  dispose(): void;
}

/**
 * Snapshot `board` and lay the copy over it. Call before changing the theme;
 * then move the returned flip once the new colour is rendered underneath.
 */
export function prepareFlip(board: HTMLElement, toBackground: string): Flip | null {
  if (active) return null;
  const W = board.clientWidth;
  const H = board.clientHeight;
  if (!W || !H) return null;

  // The live grid is what shows through as the page peels. It fades in with the
  // lift, so it never pops into the corner the moment the page is grabbed.
  const liveGrid = board.querySelector<HTMLElement>('.sm-grid');
  const gridShown = !!liveGrid && !liveGrid.hasAttribute('data-hidden');
  if (liveGrid && gridShown) liveGrid.style.transition = 'none';

  const overlay = document.createElement('div');
  overlay.className = 'sm-flip';
  overlay.setAttribute('aria-hidden', 'true');
  overlay.inert = true;

  // ── The old side: a frozen copy of the board as it is now.
  const page = board.cloneNode(true) as HTMLElement;
  page.classList.add('sm-flip-page');
  // The flap below takes over from the dog-ear, so the copy doesn't need its own.
  page.querySelector('.sm-corner')?.remove();
  const from = board.querySelectorAll('canvas');
  const to = page.querySelectorAll('canvas');
  from.forEach((src, i) => {
    const dst = to[i];
    if (!dst) return;
    dst.width = src.width;
    dst.height = src.height;
    try {
      dst.getContext('2d')?.drawImage(src, 0, 0);
    } catch {
      /* a canvas we can't read: leave it blank */
    }
  });
  const shade = document.createElement('div');
  shade.className = 'sm-flip-fill';
  page.appendChild(shade);

  // ── Shadow cast on the newly uncovered side, just under the fold.
  const under = document.createElement('div');
  under.className = 'sm-flip-fill';

  // ── The lifted flap: the back of the page, i.e. the new colour.
  const flapWrap = document.createElement('div');
  flapWrap.className = 'sm-flip-flapwrap';
  const flap = document.createElement('div');
  flap.className = 'sm-flip-flap';
  flap.style.background = toBackground;
  // The back of a sheet is plain paper: no grid lines on it.
  const flapShade = document.createElement('div');
  flapShade.className = 'sm-flip-fill';
  flap.appendChild(flapShade);
  flapWrap.appendChild(flap);

  overlay.append(under, page, flapWrap);
  board.appendChild(overlay);

  // Distance from the bottom-left corner along the diagonal (towards top-right).
  const f = ([x, y]: Pt) => (x + H - y) / SQRT2;
  const rect: Pt[] = [
    [0, 0],
    [W, 0],
    [W, H],
    [0, H],
  ];
  // Done once the fold has passed the top-right corner.
  const end = (W + H) / SQRT2 + 40;
  const css = (poly: Pt[]) =>
    poly.length < 3
      ? 'polygon(0 0, 0 0, 0 0)'
      : `polygon(${poly.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(',')})`;

  let progress = 0;
  let raf = 0;

  const set = (sRaw: number) => {
    const s = Math.max(0, Math.min(end, sRaw));
    progress = s;
    const kept = clip(rect, (p) => f(p) - s); // still the old side
    const lifted = clip(rect, (p) => s - f(p)); // peeled off
    // Fold the peeled part back over the page, squashed so it looks lifted.
    const reflect = ([x, y]: Pt): Pt => {
      const k = (1 + LIFT) * (s - f([x, y]));
      return [x + k / SQRT2, y - k / SQRT2];
    };
    page.style.clipPath = css(kept);
    flap.style.clipPath = css(lifted.map(reflect));

    // Shading: darker right at the fold, fading out away from it. With a 45°
    // gradient the line starts at the bottom-left corner, so gradient
    // positions equal distances f().
    // Shadows grow in as the page lifts past the dog-ear, so the hand-over
    // from the resting corner (and back) is seamless.
    const lift = Math.max(0, Math.min(1, (s - REST * 1.3) / 120));
    if (liveGrid && gridShown) liveGrid.style.opacity = String(lift);
    flapWrap.style.filter = `drop-shadow(0 6px 14px rgb(0 0 0 / ${0.35 * lift}))`;
    flapShade.style.background = `linear-gradient(45deg, transparent ${s}px, rgb(0 0 0 / ${0.28 * lift}) ${s}px, rgb(255 255 255 / ${0.12 * lift}) ${s + s * LIFT * 0.6}px, rgb(0 0 0 / ${0.1 * lift}) ${s + s * LIFT}px)`;
    shade.style.background = `linear-gradient(45deg, rgb(0 0 0 / ${0.3 * lift}) ${s}px, transparent ${s + 60}px)`;
    under.style.background = `linear-gradient(45deg, transparent ${s - 80}px, rgb(0 0 0 / ${0.35 * lift}) ${s}px, transparent ${s}px)`;
  };
  set(REST);

  const flip: Flip = {
    end,
    get progress() {
      return progress;
    },
    set,
    fromPoint(clientX, clientY) {
      const r = board.getBoundingClientRect();
      // The corner lands at f = s * (1 + LIFT).
      return f([clientX - r.left, clientY - r.top]) / (1 + LIFT);
    },
    share(clientX, clientY) {
      const r = board.getBoundingClientRect();
      return f([clientX - r.left, clientY - r.top]) / ((W + H) / SQRT2);
    },
    animate(target, ms) {
      cancelAnimationFrame(raf);
      const start = progress;
      const t0 = performance.now();
      return new Promise((resolve) => {
        const step = (now: number) => {
          const t = ms > 0 ? Math.min(1, (now - t0) / ms) : 1;
          set(start + (target - start) * easeInOutSine(t));
          if (t < 1) raf = requestAnimationFrame(step);
          else resolve();
        };
        raf = requestAnimationFrame(step);
      });
    },
    fade(ms = 350) {
      flapWrap.remove();
      under.remove();
      page.style.clipPath = '';
      return page
        .animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: ms,
          easing: 'ease-out',
          fill: 'forwards',
        })
        .finished.then(
          () => undefined,
          () => undefined,
        );
    },
    dispose() {
      cancelAnimationFrame(raf);
      overlay.remove();
      if (liveGrid && gridShown) {
        liveGrid.style.opacity = '';
        liveGrid.style.transition = '';
      }
      // A page that fell back hands over to the dog-ear in place: no fade-in.
      if (progress <= REST * 1.25 + 0.5) {
        board.classList.add('sm-corner-instant');
        afterPaint(() => board.classList.remove('sm-corner-instant'));
      }
      if (active === flip) active = null;
    },
  };
  active = flip;
  return flip;
}

/** Wait until what React just rendered has been painted. */
export function afterPaint(fn: () => void) {
  requestAnimationFrame(() => requestAnimationFrame(fn));
}

function easeInOutSine(t: number) {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

/** Keep the part of a convex polygon where `side(p) >= 0` (one Sutherland–Hodgman pass). */
function clip(poly: Pt[], side: (p: Pt) => number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const da = side(a);
    const db = side(b);
    if (da >= 0) out.push(a);
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}
