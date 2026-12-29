import { useId, type ReactNode } from 'react';
import { sharedTexts } from '../../constants/shared.texts.ts';
import './Message.css';
import { PageTitle } from './PageTitle.tsx';

interface Props {
  readonly figure:
    { readonly icon: ReactNode } | { readonly image: string; readonly width: number; readonly height: number };
  readonly title: string;
  readonly text: string;
  /** Cuando el mensaje es la página completa, su título es el título de la página. */
  readonly isPage?: boolean;
  /** Para una página que falló: el lector de pantalla la lee apenas aparece. */
  readonly takesFocus?: boolean;
  readonly action?: ReactNode;
  readonly errorCode?: string | undefined;
}

/** Ocupa el lugar del contenido cuando no hay nada que mostrar o algo falló. */
export function Message({ figure, title, text, isPage = false, takesFocus = false, action, errorCode }: Props) {
  const textId = useId();

  return (
    <div className="message">
      {'icon' in figure ? (
        <span className="message__icon">{figure.icon}</span>
      ) : (
        <img className="message__image" src={figure.image} width={figure.width} height={figure.height} alt="" />
      )}
      <div>
        {isPage ? (
          <PageTitle className="message__title" focus={takesFocus ? 'always' : 'on-arrival'} describedBy={textId}>
            {title}
          </PageTitle>
        ) : (
          <h2 className="message__title">{title}</h2>
        )}
        <p className="message__text" id={textId}>
          {text}
        </p>
      </div>
      {action}
      {errorCode !== undefined && <p className="message__code">{sharedTexts.errorCode(errorCode)}</p>}
    </div>
  );
}
