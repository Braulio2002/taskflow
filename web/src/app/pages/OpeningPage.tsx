import { WindowFrame } from '../../shared/components/ui/index.ts';
import { appTexts } from '../constants/app.texts.ts';

/** La ventana vacía, mientras se sabe si la sesión sigue abierta. Suele durar menos que un parpadeo. */
export function OpeningPage() {
  return (
    <WindowFrame>
      <p className="visually-hidden" role="status">
        {appTexts.opening}
      </p>
    </WindowFrame>
  );
}
