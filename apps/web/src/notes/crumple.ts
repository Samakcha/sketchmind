/**
 * Crumple a note into a paper ball that flies into the bin, and the reverse:
 * a ball that jumps out of the bin and unfolds into the note.
 *
 * A copy of the note (the "ghost") is laid over the page in a fixed layer.
 * Its outline is a polygon whose points start on the edge of the page and end
 * on a jagged circle (same number of points, so the shape morphs smoothly),
 * while creases fade in and the whole thing shrinks and spins.
 */

const POINTS = 28;
/** Size of the finished paper ball, in px. */
const BALL = 54;
const CRUMPLE_MS = 460;
const FLY_MS = 520;
const DROP_MS = 200;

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

/** Outlines for the three stages: flat page, half crumpled, paper ball. */
function outlines(w: number, h: number, seed: string) {
  const rand = rng(seed);
  const r = Math.min(w, h) / 2;
  const flat: Pt[] = [];
  const mid: Pt[] = [];
  const ball: Pt[] = [];
  for (let i = 0; i < POINTS; i++) {
    const a = (i / POINTS) * Math.PI * 2 - Math.PI / 2;
    const [ex, ey] = onEdge(a, w, h);
    flat.push([ex, ey]);
    // Half way: the edge pulled in unevenly, like paper starting to fold.
    const pull = 0.12 + rand() * 0.28;
    mid.push([ex + (w / 2 - ex) * pull, ey + (h / 2 - ey) * pull]);
    const k = 0.78 + rand() * 0.22;
    ball.push([w / 2 + Math.cos(a) * r * k, h / 2 + Math.sin(a) * r * k]);
  }
  const css = (p: Pt[]) =>
    `polygon(${p.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(',')})`;
  return { flat: css(flat), mid: css(mid), ball: css(ball), scale: BALL / (2 * r) };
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
        duration: CRUMPLE_MS * 0.7,
        fill: 'forwards',
      }),
    );
    creases.animate([{ opacity: 0 }, { opacity: 1 }], { duration: CRUMPLE_MS, fill: 'forwards' });
    await done(
      ghost.animate(
        [
          { clipPath: o.flat, transform: 'scale(1) rotate(0deg)' },
          {
            clipPath: o.mid,
            transform: `scale(${(1 + o.scale) / 2}) rotate(${spin * 0.25}deg)`,
            offset: 0.45,
          },
          { clipPath: o.ball, transform: `scale(${o.scale}) rotate(${spin * 0.5}deg)` },
        ],
        { duration: CRUMPLE_MS, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'forwards' },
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
          transform: `translate(${x}px, ${y}px) scale(${o.scale}) rotate(${spin * 0.5 + (i / (path.length - 1)) * 540}deg)`,
        })),
        { duration: FLY_MS, easing: 'linear', fill: 'forwards' },
      ),
    );
    // 3. Drop in.
    onLand?.();
    const [ex, ey] = path[path.length - 1]!;
    await done(
      ghost.animate(
        [
          { transform: `translate(${ex}px, ${ey}px) scale(${o.scale})`, opacity: 1 },
          { transform: `translate(${ex}px, ${ey + 40}px) scale(${o.scale * 0.8})`, opacity: 0 },
        ],
        { duration: DROP_MS, easing: 'ease-in', fill: 'forwards' },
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
        { duration: DROP_MS, easing: 'ease-out', fill: 'forwards' },
      ),
    );
    // 2. Fly back to the pad.
    await done(
      ghost.animate(
        path.map(([x, y], i) => ({
          clipPath: o.ball,
          transform: `translate(${x}px, ${y}px) scale(${o.scale}) rotate(${-540 + (i / (path.length - 1)) * 540}deg)`,
        })),
        { duration: FLY_MS, easing: 'linear', fill: 'forwards' },
      ),
    );
    // 3. Unfold.
    content.forEach((el) =>
      el.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: CRUMPLE_MS * 0.6,
        delay: CRUMPLE_MS * 0.4,
        fill: 'forwards',
      }),
    );
    creases.animate([{ opacity: 1 }, { opacity: 0 }], { duration: CRUMPLE_MS, fill: 'forwards' });
    await done(
      ghost.animate(
        [
          { clipPath: o.ball, transform: `scale(${o.scale}) rotate(0deg)` },
          { clipPath: o.mid, transform: `scale(${(1 + o.scale) / 2}) rotate(-6deg)`, offset: 0.55 },
          { clipPath: o.flat, transform: 'scale(1) rotate(0deg)' },
        ],
        { duration: CRUMPLE_MS, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' },
      ),
    );
  } finally {
    ghost.remove();
    page.style.visibility = '';
  }
}
