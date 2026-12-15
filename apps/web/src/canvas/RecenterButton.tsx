/** Crosshair button that sits beside Excalidraw's Library button. */
export function RecenterButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className="sm-recenter"
      onClick={onClick}
      title="Recenter"
      aria-label="Recenter the board"
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <g fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
          <circle cx="12" cy="12" r="6" />
          <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
        </g>
        <circle cx="12" cy="12" r="1.75" fill="currentColor" />
      </svg>
    </button>
  );
}

/** Open-book icon for the header's Library button. */
export function LibraryIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
      <path
        d="M3 5.5c3-1.5 6-1.5 9 0v14c-3-1.5-6-1.5-9 0zM21 5.5c-3-1.5-6-1.5-9 0v14c3-1.5 6-1.5 9 0z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  );
}
