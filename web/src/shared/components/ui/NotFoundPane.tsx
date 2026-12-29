import { use, useLayoutEffect } from 'react';
import { sharedTexts } from '../../constants/shared.texts.ts';
import { ButtonLink } from './Button.tsx';
import { CompassIcon } from './icons.ts';
import { MainPane } from './MainPane.tsx';
import { Message } from './Message.tsx';
import { unknownAddress } from './UnknownAddress.ts';

const { title, text, goHome } = sharedTexts.notFound;

/** Una dirección que no lleva a nada. Lo que es de otra persona se ve igual que lo que no existe (FR-11). */
export function NotFoundPane({ homePath }: { readonly homePath: string }) {
  const tellWindow = use(unknownAddress);

  // Antes de pintar: la sección no llega a verse marcada.
  useLayoutEffect(() => {
    tellWindow(true);
    return () => {
      tellWindow(false);
    };
  }, [tellWindow]);

  return (
    <MainPane>
      <Message
        isPage
        figure={{ icon: <CompassIcon /> }}
        title={title}
        text={text}
        action={<ButtonLink to={homePath}>{goHome}</ButtonLink>}
      />
    </MainPane>
  );
}
