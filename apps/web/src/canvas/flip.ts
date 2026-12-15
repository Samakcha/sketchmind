/**
 * Page-turn animation for switching the board colour.
 *
 * The board is copied as it looks right now (DOM clone plus canvas pixels)
 * and laid over the real board, which then switches colour underneath. The
 * copy is peeled away starting at the bottom-left corner: the fold sweeps
 * diagonally to the top-right, and the lifted part folds back over the copy
 * showing the other colour, like turning a page.
 */

type Pt = [number, number];

const DURATION = 1000;
const SQRT2 = Math.SQRT2;
const LIFT = 0.3;

let running = false;

export function isFlipping() {
  return running;
}

/**
 * Snapshot `board` and lay the copy over it. Call before changing the theme;
 * the returned function starts the animation once the new colour is rendered.
 */
export function prepareFlip(
  board: HTMLElement,
  opts: { toBackground: string; reduceMotion: boolean },
): (() => void) | null {
  if (running) return null;
  const W = board.clientWidth;
  const H = board.clientHeight;
  if (!W || !H) return null;
  running = true;

  const overlay = document.createElement('div');
  overlay.className = 'sm-flip';
  overlay.setAttribute('aria-hidden', 'true');
  overlay.inert = true;

  // ── The old side: a frozen copy of the board as it is now.
  const page = board.cloneNode(true) as HTMLElement;
  page.classList.add('sm-flip-page');
  page.removeAttribute('id');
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
  flap.style.background = opts.toBackground;
  const grid = board.querySelector('.sm-grid')?.cloneNode(true) as HTMLElement | undefined;
  if (grid) {
    grid.style.inset = '0';
    flap.appendChild(grid);
  }
  const flapShade = document.createElement('div');
  flapShade.className = 'sm-flip-fill';
  flap.appendChild(flapShade);
  flapWrap.appendChild(flap);

  overlay.append(under, page, flapWrap);
  board.appendChild(overlay);

  const finish = () => {
    overlay.remove();
    running = false;
  };

  return () => {
    if (opts.reduceMotion) {
      flapWrap.remove();
      under.remove();
      page
        .animate([{ opacity: 1 }, { opacity: 0 }], { duration: 350, easing: 'ease-out' })
        .finished.then(finish, finish);
      return;
    }

    // Distance from the bottom-left corner along the diagonal (towards top-right).
    const f = ([x, y]: Pt) => (x + H - y) / SQRT2;
    const rect: Pt[] = [
      [0, 0],
      [W, 0],
      [W, H],
      [0, H],
    ];
    // Run until the fold has passed the top-right corner.
    const end = (W + H) / SQRT2 + 40;
    const start = performance.now();
    const css = (poly: Pt[]) =>
      poly.length < 3
        ? 'polygon(0 0, 0 0, 0 0)'
        : `polygon(${poly.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(',')})`;

    const frame = (now: number) => {
      const t = Math.min(1, (now - start) / DURATION);
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; // easeInOutCubic
      const s = e * end;

      const kept = clip(rect, (p) => f(p) - s); // still the old side
      const lifted = clip(rect, (p) => s - f(p)); // peeled off
      // Fold the peeled part back over the page. A flat page would be a
      // mirror image across the fold; squashing it (LIFT < 1) makes it look
      // lifted off the board at an angle, so the old side stays visible.
      const reflect = ([x, y]: Pt): Pt => {
        const k = (1 + LIFT) * (s - f([x, y]));
        return [x + k / SQRT2, y - k / SQRT2];
      };
      page.style.clipPath = css(kept);
      flap.style.clipPath = css(lifted.map(reflect));

      // Shading: darker right at the fold, fading out away from it. With a
      // 45° gradient the line starts at the bottom-left corner, so gradient
      // positions equal distances f().
      const lift = Math.min(1, s / 120);
      flapShade.style.background = `linear-gradient(45deg, transparent ${s}px, rgb(0 0 0 / ${0.28 * lift}) ${s}px, rgb(255 255 255 / ${0.12 * lift}) ${s + s * LIFT * 0.6}px, rgb(0 0 0 / ${0.1 * lift}) ${s + s * LIFT}px)`;
      shade.style.background = `linear-gradient(45deg, rgb(0 0 0 / ${0.3 * lift}) ${s}px, transparent ${s + 50}px)`;
      under.style.background = `linear-gradient(45deg, transparent ${s - 60}px, rgb(0 0 0 / ${0.35 * lift}) ${s}px, transparent ${s}px)`;

      if (t < 1) requestAnimationFrame(frame);
      else finish();
    };
    requestAnimationFrame(frame);
  };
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
