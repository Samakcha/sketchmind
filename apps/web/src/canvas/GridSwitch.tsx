/** On/off switch for the board's grid. The rulers stay either way. */
export function GridSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className="sm-gridswitch"
      onClick={() => onChange(!on)}
      title={on ? 'Hide the grid' : 'Show the grid'}
    >
      <span className="sm-gridswitch-label">Grid</span>
      <span className="sm-switch" data-on={on || undefined}>
        <span className="sm-switch-knob" />
      </span>
    </button>
  );
}
