import { useEffect, useState } from 'react';

/** Board name in the header; click to rename, Enter to save, Escape to cancel. */
export function EditableTitle({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);

  if (!editing) {
    return (
      <button
        type="button"
        className="sm-title"
        onClick={() => setEditing(true)}
        title="Rename board"
      >
        {value}
      </button>
    );
  }
  const commit = () => {
    setEditing(false);
    if (draft.trim() && draft !== value) onSave(draft.trim());
    else setDraft(value);
  };
  return (
    <input
      className="sm-title-input"
      autoFocus
      value={draft}
      maxLength={120}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') commit();
        if (e.key === 'Escape') {
          setDraft(value);
          setEditing(false);
        }
        e.stopPropagation();
      }}
      aria-label="Board name"
    />
  );
}
