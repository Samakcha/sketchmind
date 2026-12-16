/** The two board themes and the pen colours allowed on each. */
export type BoardTheme = 'blue' | 'black';

export interface PenColor {
  id: 'white' | 'black' | 'blue' | 'orange';
  name: string;
  hex: string;
}

export const PENS = {
  white: { id: 'white', name: 'White', hex: '#ffffff' },
  black: { id: 'black', name: 'Black', hex: '#1b1b1b' },
  blue: { id: 'blue', name: 'Blue', hex: '#4c9aff' },
  /** Royal orange: the accent pen, the same on both boards. */
  orange: { id: 'orange', name: 'Orange', hex: '#f9812a' },
} as const satisfies Record<string, PenColor>;

export interface ThemeSpec {
  id: BoardTheme;
  name: string;
  /** Board surface. */
  background: string;
  /** Grid, ruler ticks and title block lines. */
  ink: string;
  /** Excalidraw UI theme that matches the board. */
  excalidrawTheme: 'light' | 'dark';
  /** The board's own two pens, then the orange shared by both boards. */
  pens: readonly [PenColor, PenColor, PenColor];
  /** Pen used for new drawings and inserted AI notes. */
  defaultPen: PenColor;
}

export const THEMES: Record<BoardTheme, ThemeSpec> = {
  blue: {
    id: 'blue',
    name: 'Blueprint Blue',
    background: '#1e5fd8',
    ink: '#ffffff',
    excalidrawTheme: 'light',
    pens: [PENS.white, PENS.black, PENS.orange],
    defaultPen: PENS.white,
  },
  black: {
    id: 'black',
    name: 'Blueprint Black',
    background: '#2a2a2b',
    ink: '#ffffff',
    excalidrawTheme: 'dark',
    pens: [PENS.blue, PENS.white, PENS.orange],
    defaultPen: PENS.white,
  },
};

/** Relative luminance (0 = black, 1 = white) of a #rgb / #rrggbb colour. */
export function luminance(hex: string): number | null {
  let h = hex.trim().toLowerCase();
  if (!h.startsWith('#')) return null;
  h = h.slice(1);
  if (h.length === 3 || h.length === 4) h = [...h.slice(0, 3)].map((c) => c + c).join('');
  if (h.length !== 6 && h.length !== 8) return null;
  const [r, g, b] = [0, 2, 4].map((i) => {
    const v = Number.parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Map any stroke colour to one of the theme's pens, so drawings always
 * contrast with the board: the theme's pens (orange included) stay, light
 * colours become white, the rest become the theme's dark pen (black on blue,
 * blue on black).
 */
export function snapToPen(color: string, theme: BoardTheme): string {
  const spec = THEMES[theme];
  if (spec.pens.some((p) => p.hex === color)) return color;
  if (color === 'transparent') return color;
  const lum = luminance(color);
  const light = lum !== null && lum > 0.5;
  const dark = spec.pens.find((p) => p.id === 'black' || p.id === 'blue')!;
  return light ? PENS.white.hex : dark.hex;
}

/**
 * For shapes, which may use any colour: only our own pen colours are adjusted,
 * so a pen colour that doesn't belong on this board is swapped (black on
 * blue becomes blue on black and back). Every other colour is left alone.
 */
export function keepOnTheme(color: string, theme: BoardTheme): string {
  const isPen = Object.values(PENS).some((p) => p.hex === color);
  return isPen ? snapToPen(color, theme) : color;
}
