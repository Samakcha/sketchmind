import Dexie, { type EntityTable } from 'dexie';
import type { BinaryFiles } from '@excalidraw/excalidraw/types';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { BoardTheme } from '../theme/blueprint';

export interface BoardView {
  scrollX: number;
  scrollY: number;
  zoom: number;
}

export interface Board {
  id: string;
  name: string;
  theme: BoardTheme;
  createdAt: number;
  updatedAt: number;
  elements: readonly ExcalidrawElement[];
  files: BinaryFiles;
  view?: BoardView;
}

export type BoardSummary = Pick<Board, 'id' | 'name' | 'theme' | 'createdAt' | 'updatedAt'> & {
  elementCount: number;
};

/** One turn of the assistant chat, as saved with its board. */
export interface StoredChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  /** What the question was about, e.g. "Whole board" or "3 items". */
  scopeLabel?: string;
  /** Assistant turns: short id → element id, so [n3] links still find their shape later. */
  refs?: Record<string, string>;
  /** Assistant turns: short id → label, for the link tooltips. */
  labels?: Record<string, string>;
  provider?: string;
  model?: string;
  /** The answer was stopped or failed part way. */
  partial?: boolean;
  /** Assistant turns: memories this answer added (shown as "Remembered" with Undo). */
  remembered?: { id: string; text: string }[];
}

/**
 * Something the AI remembers about the user, kept only in this browser.
 * - fact: something the user said about themselves, their work or preferences.
 * - board: the latest summary of one of their boards.
 */
export interface Memory {
  id: string;
  kind: 'fact' | 'board';
  text: string;
  boardId?: string;
  createdAt: number;
  updatedAt: number;
}

export interface BoardChat {
  boardId: string;
  messages: StoredChatMessage[];
  updatedAt: number;
}

/** One page of the notepad. */
export interface NotePage {
  id: string;
  text: string;
  color: NoteColor;
}
export const NOTE_COLORS = ['yellow', 'green', 'blue', 'pink'] as const;
export type NoteColor = (typeof NOTE_COLORS)[number];

/** Where a note peeled off the pad is stuck on the board: its top-left in scene units, and a slight tilt (degrees). */
export interface NoteSpot {
  x: number;
  y: number;
  rot: number;
  /** Side of the square note, in scene units. Unset: the pad's size (240). */
  size?: number;
}
export type StuckNote = NotePage & NoteSpot;

/** A board's notepad: its pages, the notes stuck on the board, the bin (most recent last) and where the pad sits. */
export interface Notepad {
  boardId: string;
  pages: NotePage[];
  /** Index of the page on top. */
  current: number;
  /** Notes peeled off the pad and stuck on the board. Missing in older saves. */
  stuck?: StuckNote[];
  /**
   * Binned pages, most recent last, with where they were so they go back
   * there: a place in the pad, or a spot on the board (`at`).
   */
  bin: { page: NotePage; index: number; at?: NoteSpot }[];
  open: boolean;
  /** Top-left of the pad in the board area, in px. Unset: the starting spot. */
  pos?: { x: number; y: number };
  updatedAt: number;
}

class SketchmindDB extends Dexie {
  boards!: EntityTable<Board, 'id'>;
  chats!: EntityTable<BoardChat, 'boardId'>;
  memories!: EntityTable<Memory, 'id'>;
  notepads!: EntityTable<Notepad, 'boardId'>;

  constructor() {
    super('sketchmind');
    this.version(1).stores({ boards: '&id, updatedAt' });
    this.version(2).stores({ boards: '&id, updatedAt', chats: '&boardId' });
    this.version(3).stores({
      boards: '&id, updatedAt',
      chats: '&boardId',
      memories: '&id, kind, boardId, updatedAt',
    });
    this.version(4).stores({
      boards: '&id, updatedAt',
      chats: '&boardId',
      memories: '&id, kind, boardId, updatedAt',
      notepads: '&boardId',
    });
  }
}

export const db = new SketchmindDB();

export const newBoardId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;

/** An unsaved, empty board. It's only written to IndexedDB once something is drawn on it. */
export function draftBoard(): Board {
  const now = Date.now();
  return {
    id: newBoardId(),
    name: 'Untitled board',
    theme: 'blue',
    createdAt: now,
    updatedAt: now,
    elements: [],
    files: {},
  };
}

export async function createBoard(
  init: Partial<
    Pick<Board, 'id' | 'name' | 'theme' | 'elements' | 'files' | 'createdAt' | 'view'>
  > = {},
): Promise<string> {
  const now = Date.now();
  const board: Board = {
    id: init.id ?? newBoardId(),
    name: init.name?.trim() || 'Untitled board',
    theme: init.theme ?? 'blue',
    createdAt: init.createdAt ?? now,
    updatedAt: now,
    elements: init.elements ?? [],
    files: init.files ?? {},
    ...(init.view ? { view: init.view } : {}),
  };
  await db.boards.add(board);
  return board.id;
}

export const renameBoard = (id: string, name: string) =>
  db.boards.update(id, { name: name.trim() || 'Untitled board', updatedAt: Date.now() });

export const deleteBoard = (id: string) =>
  db.transaction('rw', [db.boards, db.chats, db.memories, db.notepads], async () => {
    await db.boards.delete(id);
    await db.chats.delete(id);
    await db.notepads.delete(id);
    await db.memories.where('boardId').equals(id).delete();
  });

export const loadChat = async (boardId: string) => (await db.chats.get(boardId))?.messages ?? [];

export const saveChat = (boardId: string, messages: StoredChatMessage[]) =>
  messages.length
    ? db.chats.put({ boardId, messages, updatedAt: Date.now() })
    : db.chats.delete(boardId);

export const setBoardTheme = (id: string, theme: BoardTheme) => db.boards.update(id, { theme });

export const saveBoardScene = (
  id: string,
  elements: readonly ExcalidrawElement[],
  files: BinaryFiles,
) => db.boards.update(id, { elements, files, updatedAt: Date.now() });

export const saveBoardView = (id: string, view: BoardView) => db.boards.update(id, { view });

export async function listBoards(): Promise<BoardSummary[]> {
  const boards = await db.boards.orderBy('updatedAt').reverse().toArray();
  return boards.map((b) => ({
    id: b.id,
    name: b.name,
    theme: b.theme,
    createdAt: b.createdAt,
    updatedAt: b.updatedAt,
    elementCount: b.elements.filter((e) => !e.isDeleted).length,
  }));
}
