import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { EASE, ModalBackdrop, ModalPanel } from '../ui/motion';

export type MenuIcon = 'boards' | 'settings' | 'save' | 'export' | 'image' | 'help' | 'clear';

export interface MenuItem {
  label: string;
  /** One short line under the label. */
  hint?: string;
  icon?: MenuIcon;
  onSelect: () => void;
  danger?: boolean;
}

const ICON_PATHS: Record<MenuIcon, string> = {
  boards: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  settings:
    'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 13a7.5 7.5 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-1.7-1L15 3.5h-4l-.4 2.5a7.5 7.5 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.5 7.5 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.5 7.5 0 0 0 1.7-1l2.4 1 2-3.4z',
  save: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  export: 'M12 15V4M7 9l5-5 5 5M5 14v6h14v-6',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9.5h.01',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.7M12 17h.01',
  clear: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
};

function ItemIcon({ name }: { name: MenuIcon }) {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
      <path
        d={ICON_PATHS[name]}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const MORPH = { type: 'spring', stiffness: 420, damping: 36, mass: 0.9 } as const;
/** Closing is quicker than opening, so the menu gets out of the way. */
const MORPH_CLOSE = { duration: 0.28, ease: EASE } as const;

/**
 * The ☰ menu in the top bar. When opened, the button itself grows into a card
 * that lists every option. `items` uses `null` for a separator.
 */
export function HeaderMenu({ items }: { items: (MenuItem | null)[] }) {
  const [open, setOpenState] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  // Opened by hovering (closes when the pointer leaves) or by a click (stays until dismissed).
  const byHover = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const setOpen = (next: boolean, hover = false) => {
    clearTimeout(timer.current);
    byHover.current = next && hover;
    setOpenState(next);
  };
  const later = (fn: () => void, ms: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(fn, ms);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  // Mouse and pen only: on touch screens a tap already opens it.
  const onEnter = (e: ReactPointerEvent) => {
    if (e.pointerType === 'touch') return;
    if (open) clearTimeout(timer.current);
    else later(() => setOpen(true, true), 120);
  };
  const onLeave = (e: ReactPointerEvent) => {
    if (e.pointerType === 'touch') return;
    if (!open) clearTimeout(timer.current);
    else if (byHover.current) later(() => setOpen(false), 150);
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
  }, [open]);

  const trigger = (
    <>
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <path
          d="M4 7h16M4 12h16M4 17h16"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
      <span className="hidden sm:inline">Menu</span>
    </>
  );

  let row = 0;
  return (
    <div className="sm-menu" ref={root} onPointerEnter={onEnter} onPointerLeave={onLeave}>
      {/* Holds the button's place in the top bar while the real one grows. */}
      <span className="sm-btn-ghost sm-menu-ghost" aria-hidden="true">
        {trigger}
      </span>
      <motion.div
        layout
        className="sm-menu-morph"
        data-open={open || undefined}
        style={{ borderRadius: open ? 16 : 8 }}
        transition={{ layout: open ? MORPH : MORPH_CLOSE }}
      >
        <motion.button
          layout="position"
          transition={{ layout: open ? MORPH : MORPH_CLOSE }}
          type="button"
          className="sm-btn-ghost sm-menu-trigger"
          data-active={open}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => {
            // A click while it's open from hovering keeps it open; otherwise it toggles.
            if (open && byHover.current) setOpen(true);
            else setOpen(!open);
          }}
          title="Menu"
        >
          {trigger}
        </motion.button>
        <AnimatePresence initial={false} mode="popLayout">
          {open && (
            <motion.div
              key="list"
              layout="position"
              className="sm-menu-list"
              role="menu"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.12 } }}
              transition={{ duration: 0.15 }}
            >
              {items.map((item, i) => {
                if (!item) return <hr key={`sep-${i}`} className="sm-menu-sep" />;
                const delay = 0.05 + row++ * 0.025;
                return (
                  <motion.button
                    key={item.label}
                    type="button"
                    role="menuitem"
                    className="sm-menu-item"
                    data-danger={item.danger || undefined}
                    initial={{ opacity: 0, y: -6 }}
                    animate={{
                      opacity: 1,
                      y: 0,
                      transition: { delay, duration: 0.25, ease: EASE },
                    }}
                    onClick={() => {
                      setOpen(false);
                      item.onSelect();
                    }}
                  >
                    {item.icon && (
                      <span className="sm-menu-icon">
                        <ItemIcon name={item.icon} />
                      </span>
                    )}
                    <span className="min-w-0">
                      <span className="block">{item.label}</span>
                      {item.hint && <span className="sm-menu-hint">{item.hint}</span>}
                    </span>
                  </motion.button>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}

/** Small "are you sure" dialog for clearing the board. */
export function ConfirmClear({
  onConfirm,
  onClose,
}: {
  onConfirm: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <ModalBackdrop onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <ModalPanel
        className="sm-modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="clear-title"
      >
        <h2 id="clear-title" className="mb-2 text-[16px] font-semibold">
          Clear the board?
        </h2>
        <p className="mb-5 text-[14px] opacity-80">
          Everything on this board will be removed. You can still undo it straight after.
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" className="sm-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="sm-btn-danger"
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            Clear board
          </button>
        </div>
      </ModalPanel>
    </ModalBackdrop>
  );
}
