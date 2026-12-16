import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import { EASE } from './motion';

/** Spring for a button growing into its card, and a quicker ease back. */
export const MORPH_OPEN = { type: 'spring', stiffness: 420, damping: 36, mass: 0.9 } as const;
export const MORPH_CLOSE = { duration: 0.28, ease: EASE } as const;

/**
 * Open/close state for a top-bar control that opens on hover as well as on click.
 * Hovering opens it and leaving closes it; a click pins it open until a click
 * outside or Escape. Touch keeps tap-to-open.
 */
export function useHoverOpen(
  root: RefObject<HTMLElement | null>,
  { onOpen, openDelay = 120 }: { onOpen?: () => void; openDelay?: number } = {},
) {
  const [open, setOpenState] = useState(false);
  const byHover = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;

  const openRef = useRef(false);
  const setOpen = (next: boolean, hover = false) => {
    clearTimeout(timer.current);
    byHover.current = next && hover;
    if (next && !openRef.current) onOpenRef.current?.();
    openRef.current = next;
    setOpenState(next);
  };
  const later = (fn: () => void, ms: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(fn, ms);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const onPointerEnter = (e: ReactPointerEvent) => {
    if (e.pointerType === 'touch') return;
    if (open) clearTimeout(timer.current);
    else later(() => setOpen(true, true), openDelay);
  };
  const onPointerLeave = (e: ReactPointerEvent) => {
    if (e.pointerType === 'touch') return;
    if (!open) clearTimeout(timer.current);
    else if (byHover.current) later(() => setOpen(false), 150);
  };
  /** The trigger's click: pins a hover-opened card, otherwise toggles. */
  const toggle = () => {
    if (open && byHover.current) setOpen(true);
    else setOpen(!open);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, root]);

  return { open, setOpen, toggle, hoverProps: { onPointerEnter, onPointerLeave } };
}
