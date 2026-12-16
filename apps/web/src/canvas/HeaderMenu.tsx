import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { EASE, ModalBackdrop, ModalPanel } from '../ui/motion';

export interface MenuItem {
  label: string;
  onSelect: () => void;
  danger?: boolean;
}

/** The ☰ menu in the top bar. `items` uses `null` for a separator. */
export function HeaderMenu({ items }: { items: (MenuItem | null)[] }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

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

  return (
    <div className="sm-menu" ref={root}>
      <button
        type="button"
        className="sm-btn-ghost"
        data-active={open}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        title="Menu"
      >
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
          <path
            d="M4 7h16M4 12h16M4 17h16"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
        <span className="hidden sm:inline">Menu</span>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            className="sm-menu-list"
            role="menu"
            style={{ transformOrigin: 'top left' }}
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.18, ease: EASE }}
          >
            {items.map((item, i) =>
              item ? (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  className="sm-menu-item"
                  data-danger={item.danger || undefined}
                  onClick={() => {
                    setOpen(false);
                    item.onSelect();
                  }}
                >
                  {item.label}
                </button>
              ) : (
                <hr key={`sep-${i}`} className="sm-menu-sep" />
              ),
            )}
          </motion.div>
        )}
      </AnimatePresence>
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
