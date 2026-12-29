import { QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Outlet, ScrollRestoration, useLoaderData, useMatch } from 'react-router';
import { AccountMenu, useSignOut, type User } from '../../features/accounts/index.ts';
import { REPORT_PATH } from '../../features/reports/index.ts';
import { TASKS_PATH } from '../../features/tasks/index.ts';
import {
  Brand,
  ChartBarIcon,
  ListChecksIcon,
  Notice,
  unknownAddress,
  WindowFrame,
} from '../../shared/components/ui/index.ts';
import { appTexts } from '../constants/app.texts.ts';
import { createQueryClient } from '../query-client.ts';
import './AppLayout.css';

/** Para quien ya ingresó. Si entra otra persona, en esta pestaña no queda nada de lo que hacía la anterior. */
export function AppLayout() {
  const user = useLoaderData<User>();
  return <PersonalSpace key={user.id} user={user} />;
}

/** Cada persona tiene su propia caché: lo que la API conteste tarde a la anterior queda donde nadie lo ve. */
function PersonalSpace({ user }: { readonly user: User }) {
  const [queryClient] = useState(createQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <AppWindow user={user} />
    </QueryClientProvider>
  );
}

/** La ventana con el menú de secciones. */
function AppWindow({ user }: { readonly user: User }) {
  const { closeSession, isClosing, hasFailed } = useSignOut();
  const [isUnknownAddress, setIsUnknownAddress] = useState(false);
  const isInTasks = useMatch(`${TASKS_PATH}/*`) !== null && !isUnknownAddress;
  const isInReport = useMatch(REPORT_PATH) !== null;

  return (
    <WindowFrame layout="app">
      {/* En el celular, al volver de una tarea la lista sigue donde estaba. */}
      <ScrollRestoration />
      {hasFailed && (
        <Notice
          tone="error"
          text={isClosing ? appTexts.signingOut : appTexts.signOutFailed}
          action={{ text: appTexts.retry, onClick: closeSession }}
          isBusy={isClosing}
        />
      )}
      <header className="sidebar">
        <Brand />
        <nav className="sections" aria-label={appTexts.sections}>
          <Link to={TASKS_PATH} className="sections__link" aria-current={isInTasks ? 'page' : undefined}>
            <ListChecksIcon />
            <span className="sections__name">{appTexts.tasks}</span>
          </Link>
          <Link to={REPORT_PATH} className="sections__link" aria-current={isInReport ? 'page' : undefined}>
            <ChartBarIcon />
            <span className="sections__name">{appTexts.report}</span>
          </Link>
        </nav>
        <AccountMenu user={user} onSignOut={closeSession} isSigningOut={isClosing} />
      </header>
      <unknownAddress.Provider value={setIsUnknownAddress}>
        <Outlet />
      </unknownAddress.Provider>
      <p className="visually-hidden" role="status">
        {/* Al reintentar lo dice el aviso. */}
        {isClosing && !hasFailed && appTexts.signingOut}
      </p>
    </WindowFrame>
  );
}
