import { APP_NAME } from '../config';

interface Props {
  title: string;
  userName: string;
  createdAt: number;
  ink: string;
  background: string;
  onEditName: () => void;
}

/** The drawing stamp in the top-right corner, like an engineering drawing's title block. */
export function TitleBlock({ title, userName, createdAt, ink, background, onEditName }: Props) {
  const date = new Date(createdAt).toLocaleDateString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  return (
    <div className="sm-titleblock" style={{ color: ink, borderColor: ink, background }}>
      <div className="sm-tb-row sm-tb-head">
        <div className="min-w-0">
          <div className="text-[13px] font-extrabold tracking-[0.12em]">
            {APP_NAME.toUpperCase()}
          </div>
          <div className="mt-0.5 inline-block bg-current px-1 text-[8px] font-bold tracking-[0.2em]">
            <span style={{ color: background }}>AI WHITEBOARD</span>
          </div>
        </div>
        <Logo />
      </div>
      <div className="sm-tb-row">
        <span className="sm-tb-label">TITLE</span>
        <span className="truncate text-[12px] font-semibold" title={title}>
          {title}
        </span>
      </div>
      <div className="sm-tb-row grid grid-cols-2 !p-0">
        <button
          type="button"
          className="sm-tb-cell text-left"
          onClick={onEditName}
          title="Change your name in Settings"
        >
          <span className="sm-tb-label">NAME</span>
          <span className="block truncate text-[11px]">{userName || 'Add your name'}</span>
        </button>
        <div className="sm-tb-cell border-l" style={{ borderColor: ink }}>
          <span className="sm-tb-label">DATE</span>
          <span className="block text-[11px]">{date}</span>
        </div>
      </div>
    </div>
  );
}

function Logo() {
  return (
    <svg
      width="26"
      height="26"
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      aria-hidden
    >
      <rect x="3" y="3" width="26" height="26" rx="3" opacity="0.6" />
      <path d="M8 22 L14 10 L18 18 L24 8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
