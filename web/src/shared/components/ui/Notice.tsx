import { use, useEffect, useEffectEvent, useRef, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircleIcon, SpinnerIcon, WarningCircleIcon } from './icons.ts';
import './Notice.css';
import { noticeRegions } from './NoticeRegions.ts';

/** Que se vaya no quita nada: lo que ofrece su botón también se puede hacer en la página, sin límite de tiempo. */
const VISIBLE_MS = 10_000;

interface Props {
  readonly tone: 'success' | 'error';
  readonly text: string;
  readonly action?: { readonly text: string; readonly onClick: () => void } | undefined;
  /** Mientras se hace lo que ofrece el botón. El botón sigue ahí para que no se pierda el foco. */
  readonly isBusy?: boolean;
  /** Un aviso que se va solo. */
  readonly onExpire?: (() => void) | undefined;
}

/** Dice sobre la ventana qué pasó con una acción. Se puede usar desde cualquier página que esté dentro de ella. */
export function Notice({ tone, text, action, isBusy = false, onExpire }: Props) {
  const region = use(noticeRegions)[tone];
  const notice = useRef<HTMLDivElement>(null);
  useExpiry(notice, isBusy ? undefined : onExpire);

  if (region === null) return null;
  return createPortal(
    <div ref={notice} className={`notice notice--${tone}`}>
      <NoticeIcon tone={tone} isBusy={isBusy} />
      <p className="notice__text">{text}</p>
      {action && (
        <button
          type="button"
          className="notice__action"
          aria-disabled={isBusy}
          onClick={isBusy ? undefined : action.onClick}
        >
          {action.text}
        </button>
      )}
    </div>,
    region,
  );
}

function NoticeIcon({ tone, isBusy }: Pick<Props, 'tone' | 'isBusy'>) {
  if (isBusy) return <SpinnerIcon className="spin" />;
  return tone === 'success' ? <CheckCircleIcon /> : <WarningCircleIcon />;
}

/** Si al cumplirse el tiempo alguien lo señala o tiene el foco dentro, espera otro tanto. */
function useExpiry(notice: RefObject<HTMLElement | null>, onExpire: (() => void) | undefined): void {
  const expire = useEffectEvent(() => {
    const isInUse = notice.current?.matches(':hover') === true || notice.current?.contains(document.activeElement);
    if (isInUse !== true) onExpire?.();
  });
  const canExpire = onExpire !== undefined;
  useEffect(() => {
    if (!canExpire) return undefined;
    const timer = setInterval(expire, VISIBLE_MS);
    return () => {
      clearInterval(timer);
    };
  }, [canExpire]);
}
