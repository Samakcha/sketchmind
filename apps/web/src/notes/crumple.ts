/**
 * Crumple a note into a paper ball that flies into the bin, and the reverse:
 * a ball that jumps out of the bin and unfolds into the note.
 *
 * A copy of the note (the "ghost") is laid over the page in a fixed layer.
 * Its outline is a polygon whose points start on the edge of the page and end
 * on a jagged circle (same number of points, so the shape morphs smoothly),
 * passing through many in-between shapes where each bit of the edge folds in
 * at its own pace, while soft shading fades in and it shrinks and turns.
 */

const POINTS = 28;
/** Size of the finished paper ball, in px. */
const BALL = 54;
const CRUMPLE_MS = 820;
const FLY_MS = 640;
const DROP_MS = 300;
/** In-between shapes from flat page to ball: more of them, the smoother the fold. */
const STAGES = 12;

type Pt = [number, number];

/** A small, repeatable random sequence, so a page always crumples the same way. */
function rng(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/** Where a ray from the centre at angle `a` leaves a w×h box. */
function onEdge(a: number, w: number, h: number): Pt {
  const dx = Math.cos(a);
  const dy = Math.sin(a);
  const t = Math.min(Math.abs(w / 2 / (dx || 1e-9)), Math.abs(h / 2 / (dy || 1e-9)));
  return [w / 2 + dx * t, h / 2 + dy * t];
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * The outline at every stage from flat page to paper ball (STAGES + 1 of
 * them). Each point of the edge starts folding in at its own moment and
 * bulges a little on the way, so the paper gathers in gradually and unevenly,
 * like a real sheet being scrunched, rather than shrinking all at once.
 */
function outlines(w: number, h: number, seed: string) {
  const rand = rng(seed);
  const r = Math.min(w, h) / 2;
  const pts = Array.from({ length: POINTS }, (_, i) => {
    const a = (i / POINTS) * Math.PI * 2 - Math.PI / 2;
    const k = 0.78 + rand() * 0.22;
    return {
      edge: onEdge(a, w, h),
      ball: [w / 2 + Math.cos(a) * r * k, h / 2 + Math.sin(a) * r * k] as Pt,
      start: rand() * 0.35, // when this bit of paper starts to fold in
      bulge: (rand() - 0.5) * 0.22, // how far it wobbles in or out on the way
    };
  });
  const css = (p: Pt[]) =>
    `polygon(${p.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(',')})`;
  const stages = Array.from({ length: STAGES + 1 }, (_, s) => {
    const t = s / STAGES;
    return css(
      pts.map(({ edge, ball, start, bulge }) => {
        const p = smooth(Math.max(0, Math.min(1, (t - start) / (1 - start))));
        // Pull towards the centre a bit more or less mid-way: soft lumps.
        const wob = 1 + bulge * Math.sin(Math.PI * p);
        const x = w / 2 + (lerp(edge[0], ball[0], p) - w / 2) * wob;
        const y = h / 2 + (lerp(edge[1], ball[1], p) - h / 2) * wob;
        return [x, y];
      }),
    );
  });
  return { stages, ball: stages[STAGES]!, scale: BALL / (2 * r) };
}

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const done = (a: Animation) =>
  a.finished.then(
    () => undefined,
    () => undefined,
  );

/** A copy of the page in a fixed layer over it, with a crease layer on top. */
function ghostOf(page: HTMLElement) {
  const r = page.getBoundingClientRect();
  const ghost = page.cloneNode(true) as HTMLElement;
  // Text areas don't copy what's typed in them.
  const src = page.querySelectorAll('textarea');
  ghost.querySelectorAll('textarea').forEach((t, i) => (t.value = src[i]?.value ?? ''));
  // Only the paper and what's written on it: no curled corner, pager or buttons.
  ghost
    .querySelectorAll('.sm-sticky-curl, .sm-sticky-pager, .sm-stuck-bin, .sm-stuck-size')
    .forEach((el) => el.remove());
  ghost.classList.add('sm-ghost');
  ghost.setAttribute('aria-hidden', 'true');
  Object.assign(ghost.style, {
    position: 'fixed',
    left: `${r.left}px`,
    top: `${r.top}px`,
    width: `${r.width}px`,
    height: `${r.height}px`,
    margin: '0',
    zIndex: '1000',
    pointerEvents: 'none',
  });
  const creases = document.createElement('div');
  creases.className = 'sm-creases';
  ghost.appendChild(creases);
  document.body.appendChild(ghost);
  return { ghost, creases, r };
}

/** Points along an arc from (0,0) to (dx,dy) that rises `lift` px above the straight line. */
function arc(dx: number, dy: number, lift: number, steps = 10): Pt[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    return [dx * t, dy * t - 4 * t * (1 - t) * lift];
  });
}

const centre = (r: DOMRect): Pt => [r.left + r.width / 2, r.top + r.height / 2];

/**
 * Crumple `page` into a ball and throw it into the bin's opening (`mouth`,
 * read when the throw starts, so the bin can still be sliding in). `onLand`
 * runs as the ball drops in.
 */
