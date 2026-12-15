import type { PenColor } from '../theme/blueprint';

interface Props {
  pens: readonly PenColor[];
  active: string;
  onPick: (pen: PenColor) => void;
}

/** The only stroke colours offered: the board's two pens plus the shared orange. */
export function PenPicker({ pens, active, onPick }: Props) {
  return (
    <div className="sm-pens" role="radiogroup" aria-label="Pen colour">
      <span className="sm-pens-label">Pen</span>
      {pens.map((p) => (
        <button
          key={p.id}
          type="button"
          role="radio"
          aria-checked={active === p.hex}
          className="sm-pen"
          data-active={active === p.hex}
          onClick={() => onPick(p)}
          title={`${p.name} pen`}
        >
          <span className="sm-pen-swatch" style={{ background: p.hex }} />
          <span>{p.name}</span>
        </button>
      ))}
    </div>
  );
}
