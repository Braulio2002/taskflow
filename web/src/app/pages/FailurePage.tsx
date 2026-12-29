import { useState } from 'react';
import { useLocation, useNavigate, useNavigation, useRouteError } from 'react-router';
import {
  ArrowClockwiseIcon,
  Button,
  MainPane,
  Message,
  WarningIcon,
  WifiSlashIcon,
  WindowFrame,
} from '../../shared/components/ui/index.ts';
import { isConnectionLost } from '../../shared/services/api-error.ts';
import { describeFailure } from '../../shared/services/describe-failure.ts';
import { appTexts } from '../constants/app.texts.ts';

/** Reemplaza a la página que falló, y deja volver a cargarla. */
export function FailurePage() {
  const error = useRouteError();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { text, errorCode } = describeFailure(error);
  const [hasRetried, setHasRetried] = useState(false);
  const isReloading = useNavigation().state === 'loading';
  // Si vuelve a fallar por lo mismo, en la pantalla no cambia nada y el lector no diría nada.
  const progress = isReloading ? appTexts.failure.reloading : hasRetried && appTexts.failure.stillFailing;

  return (
    <MainPane>
      <Message
        isPage
        takesFocus
        figure={{ icon: isConnectionLost(error) ? <WifiSlashIcon /> : <WarningIcon /> }}
        title={appTexts.failure.title}
        text={text}
        errorCode={errorCode}
        action={
          <Button
            icon={<ArrowClockwiseIcon />}
            isBusy={isReloading}
            onClick={() => {
              setHasRetried(true);
              // Se vuelve a entrar a la misma dirección. Con `revalidate`, si la página abre en un instante, React Router
              // se queda mostrando el error. Y sin el `hash`, porque con el mismo no vuelve a pedir nada.
              void navigate({ pathname, search }, { replace: true });
            }}
          >
            {appTexts.failure.reload}
          </Button>
        }
      />
      <p className="visually-hidden" role="status">
        {progress}
      </p>
    </MainPane>
  );
}

/** Lo mismo, cuando ni siquiera se pudo mostrar la ventana con el menú. */
export function RootFailurePage() {
  return (
    <WindowFrame layout="message">
      <FailurePage />
    </WindowFrame>
  );
}
