import { NavLink, Outlet } from 'react-router';
import { TASKS_PATH } from '../../features/tasks/index.ts';
import { Brand, ListChecksIcon, WindowFrame } from '../../shared/components/ui/index.ts';
import { appTexts } from '../constants/app.texts.ts';
import './AppLayout.css';

/** La ventana con el menú de secciones. */
export function AppLayout() {
  return (
    <WindowFrame layout="app">
      <header className="sidebar">
        <Brand />
        <nav className="sections" aria-label={appTexts.sections}>
          <NavLink to={TASKS_PATH} className="sections__link">
            <ListChecksIcon />
            <span className="sections__name">{appTexts.tasks}</span>
          </NavLink>
        </nav>
      </header>
      <Outlet />
    </WindowFrame>
  );
}
