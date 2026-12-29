import { NavLink, Outlet, useLoaderData } from 'react-router';
import { AccountMenu, useSignOut, type User } from '../../features/accounts/index.ts';
import { TASKS_PATH } from '../../features/tasks/index.ts';
import { Brand, ListChecksIcon, Notice, WindowFrame } from '../../shared/components/ui/index.ts';
import { appTexts } from '../constants/app.texts.ts';
import './AppLayout.css';

/** La ventana con el menú de secciones, para quien ya ingresó. */
export function AppLayout() {
  const user = useLoaderData<User>();
  const { closeSession, isClosing, hasFailed } = useSignOut();

  return (
    <WindowFrame
      layout="app"
      notice={
        hasFailed && (
          <Notice
            text={isClosing ? appTexts.signingOut : appTexts.signOutFailed}
            action={{ text: appTexts.retry, onClick: closeSession }}
            isBusy={isClosing}
          />
        )
      }
    >
      <header className="sidebar">
        <Brand />
        <nav className="sections" aria-label={appTexts.sections}>
          <NavLink to={TASKS_PATH} className="sections__link">
            <ListChecksIcon />
            <span className="sections__name">{appTexts.tasks}</span>
          </NavLink>
        </nav>
        <AccountMenu user={user} onSignOut={closeSession} isSigningOut={isClosing} />
      </header>
      <Outlet />
      <p className="visually-hidden" role="status">
        {/* Al reintentar lo dice el aviso. */}
        {isClosing && !hasFailed && appTexts.signingOut}
      </p>
    </WindowFrame>
  );
}
