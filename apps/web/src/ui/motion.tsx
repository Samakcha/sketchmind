import { motion, type HTMLMotionProps } from 'motion/react';

/** Shared easing for the app's UI motion: quick out, soft landing. */
export const EASE = [0.22, 1, 0.36, 1] as const;

/** Dimmed backdrop behind a dialog; fades in and out. */
export function ModalBackdrop(props: HTMLMotionProps<'div'>) {
  return (
    <motion.div
      className="sm-modal-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      {...props}
    />
  );
}

/** The dialog box itself: rises and scales in slightly, and back out on close. */
export function ModalPanel({ className = 'sm-modal', ...props }: HTMLMotionProps<'div'>) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 12, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 8, scale: 0.98 }}
      transition={{ duration: 0.28, ease: EASE }}
      {...props}
    />
  );
}

/** A whole page or view fading in when it (re)loads. */
export function PageFade({ children }: { children: React.ReactNode }) {
  return (
    <motion.div
      style={{ height: '100%' }}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}
