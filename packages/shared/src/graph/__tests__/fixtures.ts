import type { SceneElement } from '../types';

/** Tiny builders that produce elements shaped like Excalidraw's. */
let seq = 0;
const nextId = (p: string) => `${p}${++seq}`;

type Shape = 'rectangle' | 'ellipse' | 'diamond';

export interface Board {
  elements: SceneElement[];
  shape: (
    type: Shape,
    x: number,
    y: number,
    label?: string,
    extra?: Partial<SceneElement>,
  ) => SceneElement;
  text: (x: number, y: number, text: string, extra?: Partial<SceneElement>) => SceneElement;
  arrow: (
    from: SceneElement | null,
    to: SceneElement | null,
    label?: string,
    extra?: Partial<SceneElement>,
  ) => SceneElement;
  frame: (x: number, y: number, w: number, h: number, name: string) => SceneElement;
}

export function board(): Board {
  const elements: SceneElement[] = [];
  const add = (el: SceneElement) => (elements.push(el), el);

  const boundText = (container: SceneElement, text: string) => {
    const t = add({
      id: nextId('t'),
      type: 'text',
      x: container.x + 10,
      y: container.y + 10,
      width: 80,
      height: 20,
      text,
      originalText: text,
      containerId: container.id,
      groupIds: container.groupIds ?? [],
      frameId: container.frameId ?? null,
    });
    container.boundElements = [...(container.boundElements ?? []), { id: t.id, type: 'text' }];
    return t;
  };

  return {
    elements,
    shape(type, x, y, label, extra = {}) {
      const s = add({
        id: nextId('s'),
        type,
        x,
        y,
        width: 100,
        height: 60,
        groupIds: [],
        boundElements: [],
        ...extra,
      });
      if (label) boundText(s, label);
      return s;
    },
    text(x, y, text, extra = {}) {
      return add({
        id: nextId('t'),
        type: 'text',
        x,
        y,
        width: 80,
        height: 20,
        text,
        originalText: text,
        containerId: null,
        ...extra,
      });
    },
    arrow(from, to, label, extra = {}) {
      const a = add({
        id: nextId('a'),
        type: 'arrow',
        x: from ? from.x + 50 : 0,
        y: from ? from.y + 60 : 0,
        width: 10,
        height: 40,
        startBinding: from ? { elementId: from.id } : null,
        endBinding: to ? { elementId: to.id } : null,
        startArrowhead: null,
        endArrowhead: 'arrow',
        boundElements: [],
        groupIds: [],
        ...extra,
      });
      if (label) boundText(a, label);
      return a;
    },
    frame(x, y, w, h, name) {
      return add({ id: nextId('f'), type: 'frame', x, y, width: w, height: h, name });
    },
  };
}
