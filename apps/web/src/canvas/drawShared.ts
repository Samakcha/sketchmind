import type { SharedBoard } from '@sketchmind/shared';
import type { ExcalidrawAPI } from './canvasOps';
import { drawFlow, type PlaceOptions } from './drawFlow';
import { drawMindMap } from './drawMindMap';
import type { BoardTheme } from '../theme/blueprint';

/** Draw a board an assistant made (a flowchart or a mind map). */
export const drawShared = (
  api: ExcalidrawAPI,
  b: SharedBoard,
  title: string,
  theme: BoardTheme,
  place: PlaceOptions,
) =>
  b.kind === 'mindmap'
    ? drawMindMap(api, b, title, theme, place)
    : drawFlow(api, b.mermaid, title, theme, b.colors, b.fills, place);