export async function crumpleIntoBin(
  page: HTMLElement,
  seed: string,
  mouth: () => DOMRect | null,
  onLand?: () => void,
) {
  const { ghost, creases, r } = ghostOf(page);
  try {
    if (reduced()) {
      await done(
        ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' }),
      );
      onLand?.();
      return;
    }
    const o = outlines(r.width, r.height, seed);
    const spin = 200 + rng(seed)() * 160;
    // 1. Crumple in place.
    ghost.querySelectorAll<HTMLElement>(':scope > :not(.sm-creases)').forEach((el) =>
      el.animate([{ opacity: 1 }, { opacity: 0 }], {
        duration: CRUMPLE_MS * 0.85,
        easing: 'ease-in-out',
        fill: 'forwards',
      }),
    );
    creases.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: CRUMPLE_MS,
      easing: 'ease-in-out',
      fill: 'forwards',
    });
    await done(
      ghost.animate(
        o.stages.map((clipPath, i) => {
          const t = i / STAGES;
          // It shrinks mostly once the edges have gathered in, turning gently.
          return {
            clipPath,
            transform: `scale(${lerp(1, o.scale, smooth(t))}) rotate(${spin * 0.4 * smooth(t)}deg)`,
          };
        }),
        { duration: CRUMPLE_MS, easing: 'cubic-bezier(.45,.05,.4,1)', fill: 'forwards' },
      ),
    );
    // 2. Throw it in an arc to the bin.
    const target = mouth();
    if (!target) return;
    const [sx, sy] = centre(r);
    const [tx, ty] = centre(target);
    const path = arc(tx - sx, ty - sy, 140);
    await done(
      ghost.animate(
        path.map(([x, y], i) => ({
          clipPath: o.ball,
          transform: `translate(${x}px, ${y}px) scale(${o.scale}) rotate(${spin * 0.4 + (i / (path.length - 1)) * 360}deg)`,
        })),
        { duration: FLY_MS, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' },
      ),
    );
    // 3. Drop in.
    onLand?.();
    const [ex, ey] = path[path.length - 1]!;
    await done(
      ghost.animate(
        [
          {
            transform: `translate(${ex}px, ${ey}px) scale(${o.scale}) rotate(${spin * 0.4 + 360}deg)`,
            opacity: 1,
          },
          {
            transform: `translate(${ex}px, ${ey + 40}px) scale(${o.scale * 0.8}) rotate(${spin * 0.4 + 400}deg)`,
            opacity: 0,
          },
        ],
        { duration: DROP_MS, easing: 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' },
      ),
    );
  } finally {
    ghost.remove();
  }
}

/**
 * The reverse: a ball jumps out of the bin's opening, flies to `page` and
 * unfolds into it. The page itself is hidden until the ball has opened up.
 */
export async function unfoldFromBin(page: HTMLElement, seed: string, mouth: DOMRect | null) {
  page.style.visibility = 'hidden';
  const { ghost, creases, r } = ghostOf(page);
  ghost.style.visibility = 'visible';
  try {
    if (reduced() || !mouth) {
      await done(
        ghost.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250, fill: 'forwards' }),
      );
      return;
    }
    const o = outlines(r.width, r.height, seed);
    const [sx, sy] = centre(mouth);
    const [tx, ty] = centre(r);
    // The flight, backwards: from the bin (offset) to the page (0, 0).
    const path = arc(sx - tx, sy - ty, 140).reverse();
    const content = ghost.querySelectorAll<HTMLElement>(':scope > :not(.sm-creases)');
    content.forEach((el) => (el.style.opacity = '0'));
    creases.style.opacity = '1';
    const [bx, by] = path[0]!;
    // 1. Pop out of the bin.
    await done(
      ghost.animate(
        [
          {
            clipPath: o.ball,
            transform: `translate(${bx}px, ${by + 40}px) scale(${o.scale * 0.8})`,
            opacity: 0,
          },
          {
            clipPath: o.ball,
            transform: `translate(${bx}px, ${by}px) scale(${o.scale})`,
            opacity: 1,
          },
        ],
        { duration: DROP_MS, easing: 'cubic-bezier(.25,1,.5,1)', fill: 'forwards' },
      ),
    );
    // 2. Fly back to the pad.
    await done(
      ghost.animate(
        path.map(([x, y], i) => ({
          clipPath: o.ball,
          transform: `translate(${x}px, ${y}px) scale(${o.scale}) rotate(${-360 + (i / (path.length - 1)) * 360}deg)`,
        })),
        { duration: FLY_MS, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' },
      ),
    );
    // 3. Unfold.
    content.forEach((el) =>
      el.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: CRUMPLE_MS * 0.6,
        delay: CRUMPLE_MS * 0.45,
        easing: 'ease-out',
        fill: 'forwards',
      }),
    );
    creases.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: CRUMPLE_MS,
      easing: 'ease-in-out',
      fill: 'forwards',
    });
    // The same shapes backwards: the paper opens out gradually and settles flat.
    await done(
      ghost.animate(
        [...o.stages].reverse().map((clipPath, i) => {
          const t = i / STAGES;
          return {
            clipPath,
            transform: `scale(${lerp(o.scale, 1, smooth(t))}) rotate(${-8 * (1 - smooth(t))}deg)`,
          };
        }),
        { duration: CRUMPLE_MS, easing: 'cubic-bezier(.25,.6,.3,1)', fill: 'forwards' },
      ),
    );
  } finally {
    ghost.remove();
    page.style.visibility = '';
  }
}
