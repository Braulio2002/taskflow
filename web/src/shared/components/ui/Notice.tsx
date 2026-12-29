import { SpinnerIcon, WarningCircleIcon } from './icons.ts';
import './Notice.css';

interface Props {
  readonly text: string;
  readonly action: { readonly text: string; readonly onClick: () => void };
  /** Mientras se repite la acción. El botón sigue ahí para que no se pierda el foco. */
  readonly isBusy: boolean;
}

/** Dice sobre la ventana que una acción falló, y deja repetirla. */
export function Notice({ text, action, isBusy }: Props) {
  return (
    <div className="notice">
      {isBusy ? <SpinnerIcon className="spin" /> : <WarningCircleIcon />}
      <p className="notice__text">{text}</p>
      <button
        type="button"
        className="notice__action"
        aria-disabled={isBusy}
        onClick={isBusy ? undefined : action.onClick}
      >
        {action.text}
      </button>
    </div>
  );
}
